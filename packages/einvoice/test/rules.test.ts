// `checkInvoice` against the planted faults of `faults.ts` (design part 15, 4.2, KX1: every planted
// fault caught). The six samples give no error; each fault, on a deep copy of its sample, gives an
// issue with its rule and severity; nothing changes the samples; `RULE_IDS` is exactly the set of
// the faults' rules, so every rule the checker reports is one a fault proves. Two near misses pin
// the tolerances the official tests allow. Written before the rules (T15XS07); T15XS08 makes it pass.
import { describe, expect, it } from 'vitest';
import type { EInvoice } from '../src/index.ts';
import { checkInvoice, RULE_IDS } from '../src/index.ts';
import { FAULTS } from './faults.ts';
import { SAMPLE_NAMES, SAMPLES } from './samples.ts';

type Issue = ReturnType<typeof checkInvoice>[number];

function sample(name: string): EInvoice {
  const doc = SAMPLES[name];
  if (!doc) throw new Error(`no sample ${name}`);
  return doc;
}

function copy(name: string, change?: (doc: EInvoice) => void): EInvoice {
  const doc = structuredClone(sample(name));
  change?.(doc);
  return doc;
}

function errors(issues: readonly Issue[]): Issue[] {
  return issues.filter((i) => i.severity === 'error');
}

function rulesOf(issues: readonly Issue[]): string[] {
  return issues.map((i) => i.rule);
}

/** The severity each rule carries, from the faults (each rule has one official flag). */
const SEVERITY = new Map<string, string>(FAULTS.map((f) => [f.rule, f.severity]));

/** A model path in JavaScript notation: `seller.vatId`, `lines[2].rate`, `totals.payable`. */
const PATH = /^[A-Za-z]+(\[[0-9]+\])?(\.[A-Za-z]+(\[[0-9]+\])?)*$/;
const MEMBERS = new Set(Object.keys(sample('domestic-se')));

function expectWellFormed(issues: readonly Issue[]): void {
  expect(Array.isArray(issues)).toBe(true);
  for (const issue of issues) {
    expect(Object.keys(issue).sort()).toEqual(['message', 'path', 'rule', 'severity']);
    expect(RULE_IDS).toContain(issue.rule);
    expect(['error', 'warning']).toContain(issue.severity);
    expect(issue.severity, issue.rule).toBe(SEVERITY.get(issue.rule));
    expect(typeof issue.message).toBe('string');
    expect(issue.message.trim()).not.toBe('');
    expect(issue.path, issue.rule).toMatch(PATH);
    expect(MEMBERS.has(issue.path.split(/[.[]/)[0] ?? ''), issue.path).toBe(true);
  }
}

describe('the faults', () => {
  it('are at least 40, uniquely named, on all six samples, each changing only its copy', () => {
    expect(FAULTS.length).toBeGreaterThanOrEqual(40);
    expect(new Set(FAULTS.map((f) => f.name)).size).toBe(FAULTS.length);
    expect(new Set(FAULTS.map((f) => f.sample))).toEqual(new Set(SAMPLE_NAMES));
    const before = JSON.stringify(SAMPLES);
    for (const f of FAULTS) {
      expect(['error', 'warning']).toContain(f.severity);
      const doc = copy(f.sample);
      const was = JSON.stringify(doc);
      f.mutate(doc);
      expect(JSON.stringify(doc), f.name).not.toBe(was);
    }
    expect(JSON.stringify(SAMPLES)).toBe(before);
  });

  it('give each rule one severity', () => {
    for (const f of FAULTS) expect(f.severity, f.name).toBe(SEVERITY.get(f.rule));
  });
});

describe('RULE_IDS', () => {
  it('is a frozen list without repeats', () => {
    expect(Array.isArray(RULE_IDS)).toBe(true);
    expect(Object.isFrozen(RULE_IDS)).toBe(true);
    expect(new Set(RULE_IDS).size).toBe(RULE_IDS.length);
  });

  it('equals the set of the faults’ rules', () => {
    expect([...RULE_IDS].sort()).toEqual([...new Set(FAULTS.map((f) => f.rule))].sort());
  });
});

describe('checkInvoice on the samples', () => {
  it.each(SAMPLE_NAMES.map((n) => [n]))('%s gives no error', (name) => {
    const doc = sample(name);
    const before = JSON.stringify(doc);
    const issues = checkInvoice(doc);
    expectWellFormed(issues);
    expect(errors(issues)).toEqual([]);
    expect(JSON.stringify(doc)).toBe(before);
  });
});

describe('checkInvoice catches every planted fault', () => {
  const before = JSON.stringify(SAMPLES);

  it.each(FAULTS.map((f) => [f.name, f] as const))('%s', (_name, fault) => {
    const doc = copy(fault.sample, (d) => fault.mutate(d));
    const was = JSON.stringify(doc);
    const issues = checkInvoice(doc);
    expectWellFormed(issues);
    const found = issues.filter((i) => i.rule === fault.rule);
    expect(
      found.map((i) => i.severity),
      JSON.stringify(rulesOf(issues)),
    ).toContain(fault.severity);
    expect(JSON.stringify(doc)).toBe(was);
  });

  it('leaves the samples unchanged', () => {
    for (const f of FAULTS) checkInvoice(copy(f.sample, (d) => f.mutate(d)));
    expect(JSON.stringify(SAMPLES)).toBe(before);
  });
});

describe('checkInvoice near misses (within the official tolerance)', () => {
  it('a line net 0.02 off quantity × price − allowance is not PEPPOL-EN16931-R120', () => {
    const doc = copy('export-no', (d) => {
      const l = d.lines[1];
      if (!l || l.discount === null) throw new Error('no discounted line');
      l.discount += 2;
    });
    expect(rulesOf(checkInvoice(doc))).not.toContain('PEPPOL-EN16931-R120');
  });

  it('payment terms instead of a due date satisfy BR-CO-25', () => {
    const doc = copy('domestic-se', (d) => {
      d.dueDate = null;
      d.paymentTerms = '30 dagar netto';
    });
    expect(errors(checkInvoice(doc))).toEqual([]);
  });
});

describe('checkInvoice on broken input', () => {
  it('an empty object gives errors and does not throw', () => {
    const issues = checkInvoice({} as unknown as EInvoice);
    expectWellFormed(issues);
    expect(rulesOf(errors(issues))).toEqual(
      expect.arrayContaining(['BR-02', 'BR-03', 'BR-05', 'BR-16']),
    );
  });

  it('a sample with lines and totals null gives errors and does not throw', () => {
    const doc = copy('domestic-se', (d) => {
      Reflect.set(d, 'lines', null);
      Reflect.set(d, 'totals', null);
    });
    const issues = checkInvoice(doc);
    expectWellFormed(issues);
    expect(rulesOf(errors(issues))).toEqual(expect.arrayContaining(['BR-16', 'BR-12']));
  });
});
