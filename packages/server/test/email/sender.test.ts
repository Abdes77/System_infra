// The sender of tenant mail (T09CS05, design part 9, 2.25; KC5): the named sender on a verified
// domain, else the default sender on a verified domain, else the fallback; an unverified or
// failed domain falls back; a sender row naming another tenant's verified domain is never used;
// the fallback name is cleaned; the reply address is the message's, else the sender's, else the
// tenant's setting.

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFakeInbox, sendEmail } from '../../src/adapters/index.ts';
import {
  chooseSender,
  cleanName,
  plausibleAddress,
  type SenderEnv,
  type SenderRow,
} from '../../src/email/sender.ts';
import { emailText } from '../../src/emails/text.ts';
import {
  address,
  addSender,
  content,
  domainOf,
  dropTenant,
  freshEnv,
  messageRows,
  RUN,
  restoreEnv,
  setReplyTo,
  tenant,
} from './tenant-support.ts';

// Undone after the last case, so the file can share its worker with other files
// (UNDOABLE_REASONS of vitest.config.ts).
afterAll(() => {
  vi.unstubAllEnvs();
});

const A = '00000000-0000-7000-8000-00000000000a';
const B = '00000000-0000-7000-8000-00000000000b';
const env: SenderEnv = {
  platformName: 'ERP',
  fallbackDomain: null,
  emailFrom: 'Platform <platform@example.test>',
};
const sender = (over: Partial<SenderRow>): SenderRow => ({
  id: 's-1',
  localPart: 'hello',
  domain: 'acme.test',
  displayName: 'Acme',
  replyTo: null,
  isDefault: false,
  ...over,
});
const domain = (name: string, status: 'pending' | 'verified' | 'failed', tenantId = A) => ({
  domain: name,
  status,
  tenantId,
});
const base = { tenantId: A, tenantName: 'Acme Ltd', subdomain: 'acme' };

describe('chooseSender, the order', () => {
  const named = sender({ id: 'named', localPart: 'invoices', domain: 'billing.test' });
  const dflt = sender({ id: 'dflt', localPart: 'hello', domain: 'acme.test', isDefault: true });

  it('takes the named sender when its domain is verified', () => {
    const chosen = chooseSender(
      {
        ...base,
        senders: [named, dflt],
        domains: [domain('billing.test', 'verified'), domain('acme.test', 'verified')],
        senderId: 'named',
      },
      env,
    );
    expect(chosen).toEqual({
      from: '"Acme" <invoices@billing.test>',
      address: 'invoices@billing.test',
      via: 'own',
      senderId: 'named',
      replyTo: null,
    });
  });

  it('takes the default sender when the named one is on an unverified domain', () => {
    for (const status of ['pending', 'failed'] as const) {
      const chosen = chooseSender(
        {
          ...base,
          senders: [named, dflt],
          domains: [domain('billing.test', status), domain('acme.test', 'verified')],
          senderId: 'named',
        },
        env,
      );
      expect(chosen).toMatchObject({ address: 'hello@acme.test', via: 'own', senderId: 'dflt' });
    }
  });

  it('takes the default sender without a named one, or when the named one is unknown', () => {
    for (const senderId of [undefined, 'missing']) {
      const chosen = chooseSender(
        { ...base, senders: [dflt], domains: [domain('acme.test', 'verified')], senderId },
        env,
      );
      expect(chosen.address).toBe('hello@acme.test');
    }
  });

  it('falls back when no sender is on a verified domain', () => {
    for (const status of ['pending', 'failed'] as const) {
      const chosen = chooseSender(
        {
          ...base,
          senders: [named, dflt],
          domains: [domain('acme.test', status)],
          senderId: 'named',
        },
        env,
      );
      expect(chosen).toEqual({
        from: '"Acme Ltd via ERP" <platform@example.test>',
        address: 'platform@example.test',
        via: 'fallback',
        senderId: null,
        replyTo: null,
      });
    }
  });

  it('never uses a domain the list holds for another tenant', () => {
    const chosen = chooseSender(
      { ...base, senders: [dflt], domains: [domain('acme.test', 'verified', B)] },
      env,
    );
    expect(chosen.via).toBe('fallback');
  });

  it('uses <subdomain>@FALLBACK_EMAIL_DOMAIN and PLATFORM_NAME when they are set', () => {
    const chosen = chooseSender(
      { ...base, senders: [], domains: [] },
      { ...env, fallbackDomain: 'mail.erp.test', platformName: 'Ledger' },
    );
    expect(chosen.from).toBe('"Acme Ltd via Ledger" <acme@mail.erp.test>');
  });

  it('reads the fallback text from the email catalog', () => {
    expect(emailText('fallback.senderName', 'en', { tenant: 'T', platform: 'P' })).toBe('T via P');
  });
});

describe('the fallback name', () => {
  it('has no quotes, angle brackets, backslashes or line breaks, and at most 60 characters', () => {
    const chosen = chooseSender(
      {
        ...base,
        tenantName: `"Evil" <ceo@bank.test>\r\nBcc: all@x.test\\ ${'y'.repeat(80)}`,
        senders: [],
        domains: [],
      },
      env,
    );
    const name = chosen.from.slice(1, chosen.from.indexOf('" <'));
    expect(name).not.toMatch(/["<>\\\r\n]/);
    expect(name.endsWith(' via ERP')).toBe(true);
    const tenantPart = name.slice(0, -' via ERP'.length);
    expect(Array.from(tenantPart).length).toBeLessThanOrEqual(60);
    expect(chosen.from.endsWith(' <platform@example.test>')).toBe(true);
    expect(chosen.from.match(/</g)).toHaveLength(1);
  });

  it('cleanName keeps ordinary text and cuts by characters', () => {
    expect(cleanName('  Café   Müller  ', 60)).toBe('Café Müller');
    expect(cleanName('é'.repeat(70), 60)).toBe('é'.repeat(60));
  });

  it('uses the subdomain when nothing of the name is left', () => {
    const chosen = chooseSender({ ...base, tenantName: '"<>"', senders: [], domains: [] }, env);
    expect(chosen.from).toBe('"acme via ERP" <platform@example.test>');
  });
});

describe('the reply address', () => {
  const own = sender({ id: 'own', isDefault: true, replyTo: 'sender-reply@acme.test' });
  const input = { ...base, senders: [own], domains: [domain('acme.test', 'verified')] };

  it("is the message's, else the sender's, else the settings'", () => {
    const settingsReplyTo = 'settings@acme.test';
    expect(chooseSender({ ...input, replyTo: 'msg@acme.test', settingsReplyTo }, env).replyTo).toBe(
      'msg@acme.test',
    );
    expect(chooseSender({ ...input, settingsReplyTo }, env).replyTo).toBe('sender-reply@acme.test');
    expect(
      chooseSender({ ...input, senders: [{ ...own, replyTo: null }], settingsReplyTo }, env)
        .replyTo,
    ).toBe(settingsReplyTo);
    // The fallback has no sender reply address.
    expect(chooseSender({ ...input, domains: [], settingsReplyTo }, env).replyTo).toBe(
      settingsReplyTo,
    );
    expect(chooseSender({ ...input, domains: [] }, env).replyTo).toBeNull();
  });

  it('plausibleAddress takes one address and nothing else', () => {
    expect(plausibleAddress('a@b.test')).toBe(true);
    for (const bad of [
      '',
      'a',
      '@b',
      'a@',
      'a@b@c',
      'a b@c',
      '<a@b>',
      'a@b\n',
      `${'x'.repeat(250)}@b.test`,
    ]) {
      expect(plausibleAddress(bad), bad).toBe(false);
    }
  });
});

describe('no name can inject a header (T09CS13, design 2.25)', () => {
  // Quotes, angle brackets, backslashes, CR, LF, the C1 controls with U+0085 NEXT LINE, and the
  // Unicode line and paragraph separators.
  const hostile = `A"cme\\ <x@evil.test>\r\nBcc: all@evil.test\u0085To: b@evil.test\u2028C\u2029D\u000bE\u000cF\u009bG`;
  // biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are looked for
  const breaks = /["<>\\\r\n\u0000-\u001f\u007f-\u009f\u2028\u2029]/;

  it("cleans an own sender's display name as it goes into from", () => {
    const own = sender({ id: 'own', isDefault: true, displayName: hostile });
    const chosen = chooseSender(
      { ...base, senders: [own], domains: [domain('acme.test', 'verified')] },
      env,
    );
    expect(chosen.via).toBe('own');
    expect(chosen.from.endsWith('" <hello@acme.test>')).toBe(true);
    const name = chosen.from.slice(1, -'" <hello@acme.test>'.length);
    expect(name).not.toMatch(breaks);
    expect(chosen.from.match(/"/g)).toHaveLength(2);
    expect(chosen.from.match(/</g)).toHaveLength(1);
  });

  it('cleans the tenant name of the fallback and the platform name the same way', () => {
    const chosen = chooseSender(
      { ...base, tenantName: hostile, senders: [], domains: [] },
      { ...env, platformName: hostile },
    );
    expect(chosen.via).toBe('fallback');
    const name = chosen.from.slice(1, chosen.from.indexOf('" <'));
    expect(name).not.toMatch(breaks);
    expect(chosen.from.match(/"/g)).toHaveLength(2);
    expect(chosen.from.match(/</g)).toHaveLength(1);
  });

  it('cleanName removes every line break and control character, U+0085 included', () => {
    for (const c of ['\r', '\n', '\u000b', '\u000c', '\u0085', '\u009b', '\u2028', '\u2029']) {
      expect(cleanName(`a${c}b`, 60), JSON.stringify(c)).toBe('a b');
    }
  });

  it('a reply address with a Unicode line break is not plausible, so it is never used', () => {
    for (const bad of ['a@b.test\u0085', 'a\u2028@b.test', 'a@b\u2029.test', 'a\u009b@b.test']) {
      expect(plausibleAddress(bad), JSON.stringify(bad)).toBe(false);
    }
    const own = sender({
      id: 'own',
      isDefault: true,
      replyTo: 'r@acme.test\u0085Bcc: x@evil.test',
    });
    const chosen = chooseSender(
      {
        ...base,
        senders: [own],
        domains: [domain('acme.test', 'verified')],
        replyTo: 'm@acme.test\u2028',
        settingsReplyTo: 'settings@acme.test',
      },
      env,
    );
    expect(chosen.replyTo).toBe('settings@acme.test');
  });
});

describe('plausibleAddress and control characters', () => {
  it('refuses an address with any control character', () => {
    for (const bad of ['a\u0000@b.test', 'a@b\u0007.test', 'a@b.test\u007f', 'a\t@b.test']) {
      expect(plausibleAddress(bad), JSON.stringify(bad)).toBe(false);
    }
    expect(plausibleAddress('Ann.O+tag@b-c.test')).toBe(true);
  });
});

describe('through sendEmail, per tenant', () => {
  let a: { tenantId: string; subdomain: string };
  let b: { tenantId: string; subdomain: string };
  const aDomain = `a-${RUN}.example.test`;
  const aPending = `ap-${RUN}.example.test`;
  const bDomain = `b-${RUN}.example.test`;

  beforeAll(async () => {
    [a, b] = await Promise.all([tenant('sa'), tenant('sb')]);
    await domainOf(a.tenantId, aDomain, 'verified');
    await domainOf(a.tenantId, aPending, 'pending');
    await domainOf(b.tenantId, bDomain, 'verified');
  }, 60_000);
  afterAll(async () => {
    await dropTenant(a?.tenantId);
    await dropTenant(b?.tenantId);
  });
  beforeEach(freshEnv);
  afterEach(restoreEnv);

  it("A's sender row naming B's verified domain is never used; A's own verified one is", async () => {
    const onB = await addSender(a.tenantId, {
      localPart: 'ceo',
      domain: bDomain,
      displayName: 'B CEO',
    });
    const pending = await addSender(a.tenantId, {
      localPart: 'p',
      domain: aPending,
      displayName: 'P',
    });
    const to = address();
    for (const senderId of [onB, pending]) {
      const result = await sendEmail({
        ...content(to),
        tenant: { id: a.tenantId, audience: 'external', kind: 'workflow', senderId },
      });
      const row = (await messageRows(a.tenantId)).find((r) => r.id === result.messageId);
      expect(row).toMatchObject({ via: 'fallback', sender: 'platform@example.test' });
    }
    const mine = await addSender(a.tenantId, {
      localPart: 'billing',
      domain: aDomain,
      displayName: 'A Billing',
      replyTo: 'accounts@example.test',
    });
    const result = await sendEmail({
      ...content(to),
      tenant: { id: a.tenantId, audience: 'external', kind: 'invoice', senderId: mine },
    });
    const row = (await messageRows(a.tenantId)).find((r) => r.id === result.messageId);
    expect(row).toMatchObject({ via: 'own', sender: `billing@${aDomain}` });
    const inbox = await readFakeInbox(to);
    expect(inbox.map((m) => m.from)).toEqual([
      `"Test ${a.subdomain} via ERP" <platform@example.test>`,
      `"Test ${a.subdomain} via ERP" <platform@example.test>`,
      `"A Billing" <billing@${aDomain}>`,
    ]);
    expect(inbox.at(-1)?.replyTo).toBe('accounts@example.test');
    // B's mail never goes from A's domain either.
    const fromB = await sendEmail({
      ...content(to),
      tenant: { id: b.tenantId, audience: 'member', kind: 'invitation', senderId: mine },
    });
    expect((await messageRows(b.tenantId)).find((r) => r.id === fromB.messageId)).toMatchObject({
      via: 'fallback',
    });
  });

  it("takes the tenant's reply setting when neither the message nor the sender has one", async () => {
    await setReplyTo(b.tenantId, 'office@example.test');
    const to = address();
    await sendEmail({
      ...content(to),
      tenant: { id: b.tenantId, audience: 'member', kind: 'invitation' },
    });
    await sendEmail({
      ...content(to),
      replyTo: 'me@example.test',
      tenant: { id: b.tenantId, audience: 'member', kind: 'invitation' },
    });
    expect((await readFakeInbox(to)).map((m) => m.replyTo)).toEqual([
      'office@example.test',
      'me@example.test',
    ]);
  });

  it('uses <subdomain>@FALLBACK_EMAIL_DOMAIN when it is set', async () => {
    vi.stubEnv('FALLBACK_EMAIL_DOMAIN', 'mail.erp.test');
    vi.stubEnv('PLATFORM_NAME', 'Ledger');
    const to = address();
    await sendEmail({
      ...content(to),
      tenant: { id: b.tenantId, audience: 'member', kind: 'invitation' },
    });
    expect((await readFakeInbox(to))[0]?.from).toBe(
      `"Test ${b.subdomain} via Ledger" <${b.subdomain}@mail.erp.test>`,
    );
  });
});
