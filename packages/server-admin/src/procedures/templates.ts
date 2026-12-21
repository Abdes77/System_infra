// `templates.*` (docs/contracts/configuration.md §9, docs/ARCHITECTURE.md section 13): the template
// library for staff. The handlers run the template store of `../config` on the admin role's
// platform connection and map what it refuses to the contract's error codes. Reads need
// `templates.read`, writes `templates.write`; publishing a version changes no tenant (§9.2).
import { ConfigConflictError, ConfigFormatError, type DraftOp } from '@erp/config';
import { getPublished } from '@erp/config/server';
import { type Actor, authDb, getTenantDb, type SqlRunner, ValidationError } from '@erp/db';
import { staffNames } from '../auth/names.ts';
import {
  createTemplate,
  getTemplateDraft,
  listTemplateVersions,
  publishTemplateVersion,
  saveTemplateDraft,
} from '../config/index.ts';
import { type AdminContext, impl } from './base.ts';

const actorOf = (context: AdminContext): Actor => ({
  userId: null,
  staffId: context.staff.staffId,
  requestId: context.requestId,
});

type Raise = Record<string, (options?: { data?: unknown }) => Error>;
type Summary = {
  id: string;
  key: string;
  name: string;
  latestVersion: number | null;
  draftOpen: boolean;
};

/**
 * One connection for the store: the statements of an open transaction of `authDb`. The store's
 * own `begin`, `commit` and `rollback` are left to that transaction (a throw rolls it back), so
 * the audit row of the request can be written in it too. The store sends JSON as text for
 * `$n::jsonb`; the shared pool would encode a text again, so the cast goes through `text`.
 */
const storeConn = (tx: SqlRunner): SqlRunner => ({
  async query(text, params) {
    if (/^\s*(begin|commit|rollback)\s*$/i.test(text)) return [];
    return tx.query(text.replace(/(\$\d+)::jsonb/g, '$1::text::jsonb'), params);
  },
});

/** Runs `run` in one transaction on the admin role's platform connection. */
export const inStore = <T>(run: (conn: SqlRunner, tx: SqlRunner) => Promise<T>): Promise<T> =>
  authDb('admin').transaction((tx) => run(storeConn(tx), tx));

/** Runs a store call and raises the contract error for what the store refused. */
export async function mapped<T>(errors: unknown, run: () => Promise<T>): Promise<T> {
  const raise = errors as Raise;
  try {
    return await run();
  } catch (error) {
    if (error instanceof ConfigConflictError) {
      throw raise.CONFLICT?.({ data: { reason: error.reason } });
    }
    if (error instanceof ValidationError || error instanceof ConfigFormatError) {
      const only = error.issues.length === 1 ? error.issues[0] : undefined;
      if (only?.path === 'templateId' && only.code === 'not_found') throw raise.NOT_FOUND?.();
      throw raise.VALIDATION?.({ data: { issues: error.issues } });
    }
    throw error;
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** An id that is none is refused as `VALIDATION`; only a well-formed id can be `NOT_FOUND`. */
export function checkId(errors: unknown, templateId: string): void {
  if (UUID.test(templateId)) return;
  throw (errors as Raise).VALIDATION?.({
    data: { issues: [{ path: 'templateId', code: 'invalid_id' }] },
  });
}

const SUMMARY = `select t.id::text as id, t.key, t.name,
  (select max(v.version) from platform.template_versions v
    where v.template_id = t.id and v.status = 'published')::int as latest_version,
  exists (select 1 from platform.template_versions v
    where v.template_id = t.id and v.status = 'draft') as draft_open
  from platform.templates t`;

type SummaryRow = {
  id: string;
  key: string;
  name: string;
  latest_version: number | null;
  draft_open: boolean;
};
const summaryOf = (r: SummaryRow): Summary => ({
  id: r.id,
  key: r.key,
  name: r.name,
  latestVersion: r.latest_version,
  draftOpen: r.draft_open,
});

export const templatesList = impl.templates.list.handler(async () => {
  const rows = await authDb('admin').query<SummaryRow>(`${SUMMARY} order by t.key`);
  return { templates: rows.map(summaryOf) };
});

export const templatesGet = impl.templates.get.handler(async ({ input, errors }) => {
  checkId(errors, input.templateId);
  const [row] = await authDb('admin').query<SummaryRow>(`${SUMMARY} where t.id::text = $1`, [
    input.templateId,
  ]);
  if (!row) throw errors.NOT_FOUND();
  return summaryOf(row);
});

export const templatesCreate = impl.templates.create.handler(async ({ input, context, errors }) =>
  mapped(errors, () =>
    inStore(async (conn, tx) => {
      const made = await createTemplate(conn, actorOf(context), {
        key: input.key.trim(),
        name: input.name.trim(),
      });
      await context.audit.record(tx, { target: `template:${made.id}` });
      return made;
    }),
  ),
);

export const templatesDraftGet = impl.templates.draftGet.handler(async ({ input, errors }) => {
  checkId(errors, input.templateId);
  return mapped(errors, async () => {
    const draft = await inStore((conn) => getTemplateDraft(conn, input.templateId));
    return { ...draft, doc: draft.doc as unknown as Record<string, unknown> };
  });
});

export const templatesDraftApply = impl.templates.draftApply.handler(
  async ({ input, context, errors }) => {
    checkId(errors, input.templateId);
    return mapped(errors, () =>
      inStore(async (conn, tx) => {
        const draft = await saveTemplateDraft(
          conn,
          actorOf(context),
          input.templateId,
          input.ops as unknown as DraftOp[],
        );
        await context.audit.record(tx);
        return { ...draft, doc: draft.doc as unknown as Record<string, unknown> };
      }),
    );
  },
);

export const templatesPublish = impl.templates.publish.handler(
  async ({ input, context, errors }) => {
    checkId(errors, input.templateId);
    return mapped(errors, () =>
      inStore(async (conn, tx) => {
        const version = await publishTemplateVersion(conn, actorOf(context), input.templateId);
        await context.audit.record(tx);
        return { templateId: version.templateId, version: version.version };
      }),
    );
  },
);

/**
 * How many tenants have each template version pinned in their published configuration. A closed
 * tenant is not counted: it is never upgraded, and a library that scanned every tenant ever made
 * would slow down with each one.
 */
async function pinCounts(templateId: string): Promise<Map<number, number>> {
  const tenants = await authDb('admin').query<{ id: string }>(
    "select id::text as id from platform.tenants where status = 'active'",
  );
  const counts = new Map<number, number>();
  const BATCH = 8;
  for (let i = 0; i < tenants.length; i += BATCH) {
    const published = await Promise.all(
      tenants.slice(i, i + BATCH).map((t) =>
        // A tenant without a configuration (not provisioned) pins nothing.
        getPublished(getTenantDb(t.id, 'admin')).catch(() => null),
      ),
    );
    for (const config of published) {
      for (const pin of config?.pins ?? []) {
        if (pin.templateId === templateId)
          counts.set(pin.version, (counts.get(pin.version) ?? 0) + 1);
      }
    }
  }
  return counts;
}

export const templatesVersions = impl.templates.versions.handler(async ({ input, errors }) => {
  checkId(errors, input.templateId);
  return mapped(errors, async () => {
    const listed = await inStore((conn) => listTemplateVersions(conn, input.templateId));
    const published = listed.filter((v) => v.status === 'published');
    const names = await staffNames(
      published.flatMap((v) => (v.publishedBy ? [v.publishedBy] : [])),
    );
    const pins = await pinCounts(input.templateId);
    return {
      versions: published.map((v) => ({
        version: v.version,
        publishedAt: v.publishedAt,
        publishedBy: v.publishedBy,
        author: v.publishedBy ? (names.get(v.publishedBy) ?? null) : null,
        pinnedBy: pins.get(v.version) ?? 0,
      })),
    };
  });
});
