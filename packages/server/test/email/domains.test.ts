// Sending domains (T09CS07, design part 9, 2.26 to 2.29 and 4.4) through ../../src/email/domains.ts:
// every refusal code, a provider failure that leaves no row, EMAIL_FAKE_VERIFIED making a check
// verify, the 21st check of an hour refused, and a removal that takes the domain's senders with
// it. The provider is the fake (no RESEND_API_KEY) or a fake with one call replaced.

import { type Actor, platformApi } from '@erp/db';
import { closeConnections } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { type EmailProvider, fakeEmailProvider } from '../../src/adapters/email-provider.ts';
import { appDomain } from '../../src/domain.ts';
import {
  addEmailDomain,
  CHECK_PROVIDER_TIMEOUT_MS,
  CHECKS_PER_HOUR,
  checkEmailDomain,
  EmailDomainConflict,
  EmailDomainRefused,
  isReservedEmailDomain,
  listEmailDomains,
  removeEmailDomain,
} from '../../src/email/domains.ts';
import {
  addSender,
  dropTenant,
  freshEnv,
  inTenant,
  RUN,
  restoreEnv,
  setLimits,
  tenant,
} from './tenant-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

// Undone after the last case, so the file can share its worker with other files
// (UNDOABLE_REASONS of vitest.config.ts).
afterAll(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const actor: Actor = { userId: null, staffId: null, requestId: 'email-domains-test' };
let seq = 0;
/** A fresh domain name of this run. */
const fresh = (label = 'mail'): string => {
  seq += 1;
  return `${label}${seq}.d${RUN}.example.test`;
};

const tenants: string[] = [];
async function newTenant(label: string): Promise<string> {
  const t = await tenant(label);
  tenants.push(t.tenantId);
  return t.tenantId;
}

/** The refusal code `fn` throws. */
async function refusal(fn: () => Promise<unknown>): Promise<string> {
  try {
    await fn();
  } catch (error) {
    if (error instanceof EmailDomainRefused) return error.code;
    if (error instanceof EmailDomainConflict) return `conflict:${error.reason}`;
    throw error;
  }
  throw new Error('expected a refusal');
}

/** The audit rows of the tenant for one domain, oldest first. */
const auditOf = (tenantId: string, domain: string) =>
  inTenant(tenantId, (q) =>
    q(
      `select action, object_kind, detail from tenant.audit_log
        where tenant_id = $1::uuid and object_id = $2 order by at, id`,
      [tenantId, domain],
    ),
  );

/** A fake provider with some of its calls replaced. */
const providerWith = (overrides: Partial<EmailProvider>): EmailProvider => ({
  ...fakeEmailProvider(),
  ...overrides,
});

const savedEnv = {
  verified: process.env.EMAIL_FAKE_VERIFIED,
  fallback: process.env.FALLBACK_EMAIL_DOMAIN,
};
let a: string;
let b: string;

beforeAll(async () => {
  a = await newTenant('doma');
  b = await newTenant('domb');
}, 120_000);
afterAll(async () => {
  for (const id of tenants) await dropTenant(id);
});
beforeEach(async () => {
  await freshEnv();
  vi.stubEnv('EMAIL_FAKE_VERIFIED', undefined);
});
afterEach(() => {
  restoreEnv();
  for (const [name, value] of [
    ['EMAIL_FAKE_VERIFIED', savedEnv.verified],
    ['FALLBACK_EMAIL_DOMAIN', savedEnv.fallback],
  ] as const) {
    vi.stubEnv(name, value);
  }
});

describe('add', () => {
  it('adds a pending domain with the provider id and records, and audits it', async () => {
    const name = fresh();
    const added = await addEmailDomain(a, actor, `  ${name.toUpperCase()}. `);
    expect(added).toMatchObject({
      domain: name,
      status: 'pending',
      dmarc: null,
      verifiedAt: null,
      checkedAt: null,
      failedSince: null,
    });
    expect(added.records.map((r) => r.name)).toEqual([
      `resend._domainkey.${name}`,
      `send.${name}`,
      `send.${name}`,
    ]);
    const [row] = (await platformApi().email_domains_of(a)).filter((d) => d.domain === name);
    expect(row).toMatchObject({ provider: 'fake', providerId: `fake_${name}` });
    expect((await listEmailDomains(a)).items).toContainEqual(added);
    expect(await auditOf(a, name)).toEqual([
      {
        action: 'email_domain.add',
        object_kind: 'email_domain',
        detail: { domain: name, provider: 'fake' },
      },
    ]);
    await removeEmailDomain(a, actor, name);
  });

  it('refuses a name that is no domain: invalid_domain', async () => {
    for (const bad of [
      '',
      'localhost',
      'not a domain',
      'a..example.test',
      '-a.example.test',
      `${'a'.repeat(64)}.example.test`,
      `${'abc.'.repeat(64)}test`,
      'mail.example.1',
    ]) {
      expect(await refusal(() => addEmailDomain(a, actor, bad)), bad).toBe('invalid_domain');
    }
  });

  it("refuses the platform's own domains in any case and with a final dot: reserved_domain", async () => {
    const app = appDomain();
    expect(app).not.toBe('');
    for (const name of [app, `mail.${app}`, `MAIL.${app.toUpperCase()}.`]) {
      expect(await refusal(() => addEmailDomain(a, actor, name)), name).toBe('reserved_domain');
    }
    vi.stubEnv('FALLBACK_EMAIL_DOMAIN', 'Mail.Platform-Fallback.test');
    expect(isReservedEmailDomain('mail.platform-fallback.test')).toBe(true);
    expect(await refusal(() => addEmailDomain(a, actor, 'x.mail.platform-fallback.test'))).toBe(
      'reserved_domain',
    );
    // A neighbour of a reserved name is not under it.
    expect(isReservedEmailDomain('platform-fallback.test')).toBe(false);
    expect(isReservedEmailDomain(`not${app}`)).toBe(false);
    vi.stubEnv('FALLBACK_EMAIL_DOMAIN', undefined);
    expect(isReservedEmailDomain('x.mail.platform-fallback.test')).toBe(false);
  });

  it('refuses a trial (email.external 0): trial_no_domain, nothing kept', async () => {
    const trial = await newTenant('domtrial');
    await setLimits(trial, { 'email.external': 0 });
    expect(await refusal(() => addEmailDomain(trial, actor, fresh()))).toBe('trial_no_domain');
    expect(await platformApi().email_domains_of(trial)).toEqual([]);
  });

  it('refuses more than the tenant may hold (email.domains_max): too_many_domains', async () => {
    const small = await newTenant('domsmall');
    await setLimits(small, { 'email.domains_max': 1 });
    await addEmailDomain(small, actor, fresh());
    expect(await refusal(() => addEmailDomain(small, actor, fresh()))).toBe('too_many_domains');
    expect((await listEmailDomains(small)).limit).toBe(1);
    expect(await platformApi().email_domains_of(small)).toHaveLength(1);
  });

  it('refuses a domain any workspace holds: CONFLICT domain_taken', async () => {
    const name = fresh();
    await addEmailDomain(a, actor, name);
    expect(await refusal(() => addEmailDomain(b, actor, name))).toBe('conflict:domain_taken');
    expect(await refusal(() => addEmailDomain(a, actor, name))).toBe('conflict:domain_taken');
    expect((await platformApi().email_domains_of(b)).map((d) => d.domain)).not.toContain(name);
    await removeEmailDomain(a, actor, name);
  });

  it('removes the row again when the provider fails: provider_error, no row, no audit', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const name = fresh();
    const provider = providerWith({
      createDomain: async () => {
        throw new Error('provider down');
      },
    });
    expect(await refusal(() => addEmailDomain(a, actor, name, { provider }))).toBe(
      'provider_error',
    );
    expect((await platformApi().email_domains_of(a)).map((d) => d.domain)).not.toContain(name);
    expect(await auditOf(a, name)).toEqual([]);
    expect(error).toHaveBeenCalled();
    // The name is free again.
    await addEmailDomain(a, actor, name);
    await removeEmailDomain(a, actor, name);
  });
});

describe('check', () => {
  it('stays pending, with DMARC missing from the fake resolver, until EMAIL_FAKE_VERIFIED names it', async () => {
    const name = fresh();
    await addEmailDomain(a, actor, name);
    const early = await checkEmailDomain(a, actor, name);
    expect(early).toMatchObject({ domain: name, status: 'pending', dmarc: 'missing' });
    expect(early?.checkedAt).not.toBeNull();
    expect(early?.verifiedAt).toBeNull();

    vi.stubEnv('EMAIL_FAKE_VERIFIED', `other.example.test, ${name.toUpperCase()}`);
    const done = await checkEmailDomain(a, actor, name, {
      resolveTxt: async () => [['v=DMARC1; p=quarantine']],
    });
    expect(done).toMatchObject({ domain: name, status: 'verified', dmarc: 'quarantine' });
    expect(done?.verifiedAt).not.toBeNull();
    expect(done?.records.every((r) => r.status === 'verified')).toBe(true);
    const [row] = (await platformApi().email_domains_of(a)).filter((d) => d.domain === name);
    // A verified domain is checked again after a day.
    expect((row?.nextCheckAt.getTime() ?? 0) - Date.now()).toBeGreaterThan(23 * 3600 * 1000);

    // A later check keeps the time of the first verification.
    const again = await checkEmailDomain(a, actor, name);
    expect(again?.verifiedAt).toBe(done?.verifiedAt);

    const audits = await auditOf(a, name);
    expect(audits.map((r) => r.action)).toEqual([
      'email_domain.add',
      'email_domain.verify',
      'email_domain.verify',
      'email_domain.verify',
    ]);
    expect(audits[2]?.detail).toEqual({ domain: name, result: 'verified', dmarc: 'quarantine' });
    await removeEmailDomain(a, actor, name);
  });

  it('marks a domain the provider failed, keeping when it first failed', async () => {
    const name = fresh();
    await addEmailDomain(a, actor, name);
    const provider = providerWith({
      getDomain: async () => ({ status: 'failed', records: [] }),
    });
    const first = await checkEmailDomain(a, actor, name, { provider });
    expect(first).toMatchObject({ status: 'failed', records: [] });
    expect(first?.failedSince).not.toBeNull();
    const second = await checkEmailDomain(a, actor, name, { provider });
    expect(second?.failedSince).toBe(first?.failedSince);
    await removeEmailDomain(a, actor, name);
  });

  it('answers null for a domain the tenant does not hold, and changes nothing of its holder', async () => {
    const name = fresh();
    await addEmailDomain(b, actor, name);
    expect(await checkEmailDomain(a, actor, name)).toBeNull();
    expect(await checkEmailDomain(a, actor, fresh())).toBeNull();
    expect(await checkEmailDomain(a, actor, 'not a domain')).toBeNull();
    expect((await auditOf(a, name)).length).toBe(0);
    expect(
      (await platformApi().email_domains_of(b)).find((d) => d.domain === name)?.checkedAt,
    ).toBeNull();
    await removeEmailDomain(b, actor, name);
  });

  it('answers provider_error when the provider cannot be asked, and counts the check', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const name = fresh();
    await addEmailDomain(a, actor, name);
    const provider = providerWith({
      verifyDomain: async () => {
        throw new Error('provider down');
      },
    });
    expect(await refusal(() => checkEmailDomain(a, actor, name, { provider }))).toBe(
      'provider_error',
    );
    const audits = await auditOf(a, name);
    expect(audits.at(-1)).toMatchObject({
      action: 'email_domain.verify',
      detail: { domain: name, result: 'provider_error' },
    });
    await removeEmailDomain(a, actor, name);
  });

  it('a provider that never answers ends the check as provider_error and frees its transaction (T09CS13 review)', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const name = fresh('hang');
    await addEmailDomain(a, actor, name);
    // The provider's client sets no time limit: a call that hangs would keep the check's tenant
    // transaction, and its pooled connection, for as long as it hangs.
    let asked = 0;
    const hanging = providerWith({
      verifyDomain: () => {
        asked += 1;
        return new Promise<void>(() => {});
      },
    });
    const started = Date.now();
    const first = refusal(() =>
      checkEmailDomain(a, actor, name, { provider: hanging, providerTimeoutMs: 300 }),
    );
    // While it waits it holds the domain's lock: a second check is refused at once.
    while (asked === 0) await new Promise((resolve) => setTimeout(resolve, 5));
    expect(await refusal(() => checkEmailDomain(a, actor, name))).toBe('rate_limited');
    expect(await first).toBe('provider_error');
    expect(Date.now() - started).toBeLessThan(4000);
    expect((await auditOf(a, name)).at(-1)).toMatchObject({
      action: 'email_domain.verify',
      detail: { domain: name, result: 'provider_error' },
    });
    // The transaction ended and the lock with it: the next check runs, and the domain is as it was.
    expect((await checkEmailDomain(a, actor, name))?.status).toBe('pending');
    await removeEmailDomain(a, actor, name);
  });

  it('the provider gets at most ten seconds by default', () => {
    expect(CHECK_PROVIDER_TIMEOUT_MS).toBeGreaterThan(0);
    expect(CHECK_PROVIDER_TIMEOUT_MS).toBeLessThanOrEqual(10_000);
  });

  it(`allows ${CHECKS_PER_HOUR} checks an hour per domain; the 21st is rate_limited`, async () => {
    const name = fresh();
    const other = fresh();
    await addEmailDomain(a, actor, name);
    await addEmailDomain(a, actor, other);
    for (let i = 0; i < CHECKS_PER_HOUR; i++) {
      expect((await checkEmailDomain(a, actor, name))?.domain).toBe(name);
    }
    expect(await refusal(() => checkEmailDomain(a, actor, name))).toBe('rate_limited');
    // The refused check wrote nothing; another domain has its own count.
    expect((await auditOf(a, name)).filter((r) => r.action === 'email_domain.verify')).toHaveLength(
      CHECKS_PER_HOUR,
    );
    expect((await checkEmailDomain(a, actor, other))?.domain).toBe(other);
    await removeEmailDomain(a, actor, name);
    await removeEmailDomain(a, actor, other);
  }, 60_000);
});

describe('the limit of checks cannot be bypassed (T09CS13)', () => {
  it('counts every spelling of a domain as that domain: letter case, spaces and a final dot', async () => {
    const name = fresh('spell');
    await addEmailDomain(a, actor, name);
    const spellings = [name.toUpperCase(), `${name}.`, ` ${name} `, `${name.toUpperCase()}.`];
    for (let i = 0; i < CHECKS_PER_HOUR; i++) {
      const spelling = spellings[i % spellings.length] as string;
      expect((await checkEmailDomain(a, actor, spelling))?.domain, spelling).toBe(name);
    }
    for (const spelling of [name, ...spellings]) {
      expect(await refusal(() => checkEmailDomain(a, actor, spelling)), spelling).toBe(
        'rate_limited',
      );
    }
    const verifies = (await auditOf(a, name)).filter((r) => r.action === 'email_domain.verify');
    expect(verifies).toHaveLength(CHECKS_PER_HOUR);
    await removeEmailDomain(a, actor, name);
  }, 60_000);

  it('checks of one domain sent at the same time never pass the limit together', async () => {
    const name = fresh('race');
    await addEmailDomain(a, actor, name);
    // Each check waits a little at the provider, so the checks overlap.
    const slow = providerWith({
      async getDomain(providerId) {
        await new Promise((resolve) => setTimeout(resolve, 20));
        return fakeEmailProvider().getDomain(providerId);
      },
    });
    const settle = (n: number) =>
      Promise.allSettled(
        Array.from({ length: n }, () => checkEmailDomain(a, actor, name, { provider: slow })),
      );
    let done = 0;
    for (let round = 0; round < 3; round++) {
      const results = await settle(CHECKS_PER_HOUR + 5);
      for (const r of results) {
        if (r.status === 'fulfilled') {
          expect(r.value?.domain).toBe(name);
          done += 1;
        } else {
          expect(r.reason).toBeInstanceOf(EmailDomainRefused);
          expect((r.reason as EmailDomainRefused).code).toBe('rate_limited');
        }
      }
    }
    const verifies = (await auditOf(a, name)).filter((r) => r.action === 'email_domain.verify');
    expect(done).toBeGreaterThan(0);
    expect(done).toBeLessThanOrEqual(CHECKS_PER_HOUR);
    expect(verifies).toHaveLength(done);
    // Once the hour's checks are used up, one at a time is refused too.
    while (
      (await auditOf(a, name)).filter((r) => r.action === 'email_domain.verify').length <
      CHECKS_PER_HOUR
    ) {
      await checkEmailDomain(a, actor, name);
    }
    expect(await refusal(() => checkEmailDomain(a, actor, name))).toBe('rate_limited');
    await removeEmailDomain(a, actor, name);
  }, 120_000);
});

describe('the reserved names in any spelling of the environment (T09CS13)', () => {
  it('APP_DOMAIN with capitals and a port, FALLBACK_EMAIL_DOMAIN with capitals and a final dot', async () => {
    const saved = process.env.APP_DOMAIN;
    try {
      vi.stubEnv('APP_DOMAIN', ` App.Reserved-${RUN}.TEST:8443 `);
      vi.stubEnv('FALLBACK_EMAIL_DOMAIN', ` Mail.Fallback-${RUN}.Test. `);
      for (const name of [
        `app.reserved-${RUN}.test`,
        `MAIL.APP.RESERVED-${RUN}.TEST.`,
        `mail.fallback-${RUN}.test`,
        `X.Mail.Fallback-${RUN}.TEST`,
      ]) {
        expect(isReservedEmailDomain(name), name).toBe(true);
        expect(await refusal(() => addEmailDomain(a, actor, name)), name).toBe('reserved_domain');
      }
      expect(isReservedEmailDomain(`reserved-${RUN}.test`)).toBe(false);
      expect(isReservedEmailDomain(`fallback-${RUN}.test`)).toBe(false);
    } finally {
      vi.stubEnv('APP_DOMAIN', saved);
    }
  });
});

describe('the domains T01A added to the platform (merge review of T09C)', () => {
  it('refuses TENANT_DOMAIN, with capitals and a port, and what lies under it', async () => {
    const saved = process.env.TENANT_DOMAIN;
    try {
      vi.stubEnv('TENANT_DOMAIN', ` Ws-${RUN}.TEST:3000 `);
      for (const name of [
        `ws-${RUN}.test`,
        `globex.ws-${RUN}.test`,
        `MAIL.GLOBEX.WS-${RUN}.TEST.`,
      ]) {
        expect(isReservedEmailDomain(name), name).toBe(true);
        expect(await refusal(() => addEmailDomain(a, actor, name)), name).toBe('reserved_domain');
      }
      expect(isReservedEmailDomain(`notws-${RUN}.test`)).toBe(false);
    } finally {
      vi.stubEnv('TENANT_DOMAIN', saved);
    }
  });
});

describe('remove', () => {
  it("deletes the domain's senders with it, audits, and removes it at the provider", async () => {
    const name = fresh();
    const keep = fresh('keep');
    await addEmailDomain(a, actor, name);
    await addEmailDomain(a, actor, keep);
    const gone1 = await addSender(a, { localPart: 'hello', domain: name, displayName: 'Hello' });
    const gone2 = await addSender(a, {
      localPart: 'billing',
      domain: name,
      displayName: 'Billing',
      isDefault: true,
    });
    const kept = await addSender(a, { localPart: 'hello', domain: keep, displayName: 'Kept' });
    const removed: string[] = [];
    const provider = providerWith({
      removeDomain: async (providerId) => {
        removed.push(providerId);
      },
    });

    expect(await removeEmailDomain(a, actor, `${name.toUpperCase()}.`, { provider })).toBe(true);
    expect(removed).toEqual([`fake_${name}`]);
    expect((await platformApi().email_domains_of(a)).map((d) => d.domain)).not.toContain(name);
    const senders = await inTenant(a, (q) =>
      q('select id::text as id from tenant.email_senders where tenant_id = $1::uuid', [a]),
    );
    const ids = senders.map((s) => s.id);
    expect(ids).toContain(kept);
    expect(ids).not.toContain(gone1);
    expect(ids).not.toContain(gone2);
    const last = (await auditOf(a, name)).at(-1);
    expect(last?.action).toBe('email_domain.remove');
    expect(((last?.detail ?? {}) as { senderIds?: string[] }).senderIds?.sort()).toEqual(
      [gone1, gone2].sort(),
    );
    await removeEmailDomain(a, actor, keep);
  });

  it('answers false for a domain the tenant does not hold, and leaves the holder its domain', async () => {
    const name = fresh();
    await addEmailDomain(b, actor, name);
    expect(await removeEmailDomain(a, actor, name)).toBe(false);
    expect(await removeEmailDomain(a, actor, fresh())).toBe(false);
    expect((await platformApi().email_domains_of(b)).map((d) => d.domain)).toContain(name);
    await removeEmailDomain(b, actor, name);
  });

  it('never throws when the provider fails to remove the domain', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const name = fresh();
    await addEmailDomain(a, actor, name);
    const provider = providerWith({
      removeDomain: async () => {
        throw new Error('provider down');
      },
    });
    expect(await removeEmailDomain(a, actor, name, { provider })).toBe(true);
    expect(error).toHaveBeenCalled();
    expect((await platformApi().email_domains_of(a)).map((d) => d.domain)).not.toContain(name);
  });
});
