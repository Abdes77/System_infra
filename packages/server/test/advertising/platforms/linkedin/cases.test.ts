// The cases are the judge of every later step, so this test is about the data itself: nothing is
// missing, nothing is named that does not exist, and nothing raises before the last request.
import { readdirSync, readFileSync } from 'node:fs';
import { linkedinAds, wire } from '@erp/ads-wire-linkedin';
import { describe, expect, it } from 'vitest';
import { type Case, casesFor, casesOf, EXTRAS } from './cases.ts';
import { type AnyOperation, buildFixtures } from './fixture-check.ts';

const FILES = ['order', 'start', 'killed', 'end-days', 'bids', 'errors', 'attacks'];
const MORE = /^more-TADL2S\d\d[a-z]?$/;
const folder = new URL('./cases/', import.meta.url);
const names = readdirSync(folder).map((name) => name.replace(/\.json$/, ''));
const all = names.flatMap((file) => casesOf(file).map((one) => ({ file, one })));

const own = Object.keys(wire.operations);
const manager = Object.keys(wire.manager ?? {}).map((name) => `manager.${name}`);
const known = new Set<unknown>([...own, ...manager, ...EXTRAS]);
/** What Q41.1509 asks an attack for: 23 operations and the seven extras. */
const attacked = [...own, ...EXTRAS];

type Json = Record<string, unknown>;
interface Step {
  key: string;
  operation: string;
  after: string;
  raises: boolean;
  objectIds: string[];
}
const isJson = (x: unknown): x is Json => typeof x === 'object' && x !== null && !Array.isArray(x);

/** Every member below a value, with its path. */
function* members(x: unknown, path = ''): Generator<{ path: string; name: string; x: unknown }> {
  if (typeof x !== 'object' || x === null) return;
  for (const [name, value] of Object.entries(x)) {
    yield { path: `${path}.${name}`, name, x: value };
    yield* members(value, `${path}.${name}`);
  }
}
const stepsOf = ({ expect: { steps } }: Case) =>
  (Array.isArray(steps) ? steps : []).filter((step): step is Step => isJson(step));
/** The values of `wanted` that no case gives; a value may be given more than once. */
const missing = (wanted: readonly unknown[], given: readonly unknown[]) => {
  const there = new Set(given.map((x) => JSON.stringify(x)));
  return wanted.filter((x) => !there.has(JSON.stringify(x)));
};
const pairs = <A, B>(a: readonly A[], b: readonly B[]) =>
  a.flatMap((x) => b.map((y): [A, B] => [x, y]));

describe('the files', () => {
  it('are the seven, and those a later step added', () => {
    expect(names).toEqual(expect.arrayContaining(FILES));
    expect(names.filter((name) => !FILES.includes(name) && !MORE.test(name))).toEqual([]);
  });

  it('say what their members mean', () => {
    for (const name of names) {
      const file: Json = JSON.parse(readFileSync(new URL(`${name}.json`, folder), 'utf8'));
      expect(Object.keys(file), name).toEqual(['about', 'cases']);
      expect(String(file.about).length, name).toBeGreaterThan(40);
    }
  });

  it('have cases with every member filled and ids that are unique', () => {
    for (const { file, one } of all) {
      expect(Object.keys(one), one.id).toEqual(['id', 'step', 'from', 'title', 'given', 'expect']);
      expect(one.id.replace(/-[1-9]\d*$/, '')).toBe(file);
      expect(one.from, one.id).toMatch(/^Q41\.1[0-9]{3}$/);
      expect(one.title.length, one.id).toBeGreaterThan(7);
      expect(Object.keys(one.given).length, one.id).toBeGreaterThan(0);
      expect(Object.keys(one.expect).length, one.id).toBeGreaterThan(0);
      const empty = [...members(one)].filter(({ x }) => typeof x === 'string' && x.trim() === '');
      expect(empty, one.id).toEqual([]);
    }
    const ids = all.map(({ one }) => one.id);
    expect(ids.length).toBe(new Set(ids).size);
    const said = all.map(({ file, one }) => `${file}: ${one.title}`);
    expect(said.filter((title, i) => said.indexOf(title) !== i)).toEqual([]);
  });

  it('name a later step of the plan, and give each step with a gate of its own something', () => {
    for (const { one } of all) {
      expect(one.step, one.id).toMatch(/^TADL2S\d\d[a-z]?$/);
      expect(one.step > 'TADL2S01', one.id).toBe(true);
    }
    for (const step of ['06a', '07', '08', '09', '10', '11', '12', '14', '15', '16', '17']) {
      expect(casesFor(`TADL2S${step}`).length, step).toBeGreaterThan(0);
    }
  });

  it('name only operations of the wire, of the manager or of the extras', () => {
    expect(attacked).toHaveLength(30);
    for (const { one } of all) {
      for (const { name, path, x } of members({ given: one.given, expect: one.expect })) {
        const named = /(^|\.)operation$/.test(name)
          ? [x]
          : /^(operations|calls)$/.test(name)
            ? x
            : [];
        for (const operation of named as unknown[]) {
          expect(known.has(operation), `${one.id}${path}: ${operation}`).toBe(true);
        }
      }
    }
  });
});

describe('the reader', () => {
  it('gives what names the step or the file, and throws when nothing does', () => {
    expect(casesOf('bids').every(({ id }) => id.startsWith('bids-'))).toBe(true);
    expect(casesFor('TADL2S08').every(({ step }) => step === 'TADL2S08')).toBe(true);
    const steps = [...new Set(all.map(({ one }) => one.step))];
    expect(steps.flatMap((step) => casesFor(step))).toHaveLength(all.length);
    expect(() => casesFor('TADL2S99')).toThrow('No case names the step TADL2S99');
    expect(() => casesFor('')).toThrow();
    expect(() => casesOf('nothing')).toThrow();
  });
});

describe('order.json', () => {
  const cases = casesOf('order');
  const action = (one: Case) => one.given.action as Json | undefined;

  it('has every row of the table of Q41.1587', () => {
    const rows = [
      ...pairs(['group', 'ad_group', 'ad'], ['active', 'paused', 'removed']).map(
        ([object, status]) => ['set_status', object, status],
      ),
      ...['create_campaign', 'create_ad_group', 'create_ad', 'create_lead_form'].map((k) => [k]),
      ...['set_budget', 'set_end_day', 'set_bid'].map((k) => [k]),
      ...['set_account_cap', 'create_keywords', 'add_negative_keywords'].map((k) => [k]),
    ];
    const given = cases.map((one) => {
      const { kind, object, status } = action(one) ?? {};
      return kind === 'set_status' ? [kind, object, status] : [kind];
    });
    expect(missing(rows, given)).toEqual([]);
  });

  it('has steps in the form of the core, and an end', () => {
    const roles = ['group', 'ad_group', 'ad', 'page', 'image', 'form', 'rule'];
    for (const one of cases) {
      if (!('steps' in one.expect)) continue;
      const { end } = one.expect;
      expect(end === 'applied' || (isJson(end) && typeof end.failed === 'string'), one.id).toBe(
        true,
      );
      const steps = stepsOf(one);
      expect(steps, one.id).toHaveLength((one.expect.steps as unknown[]).length);
      expect(new Set(steps.map(({ key }) => key)).size, one.id).toBe(steps.length);
      for (const step of steps) {
        expect(Object.keys(step)).toEqual(['key', 'operation', 'after', 'raises', 'objectIds']);
        expect(step.key, one.id).toMatch(/^[a-z][a-z0-9_]{0,39}(:(\d|<[a-z0-9_]+>))?$/);
        expect(['marker', 'value', 'repeat'], one.id).toContain(step.after);
        expect(
          step.objectIds.filter((role) => !roles.includes(role)),
          one.id,
        ).toEqual([]);
      }
    }
  });

  it('says what decides in the input: what is made is paused, but for an ad', () => {
    const plain = ['findTargets', 'startImageUpload', 'uploadImage', 'imageState'];
    plain.push('tieConversion', 'createLeadForm');
    const made: Json = { createCampaign: 'paused', createAdGroup: 'paused', createAd: 'active' };
    for (const one of cases) {
      const inputs = (one.expect.inputs ?? {}) as Record<string, Json>;
      const steps = stepsOf(one);
      const wanted = steps.filter(({ operation }) => !plain.includes(operation));
      expect(Object.keys(inputs), one.id).toEqual(wanted.map(({ key }) => key));
      for (const { key, operation } of steps) {
        if (operation in made) expect(inputs[key], one.id).toEqual({ status: made[operation] });
      }
    }
  });

  it('names every operation the binding sends', () => {
    const sent = cases.flatMap((one) => stepsOf(one).map(({ operation }) => operation));
    const binding = [
      ...['createCampaign', 'createAdGroup', 'createAd', 'createLeadForm', 'findTargets'],
      ...['startImageUpload', 'uploadImage', 'imageState', 'tieConversion', 'readState'],
      ...['listObjects', 'setStatus', 'setBudget', 'setBid', 'setRun', 'deleteDraft'],
    ];
    expect([...new Set(sent)].sort()).toEqual(binding.sort());
  });

  it('sends no picture to the address of another one', () => {
    let other = 0;
    for (const one of cases) {
      const answers = (one.given.answers ?? {}) as Record<string, unknown>;
      const { image, addressNames } = (answers['image_start:1'] ?? {}) as Json;
      if (addressNames === undefined || addressNames === image) continue;
      other += 1;
      expect(stepsOf(one).map(({ operation }) => operation)).toEqual(['startImageUpload']);
      expect(one.expect.end, one.id).toEqual({ failed: 'image_failed' });
    }
    expect(other).toBe(1);
  });

  it('has each of the eight refusals', () => {
    const codes = cases.map(({ expect: { end } }) => (isJson(end) ? end.failed : null));
    const refusals = ['budget_unclear', 'changed_outside', 'end_day_over', 'bid_not_for_goal'];
    refusals.push('one_text_only', 'no_page', 'image_failed', 'not_supported');
    expect(missing(refusals, codes)).toEqual([]);
  });
});

it('nothing raises before the last step of a change, and only three operations raise', () => {
  let raising = 0;
  for (const { one } of all) {
    const steps = stepsOf(one);
    steps.forEach(({ raises, operation, key }, i) => {
      if (!raises) return;
      raising += 1;
      expect(i, `${one.id} ${key}`).toBe(steps.length - 1);
      expect(['setStatus', 'setBudget', 'setRun'], one.id).toContain(operation);
    });
  }
  expect(raising).toBeGreaterThan(8);
});

describe('start.json', () => {
  const cases = casesOf('start');
  const WORDS = ['DRAFT', 'PAUSED', 'ACTIVE', 'ARCHIVED', 'CANCELED', 'PENDING_DELETION'];
  WORDS.push('REMOVED', 'NEW_WORD');
  const group = [...WORDS, null];
  const adGroup = [...WORDS, 'COMPLETED', null];
  const plain = cases.filter(({ given }) => Object.keys(given).join() === 'start,group,adGroup');

  it.each(['group', 'ad_group'])('has every pair of words once: %s', (start) => {
    const given = plain
      .filter((one) => one.given.start === start)
      .map((one) => [one.given.group, one.given.adGroup]);
    expect(given).toHaveLength(90);
    expect(missing(pairs(group, adGroup), given)).toEqual([]);
  });

  it('sends or refuses, and starts nothing under a word that is not in the table', () => {
    for (const { given, expect: out, id } of cases.filter((one) => 'refused' in one.expect)) {
      const steps = out.steps as string[];
      expect([null, 'changed_outside', 'end_day_over'], id).toContain(out.refused);
      if (out.refused !== null) expect(steps, id).toEqual([]);
      if (steps.length === 0) continue;
      expect(['DRAFT', 'PAUSED', 'ACTIVE'], id).toContain(given.group);
      expect(['DRAFT', 'PAUSED', 'ACTIVE', 'ARCHIVED', 'COMPLETED'], id).toContain(given.adGroup);
      // The group is opened as setup only over a draft; everything else that opens it raises.
      if (steps.includes('open_group')) {
        expect([steps.join(), given.adGroup], id).toEqual(['open_group,start', 'DRAFT']);
      }
      if (steps.includes('resume')) expect(given.group, id).not.toBe('ACTIVE');
    }
  });

  /** The points of Q41.1588 asked of one line of the first table, by the beginning of the title. */
  const points = (line: string) =>
    cases.filter((one) => 'under' in one.given && one.title.startsWith(`${line}: `));
  const titles = (line: string) => points(line).map(({ title }) => title.slice(line.length + 2));

  it('has points 1 to 3 of Q41.1588 for the three kinds of start, and for going on', () => {
    const first = titles('the first start');
    expect(first.length).toBeGreaterThan(20);
    expect(titles('a LinkedIn campaign alone')).toEqual(first);
    expect(titles('an end day that starts again')).toEqual(first);
    expect(titles('going on after a pause')).toEqual(first);
    for (const { given, expect: out, id } of points('going on after a pause')) {
      expect([given.group, given.adGroup], id).toEqual(['PAUSED', 'ACTIVE']);
      if (out.refused === null) expect(out.steps, id).toEqual(['resume']);
    }
  });

  it('asks the points first on every other line of the table too', () => {
    const wanted = ['a second one that says DRAFT', 'our row says that it is not ours'];
    wanted.push('another budget, one minor unit more', 'another end day', 'there are more pages');
    const lines = ['the group runs already', 'both are active already'];
    for (const line of [...lines, 'the LinkedIn campaign ran out']) {
      const broken = points(line).filter((one) => wanted.some((name) => one.title.endsWith(name)));
      expect(broken, line).toHaveLength(wanted.length);
      for (const { expect: out, id } of broken) {
        expect(out, id).toEqual({ steps: [], refused: 'changed_outside' });
      }
    }
  });

  it('never gives an empty group without cost beside a create that is open', () => {
    const open = ['ready', 'waiting', 'sending', 'unknown'];
    const since = cases.flatMap(({ given, expect: out, id }) => {
      const [create] = (given.creates ?? []) as Json[];
      if (create === undefined || !open.includes(String(create.state))) return [];
      expect(out, id).toEqual({ dailyMinor: null, lifetimeLeftMinor: null });
      return [[create.state, String(create.at) > String((given.read as Json).askedAt)]];
    });
    expect(missing(pairs(open, [true, false]), since)).toEqual([]);
  });

  it('breaks each line of the exception alone, by a member its base has', () => {
    const broken = cases.filter((one) => 'base' in one.given);
    const set = new Set<string>();
    for (const { given, id } of broken) {
      const base = cases.find((one) => one.id === given.base);
      expect(base?.expect, id).toEqual({ openGroupIs: 'setup', throws: false });
      const has = new Map([...members(base?.given)].map(({ path, x }) => [path.slice(1), x]));
      for (const [path, x] of Object.entries(given.set as Json)) {
        expect(has.has(path), `${id} ${path}`).toBe(true);
        expect(has.get(path), `${id} ${path}`).not.toEqual(x);
        set.add(path);
      }
    }
    const lines = ['platform', 'action.kind', 'action.object', 'action.status', 'step.key'];
    lines.push('step.operation', 'step.input.kind', 'step.input.id', 'done.inThisRun');
    lines.push('step.input.parentId');
    lines.push('done.order', 'done.state_group.at', 'done.under.at', 'done.state_run.at');
    lines.push('done.state_group.id', 'done.state_group.word', 'done.under.complete');
    lines.push('done.under.rows', 'facts.adGroupRows', 'facts.campaignRow.ours');
    lines.push('done.state_run.id', 'done.state_run.word', 'then.key', 'then.object', 'then');
    expect(missing(lines, [...set])).toEqual([]);
    const platforms = broken.map(({ given }) => (given.set as Json).platform);
    expect(missing(['google', 'meta', 'microsoft', 'tiktok'], platforms)).toEqual([]);
  });
});

describe('killed.json', () => {
  const cases = casesOf('killed').filter((one) => one.step === 'TADL2S07');

  it('pauses the group whenever a half-done start ends without start, and only then', () => {
    let settled = 0;
    for (const { given, expect: out, id } of cases) {
      if (given.at === undefined || out.sends === undefined) continue;
      const half = out.partial === true && out.end !== 'applied';
      // A stop pauses the group also when `start` turns out to have been applied.
      expect(out.pauses, id).toBe(half || given.then === 'stop' ? 1 : 0);
      if (out.partial) expect((out.rows as Json).group, id).toBe('active');
      if (out.partial) expect(out.countedDailyMinor, id).toBe(2000);
      if (half) settled += 1;
    }
    expect(settled).toBeGreaterThan(10);
  });

  it('settles a half-done start that the reads of the next run refuse', () => {
    const refused = cases.filter(
      ({ given, expect: { end } }) =>
        (given.recorded as string[] | undefined)?.includes('open_group') &&
        isJson(end) &&
        ['changed_outside', 'end_day_over'].includes(String(end.failed)),
    );
    const then = refused.map(({ given }) => given.then);
    expect(then).toEqual(['second_campaign', 'budget_changed', 'end_day_over']);
    for (const { expect: out, id } of refused) {
      expect([out.sends, out.pauses, out.countedDailyMinor], id).toEqual([[], 1, 2000]);
    }
  });

  it('is paced after each of the five steps', () => {
    const at = cases.filter(({ given }) => given.event === 'paced').map(({ given }) => given.at);
    expect(at).toEqual(['state_group', 'under', 'state_run', 'open_group', 'start']);
  });
});

it('end-days.json has every word with and without somebody who paused it', () => {
  const asked = casesOf('end-days').filter(({ given }) => given.ask === 'starts_again');
  const words = ['DRAFT', 'PAUSED', 'ACTIVE', 'ARCHIVED', 'COMPLETED', 'CANCELED'];
  const every = [...words, 'PENDING_DELETION', 'REMOVED', 'NEW_WORD', null];
  const given = asked.map((one) => [one.given.word, one.given.pausedBy]);
  expect(missing(pairs(every, [null, 'person']), given)).toEqual([]);
  for (const one of asked.filter(({ expect: { startAgain } }) => startAgain === true)) {
    expect(one.given.pausedBy, one.id).toBeNull();
    expect(['COMPLETED', 'ACTIVE'], one.id).toContain(one.given.word);
  }
});

it('bids.json has every row of Q41.1592: each goal with each strategy, limited or not', () => {
  const asks = [
    { strategy: 'max_clicks', targetMinor: null, maxClickMinor: null },
    { strategy: 'max_clicks', targetMinor: null, maxClickMinor: 450 },
    { strategy: 'max_conversions', targetMinor: null, maxClickMinor: null },
    { strategy: 'target_cost', targetMinor: 6000, maxClickMinor: null },
  ];
  const cases = casesOf('bids');
  const goals = ['leads', 'visits', 'calls', 'sales', null];
  const given = cases.map((one) => [one.given.goal, one.given.bid]);
  expect(missing(pairs(goals, asks), given)).toEqual([]);
  for (const { expect: out, id } of cases) {
    expect([out.sent === null, out.refused], id).toEqual(
      out.sent === null ? [true, 'bid_not_for_goal'] : [false, null],
    );
  }
});

describe('errors.json', () => {
  const cases = casesOf('errors');

  it('has every class of the wire', () => {
    const classes = ['auth', 'permission', 'rate', 'quota', 'policy', 'billing', 'invalid'];
    classes.push('notFound', 'conflict', 'transient', 'unknown');
    const followed = cases.filter((one) => one.step === 'TADL2S14');
    const given = followed.map(({ given: { error } }) => (isJson(error) ? error.class : null));
    expect(missing(classes, given)).toEqual([]);
  });

  it('has a verdict for every operation at the two codes and at a missing right', () => {
    // What LinkedIn says, not what the wire reads: of an upload the wire reads the status alone.
    const codeIn = ({ code, status }: Json) => code ?? `${status}`;
    const at = (code: string, verdict: string | null) =>
      cases
        .filter(({ step, given: { error } }) => step === 'TADL2S06a' && isJson(error))
        .filter(({ given: { answer } }) => isJson(answer) && codeIn(answer) === code)
        .filter(({ expect: out }) => (isJson(out.verdict) ? out.verdict.kind : null) === verdict)
        .flatMap(({ given: { operation, operations } }) => operations ?? [operation]);
    expect(at('FIELD_VALUE_TOO_LOW', 'plan_limit').sort()).toEqual(['createAdGroup', 'setBudget']);
    expect(at('FIELD_VALUE_TOO_LOW', null)).toHaveLength(28);
    expect(new Set(at('CONDITIONAL_VALUE_TOO_LOW', null))).toEqual(new Set(attacked));
    const seven = new Set(at('ACCESS_DENIED', 'not_the_account'));
    expect(seven.size).toBe(7);
    expect(new Set(at('401', 'not_the_account'))).toEqual(seven);
    expect(new Set([...seven, ...at('ACCESS_DENIED', null)])).toEqual(new Set(attacked));
  });

  it('names each answer as the real wire reads it', () => {
    const fixtures = new URL('../../../../../ads-wire-linkedin/test/fixtures/', import.meta.url);
    // A request for each operation: `build.json` comes last of its folder.
    const asked = new Map(buildFixtures(fixtures).map((one) => [one.operation, one]));
    const operationOf = new Map([
      ...Object.entries(wire.operations),
      ...Object.entries(linkedinAds),
    ] as [string, AnyOperation][]);
    let read = 0;
    for (const { given, id } of cases) {
      if (!isJson(given.answer)) continue;
      const { status, code, message, retryAfter } = given.answer;
      const body = {
        ...(code === null ? {} : { code }),
        ...(message === null ? {} : { message }),
        status,
      };
      for (const name of (given.operations ?? [given.operation]) as string[]) {
        const one = asked.get(name);
        if (!one) throw new Error(`${id}: no fixture of ${name}`);
        const answer = operationOf.get(name)?.parse(one.ctx, one.input, {
          status: status as number,
          headers: retryAfter === null ? {} : { 'retry-after': `${retryAfter}` },
          body: new TextEncoder().encode(JSON.stringify(body)),
        });
        expect(answer, `${id} ${name}`).toMatchObject({ ok: false, error: given.error });
        read += 1;
      }
    }
    expect(read).toBeGreaterThan(380);
  });
});

describe('attacks.json', () => {
  const cases = casesOf('attacks');
  const given = cases.map((one) => one.given);

  it('swaps the account of every operation in the input, the request and the answer', () => {
    const at = given.map((one) => [one.operation, one.at]);
    expect(missing(pairs(attacked, ['input', 'request', 'answer']), at)).toEqual([]);
  });

  it("uses each kind of B's objects under one manager and under one sign-in", () => {
    const roles = ['group', 'ad_group', 'ad', 'page', 'image', 'form', 'rule', 'lead'];
    const used = given.filter((one) => one.at === 'object').map((one) => [one.role, one.shared]);
    expect(missing(pairs(roles, ['manager', 'sign_in']), used)).toEqual([]);
    const listed = given.filter((one) => one.at === 'list').map((one) => one.operation);
    const lists = ['listAccounts', 'listIdentities', 'listObjects', 'findByMarker', 'readFigures'];
    lists.push('listLeadForms', 'listLeads', 'listConversions', 'pageNames');
    expect(missing(lists, listed)).toEqual([]);
  });

  it('runs for managed and for connected accounts', () => {
    for (const operation of attacked) {
      const rows = given.filter((one) => one.operation === operation).flatMap((one) => one.rows);
      expect(missing(['managed', 'connected'], rows), operation).toEqual([]);
    }
  });

  it('tries every wrong pair of method and header, and DELETE of an account of both kinds', () => {
    const door = cases.filter((one) => one.from === 'Q41.1586' && isJson(one.given.request));
    const refused = door.filter((one) => one.expect.outcome === 'nothing_sent');
    const tried = refused.map(({ given: { request } }) => {
      const { method, restliMethod } = request as Json;
      return [method, restliMethod];
    });
    const headers: [string, string][] = [['FINDER', 'GET']];
    headers.push(['PARTIAL_UPDATE', 'POST'], ['BATCH_PARTIAL_UPDATE', 'POST']);
    headers.push(['BATCH_CREATE', 'POST'], ['DELETE', 'DELETE']);
    const wrong = headers.flatMap(([header, good]) =>
      ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']
        .filter((method) => method !== good)
        .map((method) => [method, header]),
    );
    expect(wrong).toHaveLength(20);
    expect(missing(wrong, tried)).toEqual([]);
    const account = refused.filter(
      ({ given: { request } }) => (request as Json).path === '/rest/adAccounts/510000001',
    );
    expect(account.map((one) => one.given.rows)).toEqual([['managed'], ['connected']]);
    // The same account in other writings: a reader that resolves or decodes would reach it.
    const paths = refused.map(({ given: { request } }) => (request as Json).path);
    const writings = ['510000001/', '510000001/adCampaigns/..', '510000001/adCampaigns/%2E%2E'];
    writings.push('%3510000001');
    const hidden = writings.map((path) => `/rest/adAccounts/${path}`);
    expect(missing([...hidden, '/rest/AdAccounts/510000001'], paths)).toEqual([]);
    expect(door.length - refused.length).toBeGreaterThanOrEqual(6);
  });

  it('ends each attack in one of four ways', () => {
    for (const { expect: out, id } of cases) {
      expect(['nothing_sent', 'nothing_stored', 'own_only', 'passes'], id).toContain(out.outcome);
    }
  });
});
