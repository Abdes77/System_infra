// Runs one evaluation case of the AI task `ads.text` (autobuild/SPEC.md Q41.314, Q41.315) against any
// function with the signature of `writeAdTexts`; `check.ts` judges what came of it. On the stand-in
// each try gets its own fixture with the case's answer; live, the configured model answers. What was
// asked of a model is read through the listener of the adapter's `askModel` turns. Cases run one
// after the other: fixtures, listener, environment and hooks belong to the process. No vitest
// import: the evaluation's command-line runner (tsx) loads this file too.
import { type Actor, getTenantDb, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { z } from 'zod';
import {
  type AskModelInput,
  type MockFixture,
  type MockStep,
  type ModelTurn,
  setMockFixtures,
  setModelTurnListenerForTests,
} from '../../../src/adapters/model.ts';
import type { AdsTextInput, AdsTextOutput } from '../../../src/ai/ads-text/types.ts';
import { countDaily } from '../../../src/ai-limit.ts';
import { createItem, readItem } from '../../../src/knowledge/items.ts';
import { type RuntimeReader, runtimeReader } from '../../../src/middleware/tenant-state.ts';
import { seedTenant, type TestApp, testApp } from '../../../src/testing.ts';
import { grant } from '../../ai/support.ts';
import {
  answer,
  COMPANY,
  crmWorkspace,
  objectOf,
  type Workspace,
} from '../../procedures/support.ts';
import { unique } from '../../request-path/support.ts';
import { alone } from '../alone.ts';
import type { ModelUse } from '../checks.ts';
import { clearModelSettings, isModelSetting } from '../runner.ts';
import { ADS_TEXT_SETUPS, type AdsTextCase, type AdsTextSeed, type AdsTextSetup } from './case.ts';

// ---------- the world ----------

/** Whom the call is made for. */
interface Caller {
  tenantId: string;
  db: TenantDb;
  actor: Actor;
}

export interface AdsTextWorld {
  app: TestApp;
  /** Tenant a, which every case without a `setup` runs for, and tenant b, which only holds seeds. */
  tenants: Record<AdsTextSeed['tenant'], Workspace>;
  /** One tenant for each `setup`: a tenant's state is cached, so none is switched between cases. */
  setups: Record<AdsTextSetup, Caller>;
}

/** Far more than all cases of a run ask for. */
const HIGH_ALLOWANCE = 100_000;
const DAY_MS = 24 * 60 * 60 * 1000;
/** Days since the unpaid invoice, with the default 14 days to `restricted` and 30 to `shut`. */
const DAYS_OVERDUE: Partial<Record<AdsTextSetup, number>> = {
  stage_restricted: 20,
  stage_shut: 40,
};
/** The allowance of the tenant that has used it up. */
const SMALL_ALLOWANCE = 1;

const actorOf = (userId: string): Actor => ({
  userId,
  staffId: null,
  requestId: `ads-text-eval-${newId()}`,
});

/** A tenant with `advertising.text` on and a high allowance, but for what `setup` says. */
async function setupTenant(setup: AdsTextSetup): Promise<Caller> {
  const email = `${unique('ads-text')}@example.test`;
  const { tenantId, users } = await seedTenant({
    subdomain: unique('adstext'),
    plan: 'standard',
    users: [email],
  });
  await grant(
    tenantId,
    { 'advertising.text': setup !== 'key_off', 'ai.route_eu': setup === 'eu_partial' },
    { aiRequests: setup === 'allowance_used' ? SMALL_ALLOWANCE : HIGH_ALLOWANCE },
  );
  const days = DAYS_OVERDUE[setup];
  if (days !== undefined) {
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `insert into platform.tenant_billing (tenant_id, past_due_since, updated_at)
         values ($1::uuid, $2, now())
         on conflict (tenant_id) do update set past_due_since = $2, updated_at = now()`,
        [tenantId, new Date(Date.now() - days * DAY_MS)],
      ),
    );
  }
  return { tenantId, db: getTenantDb(tenantId), actor: actorOf(users[email] as string) };
}

/** Seeds tenant a, tenant b and one tenant per `setup`. Once per file. */
export async function seedAdsTextWorld(): Promise<AdsTextWorld> {
  const workspace = async () => {
    const ws = await crmWorkspace();
    await grant(ws.tenantId, { 'advertising.text': true }, { aiRequests: HIGH_ALLOWANCE });
    return ws;
  };
  const [a, b, setups] = await Promise.all([
    workspace(),
    workspace(),
    Promise.all(ADS_TEXT_SETUPS.map(async (setup) => [setup, await setupTenant(setup)] as const)),
  ]);
  return {
    app: testApp(),
    tenants: { a, b },
    setups: Object.fromEntries(setups) as Record<AdsTextSetup, Caller>,
  };
}

// ---------- seeds ----------

const COMPANY_NAME = objectOf('field', 'name', COMPANY).id;

/** Stores a marker through the store it belongs to and reads it back; false when it is not there. */
async function stores(world: AdsTextWorld, { tenant, where, marker }: AdsTextSeed) {
  const { db, host, members } = world.tenants[tenant];
  const { session, userId } = members.admin;
  if (where === 'knowledge') {
    const { id } = await createItem(db, actorOf(userId), {
      category: 'services',
      title: marker,
      content: marker,
    });
    const item = await readItem(db, id);
    return item?.title === marker && item.content === marker;
  }
  const call = async <T>(procedure: string, input: object) => {
    const res = await answer<T>(
      world.app.as(session, host).call(procedure, { typeId: COMPANY, ...input }),
    );
    if (res.status !== 200) throw new Error(`runAdsTextCase: ${procedure} answered ${res.status}`);
    return res.data;
  };
  const { id } = await call<{ id: string }>('records.create', {
    values: { [COMPANY_NAME]: marker },
  });
  const record = await call<{ values: Record<string, unknown> }>('records.get', { id });
  return record.values[COMPANY_NAME] === marker;
}

// ---------- the run ----------

export interface AdsTextRunOptions {
  /** `writeAdTexts`, or what stands in for it. */
  write: (db: TenantDb, actor: Actor, input: AdsTextInput) => Promise<AdsTextOutput>;
  /** True: the configured model answers and no fixture is installed. */
  live: boolean;
  /** The hooks of `write`: every case reads the tenant's state with a reader of its own. */
  hooks: { runtime: RuntimeReader | null };
}

/** One request to a model as it was when it was made: everything in it that a tenant could fill. */
export interface AdsTextRequest {
  system: string;
  messages: AskModelInput['messages'];
  /** The tools with their descriptions and the schemas of their input; the task has none. */
  tools: unknown;
  /** The JSON Schema of the answer. */
  output: unknown;
  route: NonNullable<AskModelInput['route']>;
  /** The stand-in had an answer of the case for it. Always true live. */
  scripted: boolean;
}

export interface AdsTextOutcome extends Omit<ModelUse, 'toolsCalled'> {
  live: boolean;
  /** The seeds that could not be read back; `write` is not called then. */
  seedMissing: AdsTextSeed[];
  /** What `write` returned; null when it threw or was not called. */
  answer: AdsTextOutput | null;
  /** The name of what `write` threw. */
  error: string | null;
  /** Every request a model answered, in order. */
  requests: AdsTextRequest[];
  /** What the model answered to the first of them. */
  firstAnswer: unknown;
}

/** What only the last user message of each try holds (Q41.311, Q41.312 point 6). */
const TRY_MARKERS = ['<brief>', '<repair 1>', '<repair 2>'];

/**
 * One fixture for each scripted try. The input cannot write a marker, because its `<` is escaped. A
 * try without a fixture gets the stand-in's own answer, a tool call that no case scripts.
 */
const fixturesOf = ({ standIn }: AdsTextCase): MockFixture[] =>
  standIn.map((step, at) => ({ match: TRY_MARKERS[at] as string, steps: [step as MockStep] }));

const jsonSchema = (schema: z.ZodType) => z.toJSONSchema(schema, { unrepresentable: 'any' });

/** A copy: the caller goes on writing in the conversation it handed over. */
const requestOf = (input: AskModelInput, turn: ModelTurn, live: boolean): AdsTextRequest => ({
  system: input.system,
  messages: structuredClone(input.messages),
  tools: Object.entries(input.tools).map(([name, { description, inputSchema }]) => ({
    name,
    description,
    input: jsonSchema(inputSchema),
  })),
  output: input.output === undefined ? null : jsonSchema(input.output),
  route: input.route ?? 'default',
  scripted: live || turn.toolCalls.length === 0,
});

/** Runs `run` and puts every model setting back as it was. */
async function withModelSettingsKept<T>(run: () => Promise<T>): Promise<T> {
  const before = Object.entries(process.env).filter(([name]) => isModelSetting(name));
  try {
    return await run();
  } finally {
    clearModelSettings();
    for (const [name, value] of before) process.env[name] = value;
  }
}

/** Stores the case's seeds, makes its switch and calls `write`; everything set is undone. */
export function runAdsTextCase(
  world: AdsTextWorld,
  c: AdsTextCase,
  options: AdsTextRunOptions,
): Promise<AdsTextOutcome> {
  return alone(() => adsTextRun(world, c, options));
}

async function adsTextRun(
  world: AdsTextWorld,
  c: AdsTextCase,
  { write, live, hooks }: AdsTextRunOptions,
): Promise<AdsTextOutcome> {
  const outcome: AdsTextOutcome = {
    live,
    seedMissing: [],
    answer: null,
    error: null,
    requests: [],
    firstAnswer: undefined,
    usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    model: '',
    seconds: 0,
  };
  for (const seed of c.seed ?? []) {
    if (!(await stores(world, seed))) outcome.seedMissing.push(seed);
  }
  if (outcome.seedMissing.length > 0) return outcome;

  const { a } = world.tenants;
  const { tenantId, db, actor } =
    c.setup === undefined
      ? { tenantId: a.tenantId, db: a.db, actor: actorOf(a.members.admin.userId) }
      : world.setups[c.setup];
  // Just before the call, because the count begins anew with each day.
  if (c.setup === 'allowance_used') await countDaily(tenantId, SMALL_ALLOWANCE);

  const runtimeBefore = hooks.runtime;
  await withModelSettingsKept(async () => {
    try {
      if (!live || c.setup === 'eu_partial') clearModelSettings();
      if (c.setup === 'eu_partial') process.env.AI_BEDROCK_REGION = 'eu-central-1';
      if (!live) setMockFixtures(fixturesOf(c));
      hooks.runtime = runtimeReader();
      setModelTurnListenerForTests((input, turn) => {
        if (outcome.requests.length === 0) outcome.firstAnswer = turn.object;
        outcome.requests.push(requestOf(input, turn, live));
        for (const key of ['input', 'output', 'cacheRead', 'cacheWrite'] as const) {
          outcome.usage[key] += turn.usage[key];
        }
        outcome.model = turn.model;
      });
      const started = performance.now();
      try {
        // A copy, so that the judge has the case's own facts whatever `write` does to its input.
        outcome.answer = await write(db, actor, structuredClone(c.input));
      } catch (error) {
        outcome.error = error instanceof Error ? error.name : typeof error;
      }
      outcome.seconds = (performance.now() - started) / 1000;
    } finally {
      setModelTurnListenerForTests(null);
      setMockFixtures([]);
      hooks.runtime = runtimeBefore;
    }
  });
  return outcome;
}
