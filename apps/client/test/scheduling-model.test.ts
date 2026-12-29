// The pure part of Settings, Scheduling (step TUI17S15a): each kind of field problem by the
// contract's schema, copying to the weekdays, typed values against newer stored ones and which
// refusals name their cause.
import { readFileSync } from 'node:fs';
import { defaultWeekly, scheduleRulesSchema, WEEKDAYS } from '@erp/api-contract/schedule';
import { describe, expect, it } from 'vitest';
import {
  afterSave,
  bindingTextKey,
  check,
  copyToWeekdays,
  type Form,
  formOf,
  heldOf,
  isDirty,
  issuesOf,
  keyOf,
  namesCause,
  problemOfIssue,
  refusalTextKey,
  spanOf,
  timeZones,
  withRead,
} from '../src/views/settings/scheduling/model';

const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8'));
const rules = scheduleRulesSchema.parse({});
const form = (): Form => formOf(rules);
const monday = (...spans: [string, string][]): Form => {
  const f = form();
  return { ...f, weekly: { ...f.weekly, monday: spans.map(([a, b]) => spanOf(a, b)) } };
};
const numbers = (over: Partial<Form['numbers']>): Form => {
  const f = form();
  return { ...f, numbers: { ...f.numbers, ...over }, noLimit: false };
};
const problems = (f: Form) => check(f).problems.map((p) => [p.path, p.key, p.params]);

describe('check', () => {
  it('gives back the stored rules as they are', () => {
    expect(check(form())).toEqual({ rules, problems: [] });
  });

  it('keeps what a newer server stored and this form does not know, at the rules and in a span', () => {
    const newer = {
      ...rules,
      cancelHours: 48,
      weekly: { ...rules.weekly, monday: [{ open: '09:00', close: '16:00', place: 'office' }] },
    } as typeof rules;
    expect(check(formOf(newer))).toEqual({ rules: newer, problems: [] });
    // A change of it by somebody else is a change of the stored rules.
    expect(keyOf(formOf(newer))).not.toBe(keyOf(formOf({ ...newer, cancelHours: 0 } as never)));
    const held = { ...heldOf({ rules: newer, version: 1 }) };
    const typed = { ...held, form: { ...held.form, timeZone: 'Asia/Tokyo' } };
    expect(withRead(typed, { rules: { ...newer, cancelHours: 0 } as never, version: 2 })).toBe(
      typed,
    );
    // Copied hours are the same hours.
    expect(check(copyToWeekdays(formOf(newer), 'monday')).rules?.weekly.friday).toEqual(
      newer.weekly.monday,
    );
  });

  it('names an end before or at the start at the end field', () => {
    expect(problems(monday(['12:00', '09:00']))).toEqual([
      ['weekly.monday.0.close', 'closeBeforeOpen', undefined],
    ]);
    expect(problems(monday(['09:00', '09:00']))).toEqual([
      ['weekly.monday.0.close', 'closeBeforeOpen', undefined],
    ]);
  });

  it('names an overlap at the later span', () => {
    expect(problems(monday(['09:00', '12:00'], ['11:00', '14:00']))).toEqual([
      ['weekly.monday.1.open', 'overlap', undefined],
    ]);
  });

  it('names a fifth span at the day', () => {
    const five: [string, string][] = [8, 10, 12, 14, 16].map((h) => [
      `${String(h).padStart(2, '0')}:00`,
      `${String(h + 1).padStart(2, '0')}:00`,
    ]);
    expect(problems(monday(...five))).toEqual([['weekly.monday', 'tooManySpans', undefined]]);
  });

  it('names a time that is not filled in, and accepts 23:59 as the end of a day', () => {
    expect(problems(monday(['09:00', '']))).toEqual([['weekly.monday.0.close', 'time', undefined]]);
    expect(problems(monday(['00:00', '23:59']))).toEqual([]);
    expect(problems(monday(['00:00', '24:00']))).toEqual([
      ['weekly.monday.0.close', 'time', undefined],
    ]);
  });

  it('names numbers out of range with the limit of the schema', () => {
    expect(
      problems(
        numbers({
          meetingMinutes: '485',
          slotStepMinutes: '0',
          bufferBeforeMinutes: '-5',
          minLeadHours: '721',
          maxDaysAhead: '0',
          maxPerDay: '51',
        }),
      ),
    ).toEqual([
      ['meetingMinutes', 'tooBig', { max: 480 }],
      ['slotStepMinutes', 'tooSmall', { min: 5 }],
      ['bufferBeforeMinutes', 'tooSmall', { min: 0 }],
      ['minLeadHours', 'tooBig', { max: 720 }],
      ['maxDaysAhead', 'tooSmall', { min: 1 }],
      ['maxPerDay', 'tooBig', { max: 50 }],
    ]);
  });

  it('names what is not a step of 5, not whole or not filled in (never the default)', () => {
    expect(
      problems(
        numbers({
          meetingMinutes: '32',
          slotStepMinutes: '7.5',
          bufferAfterMinutes: '',
          maxPerDay: '',
        }),
      ),
    ).toEqual([
      ['meetingMinutes', 'step', { step: 5 }],
      ['slotStepMinutes', 'whole', undefined],
      ['bufferAfterMinutes', 'required', undefined],
      ['maxPerDay', 'required', undefined],
    ]);
  });

  it('sends null for no limit, whatever stands behind it', () => {
    const f = { ...numbers({ maxPerDay: 'abc' }), noLimit: true };
    expect(check(f).rules?.maxPerDay).toBeNull();
    expect(check(numbers({ maxPerDay: '3' })).rules?.maxPerDay).toBe(3);
  });

  it('names an unknown time zone', () => {
    expect(problems({ ...form(), timeZone: 'Mars/Olympus' })).toEqual([
      ['timeZone', 'timeZone', undefined],
    ]);
  });
});

describe('problemOfIssue, the server’s VALIDATION issues', () => {
  it('reads the paths and codes the server answers, with or without the rules prefix', () => {
    expect(problemOfIssue('weekly.monday.0.close', 'close before open')?.key).toBe(
      'closeBeforeOpen',
    );
    expect(problemOfIssue('rules.weekly.friday.1.open', 'overlap')).toEqual({
      path: 'weekly.friday.1.open',
      key: 'overlap',
    });
    expect(problemOfIssue('weekly.monday', 'too_big')?.key).toBe('tooManySpans');
    expect(problemOfIssue('meetingMinutes', 'must be a multiple of 5')?.params).toEqual({
      step: 5,
    });
    expect(problemOfIssue('maxDaysAhead', 'too_big')?.params).toEqual({ max: 180 });
    expect(problemOfIssue('schedule', 'schedule_not_bound')).toBeNull();
  });

  it('reads the issues of an error', () => {
    expect(issuesOf({ data: { issues: [{ path: 'a', code: 'b' }, {}] } })).toEqual([
      { path: 'a', code: 'b' },
    ]);
    expect(issuesOf(new Error('x'))).toEqual([]);
    // As oRPC answers an input its schema refuses.
    const refused = { rules: { ...rules, meetingMinutes: 7, maxDaysAhead: 900, minLeadHours: -1 } };
    const issues = scheduleRulesSchema
      .safeParse(refused.rules)
      .error?.issues.map((i) => ({ message: i.message, path: ['rules', ...i.path] }));
    expect(
      issuesOf({ data: { issues } }).map((i) => {
        const problem = problemOfIssue(i.path, i.code);
        return [problem?.path, problem?.key];
      }),
    ).toEqual([
      ['meetingMinutes', 'tooSmall'],
      ['meetingMinutes', 'step'],
      ['minLeadHours', 'tooSmall'],
      ['maxDaysAhead', 'tooBig'],
    ]);
  });
});

describe('copyToWeekdays', () => {
  it('gives Monday to Friday the day’s spans and leaves the weekend', () => {
    const f = form();
    const next = copyToWeekdays(
      { ...f, weekly: { ...f.weekly, saturday: [spanOf('10:00', '12:00')] } },
      'saturday',
    );
    const hours = (day: (typeof WEEKDAYS)[number]) =>
      next.weekly[day].map((s) => `${s.open}-${s.close}`);
    expect(WEEKDAYS.map(hours)).toEqual([...Array(5).fill(['10:00-12:00']), ['10:00-12:00'], []]);
    expect(next.weekly.monday[0]?.key).not.toBe(next.weekly.tuesday[0]?.key);
  });

  it('copies a closed day', () => {
    expect(copyToWeekdays(form(), 'sunday').weekly.monday).toEqual([]);
  });
});

describe('typed values and newer stored ones', () => {
  const stored = { rules, version: 2 };
  const other = { rules: { ...rules, meetingMinutes: 30 }, version: 3 };

  it('is not dirty as loaded, and a number behind no limit does not count', () => {
    const held = heldOf(stored);
    expect(isDirty(held)).toBe(false);
    expect(keyOf({ ...held.form, numbers: { ...held.form.numbers, maxPerDay: '4' } })).toBe(
      keyOf(held.form),
    );
  });

  it('follows newer settings while nothing is typed', () => {
    expect(withRead(heldOf(stored), other).form.numbers.meetingMinutes).toBe('30');
    expect(withRead(heldOf(stored), other).version).toBe(3);
  });

  it('keeps typed values and the old version when somebody else changed the rules', () => {
    const held = heldOf(stored);
    const typed = {
      ...held,
      form: { ...held.form, numbers: { ...held.form.numbers, maxDaysAhead: '7' } },
    };
    expect(withRead(typed, other)).toBe(typed);
    // Only the version moved (a bind): it is used.
    expect(withRead(typed, { rules: structuredClone(defaultRules()), version: 5 })).toEqual({
      ...typed,
      version: 5,
    });
  });

  it('has nothing unsaved when what is stored now is what was typed', () => {
    const held = heldOf(stored);
    const typed = {
      ...held,
      form: { ...held.form, numbers: { ...held.form.numbers, meetingMinutes: '30' } },
    };
    expect(isDirty(withRead(typed, other))).toBe(false);
    expect(withRead(typed, other).version).toBe(3);
  });

  it('keeps the rows of the hours when newer settings are read or saved', () => {
    const held = heldOf(stored);
    const row = held.form.weekly.monday[0]?.key;
    expect(withRead(held, other).form.weekly.monday[0]?.key).toBe(row);
    expect(afterSave(held, held.form, other).form.weekly.monday[0]?.key).toBe(row);
    expect(heldOf(other).form.weekly.monday[0]?.key).not.toBe(row);
  });

  it('keeps what was typed while the save was on its way', () => {
    const held = heldOf(stored);
    const later = {
      ...held,
      form: { ...held.form, numbers: { ...held.form.numbers, maxDaysAhead: '9' } },
    };
    const sent = { ...held.form, numbers: { ...held.form.numbers, maxDaysAhead: '7' } };
    const read = { rules: { ...rules, maxDaysAhead: 7 }, version: 3 };
    expect(afterSave(later, sent, read).form.numbers.maxDaysAhead).toBe('9');
    expect(isDirty(afterSave(later, sent, read))).toBe(true);
    expect(isDirty(afterSave({ ...held, form: sent }, sent, read))).toBe(false);
  });

  it('keeps what it does not know beside the days of the week, and sees a change of it', () => {
    const newer = { ...rules, weekly: { ...rules.weekly, holidays: ['2027-01-01'] } } as never;
    expect(check(formOf(newer))).toEqual({ rules: newer, problems: [] });
    expect(keyOf(formOf(newer))).not.toBe(keyOf(form()));
  });

  it('counts a member that came with the answer to a save as nothing unsaved', () => {
    const held = heldOf(stored);
    const at = (maxDaysAhead: string) => ({
      ...held.form,
      numbers: { ...held.form.numbers, maxDaysAhead },
    });
    // The server became a newer one between the read and the save.
    const read = {
      rules: {
        ...rules,
        maxDaysAhead: 7,
        cancelHours: 48,
        weekly: { ...rules.weekly, holidays: [] },
      } as typeof rules,
      version: 3,
    };
    const after = afterSave({ ...held, form: at('9') }, at('7'), read);
    expect(isDirty(after)).toBe(true);
    // Typed back to what is stored, nothing is unsaved.
    const back = { ...after, form: { ...after.form, numbers: at('7').numbers } };
    expect(isDirty(back)).toBe(false);
    expect(check(after.form).rules).toEqual({ ...read.rules, maxDaysAhead: 9 });
  });

  function defaultRules() {
    return { ...rules, weekly: defaultWeekly() };
  }
});

describe('refusals', () => {
  it('counts only a refusal that names its cause as an answer', () => {
    expect(namesCause('FORBIDDEN')).toBe(true);
    // The contract's schema refused the input: nothing was saved.
    expect(namesCause('BAD_REQUEST')).toBe(true);
    for (const code of [undefined, 'INTERNAL_SERVER_ERROR', 'TENANT_BUSY', 'SERVICE_UNAVAILABLE']) {
      expect(namesCause(code), String(code)).toBe(false);
    }
  });

  it('has a text for each', () => {
    expect(refusalTextKey('FORBIDDEN')).toBe('settings.forbidden');
    expect(refusalTextKey('UNAUTHENTICATED')).toBe('error.SIGNIN_REQUIRED');
    // Behind the window to sign in again, and after it: not "sign in again".
    expect(refusalTextKey('SIGNIN_REQUIRED')).toBe('settings.signInOld');
    expect(en.meetings.settings.signInOld).toBeTypeOf('string');
    expect(refusalTextKey('RATE_LIMITED')).toBe('error.RATE_LIMITED');
    for (const code of ['TENANT_LOCKED', 'NETWORK_NOT_ALLOWED', 'REFRESH_REQUIRED']) {
      expect(refusalTextKey(code)).toBe(`error.${code}`);
      expect(en.meetings.error[code], code).toBeTypeOf('string');
    }
    expect(refusalTextKey('TENANT_BUSY')).toBe('error.TENANT_BUSY.write');
    expect(refusalTextKey('NOT_FOUND')).toBe('error.general');
    expect(refusalTextKey(undefined)).toBe('error.no_answer');
    expect(bindingTextKey('schedule_field_type')).toBe('settings.notSetUp.schedule_field_type');
    expect(bindingTextKey('schedule_binding_stale')).toBeNull();
  });
});

describe('timeZones', () => {
  it('offers the browser’s zones, UTC and the saved one, once each', () => {
    const zones = timeZones('Asia/Kolkata', 'UTC', 'Etc/GMT+3');
    expect(zones).toContain('UTC');
    expect(zones).toContain('Etc/GMT+3');
    expect(zones).toContain('Europe/Stockholm');
    expect(new Set(zones).size).toBe(zones.length);
  });
});
