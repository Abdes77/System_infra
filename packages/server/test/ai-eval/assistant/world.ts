// The world the assistant's cases run in (TAS1S12b): that of `seedEvalWorld` with what
// `ASSISTANT_FACTS` and `ASSISTANT_RECORDS` ask for, added without changing a present fact. No vitest
// import: the command-line runner (tsx) loads this file too.
import { getTenantDb, type TenantDb } from '@erp/db';
import { withConn } from '@erp/db/testing';
import { clearPeopleCache } from '../../../src/notifications/people.ts';
import { testApp } from '../../../src/testing.ts';
import { grant } from '../../ai/support.ts';
import { answer, objectOf } from '../../procedures/support.ts';
import { ASSISTANT_FACTS, ASSISTANT_RECORDS, type AssistantFact } from '../assistant-case.ts';
import type { EvalRole } from '../case.ts';
import { type EvalMember, type EvalWorld, seedEvalWorld } from '../world.ts';

type Values = Record<string, unknown>;

export interface AssistantWorld {
  base: EvalWorld;
  tenantId: string;
  db: TenantDb;
  members: Record<EvalRole, EvalMember>;
  /** Every deal and company there is, not only those with a fact: the type and the name. */
  named: readonly (readonly [typeId: string, name: string])[];
  /** A copy of `value` with every `{{name}}` filled in, `{{new.<n>}}` left; an unknown name throws. */
  fill<T>(value: T): T;
  /** Calls a procedure as this member; anything but 200 throws. */
  call<T>(as: EvalRole, path: string, input: unknown): Promise<T>;
  /** The member's switch "ask before saving" and language; written only when they change. */
  setUp(as: EvalRole, ask: boolean, language: string): Promise<void>;
}

/** One statement as the table owner with the tenant set (`$1` its id): what no role may read. */
export async function asTableOwner<R>(
  tenantId: string,
  sql: string,
  params: unknown[] = [],
): Promise<R[]> {
  return withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    try {
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
      const rows = await c.query(sql, [tenantId, ...params]);
      await c.query('commit');
      return rows as R[];
    } catch (error) {
      await c.query('rollback');
      throw error;
    }
  });
}

const DAY_MS = 86_400_000;
/** The day of a fact; the members have no time zone of their own, so theirs is UTC. */
function dayOf({ from, days }: Extract<AssistantFact, { kind: 'day' }>, now: Date): string {
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const toMonday = (8 - now.getUTCDay()) % 7 || 7;
  const start = from === 'today' ? today : today + toMonday * DAY_MS;
  return new Date(start + days * DAY_MS).toISOString().slice(0, 10);
}

/** Seeds the world. `now` is the runner's clock: the days of the cases are counted from it. */
export async function seedAssistantWorld(now = new Date()): Promise<AssistantWorld> {
  const base = await seedEvalWorld();
  const { tenantId, members } = base;
  const app = testApp();
  const db = getTenantDb(tenantId);
  await grant(
    tenantId,
    Object.fromEntries(
      [
        'assistant.core',
        'assistant.autosave',
        'records.comments',
        'records.csv',
        'notifications.inbox',
      ].map((key) => [key, true]),
    ),
    { 'assistant.user_day': 100_000, 'assistant.tenant_day': 100_000 },
  );

  const facts: Record<string, string> = {};
  const fill = <T>(value: T): T => {
    const known = JSON.stringify(value).replace(/\{\{([^{}]+)\}\}/g, (whole, name: string) => {
      const fact = facts[name];
      return fact === undefined ? whole : JSON.stringify(fact).slice(1, -1);
    });
    // `{{new.1}}` is the runner's to fill: hidden from the base world, which knows no such name.
    const kept = known.replace(/\{\{(new\.\d+)\}\}/g, '<<$1>>');
    const filled = JSON.stringify(base.fill(JSON.parse(kept)));
    return JSON.parse(filled.replace(/<<(new\.\d+)>>/g, '{{$1}}')) as T;
  };
  const call = async <T>(as: EvalRole, path: string, input: unknown): Promise<T> => {
    const { session, host } = members[as];
    const { status, data } = await answer<T>(app.as(session, host).call(path, input));
    if (status !== 200) throw new Error(`${path} answered ${status}: ${JSON.stringify(data)}`);
    return data;
  };
  const list = (typeId: string) =>
    call<{ rows: { id: string; ownerId: string | null; values: Values }[] }>(
      'owner',
      'records.list',
      { typeId, limit: 200 },
    ).then(({ rows }) => rows);

  const deals = await list(base.fill('{{type.deal}}'));
  const companies = await list(base.fill('{{type.company}}'));
  const labelled = (rows: typeof deals, field: string, label: string) => {
    const found = rows.filter(({ values }) => values[field] === label);
    if (found.length !== 1) throw new Error(`${found.length} records are called "${label}"`);
    return found[0] as (typeof deals)[number];
  };
  const nameOfDeal = base.fill('{{field.deal.name}}');
  const nameOfCompany = base.fill('{{field.company.name}}');
  const named = [
    ...deals.map(({ values }) => [base.fill('{{type.deal}}'), String(values[nameOfDeal])] as const),
    ...companies.map(
      ({ values }) => [base.fill('{{type.company}}'), String(values[nameOfCompany])] as const,
    ),
  ];
  const userIds = {
    owner: members.owner.userId,
    manager: members.manager.userId,
    sales: members.sales.userId,
    editor: members.editor.userId,
    // The template's fourth member made the deals called "… upgrade".
    limited: labelled(deals, nameOfDeal, 'Fjord 1 upgrade').ownerId as string,
  };
  for (const [name, fact] of Object.entries(ASSISTANT_FACTS)) {
    if (fact.kind === 'object') {
      const typeId = fact.type ? objectOf('record_type', fact.type).id : undefined;
      facts[name] = objectOf(fact.object, fact.key, typeId).id;
    } else if (fact.kind === 'member') facts[name] = userIds[fact.member];
    else if (fact.kind === 'name' || fact.kind === 'read') facts[name] = fact.text;
    else if (fact.kind === 'day') facts[name] = dayOf(fact, now);
    else if (fact.type === 'deal') facts[name] = labelled(deals, nameOfDeal, fact.label).id;
    else if (fact.type === 'company')
      facts[name] = labelled(companies, nameOfCompany, fact.label).id;
  }
  await withConn('migrator', 'platform', async (c) => {
    for (const fact of Object.values(ASSISTANT_FACTS)) {
      if (fact.kind !== 'name') continue;
      const rows = await c.query(
        'update auth."user" set name = $2 where id = $1::uuid returning id',
        [userIds[fact.member], fact.text],
      );
      if (rows.length !== 1) throw new Error(`the member "${fact.member}" is not there`);
    }
  });
  clearPeopleCache();
  // One after the other: a task names a deal, an interaction a contact of the lines before.
  for (const { fact, typeId, values } of ASSISTANT_RECORDS) {
    const made = await call<{ id: string }>('owner', 'records.create', fill({ typeId, values }));
    facts[fact] = made.id;
  }
  for (const name of Object.keys(ASSISTANT_FACTS)) {
    if (facts[name] === undefined) throw new Error(`the fact "${name}" was not made`);
    if (name in base.facts) throw new Error(`the fact "${name}" is there already`);
  }

  const asks = new Map<EvalRole, boolean>();
  const languages = new Map<EvalRole, string>();
  return {
    base,
    tenantId,
    db,
    members,
    named,
    fill,
    call,
    async setUp(as, ask, language) {
      if ((asks.get(as) ?? true) !== ask) {
        const set = await call<{ askBeforeSaving: boolean }>(as, 'assistant.settingsSet', {
          askBeforeSaving: ask,
        });
        if (set.askBeforeSaving !== ask) throw new Error('the switch did not move');
        asks.set(as, ask);
      }
      if ((languages.get(as) ?? 'en') !== language) {
        await call(as, 'notifications.prefsSet', { locale: language });
        languages.set(as, language);
      }
    },
  };
}
