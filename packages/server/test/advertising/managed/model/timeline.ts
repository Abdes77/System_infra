// Plays a timeline of `attacks/money-*.json` as it is written and answers every place where the rules
// come to something else.
import type { MoneyTimeline } from '../expected/read.ts';
import { isOwn } from './books.ts';
import { HOUR } from './platform.ts';
import type { Rules } from './rules.ts';
import { World } from './world.ts';

/** No limit of a month plays a part in the timelines. */
const NO_LIMIT = 1_000_000;
const NEVER = Number.POSITIVE_INFINITY;

export function playTimeline(timeline: MoneyTimeline, rules: Rules): string[] {
  const wrong: string[] = [];
  const world = new World(rules, Date.UTC(2027, 2, 1));
  world.account('first');
  /** What the slot keeps of a closed tenant, also when its rows are deleted. */
  let leftMinor: number | undefined;
  let outMinor = 0;

  for (const [index, step] of timeline.steps.entries()) {
    const same = (what: string, got: unknown, wanted: unknown) => {
      if (got === wanted) return;
      wrong.push(
        `${timeline.id} step ${index + 1} hour ${step.hour}: ${what} ${got}, not ${wanted}`,
      );
    };
    world.moveTo(step.hour * HOUR);
    if (step.event === 'paid') world.receivedMinor += step.minor;
    else if (step.event === 'closed') {
      leftMinor = 0;
      for (const { books } of world.all.values()) {
        books.lastPauseAt = world.now();
        leftMinor += books.leftMinor();
      }
    } else if (step.event === 'deleted') {
      world.forget();
    } else {
      const { books, platform } = world.account(step.account);
      const sentAs = (sent: {
        answer: 'done' | 'refused' | 'none';
        movedAtHour: number | null;
      }) => {
        const movesAt = sent.movedAtHour === null ? null : sent.movedAtHour * HOUR;
        platform.plans = [
          { answer: sent.answer, movesAt, listedAfter: NEVER, early: 0, tax: null },
        ];
      };
      const row = (id: string | null) => {
        const at = timeline.steps
          .flatMap((one) =>
            'sent' in one && one.sent && one.account === step.account ? one.sent.deposit : [],
          )
          .indexOf(id ?? '');
        return books.rows.filter(isOwn)[at];
      };
      switch (step.event) {
        case 'in':
          if (step.sent) sentAs(step.sent);
          same(
            'in',
            books.sendIn((books.reading?.minor ?? 0) + step.wantMinor, NO_LIMIT, null),
            step.deltaMinor,
          );
          break;
        case 'back':
          sentAs(step.sent);
          same('back', books.sendBack({ how: 'all' }), step.deltaMinor);
          break;
        case 'spent':
          platform.spend(step.minor, NEVER);
          break;
        case 'reported':
          platform.report(step.minor);
          break;
        case 'reading':
          same('reversed', books.read(), step.reversedMinor ?? 0);
          same('balance', books.reading?.minor, step.balanceMinor);
          break;
        case 'list': {
          const { entry } = step;
          if (entry) {
            const listed = platform.entries.find(
              (one) => one.deltaMinor === entry.deltaMinor && one.at === entry.atHour * HOUR,
            );
            if (!listed) throw new Error(`${timeline.id}: the platform has no entry ${entry.id}`);
            Object.assign(listed, { id: entry.id, listedAt: world.now() });
          }
          books.list();
          books.judge();
          if (entry) {
            const found = books.rows.find((one) => one.transactionId === entry.id);
            same('row of the entry', found?.id, row(step.deposit)?.id);
            same('its state', found?.state, 'done');
          }
          if (step.silence) same('silence', row(step.silence)?.failedHow, 'silence');
          break;
        }
        case 'suspended':
          same('kept', platform.balance(), step.keptMinor);
          platform.suspend(null);
          break;
        case 'lifted':
          platform.suspend(world.now());
          platform.moveTo(world.now());
          same('lifted', platform.balance(), step.minor);
          break;
        case 'written_off':
          // The list is read every day (Q41.1242); the timelines name only the reads that find something.
          books.list();
          same('to write off', books.mayWriteOff(), step.minor);
          if (books.mayWriteOff() >= step.minor) books.writeOff(step.minor);
          break;
        case 'force':
          // Nothing of what is counted changes: the open deposit stays open.
          break;
      }
    }
    if (step.event !== 'deleted') outMinor = world.outMinor();
    const putIns = [...world.all.values()].map(({ name, books }) => `${name} ${books.putIn()}`);
    const wanted = Object.entries(step.putIn).map(([name, minor]) => `${name} ${minor}`);
    same('putIn', putIns.join(', '), wanted.join(', '));
  }

  const openTask = leftMinor ? 'money_left' : undefined;
  const { why: _why, ...wanted } = timeline.expect;
  for (const [what, got] of Object.entries({ outMinor, leftMinor, openTask })) {
    const want = wanted[what as keyof typeof wanted];
    if (got !== want) wrong.push(`${timeline.id} at the end: ${what} ${got}, not ${want}`);
  }
  return wrong;
}
