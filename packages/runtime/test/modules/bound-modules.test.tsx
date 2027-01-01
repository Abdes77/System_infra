// The modules that keep their settings themselves, drawn by the block `settings` from the shipped
// catalogue and the shipped declarations (design part 60, 4.6; autobuild/SPEC.md Q60.63). The
// procedures are a stand-in that keeps one document a module and writes down what it is sent: that is
// what was read, but for the change somebody typed, members of a newer server included.
import {
  BlockBoundary,
  BlockRuntimeContext,
  createRegistry,
  registerStandardBlocks,
  type SettingsAccess,
  useBlockRuntime,
  useModuleSettings,
} from '@erp/blocks';
import { I18nextProvider, initI18n } from '@erp/i18n';
import { draftOf, valueOf as readDraft } from '@erp/ui/setting-field';
import type { QueryClient } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { settingsBlock } from '../../../blocks/src/blocks/settings/definition.ts';
import en from '../../../i18n/locales/en.json';
import { BOUND_SETTINGS } from '../../../module-registry/src/settings/index.ts';
import {
  BOUND_NAMES,
  type BoundName,
  type Doc,
  documents,
  freeze,
  unchanged,
} from '../../../module-registry/test/bound-documents.ts';
import { createRuntimeQueryClient, type RuntimeApi, RuntimeDataProvider } from '../../src/index.ts';
import { FakeApiError, fakeApi, meOf } from '../data/helpers.tsx';
import { settle } from '../render/helpers.tsx';

const specOf = (name: BoundName) => {
  const found = BOUND_SETTINGS.find(({ module }) => module === name);
  if (!found) throw new Error(`${name} is not declared`);
  return found;
};

// ---------- the procedures ----------

const READS: Record<string, BoundName> = {
  'device.settingsGet': 'device',
  'emailSettings.get': 'email',
  'schedule.settings.get': 'schedule',
};
const WRITES: Record<string, BoundName> = {
  'device.settingsSet': 'device',
  'emailSettings.set': 'email',
  'schedule.settings.set': 'schedule',
};
let stored: Record<BoundName, Doc>;
let sent: [string, Doc][];
const lastSent = (): Doc => {
  const last = sent.at(-1);
  if (!last) throw new Error('nothing was sent');
  return last[1];
};
/** The next write fails with it. */
let refusal: Error | null;
const copy = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

const api = Object.assign(fakeApi().api, {
  me: {
    get: async () => ({
      ...meOf({ user: 'u1', version: 1 }),
      features: ['core', 'blocks.general', 'device.copy', 'email.domains', 'schedule.core'],
      grants: { customize: true },
      stage: 'ok',
    }),
  },
  call: async (procedure: string, input: unknown) => {
    const read = READS[procedure];
    if (read) return copy(stored[read]);
    const name = WRITES[procedure];
    if (!name) throw new FakeApiError('NOT_FOUND');
    const got = copy(input as Doc);
    sent.push([procedure, got]);
    if (refusal) {
      const error = refusal;
      refusal = null;
      throw error;
    }
    const { expectedVersion, ...values } = got;
    if (name !== 'device' && expectedVersion !== stored[name].version) {
      throw new FakeApiError('CONFLICT', { reason: 'version' });
    }
    const version = (stored[name].version as number) + 1;
    stored[name] = { ...stored[name], ...values, ...(name === 'device' ? {} : { version }) };
    return name === 'email' ? { version } : copy(stored[name]);
  },
}) as unknown as RuntimeApi;

// ---------- the page ----------

const i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => en }) });
const registry = createRegistry();
registerStandardBlocks(registry);
let access: SettingsAccess;

function Page({ module }: { module: BoundName }) {
  const runtime = useBlockRuntime('Page');
  const scope = { user: { id: 'u1' }, now: '2026-12-01T08:00:00.000Z', page: {}, vars: {} };
  return (
    <BlockRuntimeContext.Provider
      value={
        {
          ...runtime,
          usePageScope: () => ({ pageId: 'p', scope, recordTypes: [], setVariable() {} }),
        } as never
      }
    >
      <BlockBoundary
        registry={registry}
        node={{
          id: '0190a2c4-0000-7000-8000-0000000000c1',
          type: 'settings',
          v: 1,
          settings: { module: { value: module } },
        }}
        emit={() => {}}
      />
      <Access module={module} />
    </BlockRuntimeContext.Provider>
  );
}
/** What the block has too: its button saves only what was changed. */
function Access({ module }: { module: BoundName }) {
  access = useModuleSettings(module);
  return null;
}

let host: HTMLElement;
let root: Root;
let client: QueryClient;
const begin = () => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  client = createRuntimeQueryClient({ poll: false });
  sent = [];
  refusal = null;
};
const end = async () => {
  await act(async () => root.unmount());
  host.remove();
};
const open = async (module: BoundName, document: Doc) => {
  stored = { ...stored, [module]: copy(document) };
  await act(async () =>
    root.render(
      <I18nextProvider i18n={i18n}>
        <RuntimeDataProvider api={api} queryClient={client}>
          <Page module={module} />
        </RuntimeDataProvider>
      </I18nextProvider>,
    ),
  );
  await settle();
};
const field = (rest: string) => {
  const found = document.getElementById(`module-setting-${rest}`);
  if (!found) throw new Error(`no field ${rest}`);
  return found as HTMLInputElement;
};
const type = (element: HTMLInputElement, value: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(element, value);
    element.dispatchEvent(new Event('input', { bubbles: true }));
  });
const click = async (element: HTMLElement | null | undefined) => {
  if (!element) throw new Error('nothing to click');
  await act(async () => element.click());
  await settle();
};
const enter = (element: HTMLElement | undefined) =>
  act(async () => {
    element?.focus();
    element?.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
    );
  });
const pick = async (trigger: HTMLElement, option: string) => {
  await enter(trigger);
  await settle();
  const options = [...document.querySelectorAll<HTMLElement>('[role="option"]')];
  await enter(options.find((one) => one.textContent === option));
  await settle();
};
const save = () =>
  click([...host.querySelectorAll('button')].find((one) => one.textContent === 'Save'));
const note = () => host.querySelector('[data-slot="setting-note"]')?.textContent;

beforeAll(async () => {
  await settingsBlock.component();
  await import('../../src/data/module-settings/access.ts');
});
beforeEach(() => {
  stored = { device: {}, email: {}, schedule: {} };
  begin();
});
afterEach(end);

/** One change somebody makes to an answer: by hand, and in what is then sent. */
const CHANGE: Record<BoundName, (answer: Doc) => { type(): Promise<void>; to: Doc }> = {
  device: ({ mode }) => {
    const [to, label] =
      mode === 'memory' ? ['device', en.device.copy] : ['memory', en.device.nothing];
    return { type: () => pick(field('mode'), label as string), to: { mode: to } };
  },
  email: () => ({
    type: () => type(field('alert_email'), 'new@example.test'),
    to: { alertEmail: 'new@example.test' },
  }),
  schedule: ({ rules }) => {
    const days = (rules as Doc).maxDaysAhead === 21 ? 22 : 21;
    return {
      type: () => type(field('max_days_ahead'), String(days)),
      to: { rules: { ...(rules as Doc), maxDaysAhead: days } },
    };
  },
};
/** The inputs of a module as the person sees them. */
const shown = (name: BoundName, answer: Doc): void => {
  if (name === 'device') {
    const word = answer.mode === 'memory' ? en.device.nothing : en.device.copy;
    expect(field('mode').textContent).toBe(word);
  } else if (name === 'email') {
    expect(field('reply_to').value).toBe(answer.replyTo ?? '');
    expect(field('alert_email').value).toBe(answer.alertEmail ?? '');
  } else {
    const rules = answer.rules as Doc & { weekly: Record<string, Doc[]> };
    expect(field('time_zone').value).toBe(rules.timeZone);
    expect(field('meeting_minutes').value).toBe(String(rules.meetingMinutes));
    expect(field('max_per_day-none').getAttribute('aria-checked')).toBe(
      String(rules.maxPerDay === null),
    );
    const times = [...host.querySelectorAll<HTMLInputElement>('input[type="time"]')];
    const { monday, tuesday, wednesday, thursday, friday, saturday, sunday } = rules.weekly;
    const days = [monday, tuesday, wednesday, thursday, friday, saturday, sunday];
    expect(times.map(({ value }) => value)).toEqual(
      days.flatMap((spans) => (spans ?? []).flatMap(({ open, close }) => [open, close])),
    );
  }
};

describe.each(BOUND_NAMES)('%s', (name) => {
  const made = documents(6064);
  const answers = made.many(500, (at) => {
    const answer = made.answers[name]();
    // Every other one comes from a newer server than this browser.
    return freeze(at % 2 === 0 ? answer : made.newer(answer));
  });

  it('500 answers through pick, the drafts of the fields and input: what was read', () => {
    const { settings, spec } = specOf(name);
    for (const answer of answers) {
      const { values, version } = spec.read.pick(answer);
      const typed = settings.map(({ key, field: { description } }) => {
        const read = readDraft(
          description,
          draftOf(description, values[key], () => 2),
          () => 2,
        );
        expect(read, key).toEqual({ ok: true, value: values[key] });
        return [key, read.ok ? read.value : undefined];
      });
      const input = spec.write.input(Object.fromEntries(typed), version, {}, answer);
      expect(input).toEqual(unchanged(name, answer));
    }
  });

  it('20 of them drawn whole, saved without a change and after one', async () => {
    const { spec } = specOf(name);
    for (const answer of answers.slice(0, 20)) {
      await end();
      begin();
      await open(name, answer);
      shown(name, answer);
      expect(host.querySelector('[role="alert"]')).toBeNull();
      await act(async () => {
        await access.saveAll?.({}, { version: access.version });
      });
      await settle();
      expect(sent).toEqual([[spec.write.procedure, unchanged(name, answer)]]);

      const now = copy(stored[name]);
      const change = CHANGE[name](now);
      await change.type();
      await save();
      expect(note()).toBe(en.shell.moduleSettings.saved);
      expect(sent.slice(1)).toEqual([
        [spec.write.procedure, { ...unchanged(name, now), ...change.to }],
      ]);
    }
  }, 60_000);
});

describe('the words', () => {
  it.each<[BoundName, string, string[]]>([
    ['device', en.device.title, [en.device.choices, en.device.intro]],
    ['email', en.email.title, [en.email.settings.replyTo, en.email.settings.alertEmailHelp]],
    [
      'schedule',
      en.meetings.settings.title,
      [
        en.meetings.settings.zone.label,
        en.meetings.settings.limits.noLimit,
        en.meetings.settings.hours.from,
        'Monday',
        'Sunday',
      ],
    ],
  ])('%s is named as its page is, and has the words of that page', async (name, title, words) => {
    const made = documents(3);
    const answer = made.answers[name]();
    const day = [{ open: '09:00', close: '16:00' }];
    const { weekly } = (answer.rules ?? {}) as { weekly?: Doc };
    await open(
      name,
      weekly
        ? { ...answer, rules: { ...(answer.rules as Doc), weekly: { ...weekly, monday: day } } }
        : answer,
    );
    expect(host.querySelector('h2')?.textContent).toBe(title);
    for (const word of words) expect(host.textContent).toContain(word);
    // A key without its text would be shown as the key.
    expect(host.textContent).not.toMatch(/(settings|card|moduleSettings)\.[a-z]/);
  });
});

describe('the weekly hours', () => {
  const A = { open: '08:00', close: '10:00', note: 'a' };
  const B = { open: '11:00', close: '12:00', note: 'b' };
  const answer = () => {
    const made = documents(8).answers.schedule();
    const closed = ['tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
    const weekly = { monday: [A, B], ...Object.fromEntries(closed.map((day) => [day, []])) };
    return { ...made, rules: { ...(made.rules as Doc), weekly } };
  };
  const monday = () => field('weekly--monday');
  /** By place: the number in the id of a span is the list's own business. */
  const time = (span: number, side: 'open' | 'close') => {
    const all = monday().querySelectorAll<HTMLInputElement>('input[type="time"]');
    const found = all[span * 2 + (side === 'open' ? 0 : 1)];
    if (!found) throw new Error(`no ${side} of span ${span}`);
    return found;
  };
  const sentMonday = () => (lastSent().rules as { weekly: Doc }).weekly.monday;

  it('a span taken away, one changed and one added: the others keep what is not shown', async () => {
    await open('schedule', answer());
    await click(monday().querySelector<HTMLElement>('[data-action="remove"]'));
    await type(time(0, 'close'), '12:30');
    await save();
    expect(sentMonday()).toEqual([{ ...B, close: '12:30' }]);
    await click(monday().querySelector<HTMLElement>('[data-action="add"]'));
    await type(time(1, 'open'), '13:00');
    await type(time(1, 'close'), '14:00');
    await save();
    expect(sentMonday()).toEqual([
      { ...B, close: '12:30' },
      { open: '13:00', close: '14:00' },
    ]);
  });

  it('a refusal of the contract stands at the time it is about, one of the server at its rule', async () => {
    await open('schedule', answer());
    await type(time(1, 'close'), '10:30');
    refusal = new FakeApiError('BAD_REQUEST', {
      issues: [{ path: ['rules', 'weekly', 'monday', 1, 'close'], code: 'custom' }],
    });
    await save();
    const invalid = () =>
      [...host.querySelectorAll('input[aria-invalid="true"]')].map(({ id }) => id);
    expect(invalid()).toEqual([time(1, 'close').id]);

    await type(time(1, 'close'), '12:00');
    await type(field('time_zone'), 'Mars/Base');
    refusal = new FakeApiError('VALIDATION', {
      issues: [{ path: 'rules.timeZone', code: 'unknown time zone' }],
    });
    await save();
    expect(invalid()).toEqual(['module-setting-time_zone']);
    expect(field('time_zone').value).toBe('Mars/Base');
  });
});

describe('the two addresses', () => {
  it('an emptied one is sent as null, and a refused one says so at its field', async () => {
    const made = documents(5).answers.email();
    await open('email', { ...made, replyTo: 'a@b', alertEmail: null });
    await type(field('reply_to'), '');
    await save();
    expect(lastSent()).toMatchObject({ replyTo: null, alertEmail: null });
    await type(field('alert_email'), 'nobody');
    refusal = new FakeApiError('VALIDATION', {
      issues: [{ path: 'alertEmail', code: 'invalid_address' }],
    });
    await save();
    expect(field('alert_email').getAttribute('aria-invalid')).toBe('true');
    expect(field('reply_to').getAttribute('aria-invalid')).toBeNull();
  });
});
