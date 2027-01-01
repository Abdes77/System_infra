// The modules that keep their settings themselves (design part 60, 4.6; autobuild/SPEC.md Q60.63): what
// `pick` reads goes back through `input` as it came, members of a newer server included, in every
// place. Without the contract's schemas, whose objects are strict: packages/server/test/
// settings-module/bound-modules.test.ts holds the declarations to those.
import { validateSetting } from '@erp/settings-registry';
import { describe, expect, it } from 'vitest';
import { BOUND_SETTINGS } from '../src/settings/index.ts';
import {
  answersOf,
  BOUND_NAMES,
  type BoundName,
  type Doc,
  documents,
  freeze,
  unchanged,
  WEEKDAYS,
} from './bound-documents.ts';

const declared = (name: BoundName) => {
  const found = BOUND_SETTINGS.find(({ module }) => module === name);
  if (!found) throw new Error(`${name} is not declared`);
  return found;
};
/** The input of an answer, with `changes` made to the values that were read. */
const inputOf = (name: BoundName, answer: Doc, changes: Doc = {}): Doc => {
  const { read, write } = declared(name).spec;
  const { values, version } = read.pick(answer);
  return write.input({ ...values, ...changes }, version, {}, answer) as Doc;
};
const at = (input: unknown, place: string): unknown =>
  place.split('.').reduce((node, name) => (node as Doc)[name], input);

it('the three modules, each with its page, its two procedures and its settings', () => {
  const list = BOUND_SETTINGS.map(({ module, spec, settings }) => [
    module,
    spec.page,
    spec.read.procedure,
    spec.write.procedure,
    settings.map(({ key }) => key).join(' '),
  ]);
  expect(list).toEqual([
    ['device', '/settings/device', 'device.settingsGet', 'device.settingsSet', 'mode'],
    ['email', '/settings/email', 'emailSettings.get', 'emailSettings.set', 'reply_to alert_email'],
    [
      'schedule',
      '/settings/scheduling',
      'schedule.settings.get',
      'schedule.settings.set',
      'time_zone meeting_minutes slot_step_minutes buffer_before_minutes buffer_after_minutes min_lead_hours max_days_ahead max_per_day weekly',
    ],
  ]);
});

describe.each(BOUND_NAMES)('%s: 500 answers of a newer server', (name) => {
  const made = documents(6063);
  const plain = made.many(500, made.answers[name]);
  const answers = plain.map((answer) => freeze(made.newer(answer)));

  it('have members nobody here knows, and the values are those of the answer without them', () => {
    const { pick } = declared(name).spec.read;
    expect(answers.filter((answer) => 'later0' in answer).length).toBeGreaterThan(100);
    answers.forEach((answer, i) => {
      const read = pick(answer);
      expect(read).toEqual(pick(plain[i]));
      // `canEdit` is left to the grant of the writing procedure.
      expect(read).not.toHaveProperty('canEdit');
      for (const setting of declared(name).settings) {
        const value = read.values[setting.key];
        expect(validateSetting(setting, value), setting.key).toEqual({ ok: true, value });
      }
    });
  });

  it('saved without a change: the same document', () => {
    for (const answer of answers) {
      expect(inputOf(name, answer)).toEqual(unchanged(name, answer));
    }
  });

  it('one value changed: another one at the place `paths` names, and nowhere else', () => {
    const { settings, spec } = declared(name);
    for (const answer of answers.slice(0, 100)) {
      for (const { key } of settings) {
        if (key === 'weekly') continue;
        const place = spec.write.paths[key] as string;
        const input = inputOf(name, answer, { [key]: 'changed' });
        expect(at(input, place), key).toBe('changed');
        const back = structuredClone(input);
        const parts = place.split('.');
        const last = parts.pop() as string;
        const parent = parts.length === 0 ? back : (at(back, parts.join('.')) as Doc);
        parent[last] = at(unchanged(name, answer), place);
        expect(back, key).toEqual(unchanged(name, answer));
      }
    }
  });
});

describe('email', () => {
  const [answer] = answersOf('email', 1, 1) as [Doc];

  it('no address is an empty text in the form and null in the procedure, spaces alone too', () => {
    const none = { ...answer, replyTo: null, alertEmail: null };
    expect(declared('email').spec.read.pick(none).values).toEqual({
      reply_to: '',
      alert_email: '',
    });
    expect(
      inputOf('email', { ...answer, replyTo: 'a@b' }, { reply_to: '', alert_email: ' ' }),
    ).toEqual({ replyTo: null, alertEmail: null, expectedVersion: answer.version });
  });

  it('sends no count and no pause', () => {
    expect(Object.keys(inputOf('email', answer))).toEqual([
      'replyTo',
      'alertEmail',
      'expectedVersion',
    ]);
  });
});

describe('the spans of a day keep what this browser does not know of them', () => {
  const A = { open: '08:00', close: '10:00', note: 'a' };
  const B = { open: '11:00', close: '12:00', note: 'b' };
  const C = { open: '13:00', close: '17:00', note: 'c' };
  const answer = freeze({
    version: 3,
    rules: { weekly: Object.fromEntries(WEEKDAYS.map((day) => [day, [A, B, C]])) },
  });
  const typed = ({ open, close }: Doc) => ({ open, close });
  const fresh = { open: '20:00', close: '21:00' };
  const mondayOf = (spans: Doc[]) => {
    const { weekly } = declared('schedule').spec.read.pick(answer).values as { weekly: Doc };
    const input = inputOf('schedule', answer, { weekly: { ...weekly, monday: spans } });
    expect(at(input, 'rules.weekly.tuesday')).toEqual([A, B, C]);
    return at(input, 'rules.weekly.monday');
  };

  it.each<[string, Doc[], Doc[]]>([
    ['the first one taken away', [B, C], [B, C]],
    ['moved', [C, A, B], [C, A, B]],
    ['one added at the end', [A, B, C, fresh], [A, B, C, fresh]],
    ['one added first', [fresh, A, B, C], [fresh, A, B, C]],
    ['the first one taken away and one added', [B, C, fresh], [B, C, fresh]],
    ['an end changed', [{ ...A, close: '10:30' }, B, C], [{ ...A, close: '10:30' }, B, C]],
    [
      'the first one taken away and an end of the next changed',
      [{ ...B, close: '12:30' }, C],
      [{ ...B, close: '12:30' }, C],
    ],
    ['both times changed', [A, { ...fresh, note: 'b' }, C], [A, { ...fresh, note: 'b' }, C]],
    ['all taken away', [], []],
  ])('%s', (_name, now, expected) => {
    expect(mondayOf(now.map(typed))).toEqual(expected);
  });
});
