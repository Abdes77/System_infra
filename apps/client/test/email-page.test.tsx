// The Email page of the client app (T09CS10): the DMARC advice per verdict, the provider's records
// with one copy button each, the paused banner only while paused, and a refusal code shown as its
// catalog text. The API is stubbed; the catalog is the real English one.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { I18nextProvider, initI18n } from '@erp/i18n';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { EmailPage } from '../src/views/settings/email';
import { emailProblem } from '../src/views/settings/email/common';
import { DmarcAdvice, DomainsTab, RecordsTable } from '../src/views/settings/email/domains';
import { LogTab } from '../src/views/settings/email/log';
import { SettingsTab } from '../src/views/settings/email/settings';
import { SuppressionsTab } from '../src/views/settings/email/suppressions';

const stub = vi.hoisted(() => ({
  me: {
    features: ['email.domains'] as string[],
    grants: { customize: true } as Record<string, boolean>,
  },
  settings: vi.fn(),
  settingsSet: vi.fn(),
  logList: vi.fn(),
  suppCheck: vi.fn(),
  suppRemove: vi.fn(),
  domainsList: vi.fn(),
  domainsAdd: vi.fn(),
  domainsRemove: vi.fn(),
}));

vi.mock('../src/api', async () => {
  const { queryOptions } = await import('@tanstack/react-query');
  return {
    errorCode: (e: unknown) => (e as { code?: string } | null)?.code,
    meQuery: () => queryOptions({ queryKey: ['me'], queryFn: async () => stub.me }),
    // Read when the device module loads (`src/page-data.ts` imports it since TDSNS14a).
    configQuery: () => queryOptions({ queryKey: ['config'], queryFn: async () => null }),
    brandingQuery: () => queryOptions({ queryKey: ['branding'], queryFn: async () => null }),
    onAppEvent: () => () => {},
    api: {
      emailSettings: { get: stub.settings, set: stub.settingsSet, sendTest: vi.fn() },
      emailDomains: {
        list: stub.domainsList,
        add: stub.domainsAdd,
        check: vi.fn(),
        remove: stub.domainsRemove,
      },
      emailSenders: { list: vi.fn(async () => ({ items: [] })) },
      emailLog: { list: stub.logList },
      emailSuppressions: { check: stub.suppCheck, remove: stub.suppRemove },
    },
  };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const en = JSON.parse(readFileSync(join(process.cwd(), 'packages/i18n/locales/en.json'), 'utf8'));
const i18n = await initI18n({
  lang: 'en',
  fetcher: async () => ({ ok: true, json: async () => en }),
  loadPath: '/locales/{{lng}}.json',
});

type Domain = Parameters<typeof DmarcAdvice>[0]['domain'];
const domain = (over: Partial<Domain> = {}): Domain => ({
  domain: 'acme.com',
  status: 'pending',
  records: [],
  dmarc: null,
  verifiedAt: null,
  checkedAt: null,
  failedSince: null,
  ...over,
});

let host: HTMLElement;
let root: Root;

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  stub.me = { features: ['email.domains'], grants: { customize: true } };
  stub.domainsList.mockReset();
  stub.domainsAdd.mockReset();
  stub.settings.mockReset();
  stub.settingsSet.mockReset();
  stub.logList.mockReset();
  stub.logList.mockResolvedValue({ items: [], nextCursor: null });
  stub.suppCheck.mockReset();
  stub.suppRemove.mockReset();
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

async function render(node: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => {
    root.render(
      <I18nextProvider i18n={i18n}>
        <QueryClientProvider client={client}>{node}</QueryClientProvider>
      </I18nextProvider>,
    );
  });
  await settle();
}

async function settle() {
  for (let i = 0; i < 4; i++) await act(async () => new Promise((r) => setTimeout(r, 0)));
}

const text = () => host.textContent ?? '';

describe('DMARC advice', () => {
  it('suggests p=none, with a copy button, when the record is missing', async () => {
    await render(<DmarcAdvice domain={domain({ dmarc: 'missing' })} />);
    const box = host.querySelector('[data-slot="dmarc-advice"]');
    expect(box?.getAttribute('data-verdict')).toBe('missing');
    expect(text()).toContain('v=DMARC1; p=none');
    expect(host.querySelectorAll('[data-slot="copy-button"]')).toHaveLength(1);
  });

  it('points a monitoring policy to quarantine once mail is clean', async () => {
    await render(<DmarcAdvice domain={domain({ dmarc: 'none' })} />);
    expect(text()).toContain('p=quarantine');
    expect(text()).not.toContain('v=DMARC1; p=none');
    expect(host.querySelectorAll('[data-slot="copy-button"]')).toHaveLength(0);
  });

  for (const verdict of ['quarantine', 'reject'] as const) {
    it(`asks for no change when the policy is ${verdict}`, async () => {
      await render(<DmarcAdvice domain={domain({ dmarc: verdict })} />);
      expect(text()).toContain('Nothing to change');
      expect(text()).not.toContain('p=none');
      expect(host.querySelectorAll('[data-slot="copy-button"]')).toHaveLength(0);
    });
  }

  it('asks to fix an invalid record, and says nothing before the first check', async () => {
    await render(<DmarcAdvice domain={domain({ dmarc: 'invalid' })} />);
    expect(text()).toContain('Fix it');
    await render(<DmarcAdvice domain={domain({ dmarc: null })} />);
    expect(text()).toContain('has not been checked yet');
  });
});

describe('records', () => {
  it('shows every record with its status and one copy button each, and announces the copy', async () => {
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    await render(
      <RecordsTable
        domain={domain({
          records: [
            { type: 'TXT', name: 'resend._domainkey.acme.com', value: 'p=KEY', status: 'pending' },
            {
              type: 'MX',
              name: 'send.acme.com',
              value: 'feedback.example',
              priority: 10,
              status: 'verified',
            },
            {
              type: 'TXT',
              name: 'send.acme.com',
              value: 'v=spf1 include:x ~all',
              status: 'pending',
            },
          ],
        })}
      />,
    );
    expect(host.querySelectorAll('[data-slot="email-record"]')).toHaveLength(3);
    const buttons = host.querySelectorAll<HTMLButtonElement>('[data-slot="copy-button"]');
    expect(buttons).toHaveLength(3);
    expect(host.querySelectorAll('th')).toHaveLength(6);
    expect(host.querySelectorAll('[data-slot="record-status"]')[1]?.textContent).toBe('verified');
    for (const b of buttons) expect(b.getAttribute('aria-label')).toBeTruthy();
    await act(async () => buttons[1]?.click());
    await settle();
    expect(writeText).toHaveBeenCalledWith('feedback.example');
    expect(host.querySelectorAll('[data-slot="copy-status"]')[1]?.textContent).toBe('Copied');
    expect(host.querySelectorAll('[data-slot="copy-status"]')[0]?.textContent).toBe('');
  });
});

describe('paused banner', () => {
  const base = {
    replyTo: null,
    alertEmail: null,
    today: { external: 12, limit: 2000 },
    held30d: 3,
    limited30d: 1,
    version: 0,
  };

  it('is absent while mail is not paused, and shows the counts', async () => {
    stub.settings.mockResolvedValue({ ...base, paused: null });
    await render(<SettingsTab />);
    expect(host.querySelector('[data-slot="paused-banner"]')).toBeNull();
    expect(host.querySelector('[data-slot="today-count"]')?.textContent).toBe('12 of 2000');
    expect(host.querySelector('[data-slot="held-count"]')?.textContent).toBe('3');
    expect(host.querySelector('[data-slot="limited-count"]')?.textContent).toBe('1');
  });

  it('shows the reason while paused', async () => {
    stub.settings.mockResolvedValue({
      ...base,
      paused: { at: '2026-12-01T10:00:00.000Z', reason: 'bounce_rate' },
    });
    await render(<SettingsTab />);
    const banner = host.querySelector('[data-slot="paused-banner"]');
    expect(banner?.getAttribute('data-reason')).toBe('bounce_rate');
    expect(banner?.textContent).toContain('too many messages bounced');
  });
});

describe('errors', () => {
  it('maps a code of the API to its catalog key', () => {
    const refusal = (code: string, data: unknown) => ({ code, data });
    expect(emailProblem(refusal('VALIDATION', { issues: [{ code: 'reserved_domain' }] }))).toBe(
      'reserved_domain',
    );
    expect(emailProblem(refusal('CONFLICT', { reason: 'stale_version' }))).toBe('stale_version');
    expect(emailProblem(refusal('NOT_FOUND', {}))).toBe('not_found');
    expect(emailProblem(refusal('VALIDATION', { issues: [{ code: 'surprise' }] }))).toBe('generic');
    expect(emailProblem(new Error('x'))).toBe('generic');
  });

  it('shows the text of a refused domain', async () => {
    stub.domainsList.mockResolvedValue({ items: [], limit: 3 });
    stub.domainsAdd.mockRejectedValue({
      code: 'VALIDATION',
      data: { issues: [{ code: 'reserved_domain', path: ['domain'] }] },
    });
    await render(<DomainsTab />);
    const input = host.querySelector<HTMLInputElement>('#email-domain-name');
    expect(input).not.toBeNull();
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      setter?.call(input, 'app.example.com');
      input?.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => host.querySelector('form')?.requestSubmit());
    await settle();
    expect(stub.domainsAdd).toHaveBeenCalledWith({ domain: 'app.example.com' });
    expect(host.querySelector('[data-slot="email-error"]')?.textContent).toBe(
      'That domain belongs to the platform. Use your own domain.',
    );
  });
});

describe('removing a domain', () => {
  const button = (name: string, among: ParentNode = document) =>
    [...among.querySelectorAll('button')].find((b) => b.textContent === name);

  it('keeps the buttons off until the list was read again', async () => {
    stub.domainsList.mockResolvedValueOnce({ items: [domain()], limit: 3 });
    stub.domainsRemove.mockResolvedValue({});
    let answer: (list: object) => void = () => {};
    stub.domainsList.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    await render(<DomainsTab />);
    await act(async () => button('Remove', host)?.click());
    const dialog = document.querySelector('[role="dialog"]') as HTMLElement;
    await act(async () => button('Remove', dialog)?.click());
    await settle();
    expect(stub.domainsRemove).toHaveBeenCalledWith({ domain: 'acme.com' });
    // Removed, and the old list is still shown: a second removal must wait.
    expect(button('Check now', host)?.disabled).toBe(true);
    await act(async () => answer({ items: [domain({ domain: 'other.com' })], limit: 3 }));
    await settle();
    expect(host.querySelector('[data-domain="acme.com"]')).toBeNull();
    expect(button('Check now', host)?.disabled).toBe(false);
  });
});

describe('the page', () => {
  it('opens on the Domains tab for an administrator with the feature', async () => {
    stub.domainsList.mockResolvedValue({ items: [domain({ dmarc: 'missing' })], limit: 3 });
    await render(<EmailPage />);
    expect(host.querySelector('h1')?.textContent).toBe('Email');
    expect(host.querySelectorAll('[role="tab"]')).toHaveLength(5);
    expect(host.querySelector('[data-domain="acme.com"]')).not.toBeNull();
  });

  it('gives the not-found page without the feature or the grant', async () => {
    stub.me = { features: [], grants: { customize: true } };
    await render(<EmailPage />);
    expect(host.querySelector('#email-title')).toBeNull();
    stub.me = { features: ['email.domains'], grants: { customize: false } };
    await render(<EmailPage />);
    expect(host.querySelector('#email-title')).toBeNull();
    expect(stub.domainsList).not.toHaveBeenCalled();
  });
});

async function type(selector: string, value: string) {
  const input = host.querySelector<HTMLInputElement>(selector);
  expect(input).not.toBeNull();
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    setter?.call(input, value);
    input?.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

describe('saving the addresses (review)', () => {
  const base = {
    replyTo: null,
    alertEmail: null,
    paused: null,
    today: { external: 0, limit: 2000 },
    held30d: 0,
    limited30d: 0,
  };

  it('still says "saved" after the settings reload with the new version', async () => {
    stub.settings.mockResolvedValueOnce({ ...base, version: 0 });
    stub.settings.mockResolvedValue({ ...base, replyTo: 'help@acme.com', version: 1 });
    stub.settingsSet.mockResolvedValue({ version: 1 });
    await render(<SettingsTab />);
    await type('#email-reply-to', 'help@acme.com');
    await act(async () => host.querySelector('form')?.requestSubmit());
    await settle();
    expect(stub.settingsSet).toHaveBeenCalledWith({
      replyTo: 'help@acme.com',
      alertEmail: null,
      expectedVersion: 0,
    });
    expect(stub.settings).toHaveBeenCalledTimes(2);
    expect(host.querySelector<HTMLInputElement>('#email-reply-to')?.value).toBe('help@acme.com');
    expect(host.querySelector('[data-slot="settings-saved"]')?.textContent).toBe(
      'The addresses were saved.',
    );
  });

  it('reloads on stale_version and still shows why', async () => {
    stub.settings.mockResolvedValueOnce({ ...base, version: 0 });
    stub.settings.mockResolvedValue({ ...base, alertEmail: 'ops@acme.com', version: 4 });
    stub.settingsSet.mockRejectedValue({ code: 'CONFLICT', data: { reason: 'stale_version' } });
    await render(<SettingsTab />);
    await type('#email-reply-to', 'help@acme.com');
    await act(async () => host.querySelector('form')?.requestSubmit());
    await settle();
    expect(stub.settings).toHaveBeenCalledTimes(2);
    expect(host.querySelector<HTMLInputElement>('#email-alert')?.value).toBe('ops@acme.com');
    expect(host.querySelector('[data-slot="email-error"]')?.getAttribute('data-problem')).toBe(
      'stale_version',
    );
    expect(host.querySelector('[data-slot="settings-saved"]')).toBeNull();
  });
});

describe('the log (review)', () => {
  it('says it could not load, not that a change was not saved, on a plain failure', async () => {
    stub.logList.mockRejectedValue(new Error('network'));
    await render(<LogTab />);
    expect(text()).toContain('This could not be loaded.');
    expect(text()).not.toContain('The change was not saved');
  });

  it('shows the text of a refused cursor', async () => {
    stub.logList.mockRejectedValue({
      code: 'VALIDATION',
      data: { issues: [{ code: 'invalid_cursor', path: ['cursor'] }] },
    });
    await render(<LogTab />);
    expect(host.querySelector('[data-slot="email-error"]')?.getAttribute('data-problem')).toBe(
      'invalid_cursor',
    );
  });
});

describe('suppressions (review)', () => {
  it('clears a failed lift when another address is checked', async () => {
    stub.suppCheck.mockResolvedValue({ suppressed: true, reason: 'bounce', at: null });
    stub.suppRemove.mockRejectedValue({ code: 'FORBIDDEN' });
    await render(<SuppressionsTab />);
    await type('#email-suppression-address', 'a@x.com');
    await act(async () => host.querySelector('form')?.requestSubmit());
    await settle();
    const lift = [...host.querySelectorAll('button')].find(
      (b) => b.textContent === 'Lift the suppression',
    );
    await act(async () => lift?.click());
    await settle();
    expect(host.querySelector('[data-slot="email-error"]')?.getAttribute('data-problem')).toBe(
      'forbidden',
    );
    await type('#email-suppression-address', 'b@x.com');
    await act(async () => host.querySelector('form')?.requestSubmit());
    await settle();
    expect(stub.suppCheck).toHaveBeenLastCalledWith({ address: 'b@x.com' });
    expect(host.querySelector('[data-slot="email-error"]')).toBeNull();
  });
});
