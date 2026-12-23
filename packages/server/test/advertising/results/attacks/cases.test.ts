import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ATTACK_FOLDERS,
  ATTACK_GROUPS,
  type AttackFile,
  factsOf,
  readAttacks,
  resultAttack,
} from './cases.ts';

const attacks = readAttacks();
const own = ATTACK_FOLDERS[0] as string;
const files = readdirSync(own)
  .filter((name) => name.endsWith('.json'))
  .map((name) => ({
    name,
    file: JSON.parse(readFileSync(join(own, name), 'utf8')) as AttackFile,
  }));

/** The input of each function a step without the other tracks runs (TADC-common.md section 5). */
const MEMBERS: Record<string, string> = {
  mayLeave:
    'platform consent deniedBy originCountry originCountries phones firmCountries campaignCountries',
  resultValue: 'kind amount accountCurrency rate',
  resultPayload:
    'platform eventKey kind at value clickIds platformLeadId landedAt originAt email phone leave',
  tooOld: 'platform at originAt now',
  mayRepeat: 'platform maybeTakenAt now sentWith sameTarget sameAccount',
  readyAt: 'platform at originAt waitMinutesAfterClick targetMadeAt',
  readAnswer: 'platform rows outcome now targetThere',
  findSale: 'schema lead',
  bindingFits: 'schema lead binding',
  roleFits: 'config roleId binding lead',
  roleFor: 'config binding lead',
  resultReader: 'store binding lead',
  resultMoments: 'history fieldId wonOptionId qualifiedOptionIds optionNow startedAt imports',
  madeUpInstant: 'wonAt originAt',
  startOf: 'feed_cursor feed_epoch checked_at epoch horizon now',
  afterRead: 'epoch horizon rows overflow from',
  onGap:
    'feed_cursor feed_epoch checked_at epoch horizon now why people_done people_cursor pass_cursor',
  afterPass: 'pass page',
  targetName: 'kind marker',
  nextTargetStep: 'platform kind connected name row list made chosenAt missingSince now',
  mayMakeTarget: 'made now',
  routeIdOf: 'platform accountExternalId targetId',
  nextTie: 'platform adGroupId adGroupUnknown originAt row now',
  tieAfter: 'outcome attempt now',
  showsResults: 'platform minSent minShare shown days',
  personAround: 'tenantId reader tables originsOf binding lead sale',
  originFor: 'origins at',
  keyHash: 'tenantId key',
  putDenied: 'keys originId saidAt',
  liftDenied: 'originId',
};
const FREE = ['TADCS04', 'TADCS05a', 'TADCS06', 'TADCS09a', 'TADCS09b', 'TADCS10a'];
const ORIGIN =
  'id typeId recordId source at landedAt platform accountId campaignId adGroupId adId adGroupUnknown platformLeadId clickIds country consent';
const sorted = (members: string) => members.split(' ').sort();
const keysOf = (value: unknown) => Object.keys(value as object).sort();

describe('the attack cases of advertising results', () => {
  it('has one file for each of the eight groups, and at least 110 cases', () => {
    expect(files.map(({ file }) => file.group).sort()).toEqual([...ATTACK_GROUPS].sort());
    for (const { name, file } of files) expect(name).toBe(`${file.group}.json`);
    expect(files.flatMap(({ file }) => file.cases).length).toBeGreaterThanOrEqual(110);
  });

  it('numbers the cases of a file from 1 on, without a gap', () => {
    for (const { file } of files) {
      const ids = file.cases.map((one) => one.id);
      expect(ids).toEqual(ids.map((_, i) => `${file.group}-${i + 1}`));
    }
  });

  it('has unique, well formed ids and titles nobody has to guess apart', () => {
    for (const { id, group } of attacks) {
      expect(ATTACK_GROUPS).toContain(group);
      expect(id).toMatch(new RegExp(`^${group}-[1-9]\\d*$`));
    }
    expect(new Set(attacks.map((one) => one.id)).size).toBe(attacks.length);
    expect(new Set(attacks.map((one) => one.title)).size).toBe(attacks.length);
  });

  it('fills every member of every case', () => {
    for (const one of attacks) {
      expect(Object.keys(one).sort(), one.id).toEqual(
        ['attempt', 'base', 'expect', 'given', 'group', 'id', 'step', 'title'].sort(),
      );
      expect(one.title.trim(), one.id).not.toBe('');
      expect(one.step, one.id).toMatch(/^TADCS\d\d[a-z]?$/);
      for (const list of [one.base, one.given, one.attempt, one.expect]) {
        expect(Array.isArray(list), one.id).toBe(true);
        for (const fact of list) {
          expect(typeof fact, one.id).toBe('string');
          expect(fact.trim(), one.id).not.toBe('');
          expect(fact, one.id).not.toContain('undefined');
        }
      }
      for (const list of [one.given, one.attempt, one.expect]) {
        expect(list.length, one.id).toBeGreaterThan(0);
      }
    }
  });

  it('gives a case of a free step every member of the input of its function, and no other', () => {
    const cases = attacks.filter((one) => FREE.includes(one.step));
    expect(cases.length).toBeGreaterThan(0);
    const run = new Set<string>();
    for (const one of cases) {
      const names = Object.keys(MEMBERS).filter((name) =>
        one.attempt.some((fact) => new RegExp(`\\b${name}\\b`).test(fact)),
      );
      expect(names, `${one.id} names no function`).not.toEqual([]);
      for (const fact of one.given) {
        const name = /^(\w+)(?:#\d+)?\.\w+(?:\.\w+)?: /.exec(fact)?.[1] ?? fact;
        expect(names, `${one.id}: ${fact.slice(0, 60)}`).toContain(name);
      }
      for (const name of names) {
        run.add(name);
        expect(keysOf(factsOf(one, name)), `${one.id}: ${name}`).toEqual(
          sorted(MEMBERS[name] as string),
        );
      }
    }
    expect([...run].sort()).toEqual(Object.keys(MEMBERS).sort());
  });

  it('gives the rows, errors and origins inside such an input in full', () => {
    const ROW = sorted('key attempt looks maybeTakenBefore repeatAllowed batchSize');
    const ERROR = sorted('class code message retryAfterMs field outcome');
    let errors = 0;
    for (const one of attacks.filter((it) => it.step === 'TADCS05a')) {
      const calls = one.given.map((fact) => Number(/^readAnswer#(\d+)\./.exec(fact)?.[1] ?? 1));
      for (let call = 1; call <= Math.max(...calls); call += 1) {
        const input = factsOf(one, 'readAnswer', call);
        for (const row of input.rows as object[]) expect(keysOf(row), one.id).toEqual(ROW);
        const outcome = input.outcome as { value?: { error: object | null }[]; error?: object };
        for (const error of [outcome.error, ...(outcome.value ?? []).map((entry) => entry.error)]) {
          if (!error) continue;
          errors += 1;
          expect(keysOf(error), one.id).toEqual(ERROR);
        }
      }
    }
    expect(errors).toBeGreaterThan(0);
    for (const one of attacks.filter((it) => it.step === 'TADCS09a')) {
      expect(keysOf(factsOf(one, 'OriginFacts')), one.id).toEqual(sorted(ORIGIN));
      const listed = [
        ...Object.values((factsOf(one, 'personAround').originsOf ?? {}) as object).flat(),
        ...((factsOf(one, 'originFor').origins ?? []) as object[]),
      ];
      for (const origin of listed) {
        for (const member of keysOf(origin)) expect(sorted(ORIGIN), one.id).toContain(member);
      }
    }
  });
});

describe('reading a case', () => {
  let folder = '';
  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'tadc-attacks-'));
    vi.stubEnv('TADC_ATTACK_LOG', '');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(folder, { recursive: true, force: true });
  });

  it('gives the case with the facts of its file', () => {
    const attack = resultAttack('consent-1');
    expect(attack).toMatchObject({ id: 'consent-1', group: 'consent', step: 'TADCS12a' });
    expect(attack.base.length).toBeGreaterThan(0);
  });

  it('throws for an unknown id', () => {
    expect(() => resultAttack('consent-0')).toThrow('there is no attack case "consent-0"');
    expect(() => resultAttack('')).toThrow('there is no attack case');
  });

  it('writes the log only when it is asked to, and only what it served', () => {
    const log = join(folder, 'served.txt');
    resultAttack('twice-1');
    expect(existsSync(log)).toBe(false);
    vi.stubEnv('TADC_ATTACK_LOG', log);
    resultAttack('twice-1');
    resultAttack('leaks-1');
    expect(() => resultAttack('leaks-0')).toThrow();
    expect(readFileSync(log, 'utf8')).toBe('twice-1\nleaks-1\n');
  });

  it('reads more than one folder, passes over one that is missing, and refuses an id twice', () => {
    const one = { title: 't', given: ['g'], attempt: ['a'], expect: ['e'], step: 'TADCS15' };
    const write = (name: string, id: string) =>
      writeFileSync(
        join(folder, name),
        JSON.stringify({ group: 'twice', base: [], cases: [{ id, ...one }] }),
      );
    write('added.json', 'twice-900');
    const missing = join(folder, 'missing');
    expect(readAttacks([own, folder, missing])).toHaveLength(readAttacks([own]).length + 1);
    write('again.json', 'twice-1');
    expect(() => readAttacks([own, folder])).toThrow('the attack case twice-1 stands twice');
  });

  it('puts the facts of a function together: file, case, repeated entries, later calls', () => {
    const attack = {
      ...resultAttack('twice-1'),
      base: ['World: x.a: 9', 'x.a: 1', 'x.b: null'],
      given: ['x.b: ["p: q"]', 'x.c.list: 1 x {"n":"k<n>"} + 2 x {"m":"k<n>"}', 'x#2.a: 2'],
    };
    const list = [{ n: 'k1' }, { m: 'k2' }, { m: 'k3' }];
    expect(factsOf(attack, 'x')).toEqual({ a: 1, b: ['p: q'], c: { list } });
    expect(factsOf(attack, 'x', 2)).toEqual({ a: 2, b: ['p: q'], c: { list } });
    expect(factsOf(attack, 'y')).toEqual({});
  });
});
