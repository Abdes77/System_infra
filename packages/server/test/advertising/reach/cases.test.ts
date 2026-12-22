// The cases themselves (cases.ts): whole, of the right form and without a contradiction. Whether
// the product agrees with them is asked by the tests that run them.
import { describe, expect, it } from 'vitest';
import {
  checkEventWorkflows,
  checkReportReaders,
  checkStarts,
  EVENT_INPUTS,
  EVENT_WORKFLOW_CASES,
  REPORT_READER_CASES,
  type ReportReaderCase,
  START_CASES,
} from './cases.ts';

const TOPICS = Object.keys(EVENT_INPUTS);
const chars = (s: string): number => [...s].length;
const eventCase = (id: string) => {
  const found = EVENT_WORKFLOW_CASES.find((c) => c.id === id);
  if (!found) throw new Error(`no case ${id}`);
  return found;
};

describe('the reader', () => {
  const lists = [
    ['event-workflows', checkEventWorkflows, EVENT_WORKFLOW_CASES],
    ['starts', checkStarts, START_CASES],
    ['report-readers', checkReportReaders, REPORT_READER_CASES],
  ] as const;
  for (const [name, check, cases] of lists) {
    it(`${name}: refuses an unknown member, a repeated id, an empty about and an empty list`, () => {
      const [first] = cases;
      expect(check([first])).toEqual([first]);
      expect(() => check([{ ...first, surprise: 1 }])).toThrow(/surprise/);
      expect(() => check([first, first])).toThrow(/occurs twice/);
      expect(() => check([{ ...first, about: ' ' }])).toThrow(/about is empty/);
      expect(() => check([])).toThrow();
    });
  }

  it('refuses an unknown member further down', () => {
    const [first] = START_CASES;
    expect(() => checkStarts([{ ...first, tenant: { ...first?.tenant, plan: 'x' } }])).toThrow(
      /plan/,
    );
  });
});

describe('event-workflows.json', () => {
  it('has each topic right without a condition', () => {
    for (const topic of TOPICS) {
      const plain = EVENT_WORKFLOW_CASES.filter(
        (c) => c.trigger.topic === topic && !('where' in c.trigger) && c.issues.length === 0,
      );
      expect(plain, topic).not.toHaveLength(0);
    }
  });

  it('names issues of the trigger, sorted, each once; stackCodes exactly for a right shape', () => {
    for (const c of EVENT_WORKFLOW_CASES) {
      expect(c.trigger.kind, c.id).toBe('event');
      const paths = c.issues.map((i) => i.path);
      expect(paths, c.id).toEqual([...new Set(paths)].sort());
      for (const path of paths) {
        expect(path, c.id).toMatch(/^trigger\.(topic|when|inputs|where(\.\w+(\.\d+)?)?)$/);
      }
      expect(c.stackCodes !== undefined, c.id).toBe(c.issues.length === 0);
      if (c.stackCodes) {
        expect(c.stackCodes, c.id).toEqual(c.runAs.kind === 'role' ? [] : ['run_as_required']);
      }
    }
  });

  it('a right case has only names of its topic and stays inside the limits', () => {
    for (const c of EVENT_WORKFLOW_CASES.filter((x) => x.issues.length === 0)) {
      const names = Object.keys(EVENT_INPUTS[String(c.trigger.topic)] ?? {});
      const where = Object.entries((c.trigger.where ?? {}) as Record<string, string[]>);
      expect(where.length, c.id).toBeLessThanOrEqual(5);
      for (const [name, values] of where) {
        expect(names, c.id).toContain(name);
        expect(new Set(values).size, c.id).toBe(values.length);
        expect(values.length, c.id).toBeLessThanOrEqual(20);
        for (const value of values) expect(chars(value), c.id).toBeLessThanOrEqual(200);
      }
    }
  });

  it('the cases at a limit are exactly at it or one over', () => {
    const where = (id: string) => eventCase(id).trigger.where as Record<string, string[]>;
    expect(Object.keys(where('where-five-names'))).toHaveLength(5);
    expect(Object.keys(where('names-six'))).toHaveLength(6);
    expect(where('where-twenty-values').code).toHaveLength(20);
    expect(new Set(where('values-twenty-one').code).size).toBe(21);
    expect(chars(where('where-200-characters').only?.[0] ?? '')).toBe(200);
    expect(chars(where('where-200-emoji').only?.[0] ?? '')).toBe(200);
    expect(chars(where('value-201-characters').only?.[1] ?? '')).toBe(201);
    expect(chars(where('value-201-emoji').only?.[0] ?? '')).toBe(201);
  });

  it('keeps __proto__ as an own name', () => {
    expect(Object.keys(eventCase('name-proto').trigger.where as object)).toEqual(['__proto__']);
  });
});

describe('starts.json', () => {
  it('has each topic with a run and each reason', () => {
    const started = START_CASES.filter((c) => c.expect.started.length > 0);
    expect(new Set(started.map((c) => c.event.topic))).toEqual(new Set(TOPICS));
    const reasons = START_CASES.flatMap((c) => c.expect.skipped.map((s) => s.reason));
    expect(new Set(reasons)).toEqual(new Set(['read_only', 'disabled', 'limit']));
  });

  it('expects only inputs of the topic, taken from its member, cut at 200 characters', () => {
    for (const c of START_CASES) {
      const members = EVENT_INPUTS[c.event.topic] ?? {};
      for (const { input } of c.expect.started) {
        for (const [name, value] of Object.entries(input)) {
          expect(Object.keys(members), c.id).toContain(name);
          const sent = (c.event.payload as Record<string, unknown>)[members[name] ?? ''];
          expect(value, c.id).toBe([...String(sent)].slice(0, 200).join(''));
        }
      }
    }
  });

  it('names workflows of the case, each once, and says when nothing is written', () => {
    for (const c of START_CASES) {
      const keys = c.workflows.map((w) => w.key);
      expect(new Set(keys).size, c.id).toBe(keys.length);
      const answered = [...c.expect.started, ...c.expect.skipped].map((x) => x.key);
      expect(new Set(answered).size, c.id).toBe(answered.length);
      for (const key of answered) expect(keys, c.id).toContain(key);
      expect(c.expect.writesNothing === true, c.id).toBe(answered.length === 0);
      expect(c.expect.started.length, c.id).toBeLessThanOrEqual(c.tenant.runsLeft);
    }
  });

  it('has only workflows that could be saved', () => {
    for (const c of START_CASES) {
      for (const w of c.workflows.flatMap((x) => (x.changedTo ? [x, x.changedTo] : [x]))) {
        expect(TOPICS, c.id).toContain(w.topic);
        for (const [name, values] of Object.entries(w.where ?? {})) {
          expect(Object.keys(EVENT_INPUTS[w.topic] ?? {}), c.id).toContain(name);
          for (const value of values) expect(chars(value), c.id).toBeLessThanOrEqual(200);
        }
      }
    }
  });

  it('a mark is in the payload and in nothing that is expected', () => {
    expect(START_CASES.filter((c) => c.marks)).not.toHaveLength(0);
    for (const c of START_CASES) {
      for (const mark of c.marks ?? []) {
        expect(JSON.stringify(c.event.payload), c.id).toContain(mark);
        expect(JSON.stringify([c.workflows, c.expect]), c.id).not.toContain(mark);
      }
    }
  });
});

describe('report-readers.json', () => {
  it('has each caller and each answer, and at least 24 cases', () => {
    expect(REPORT_READER_CASES.length).toBeGreaterThanOrEqual(24);
    expect(new Set(REPORT_READER_CASES.map((c) => c.caller)).size).toBe(5);
    expect(new Set(REPORT_READER_CASES.map((c) => c.expect)).size).toBe(6);
  });

  it('the role agrees with the grant', () => {
    for (const c of REPORT_READER_CASES) {
      if (c.role) expect(c.grant, c.id).toBe(c.role === 'gained_grant');
      if (c.caller === 'nobody') expect(c.grant, c.id).toBe(false);
    }
  });

  it('every answer follows the one order: who, stage, feature, switch, right, data', () => {
    // The keys an answered report needs, as the cases have them: named by the data only.
    const needed = REPORT_READER_CASES.find((c) => c.expect === 'report')?.features ?? [];
    expect(needed).toHaveLength(2);
    const answer = (c: ReportReaderCase): ReportReaderCase['expect'] => {
      if (c.caller === 'nobody' || c.caller === 'person_of_other_tenant') return 'unauthenticated';
      if (c.stage === 'shut') return 'locked';
      if (c.off || !needed.every((key) => c.features.includes(key))) return 'feature_off';
      if (c.caller === 'other_credential' || c.access === 'missing' || !c.grant) return 'forbidden';
      return c.figures ? 'report' : 'empty';
    };
    for (const c of REPORT_READER_CASES) expect(c.expect, c.id).toBe(answer(c));
  });
});
