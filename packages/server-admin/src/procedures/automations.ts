// `automations.*` of the staff API (TSI1S10, autobuild/archive/TSI1/steps/TSI1-contract.md section F): staff see
// every automation and its versions, write a version of their own, put an earlier one back, and
// switch to the version of the code for everybody, one automation or one tenant. The six reads need
// `automations.read` (`../automations/read.ts`), the three writes `automations.manage`
// (`../automations/store.ts`). Each write is one transaction with its event and its
// `platform.staff_audit` row, so a refused one leaves neither; the row holds no content
// (`REDACTED_INPUT`), and it alone names the tenant of a switch.
import type { AutomationDef } from '@erp/automations';
import { authDb, type SqlRunner } from '@erp/db';
import { AUTOMATION_DEFINITIONS } from '@erp/server';
import {
  isKnown,
  readAll,
  readDifferences,
  readEvents,
  readHead,
  readOne,
  readTenantSwitches,
  readVersions,
  switchOf,
} from '../automations/read.ts';
import {
  AutomationRefusal,
  putBackByStaff,
  switchByStaff,
  writeByStaff,
} from '../automations/store.ts';
import { impl } from './base.ts';
import { cleanReason } from './overrides.ts';
import { decodeCursor, encodeCursor, listCursor } from './rollouts.ts';

type Raise = Record<string, (options?: { data?: unknown }) => Error>;
type Issue = { path: string; code: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** What the database takes as a key. */
const KEY = /^(?=.{1,60}$)[a-z]+([.][a-z_]+)+$/;
/** The page size of `versions` and `events` when none is given. */
const DEFAULT_LIMIT = 50;
const REASON_MIN = 3;
const REASON_MAX = 500;
/** The largest `int` of the database. */
const MOST = 2 ** 31 - 1;

let given: readonly AutomationDef[] | null = null;
/** Test seam: the automations of "this build"; null restores the product's. */
export function setAutomationDefinitionsForTests(defs: readonly AutomationDef[] | null): void {
  given = defs;
}
const definitions = (): readonly AutomationDef[] => given ?? AUTOMATION_DEFINITIONS;
const definitionOf = (key: string) => definitions().find((def) => def.key === key);

const refuse = (errors: unknown, issues: Issue[]): void => {
  if (issues.length > 0) throw (errors as Raise).VALIDATION?.({ data: { issues } }) as Error;
};
const notFound = (errors: unknown): Error => (errors as Raise).NOT_FOUND?.() as Error;
/** The answer of a read, or `NOT_FOUND`. */
function there<T>(errors: unknown, answer: T | null): T {
  if (answer === null) throw notFound(errors);
  return answer;
}
/** A malformed key is refused before anything is looked up; one nobody has is `NOT_FOUND`. */
const keyIssues = (key: string | undefined): Issue[] =>
  key === undefined || KEY.test(key) ? [] : [{ path: 'key', code: 'invalid_key' }];

/** Runs a write in one transaction and turns its refusal into an error of the contract. */
async function written<T>(errors: unknown, run: (tx: SqlRunner) => Promise<T>): Promise<T> {
  try {
    return await authDb('admin').transaction(run);
  } catch (error) {
    if (!(error instanceof AutomationRefusal)) throw error;
    const { why } = error;
    if (why.code === 'not_found') throw notFound(errors);
    if (why.code === 'conflict') {
      throw (errors as Raise).CONFLICT?.({ data: { reason: why.reason } }) as Error;
    }
    refuse(
      errors,
      why.code === 'unknown_base'
        ? [{ path: 'basedOn', code: 'unknown_version' }]
        : // The place and the code, never the text.
          why.problems.map(({ part, code }) => ({
            path: part === '' ? 'content' : `content.${part}`,
            code,
          })),
    );
    throw error;
  }
}

/** The target of the audit row; key '' is about all automations. */
const targetOf = (key: string): string => (key === '' ? 'automations' : `automation:${key}`);

// ---- reads (`READ_ONLY_PROCEDURES`) ----

export const automationsList = impl.automations.list.handler(() => readAll(definitions()));

export const automationsTenantSwitches = impl.automations.tenantSwitches.handler(
  async ({ input, errors }) => {
    refuse(errors, UUID.test(input.tenantId) ? [] : [{ path: 'tenantId', code: 'invalid_id' }]);
    return there(errors, await readTenantSwitches(definitions(), input.tenantId));
  },
);

export const automationsGet = impl.automations.get.handler(async ({ input, errors }) => {
  refuse(errors, keyIssues(input.key));
  return there(errors, await readOne(definitions(), input.key, input.number));
});

/** The cursor of `versions` (`n` the last number), or null. */
function numberCursor(text: string): number | null {
  const n = decodeCursor(text)?.n;
  return Number.isSafeInteger(n) && (n as number) >= 1 && (n as number) <= MOST
    ? (n as number)
    : null;
}

export const automationsVersions = impl.automations.versions.handler(async ({ input, errors }) => {
  const below = input.cursor === undefined ? null : numberCursor(input.cursor);
  refuse(errors, [
    ...keyIssues(input.key),
    ...(input.cursor !== undefined && below === null
      ? [{ path: 'cursor', code: 'invalid_cursor' }]
      : []),
  ]);
  if (!(await isKnown(definitions(), input.key))) throw notFound(errors);
  const { items, more } = await readVersions(input.key, {
    below,
    limit: input.limit ?? DEFAULT_LIMIT,
  });
  return { items, nextCursor: more ? encodeCursor({ n: items.at(-1)?.number }) : null };
});

export const automationsDifferences = impl.automations.differences.handler(
  async ({ input, errors }) => {
    refuse(errors, keyIssues(input.key));
    return there(
      errors,
      await readDifferences(definitions(), input.key, input.number, input.against),
    );
  },
);

export const automationsEvents = impl.automations.events.handler(async ({ input, errors }) => {
  const after = input.cursor === undefined ? null : listCursor(input.cursor);
  refuse(errors, [
    ...keyIssues(input.key),
    ...(input.number !== undefined && input.key === undefined
      ? [{ path: 'number', code: 'needs_key' }]
      : []),
    ...(input.cursor !== undefined && after === null
      ? [{ path: 'cursor', code: 'invalid_cursor' }]
      : []),
  ]);
  if (input.key !== undefined && !(await isKnown(definitions(), input.key))) {
    throw notFound(errors);
  }
  const { items, next } = await readEvents({
    key: input.key ?? null,
    number: input.number ?? null,
    after,
    limit: input.limit ?? DEFAULT_LIMIT,
  });
  return { items, nextCursor: next && encodeCursor(next) };
});

// ---- writes ----

export const automationsWrite = impl.automations.write.handler(
  async ({ input, context, errors }) => {
    const { key, basedOn, content } = input;
    refuse(errors, keyIssues(key));
    return written(errors, async (tx) => {
      const { number, existed } = await writeByStaff(tx, definitionOf(key), {
        key,
        basedOn,
        content,
        staffId: context.staff.staffId,
      });
      await context.audit.record(tx, { target: targetOf(key), detail: { number, existed } });
      const head = await readHead(tx, key, number);
      if (head === null) throw new Error('automations: the version just written is not there');
      return { ...head, existed };
    });
  },
);

export const automationsPutBack = impl.automations.putBack.handler(
  async ({ input, context, errors }) => {
    const { key, number, rev } = input;
    const reason = cleanReason(input.reason);
    refuse(errors, [
      ...keyIssues(key),
      ...(reason === '' ? [{ path: 'reason', code: 'required' }] : []),
      ...(reason !== '' && reason.length < REASON_MIN
        ? [{ path: 'reason', code: 'too_short' }]
        : []),
      ...(reason.length > REASON_MAX ? [{ path: 'reason', code: 'too_long' }] : []),
    ]);
    return written(errors, async (tx) => {
      const moved = await putBackByStaff(tx, definitionOf(key), {
        key,
        number,
        rev,
        reason,
        confirm: input.confirm === true,
        staffId: context.staff.staffId,
      });
      await context.audit.record(tx, {
        target: targetOf(key),
        detail: { from: moved.from, to: moved.to, reason },
      });
      return { key, inUse: moved.to, previous: moved.from, rev: moved.rev };
    });
  },
);

/** The fields that belong to each scope of `switch`: `must` be there, or `may`. */
const SCOPES = {
  all: { key: 'no', tenantId: 'no' },
  automation: { key: 'must', tenantId: 'no' },
  tenant: { key: 'may', tenantId: 'must' },
} as const;

export const automationsSwitch = impl.automations.switch.handler(
  async ({ input, context, errors }) => {
    const { scope, tenantId, freeze, base, rev } = input;
    // `tenantSwitches` names the switch for every automation of a tenant with key ''.
    const key = scope === 'tenant' && input.key === '' ? undefined : input.key;
    const issues: Issue[] = scope === 'all' ? [] : keyIssues(key);
    for (const path of ['key', 'tenantId'] as const) {
      const rule = SCOPES[scope][path];
      const has = input[path] !== undefined;
      if (has && rule === 'no') issues.push({ path, code: 'not_allowed' });
      if (!has && rule === 'must') issues.push({ path, code: 'required' });
    }
    if (tenantId !== undefined && scope === 'tenant' && !UUID.test(tenantId)) {
      issues.push({ path: 'tenantId', code: 'invalid_id' });
    }
    if (freeze === undefined && base === undefined) {
      issues.push({ path: 'freeze', code: 'required' });
    }
    refuse(errors, issues);
    return written(errors, async (tx) => {
      const changed = await switchByStaff(tx, {
        key: key ?? '',
        tenantId: tenantId ?? null,
        inCode: key !== undefined && definitionOf(key) !== undefined,
        freeze,
        base,
        rev,
        staffId: context.staff.staffId,
      });
      await context.audit.record(tx, {
        target: targetOf(key ?? ''),
        detail: {
          scope,
          ...(tenantId === undefined ? {} : { tenantId }),
          freeze: changed.freeze,
          base: changed.base,
        },
      });
      return switchOf(changed);
    });
  },
);
