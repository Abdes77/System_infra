// KAS15 (docs/design/part-46.md, step TAS5S09r): 200 shares with 500 addresses are mailed by real
// worker processes, the worker is killed with SIGKILL five times while it sends, and every address
// has exactly one mail. A slow test: collected only with `ERP_SLOW_TESTS=1` (vitest.config.ts),
// alone: `ERP_SLOW_TESTS=1 pnpm test packages/server/test/share/kill.slow.test.ts`.
//
// - The worker is `fixtures/share-worker.ts`: the real job, queue, message log and Resend driver.
//   This process is the provider: it keeps key and payload as Resend does, takes a mail 20 to
//   150 ms after the call came, and has it also when the caller died meanwhile.
// - A kill counts when a recipient the killed worker had claimed stood at `sending`.
// - After each kill every workspace gets one more deal, so a copy that is made again differs from
//   the one the dead worker sent: the key then holds another payload (409), as a real renderer's
//   PDF does at every attempt.
// - Counted from outside only: the mails at the provider, the message log and the recipients.
import { type ChildProcess, spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Json } from '@erp/db';
import { newId } from '@erp/db/id';
import { type ScratchQueue, scratchQueue } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { addOrganizationMember, findOrCreateUser } from '../../src/auth/index.ts';
import { createShare, type ShareRecipient, shareMailKey } from '../../src/share/store.ts';
import { inTenant, type PrintWorkspace } from '../print/support.ts';
import { DEAL, reportEnv } from '../reports/support.ts';
import type { ShareWorkerConfig } from './fixtures/share-worker.ts';
import {
  type Arrived,
  closeSend,
  deal,
  dropQueued,
  holdRoles,
  mailEnv,
  Provider,
  ROLES,
  sendWorkspace,
  versionOf,
} from './send-support.ts';
import { newCopy, newShare, personActor, screenBlock } from './support.ts';

const SHARES = 200;
const COPIES = 70;
const ADDRESSES = 500;
const TENANTS = 4;
const KILLS = 5;
/** Kills in all, those that hit no recipient included. */
const KILLS_MAX = 10;
const SEED = 20261224;

/** A job of a dead worker is taken again after this long (the product: 30 s). */
const EXPIRE_SECONDS = 10;
/** The first wait of a run that failed (the product: 60 s). */
const RETRY_SECONDS = 1;
/**
 * A lease (the product: 60 s). As there, longer than anything of a run whose job somebody else may
 * have taken: a run is cut off after 20 s (`RUN_LIMIT_MS`), its last call two seconds before.
 */
const LEASE_MS = 20_000;
/** The set-up, and from the first worker to the last mail: with both a run stays under 5 minutes. */
const SETUP_MS = 90_000;
const SENDING_MS = 180_000;
/** What the count and the stop of the worker may take on top. */
const COUNT_MS = 30_000;

/** Where a call of the provider stands: it came, its mail is taken, its answer is out. */
type Moment = 'came' | 'taken' | 'answered';
/** The kills: once `mark` mails are taken, at the next such moment (of a copy, when named). */
const PLAN: { mark: number; moment: Moment; copy?: true }[] = [
  { mark: 40, moment: 'taken' },
  { mark: 130, moment: 'taken', copy: true },
  { mark: 220, moment: 'answered' },
  { mark: 310, moment: 'came' },
  { mark: 400, moment: 'taken', copy: true },
];

/** mulberry32: numbers in [0, 1), the same on every run. */
function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function shuffled<T>(list: readonly T[], random: () => number): T[] {
  return list
    .map((item) => ({ item, at: random() }))
    .sort((a, b) => a.at - b.at)
    .map(({ item }) => item);
}
const range = (n: number): number[] => Array.from({ length: n }, (_, i) => i);
const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
async function until(what: string, probe: () => Promise<boolean> | boolean, ms: number) {
  const end = Date.now() + ms;
  while (!(await probe())) {
    if (Date.now() > end) throw new Error(`${what}: not within ${ms} ms`);
    await sleep(100);
  }
}

// ---------- what is counted ----------

interface Outside {
  /** The mails the provider has taken. */
  messages: { to: string }[];
  /** The rows of the message log about shares; `key` is the mail's, with its tenant in front. */
  log: { key: string; status: string }[];
  shares: { recipients: { key: string; address: string; state: string }[] }[];
}

/**
 * `twice`: addresses with more than one mail or log row. `lost`: addresses with none of either, or
 * whose recipient is not `sent`.
 */
function countMails({ messages, log, shares }: Outside) {
  const times = (values: string[]) => {
    const n = new Map<string, number>();
    for (const value of values) n.set(value, (n.get(value) ?? 0) + 1);
    return (value: string) => n.get(value) ?? 0;
  };
  const mails = times(messages.map((m) => m.to));
  const rows = times(log.map((r) => r.key));
  const all = shares.flatMap((share) => share.recipients);
  const addresses = new Set(all.map((r) => r.address));
  const twice = new Set<string>();
  const lost = new Set<string>();
  for (const { key, address, state } of all) {
    if (mails(address) > 1 || rows(key) > 1) twice.add(address);
    if (mails(address) === 0 || rows(key) === 0 || state !== 'sent') lost.add(address);
  }
  return {
    shares: shares.length,
    addresses: addresses.size,
    twice: twice.size,
    lost: lost.size,
  };
}

// ---------- the run ----------

interface StoredShare {
  id: string;
  kind: 'link' | 'copy';
  state: string;
  code: string | null;
  recipients: ShareRecipient[];
}
interface Kill {
  mark: number;
  moment: Moment;
  /** The recipients the dead worker held: what was shared and what became of the mail so far. */
  hit: { kind: 'link' | 'copy'; mail: string }[];
}

const stubEnv = reportEnv();
const provider = new Provider();
/** The keys of the calls answered 409, by the conflict they named. */
const conflicts = {
  invalid_idempotent_request: [] as string[],
  concurrent_idempotent_requests: [] as string[],
};
let onMoment: ((moment: Moment, request: Arrived) => void) | null = null;
let workspaces: PrintWorkspace[] = [];
let scratch: ScratchQueue | undefined;
const kills: Kill[] = [];
let outside: Outside;

const root = fileURLToPath(new URL('../../../..', import.meta.url));
const childFile = fileURLToPath(new URL('./fixtures/share-worker.ts', import.meta.url));
interface Child {
  proc: ChildProcess;
  exited: Promise<{ code: number | null; signal: NodeJS.Signals | null }>;
}
const children: Child[] = [];
/** Everything the workers wrote. */
let output = '';

async function startChild(): Promise<Child> {
  const config: ShareWorkerConfig = {
    schema: (scratch as ScratchQueue).schema,
    tenantIds: workspaces.map((ws) => ws.tenantId),
    providerUrl: provider.url,
    leaseMs: LEASE_MS,
  };
  const proc = spawn(process.execPath, ['--import', 'tsx', childFile, JSON.stringify(config)], {
    cwd: root,
    env: { ...process.env, TSX_TSCONFIG_PATH: join(root, 'tools/dev/tsconfig.json') },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const take = (chunk: Buffer) => {
    output += chunk.toString('utf8');
  };
  proc.stdout?.on('data', take);
  proc.stderr?.on('data', take);
  const exited: Child['exited'] = new Promise((done) =>
    proc.once('exit', (code, signal) => done({ code, signal })),
  );
  const child = { proc, exited };
  children.push(child);
  await until(
    'the worker is ready',
    () => {
      if (proc.exitCode !== null) throw new Error(`the worker ended at its start:\n${output}`);
      return output.includes(`ready ${proc.pid}\n`);
    },
    60_000,
  );
  return child;
}

/** The provider's rules, with a mail taken only some time after its call came. */
function serve(): void {
  const random = seeded(SEED + 1);
  provider.override = (res, request) => {
    const { key } = request;
    const answer = () => {
      const before = provider.conflicts.length;
      provider.keeping(res, request);
      const name = provider.conflicts.slice(before)[0] as keyof typeof conflicts | undefined;
      if (name) conflicts[name].push(key);
    };
    if (provider.running.has(key) || provider.out.has(key)) return answer();
    provider.running.add(key);
    setTimeout(
      () => {
        provider.running.delete(key);
        provider.accept(request);
        onMoment?.('taken', request);
        answer();
        onMoment?.('answered', request);
      },
      20 + Math.floor(random() * 131),
    );
    onMoment?.('came', request);
  };
}

/** Past the reporter, which may keep the console of a passed test to itself. */
const say = (line: string) => process.stdout.write(`${line}\n`);

const inEach = async <T>(read: (ws: PrintWorkspace) => Promise<T[]>): Promise<T[]> =>
  (await Promise.all(workspaces.map(read))).flat();
const keyOf = (ws: PrintWorkspace, id: string, n: number) =>
  `${ws.tenantId}:${shareMailKey(id, n)}`;
const readShares = (ws: PrintWorkspace) =>
  inTenant<StoredShare>(
    ws.tenantId,
    `select id::text as id, kind, state, code, recipients from tenant.shared_screens
      where tenant_id = $1::uuid`,
    [ws.tenantId],
  );
const readLog = (ws: PrintWorkspace) =>
  inTenant<{ key: string; status: string; provider_id: string | null }>(
    ws.tenantId,
    `select tenant_id::text || ':' || idempotency_key as key, status, provider_id
       from tenant.email_messages where tenant_id = $1::uuid and kind = 'screen_share'`,
    [ws.tenantId],
  );

/** 200 shares of 20 people, 10 each: 130 links and 70 copies with 1 to 5 addresses. */
async function queueShares(): Promise<void> {
  const random = seeded(SEED);
  const sizes = range(SHARES).map(() => 1);
  for (let left = ADDRESSES - SHARES; left > 0; ) {
    const i = Math.floor(random() * SHARES);
    if ((sizes[i] as number) >= 5) continue;
    sizes[i] = (sizes[i] as number) + 1;
    left -= 1;
  }
  const kinds = shuffled(
    range(SHARES).map((i) => (i < COPIES ? 'copy' : 'link')),
    random,
  );
  // A third of the addresses are members of the workspace that shares with them.
  const members = shuffled(
    range(ADDRESSES).map((i) => i < Math.ceil(ADDRESSES / 3)),
    random,
  );
  let next = 0;
  const shares = sizes.map((size, i) => ({
    kind: kinds[i] as 'copy' | 'link',
    to: range(size).map(() => {
      next += 1;
      return { address: `kas15-${newId()}@mail.test`, member: members[next - 1] as boolean };
    }),
  }));
  const screen = {
    format: 1,
    title: 'Deals',
    root: screenBlock('figure', {
      typeId: DEAL,
      measure: { fn: 'count' },
      label: { en: 'Number of deals' },
    }),
  } as unknown as Json;
  await Promise.all(
    workspaces.map(async (ws, w) => {
      const { admin, sales, viewer, limited } = ws.members;
      const owners = [admin, sales, viewer, limited, ws.mover].map((m) => m.userId);
      // The admin keeps the role that writes the deals.
      for (const owner of owners.slice(1)) await holdRoles(ws, owner, [ROLES.plain]);
      const own = shares.filter((_, i) => i % TENANTS === w);
      for (const { address, member } of own.flatMap((share) => share.to)) {
        if (member) await addOrganizationMember(ws.tenantId, await findOrCreateUser(address));
      }
      const versions = await Promise.all(owners.map((owner) => versionOf(ws, owner)));
      for (const [i, { kind, to }] of own.entries()) {
        const o = i % owners.length;
        const over = { screen, typeIds: [DEAL], addresses: to.map((t) => t.address) };
        await createShare(
          ws.db,
          personActor(owners[o] as string),
          kind === 'copy'
            ? newCopy({ ...over, permissionsVersion: versions[o] as number })
            : newShare(over),
        );
      }
    }),
  );
}

/** The keys the provider knew when the worker died: the mails it had taken and those on their way. */
interface AtProvider {
  taken: Set<string>;
  running: Set<string>;
}

/** Whether the call mails a copy: only those carry a file. */
const isCopy = ({ payload }: Arrived): boolean =>
  ((JSON.parse(payload) as { attachments?: unknown[] }).attachments ?? []).length > 0;

/** Kills the worker at the moment `plan` names, once it is gone; null when none came until `end`. */
async function killAt(
  child: Child,
  plan: (typeof PLAN)[number],
  end: number,
): Promise<AtProvider | null> {
  const then = await new Promise<AtProvider | null>((done) => {
    const timer = setTimeout(() => done(null), end - Date.now());
    onMoment = (moment, request) => {
      if (provider.out.size < plan.mark || moment !== plan.moment) return;
      if (plan.copy && !isCopy(request)) return;
      onMoment = null;
      clearTimeout(timer);
      child.proc.kill('SIGKILL');
      done({ taken: new Set(provider.out.keys()), running: new Set(provider.running) });
    };
  });
  if (then) expect(await child.exited).toEqual({ code: null, signal: 'SIGKILL' });
  return then;
}

/** The recipients at `sending` under a lease that is not in `seen`; adds their leases to it. */
async function held(seen: Set<string>, then: AtProvider): Promise<Kill['hit']> {
  const found = await inEach(async (ws) => {
    const log = new Set((await readLog(ws)).map((row) => row.key));
    return (await readShares(ws)).flatMap(({ id, kind, recipients }) =>
      recipients
        .filter((r) => r.state === 'sending' && r.leaseId !== undefined)
        .map((r) => ({ kind, key: keyOf(ws, id, r.n), lease: r.leaseId as string, log })),
    );
  });
  const fresh = found.filter(({ lease }) => !seen.has(lease));
  for (const { lease } of fresh) seen.add(lease);
  return fresh.map(({ kind, key, log }) => ({
    kind,
    mail: log.has(key)
      ? 'mail taken and logged'
      : then.taken.has(key)
        ? 'mail taken, not logged'
        : then.running.has(key)
          ? 'mail on its way'
          : 'mail not begun',
  }));
}

async function killAndSend(): Promise<void> {
  const end = Date.now() + SENDING_MS;
  const seen = new Set<string>();
  let child = await startChild();
  for (let made = 0; kills.length < KILLS && made < KILLS_MAX; made += 1) {
    const plan = PLAN[kills.length] as (typeof PLAN)[number];
    const then = await killAt(child, plan, end);
    if (!then) break;
    const hit = await held(seen, then);
    if (hit.length > 0) kills.push({ mark: plan.mark, moment: plan.moment, hit });
    for (const ws of workspaces) await deal(ws, 'Kas15', `deal ${made}`);
    child = await startChild();
  }
  // When it is not over in time, or a kill is missing, the count says so.
  while ((await inEach(readShares)).some((s) => s.state === 'queued') && Date.now() < end) {
    await sleep(500);
  }
  child.proc.kill('SIGTERM');
  expect((await child.exited).code).toBe(0);
}

beforeAll(async () => {
  stubEnv();
  mailEnv();
  vi.stubEnv('FAKE_PDF_DIR', mkdtempSync(join(tmpdir(), 'pdf-kas15-')));
  await provider.open();
  serve();
  scratch = await scratchQueue({
    expireInSeconds: EXPIRE_SECONDS,
    retryDelay: RETRY_SECONDS,
  });
  for (let i = 0; i < TENANTS; i += 1) workspaces.push(await sendWorkspace());
  for (const ws of workspaces) await dropQueued(ws);
  await queueShares();
}, SETUP_MS);

afterAll(async () => {
  onMoment = null;
  for (const { proc } of children) if (proc.exitCode === null) proc.kill('SIGKILL');
  await Promise.all(children.map((child) => child.exited));
  await scratch?.drop();
  await provider.close();
  for (const ws of workspaces) await closeSend(ws);
  workspaces = [];
  vi.unstubAllEnvs();
}, 60_000);

describe('KAS15', () => {
  it(
    '200 shares, 500 addresses, the worker killed five times: every address has one mail',
    async () => {
      const started = Date.now();
      await killAndSend();
      const ended = await inEach(async (ws) =>
        (await readShares(ws)).map((share) => ({
          ...share,
          recipients: share.recipients.map((r) => ({ ...r, key: keyOf(ws, share.id, r.n) })),
        })),
      );
      const log = await inEach(readLog);
      outside = { messages: [...provider.out.values()], log, shares: ended };
      const { shares, addresses, twice, lost } = countMails(outside);
      for (const [i, { mark, moment, hit }] of kills.entries()) {
        const what = hit.map((h) => `${h.kind}: ${h.mail}`).join('; ');
        say(`kill ${i + 1} (over ${mark} mails, a call ${moment}): ${what}`);
      }
      // The provider had their mail with another payload: written as sent, without its id.
      const through = new Set(conflicts.invalid_idempotent_request);
      const adopted = log.filter((row) => row.status === 'sent' && through.has(row.key));
      say(
        `through 409: other_payload=${adopted.length} in_flight=${conflicts.concurrent_idempotent_requests.length}` +
          ` (${Math.round((Date.now() - started) / 1000)} s)`,
      );
      say(
        `TAS5 KAS15: shares=${shares} addresses=${addresses} kills=${kills.length} twice=${twice} lost=${lost}`,
      );
      expect({ shares, addresses, kills: kills.length, twice, lost }).toEqual({
        shares: SHARES,
        addresses: ADDRESSES,
        kills: KILLS,
        twice: 0,
        lost: 0,
      });
      // No mail to anybody else, and nothing left open.
      expect(outside.messages).toHaveLength(ADDRESSES);
      expect(ended.filter((s) => s.state !== 'done' || s.code !== null).map((s) => s.id)).toEqual(
        [],
      );
      expect(ended.filter((s) => s.kind === 'copy')).toHaveLength(COPIES);
      expect(kills.flatMap((k) => k.hit).some((h) => h.kind === 'copy')).toBe(true);
      // The case this test is for was reached: a new PDF under a key the provider had taken.
      expect(adopted.length).toBeGreaterThan(0);
      expect(adopted.every((row) => row.provider_id === null)).toBe(true);
      // What the workers wrote names nobody.
      expect(output.includes('@mail.test')).toBe(false);
    },
    SENDING_MS + COUNT_MS,
  );

  it('the count can fail: one mail doubled and one taken out', () => {
    const [first, , ...rest] = outside.messages as [{ to: string }, { to: string }];
    expect(countMails({ ...outside, messages: [first, first, ...rest] })).toEqual({
      shares: SHARES,
      addresses: ADDRESSES,
      twice: 1,
      lost: 1,
    });
  });
});
