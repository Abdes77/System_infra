// @vitest-environment node
// Tells the stories of the guard to the home in memory, and proves of the stories themselves that they bite (faulty
// homes fail them), that they keep the order of the groups, and that they know nothing but the interface.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Origin } from '@erp/experiment-rules';
import { describe, expect, it } from 'vitest';
import type { Ask, Confirmation, GuardHome, HomeName } from './home.ts';
import { tellStory } from './kit.ts';
import { MemoryGuardHome, type Seen } from './memory-guard-home.ts';
import { type ApplyRow, HOUR, type TestRow } from './memory-rows.ts';
import {
  GUARD_GROUPS,
  GUARD_STORIES,
  type GuardGroup,
  storiesFor,
  tellGuardStories,
} from './tell.ts';

tellGuardStories(new MemoryGuardHome(), 'memory', GUARD_GROUPS);

/** Tells each story of the groups to a home of its own; answers why each one that failed did. */
async function failures(
  make: () => GuardHome,
  groups: readonly GuardGroup[] = GUARD_GROUPS,
): Promise<Record<string, Error>> {
  const failed: Record<string, Error> = {};
  for (const story of groups.flatMap((group) => storiesFor(make().name, group))) {
    await tellStory(story, make()).catch((error: Error) => {
      failed[story.id] = error;
    });
  }
  return failed;
}

class CountsRefusedInA extends MemoryGuardHome {
  protected override choose(seen: Seen, ask: Ask) {
    const answer = super.choose(seen, ask);
    return answer.why === 'refused' ? { ...answer, counts: 'a' as const } : answer;
  }
}
class DrawsWhilePaused extends MemoryGuardHome {
  protected override choose(seen: Seen, ask: Ask) {
    const answer = super.choose(seen, ask);
    return answer.why === 'paused' && ask.unit ? { ...answer, counts: 'b' as const } : answer;
  }
}
class DropsWithoutStage extends MemoryGuardHome {
  protected override drop(...of: Parameters<MemoryGuardHome['drop']>) {
    super.drop(...of);
    of[0].stages.pop();
  }
}
class UndoesOverChange extends MemoryGuardHome {
  protected override goBack(record: ApplyRow) {
    this.row(record.kind).inUse[record.subject] = record.after;
    return super.goBack(record);
  }
}
class LetsKindApply extends MemoryGuardHome {
  protected override mayApply(input: Parameters<MemoryGuardHome['mayApply']>[0]) {
    if (input.by !== 'kind') super.mayApply(input);
  }
}
class TakesOldConfirmation extends MemoryGuardHome {
  protected override checkConfirmed(test: TestRow, by: Origin, sent?: Confirmation) {
    super.checkConfirmed(test, by, sent && { ...sent, rev: test.rev });
  }
}
class RecordsOutside extends MemoryGuardHome {
  private late: Parameters<MemoryGuardHome['writeRecord']>[0] | null = null;
  protected override writeRecord(record: Parameters<MemoryGuardHome['writeRecord']>[0]) {
    this.late = record;
  }
  protected override async tx<T>(work: () => T): Promise<T> {
    const result = await super.tx(work);
    const { late } = this;
    this.late = null;
    if (late) {
      await super.tx(() => {
        super.writeRecord(late);
        this.wrote();
      });
    }
    return result;
  }
}
class LeavesWinnerUnwatched extends MemoryGuardHome {
  protected override watchedUntil = (test: TestRow) =>
    test.state === 'watching' ? this.now() + HOUR : test.watchedUntil;
}
class StartsAnyNumber extends MemoryGuardHome {
  protected override checkEngine(...of: Parameters<MemoryGuardHome['checkEngine']>) {
    if (of[1] !== 'test.start') super.checkEngine(...of);
  }
}
class CountsTimeSwitchedOff extends MemoryGuardHome {
  protected override offMs = () => 0;
}
class DrawsAgain extends MemoryGuardHome {
  protected override choose(seen: Seen, ask: Ask) {
    const { test } = seen;
    const isNewStage = test !== null && test.stages.length > 1 && Boolean(test.stages.at(-1)?.b);
    return super.choose(isNewStage ? { ...seen, test: { ...test, units: {} } } : seen, ask);
  }
}
class LetsAiPassStaff extends MemoryGuardHome {
  protected override isWithStaff = () => false;
}

describe('the stories bite', () => {
  it.each<[string, new () => MemoryGuardHome, string[]]>([
    [
      'a refused unit is counted in a',
      CountsRefusedInA,
      ['GS17', 'GS18', 'GS20', 'GS27', 'GS29', 'GS30', 'GS32'],
    ],
    ['a paused test draws', DrawsWhilePaused, ['GS22', 'GS23', 'GS24']],
    ['a drop begins no new stage', DropsWithoutStage, ['GS27', 'GS29', 'GS30', 'GS31', 'GS32']],
    ['an undo overwrites a later change', UndoesOverChange, ['GS36', 'GS45']],
    ['a kind applies in the mode staff first', LetsKindApply, ['GS33']],
    ['a confirmation with an old rev is taken', TakesOldConfirmation, ['GS14']],
    ['the record is written outside the transaction', RecordsOutside, ['GS34']],
    ['a silent watcher leaves a watched winner in use', LeavesWinnerUnwatched, ['GS22']],
    ['a fourth test of the AI starts', StartsAnyNumber, ['GS11']],
    ['time that testing was switched off counts', CountsTimeSwitchedOff, ['GS41']],
    ['a new stage draws the units again', DrawsAgain, ['GS16']],
    ['the AI applies a winner that waits for staff', LetsAiPassStaff, ['GS38']],
  ])('when %s', async (_, Faulty, ids) => {
    const failed = await failures(() => new Faulty());
    expect(Object.keys(failed)).toEqual(ids);
    // It is the story that says so, not a home that broke down.
    for (const error of Object.values(failed)) expect(error.name).toBe('AssertionError');
  });
});

describe('the stories keep the order of the groups', () => {
  /** A home that is connected up to this group. */
  function upTo(group: GuardGroup): GuardHome {
    const home = new MemoryGuardHome();
    const later = GUARD_GROUPS.slice(GUARD_GROUPS.indexOf(group) + 1);
    for (const one of later) if (one !== 'touch' && one !== 'list') home[one] = undefined;
    if (group === 'list') return home;
    // What `home.ts` says the later groups use of the list.
    const { save, read, setMode, inUse, putInUse } = home.list;
    return Object.assign(home, { list: { save, read, setMode, inUse, putInUse } });
  }

  it.each(GUARD_GROUPS)('%s needs no later group', async (group) => {
    expect(await failures(() => upTo(group), [group])).toEqual({});
  });

  it('a story that needs a later group fails and names it', async () => {
    const failed = await failures(() => upTo('touch'), ['apply', 'watch']);
    const ids = [...GUARD_STORIES.apply, ...GUARD_STORIES.watch].map(({ id }) => id);
    expect(Object.keys(failed)).toEqual(ids);
    for (const { message } of Object.values(failed))
      expect(message).toMatch(/has no `(apply|watch)`/);
  });
});

describe('the stories fit every home', () => {
  it('none leaves an open test behind, which a tick of a later story would meet', async () => {
    class Counted extends MemoryGuardHome {
      openTests = () => this.open().length;
    }
    const home = new Counted();
    for (const story of GUARD_GROUPS.flatMap((group) => GUARD_STORIES[group])) {
      await tellStory(story, home);
      expect(home.openTests(), story.id).toBe(0);
    }
  });

  it.each<[HomeName, boolean]>([
    ['platform', true],
    ['platform', false],
    ['tenant', true],
    ['tenant', false],
  ])('%s, a fresh read: %s', async (name, hasFresh) => {
    expect(await failures(() => new MemoryGuardHome(name, hasFresh))).toEqual({});
  });

  it('there are 47, each once', () => {
    const ids = GUARD_GROUPS.flatMap((group) => GUARD_STORIES[group].map(({ id }) => id));
    const all = Array.from({ length: 47 }, (_, i) => `GS${String(i + 1).padStart(2, '0')}`);
    expect([...ids].sort()).toEqual(all);
  });

  it('they know the interface only, reach a group through `part` and wait for nothing', () => {
    const dir = dirname(fileURLToPath(import.meta.url));
    const told = [...GUARD_GROUPS.map((group) => `${group}.ts`), 'kit.ts', 'home.ts', 'tell.ts'];
    expect(readdirSync(dir)).toEqual(expect.arrayContaining(told));
    const allowed = ['vitest', '@erp/experiment-rules', ...told.map((file) => `./${file}`)];
    for (const file of told) {
      const source = readFileSync(join(dir, file), 'utf8');
      const imports = [...source.matchAll(/\b(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)];
      for (const [, from] of imports) expect(allowed, file).toContain(from);
      expect(source, file).not.toMatch(/\.(skip|todo|only|fails|runIf|skipIf)\b/);
      expect(source, file).not.toMatch(/\b(setTimeout|setInterval|setImmediate|useFakeTimers)\b/);
      expect(source, file).not.toMatch(/\bDate\b|\bperformance\b/);
      expect(source, file).not.toMatch(/\bhome\.(list|start|arm|apply|watch)\b/);
    }
  });
});
