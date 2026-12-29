// Isolation inputs of `signin.*` (docs/design/part-05.md 5.2, case 2): the policy procedures carry
// no id (the tenant is the host's), so they have only the valid call and the calls on B's host;
// `sessionsEnd` swaps B's member in for A's, who is no member of A: a plain NOT_FOUND.
// The account and devices procedures (scope `app`, design 4.6) take no id of a tenant: they act
// on the caller's own user id from the session. `deviceEnd` names a session id nobody holds (case
// 13 of cross-cutting.test.ts names another person's); `devicesEndOthers` truly ends every other
// session of A's owner, so its `prepare` puts them back once the case has finished: the world's
// sessions of A's owner are used by every later case. The network allow-list's two procedures
// carry no id either; the cases `network:` of cross-cutting.test.ts name the attacks on them.
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { onTestFinished } from 'vitest';
import type { ProcedureEntry, ProcedureInputs } from './types.ts';

/** The stored version of A's policy, read by `prepare` before the valid call of `policySet`. */
let version = 0;

/** The policy the valid call sets: what the dormant deployment allows, nobody's session ended. */
const policy = {
  methods: ['email-code'],
  secondFactor: 'optional',
  idleMinutes: 43200,
  rememberIdleDays: 30,
  absoluteHours: 2160,
};

const policySet: ProcedureEntry = {
  input: () => ({ policy, version }),
  swap: {},
  prepare: async (call) => {
    // `call` answers the whole answer, as `callAs` does; the type names only the status.
    const answer = (await call('signin.policyGet')) as { status: number; data?: unknown };
    version = (answer.data as { version?: number } | undefined)?.version ?? 0;
  },
};

/** `policyLoosen` needs a stored policy: the valid call finds one, whichever case ran before. */
const keepAPolicy: ProcedureEntry['prepare'] = async (call, ids) => {
  await policySet.prepare?.(call, ids);
  if (version > 0) return;
  const answer = (await call('signin.policySet', { policy, version })) as { data?: unknown };
  version = (answer.data as { version?: number } | undefined)?.version ?? 0;
};

const platformSql = (text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));

const devicesEndOthers: ProcedureEntry = {
  input: () => undefined,
  swap: {},
  prepare: async (_call, ids) => {
    const saved = await platformSql(
      'select coalesce(json_agg(s), $2::json) as rows from auth.session s where s.user_id = $1::uuid',
      [ids.ownerId, '[]'],
    );
    const rows = JSON.stringify(saved[0]?.rows ?? []);
    onTestFinished(async () => {
      await platformSql(
        `insert into auth.session
           select * from json_populate_recordset(null::auth.session, $1::json)
         on conflict do nothing`,
        [rows],
      );
    });
  },
};

export const procedures: ProcedureInputs = {
  'signin.account': { input: () => undefined, swap: {} },
  'signin.devices': { input: () => undefined, swap: {} },
  'signin.deviceEnd': { input: () => ({ sessionId: newId() }), swap: {} },
  'signin.devicesEndOthers': devicesEndOthers,
  'signin.networkGet': { input: () => undefined, swap: {} },
  // An empty list and no version: valid without an address and without a row, so it never shuts
  // the suite's tenants.
  'signin.networkSet': { input: () => ({ cidrs: [] }), swap: {} },
  'signin.policyGet': { input: () => undefined, swap: {} },
  // Whatever policy is stored by then keeps meaning the same for the suite's tenants.
  'signin.policyLoosen': {
    input: () => ({ version, drop: ['secondFactor'] }),
    swap: {},
    prepare: keepAPolicy,
  },
  'signin.policySet': policySet,
  'signin.sessionsEnd': {
    input: (t) => ({ userId: t.memberId }),
    swap: { memberId: 'memberId' },
  },
};
