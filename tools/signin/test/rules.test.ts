// `pnpm signin:rules` (J-3): names the workspaces whose saved sign-in rule the deployment cannot meet,
// and those whose saved rules hold although the plan does not include the key; it changes nothing.
import { beforeAll, describe, expect, it } from 'vitest';
import { createTestTenant, withConn } from '../../../packages/db/src/testing.ts';
import { methodsOf, runRules } from '../rules.ts';

type Tenant = Awaited<ReturnType<typeof createTestTenant>>;

const inTenant = (t: Tenant, text: string, params: unknown[] = []) =>
  withConn('migrator', t.target, async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
    await c.query(text, [t.tenantId, ...params]);
    await c.query('commit');
  });
const policy = (t: Tenant, methods: string[], second = 'optional', sso = false) =>
  inTenant(
    t,
    `insert into tenant.signin_policy (tenant_id, methods, second_factor, idle_minutes,
       remember_idle_days, absolute_hours, sso_required)
     values ($1::uuid, $2::text[], $3, 60, 1, 48, $4)`,
    [methods, second, sso],
  );

let all: Tenant[];
beforeAll(async () => {
  all = await Promise.all(Array.from({ length: 5 }, () => createTestTenant()));
  const [plain, passkey, second, sso, network] = all as [Tenant, Tenant, Tenant, Tenant, Tenant];
  void plain;
  await policy(passkey, ['passkey']);
  await policy(second, ['email-code'], 'required');
  await policy(sso, ['email-code'], 'optional', true);
  await inTenant(
    network,
    `insert into tenant.network_policy (tenant_id, cidrs) values ($1::uuid, '{10.0.0.0/8}')`,
  );
}, 60_000);

describe('signin:rules', () => {
  const run = async (methods: string[]) => {
    const lines: string[] = [];
    const ids = all.map((t) => t.tenantId);
    const code = await runRules(methods, process.env, (line) => lines.push(line), [ids]);
    const of = (t: Tenant | undefined) => {
      const line = lines.find((l) => l.includes(String(t?.tenantId)));
      return line?.split('): ')[1]?.split(', ') ?? [];
    };
    return { code, lines, found: all.map(of) };
  };

  it('names each workspace with what is to say of it, and the counts', async () => {
    const { code, lines, found } = await run(['password']);
    // Somebody is kept out: a release with these methods must not go on.
    expect(code).toBe(1);
    expect(found).toEqual([
      [],
      ['methods', 'policy-without-key'],
      ['second-factor', 'policy-without-key'],
      ['policy-without-key', 'sso-without-key'],
      ['network-without-key'],
    ]);
    expect(lines.at(-1)).toBe(
      'signin:rules (methods: password): 5 workspaces, methods 1, second-factor 1, no-method 0, ' +
        'policy-without-key 3, network-without-key 1, sso-without-key 1, not read 0',
    );
    expect(lines[0]).not.toMatch(/^\?/);
  });

  it('asks about the methods named: nothing is unmet where they are deployed', async () => {
    const { code, found } = await run(methodsOf(['--methods', 'passkey,totp']));
    // Saved rules that hold without their key keep nobody out: no reason to stop.
    expect(found.flat()).toContain('policy-without-key');
    expect(code).toBe(0);
    expect(found.flat()).not.toContain('methods');
    expect(found.flat()).not.toContain('second-factor');
    expect(methodsOf(['--methods', 'none'])).toEqual([]);
    expect(methodsOf(['--methods', 'google'])).toEqual(['google']);
    expect(() => methodsOf(['--methods'])).toThrow(/usage/);
    expect(() => methodsOf(['--methods', 'sms'])).toThrow(/sms/);
  });
});
