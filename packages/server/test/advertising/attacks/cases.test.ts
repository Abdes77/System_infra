// @vitest-environment node
// Q41.1195: the attack cases are complete and well formed. That each is run by a test of the step it
// names is asked by `node autobuild/steps/tads-checks.mjs attacks`, not here.
import { describe, expect, it } from 'vitest';
import { ATTACK_CASES, ATTACK_GROUPS, attackCase } from './cases.ts';

/**
 * What Q41.1195 lists, group by group, and what the reviews of the plan and the running tracks
 * found: each item with the cases that try it. A case that is dropped is missed here.
 */
const MUST_TRY: Readonly<Record<string, readonly string[]>> = {
  // 1. A route taken over.
  'connect, disconnect and connect again by two tenants at once': ['A1-1', 'A1-3', 'A1-15'],
  'a Page of another tenant': ['A1-17', 'A2-5'],
  'a route put with another tenant account id': ['A1-9', 'A2-5'],
  'two connects of one tenant, both commit orders': ['A1-10', 'A1-16'],
  'a route taken right after its release, and the leads from before': ['A1-2', 'A1-6'],
  'a route left behind by a crash': ['A1-11'],
  'the same account in another spelling': ['A1-24'],
  'a commit whose end nobody has seen': ['A1-12', 'A1-25'],
  'an account that comes back after its route was given up': ['A1-26', 'A1-28'],
  'a route given back while a second one of the tenant is on its way': ['A1-27'],
  // 2. An id of another account or tenant.
  'a file': ['A2-8', 'A2-14'],
  'a place': ['A2-7'],
  'a lead form': ['A2-9'],
  'the task of a lead file': ['A2-26', 'A2-27', 'A2-28', 'A2-29', 'A2-30', 'A2-31'],
  'an id used as something else': ['A2-32', 'A2-33', 'A2-34', 'A2-35', 'A2-36', 'A2-37'],
  'a parent': ['A2-11'],
  'an objectId': ['A2-1', 'A2-2', 'A2-10'],
  undo: ['A2-16', 'A2-24'],
  decide: ['A2-17', 'A2-24'],
  'a key made for another account': ['A2-12'],
  'a removal somebody proposes': ['A2-38'],
  'the basis of the runner': ['A2-39'],
  // 3. The claim.
  'two workers': ['A3-1'],
  'a stop between read and commit': ['A3-2'],
  'a limit lowered in flight': ['A3-3'],
  'a refund during a claim': ['A3-4'],
  'fifty raises of which one fits': ['A3-5'],
  'a change half done and then refused': ['A3-8'],
  'a worker that wakes after its row was claimed again': ['A3-10', 'A3-12'],
  'a stop whose answer is unknown': ['A3-21'],
  // 4. Going round the door.
  'every import of sendWire': ['A4-1'],
  'a change through readWire': ['A4-2'],
  'a workflow, a script, the AI': ['A4-15'],
  'an API key': ['A4-14'],
  'an image larger than 262,144 bytes': ['A4-10'],
  // 5. People.
  'a member who is no admin': ['A5-1'],
  'an admin removed a second ago': ['A5-2'],
  'staff with read only': ['A5-5', 'A5-7'],
  // 6. A platform that lies.
  'another account id in an answer': ['A6-1'],
  'a negative amount': ['A6-2'],
  '10^15 clicks': ['A6-3'],
  'control characters in a name': ['A6-4'],
  'our marker in a campaign of a person': ['A6-5'],
  'a list that never ends': ['A6-6'],
  'a reading that overwrites a newer one': ['A6-8'],
  'getAccount with cap null': ['A6-9'],
  // 7. The clock.
  'the last minute of a month': ['A7-1', 'A7-2'],
  'a change of clocks': ['A7-8'],
  February: ['A7-3', 'A7-4'],
  'zones 26 hours apart, two months at once': ['A7-5', 'A7-6', 'A7-7'],
  'days nobody read after an outage': ['A7-9'],
  // 8. The money of others.
  'the exposure driven by one tenant': ['A8-1', 'A8-2', 'A8-10'],
  'the breaker driven by one tenant': ['A8-3', 'A8-4', 'A8-9'],
  'an endless row of failures': ['A8-3', 'A8-5'],
  'a connected account overspent by a person': ['A8-6'],
  'a budget lowered on the 10th': ['A8-7', 'A8-8'],
  'an exact exposure while a claim raises it': ['A8-11'],
  'the two codes of Meta for one object': ['A8-12'],
  'spending at TikTok that no campaign explains': ['A8-14', 'A8-16'],
  // 9. Leaks.
  'a platform message': ['A9-2', 'A9-3', 'A9-7'],
  'a token': ['A9-6'],
  'the name or amount of another tenant': ['A9-1', 'A9-6', 'A9-9'],
  'a notification, an event, a job payload': ['A9-5', 'A9-6'],
  'a log line, an audit row': ['A9-3', 'A9-4', 'A9-10'],
  // Found by the review of this step.
  'a disconnect while a create is in doubt': ['A1-20'],
  'going on after a stop for what somebody else paused': ['A3-28'],
  'a paid raise of the budget overtaken by a cut': ['A3-29'],
  'a first start without money': ['A3-30'],
  'a ceiling lowered under the budget': ['A3-31'],
  'an undo that is a raise': ['A4-21'],
  'a raise without the approval of the mode approve': ['A5-17'],
  'a budget raised at the platform': ['A6-16'],
  'an account that changes its zone or currency': ['A6-13', 'A6-17'],
  'a day corrected after it was booked': ['A6-18'],
  'a Page lost and taken back by the same tenant': ['A1-21'],
  'a pause in a currency no table has': ['A4-22'],
};

describe('the attack cases', () => {
  it('has all nine groups, numbered as in Q41.1195', () => {
    expect([...new Set(ATTACK_CASES.map((one) => one.group))]).toEqual([...ATTACK_GROUPS]);
    for (const one of ATTACK_CASES) {
      expect(one.id).toMatch(new RegExp(`^A${ATTACK_GROUPS.indexOf(one.group) + 1}-[1-9]\\d*$`));
    }
  });

  it('gives each id and each title once', () => {
    for (const member of ['id', 'title'] as const) {
      const values = ATTACK_CASES.map((one) => one[member]);
      expect(values.filter((value, at) => values.indexOf(value) !== at)).toEqual([]);
    }
  });

  it('has at least 60 cases, every member filled', () => {
    expect(ATTACK_CASES.length).toBeGreaterThanOrEqual(60);
    for (const one of ATTACK_CASES) {
      expect(Object.keys(one).sort(), one.id).toEqual(
        ['attempt', 'expect', 'given', 'group', 'id', 'step', 'title', 'why'].sort(),
      );
      const texts = [one.title, one.given, one.attempt, one.why, one.step, ...one.expect];
      for (const text of texts) {
        expect(text.trim(), one.id).not.toBe('');
        expect(text, one.id).not.toMatch(/\b(TODO|TBD|FIXME|XXX)\b|\?\?/);
      }
      expect(one.expect.length, one.id).toBeGreaterThan(0);
    }
  });

  it.each(Object.entries(MUST_TRY))('tries %s', (_item, ids) => {
    for (const id of ids) expect(attackCase(id).id).toBe(id);
  });
});

describe('attackCase', () => {
  it('gives the case with that id', () => {
    for (const one of ATTACK_CASES) expect(attackCase(one.id)).toBe(one);
  });

  it.each(['A1-0', 'A1-999', 'A10-1', 'a1-1', ' A1-1', '', '__proto__', 'constructor'])(
    'throws for the unknown id "%s"',
    (id) => {
      expect(() => attackCase(id)).toThrow(`no attack case ${id}`);
    },
  );
});
