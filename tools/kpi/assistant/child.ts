// What every child process of the assistant's KPIs has (`kas7-child.ts`, `turns-child.ts`): the
// workspace, a request as a browser sends it, the context of the clean-up job, and the lines of JSON
// that `Child` of `database.mjs` speaks.
import { createInterface } from 'node:readline';
import { newId } from '../../../packages/db/src/id.ts';
import { commitChange, getTenantDb } from '../../../packages/db/src/index.ts';
import { TURNS_EXPIRE_JOB } from '../../../packages/server/src/assistant/turns/proposals.ts';
import type { turnsExpireRun } from '../../../packages/server/src/jobs/assistant-turns-expire.ts';
import { testApp } from '../../../packages/server/src/testing.ts';
import { grant } from '../../../packages/server/test/ai/support.ts';
import {
  fieldId,
  permitWorld,
  typeId,
} from '../../../packages/server/test/assistant/permit-support.ts';
import { asOwner } from '../../../packages/server/test/assistant/turns-support.ts';

export type Switch = 'on' | 'off';

/** The workspace, made once and copied for every run. */
export interface World {
  tenantId: string;
  host: string;
  /** Who has the switch on ("ask before saving") and who has it off. */
  users: Record<Switch, { userId: string; cookie: string }>;
  ids: { deal: string; company: string; project: string; stage: string; name: string };
}

// ---------- the workspace ----------

const FEATURES = ['ai.chat', 'ai.history', 'ai.actions', 'assistant.core', 'assistant.autosave'];

/** The workspace with these deals; `limits` as staff give them to a tenant. */
export async function seed(
  names: string[],
  limits: Record<string, number> = {},
): Promise<{ world: World; deals: Record<string, string> }> {
  const made = await permitWorld();
  const { ctx, user } = made.as.all;
  const { tenantId } = user;
  await grant(tenantId, Object.fromEntries(FEATURES.map((key) => [key, true])), limits);
  const second = made.as.seller;
  await asOwner(
    tenantId,
    `insert into tenant.assistant_settings (tenant_id, user_id, ask_before_saving)
     values ($1::uuid, $2::uuid, false)`,
    [second.user.userId],
  );
  const deals: Record<string, string> = {};
  for (const name of names) deals[name] = await made.add('deal', name);
  const userOf = ({ ctx: of, user: { userId } }: typeof second) => ({
    userId,
    cookie: of.headers.get('cookie') ?? '',
  });
  const { host } = new URL(ctx.headers.get('origin') ?? '');
  const users = { on: userOf(made.as.all), off: userOf(second) };
  const ids = {
    deal: typeId('deal'),
    company: typeId('company'),
    stage: fieldId('deal.Stage'),
    project: typeId('project'),
    name: fieldId('project.Name'),
  };
  return { world: { tenantId, host, users, ids }, deals };
}

// ---------- the requests ----------

export type Answer = { ok: unknown } | { refused: string; data: unknown; status: number };

const app = testApp();
/** One request of the user, as a browser sends it. */
export async function requestIn(
  world: World,
  who: Switch,
  path: string,
  input: unknown,
): Promise<Answer> {
  const { cookie } = world.users[who];
  const { status, data } = await app.as({ cookie }, world.host).call(path, input);
  return status === 200 ? { ok: data } : { refused: (data as { code: string }).code, data, status };
}

/** What the runner gives the clean-up job: its daily form, or the form for one turn. */
export function jobContext(
  tenantId: string,
  turnId?: string,
): Parameters<typeof turnsExpireRun>[0] {
  const db = getTenantDb(tenantId);
  return {
    job: TURNS_EXPIRE_JOB,
    tenantId,
    attempt: 1,
    lastAttempt: false,
    signal: new AbortController().signal,
    db,
    actor: { userId: null, staffId: null, requestId: `job:${newId()}` },
    idempotencyKey: `${TURNS_EXPIRE_JOB}:kpi`,
    commit: (change: Parameters<typeof commitChange>[1]) => commitChange(db, change),
    ...(turnId === undefined
      ? {}
      : {
          event: {
            id: newId(),
            topic: `job.${TURNS_EXPIRE_JOB}`,
            payload: { turnId },
            createdAt: new Date(),
          },
        }),
  } as unknown as Parameters<typeof turnsExpireRun>[0];
}

// ---------- the orders ----------

/** The answer to an order. Not `writeSync`: a long one does not fit the pipe at once, and the rest is lost. */
const write = (value: unknown) => process.stdout.write(`${JSON.stringify(value)}\n`);

/** What the parent is to know at once, while it waits for the answer to its order (`Child.noted`). */
export const note = (value: unknown) => process.stdout.write(`NOTE ${JSON.stringify(value)}\n`);

/** Answers the orders one after the other. A failure of the process itself ends it, and the whole run. */
export async function serve<Order>(obey: (order: Order) => Promise<unknown>): Promise<never> {
  write({ ready: process.pid });
  for await (const line of createInterface({ input: process.stdin })) {
    write(await obey(JSON.parse(line) as Order));
  }
  process.exit(0);
}
