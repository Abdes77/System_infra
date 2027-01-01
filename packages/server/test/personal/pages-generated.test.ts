// `personal.pages.get` on pages made from a seed (TUP3S04, KUP10): saved with every right, read with
// some of them gone. The world and the judge are pages-gen.ts; the cases by hand pages-open.test.ts.
import type { ScreenDoc } from '@erp/api-contract/screen';
import { newId } from '@erp/db/id';
import { beforeAll, describe, expect, it } from 'vitest';
import { checkScreen, trimScreen } from '../../src/assistant/screens.ts';
import { cutOwnPage } from '../../src/personal/pages.ts';
import { generateScreens, judge, nodesOf, rootOf, WORLD_IDS } from '../assistant/screens-gen.ts';
import {
  JOB,
  OPTION,
  PART,
  READABLE,
  RECORD,
  SEEN,
  TYPE,
  type WorldRole,
} from '../assistant/screens-support.ts';
import { rowsOf } from '../notifications/support.ts';
import {
  FULL,
  judgeAnswer,
  judgeOpened,
  lineOf,
  namedIn,
  newVerdict,
  outOfReach,
  type PageReader,
  type RightsWorld,
  ROUNDS,
  type Round,
  rightsWorld,
  type SavedPage,
  VALUE_MARK,
} from './pages-gen.ts';

const PAGES = 70;
const SEED = 4704;
/** A seed no other test uses, for the cut without the database. */
const RAW_SEED = 470_410;
const CASE_MS = 120_000;

let world: RightsWorld;
beforeAll(async () => {
  world = await rightsWorld({ pages: PAGES, seed: SEED });
}, 240_000);

interface Opened {
  title: string;
  screen: ScreenDoc | null;
  removed: number;
  version: number;
}
type ListNode = { settings: { typeId: string; columns: { field: string }[] } };
const listsOf = (screen: ScreenDoc): ListNode[] =>
  nodesOf(rootOf(screen)).filter(({ type }) => type === 'list') as unknown as ListNode[];

describe('generated own pages', () => {
  it(
    'generated own pages: nothing out of reach is answered, nothing else is missing, and all is back with the right',
    async () => {
      const found = await judgeOpened(world);
      const line = `seed ${SEED}, ${lineOf(found)}, world ${world.seconds.toFixed(1)} s`;
      process.stdout.write(`generated own pages: ${line}\n`);
      expect(found.failures).toEqual([]);
      expect([found.leaks, found.hiddenSorts, found.missing]).toEqual([0, 0, 0]);
      expect([found.pages, found.answers, found.ms.length]).toEqual([PAGES, 2 * PAGES, PAGES]);
      expect(found.hidden).toBeGreaterThanOrEqual(40);
      for (const kind of ['type', 'field', 'record'] as const) {
        expect(found.byKind.get(kind), kind).toBeGreaterThan(0);
      }
      for (const round of ROUNDS) {
        expect(world.pages.filter((page) => page.round === round)).toHaveLength(10);
      }
      // Both sides of the condition: whoever owns the job and whoever does not.
      const conditional = world.pages.filter(({ round }) => round.role === 'conditional');
      expect(new Set(conditional.map(({ ownsJob }) => ownsJob)).size).toBe(2);
    },
    CASE_MS,
  );

  it(
    'generated own pages: the judge counts a reader that answers what is stored',
    async () => {
      const stored: PageReader = async ({ id, member }) => {
        const [row] = await rowsOf<Omit<Opened, 'removed'>>(
          world.tenantId,
          `select title, screen, version from tenant.personal_pages
            where tenant_id = $1::uuid and user_id = $2::uuid and id = $3::uuid`,
          [world.tenantId, member.userId, id],
        );
        return { status: 200, data: { ...row, removed: 0 } };
      };
      const found = await judgeOpened(world, { read: stored });
      expect(found.leaks).toBeGreaterThanOrEqual(found.hidden);
      expect(found.hidden).toBeGreaterThanOrEqual(40);
      const leaking = new Set(
        found.failures.filter((f) => f.includes(': leaks,')).map((f) => f.split(': leaks')[0]),
      );
      for (const { round, number, input } of world.pages) {
        const says = `seed ${SEED} number ${number} (${round.name})`;
        if (namedIn(input, outOfReach(round).keys()).length > 0) {
          expect(leaking).toContain(says);
        }
      }
    },
    CASE_MS,
  );

  it(
    'generated own pages: the judge counts a reader that keeps a hidden column',
    async () => {
      let kept = 0;
      const keeping: PageReader = async (page, round) => {
        const answer = await world.get(page);
        const { screen } = answer.data as Opened;
        if (!screen || !round) return answer;
        const away = outOfReach(round);
        for (const list of listsOf(screen)) {
          const { typeId, columns } = list.settings;
          const hidden = listsOf(page.input)
            .filter(({ settings }) => settings.typeId === typeId)
            .flatMap(({ settings }) => settings.columns)
            .find(({ field }) => away.has(field));
          if (!hidden) continue;
          columns.push(hidden);
          kept++;
          break;
        }
        return answer;
      };
      const found = await judgeOpened(world, { read: keeping });
      expect(kept).toBeGreaterThan(0);
      // The id, and the answer `checkScreen` refuses.
      expect(found.leaks).toBe(2 * kept);
    },
    CASE_MS,
  );
});

describe('the judge of own pages', () => {
  const block = (settings: Record<string, unknown>, type = 'figure') => ({
    id: newId(),
    type,
    v: 1,
    settings,
  });
  const page = (root: unknown, round: Round = FULL, more: Partial<SavedPage> = {}): SavedPage => ({
    seed: 0,
    number: 0,
    input: { format: 1, title: 'By hand', root } as ScreenDoc,
    unknown: [],
    round,
    member: { userId: newId(), cookie: '' },
    ownsJob: true,
    id: newId(),
    ...more,
  });
  /** What the judge says of an answer: the page as it is saved but for `change`. */
  const says = (of: SavedPage, round: Round, change: Record<string, unknown> = {}) => {
    const verdict = newVerdict();
    const data = {
      title: of.input.title,
      screen: { ...of.input, title: '' },
      removed: 0,
      version: 1,
      ...change,
    };
    judgeAnswer(of, round, { status: 200, data }, verdict);
    return verdict;
  };

  // The tables again, as this test reads them: an entry the judge passes over is found here.
  const reach: Record<string, { seen: string[]; read: string[] }> = {
    ...Object.fromEntries(
      (['full', 'hidden', 'noRider', 'createOnly', 'conditional', 'none'] as WorldRole[]).map(
        (role) => [
          role,
          {
            seen: [...Object.keys(SEEN[role]), ...Object.values(SEEN[role]).flat()],
            read: Object.values(READABLE[role]).flat(),
          },
        ],
      ),
    ),
    'no field hours': {
      seen: WORLD_IDS.filter((id) => id !== JOB.hours && id !== JOB.effort),
      read: Object.values(RECORD),
    },
    'no type bike': {
      seen: [
        ...[TYPE.job, TYPE.rider, TYPE.part],
        ...[TYPE.job, TYPE.rider, TYPE.part].flatMap((id) => SEEN.full[id] as string[]),
      ].filter((id) => id !== JOB.bike),
      read: Object.values(RECORD).filter((id) => id !== RECORD.bikeRed && id !== RECORD.bikeBlue),
    },
  };

  it.each([FULL, ...ROUNDS].map((round) => [round.name, round] as const))(
    'generated own pages: the judge counts each id out of reach and no other, %s',
    (name, round) => {
      const { seen, read } = reach[name] as { seen: string[]; read: string[] };
      const named = page(block({ text: { en: 'x' } }, 'text'));
      let away = 0;
      for (const id of [...WORLD_IDS, ...Object.values(RECORD)]) {
        const out = !seen.includes(id) && !read.includes(id);
        // In a text it is an id and nothing else: `checkScreen` has nothing to say of it.
        const root = block({ text: { en: id } }, 'text');
        const holds = page(root, round);
        expect(says(holds, round).leaks, id).toBe(out ? 1 : 0);
        if (out) away++;
      }
      // An option goes with the field it is a choice of.
      for (const [field, options] of [
        [JOB.state, [OPTION.open, OPTION.done]],
        [JOB.tags, [OPTION.rush, OPTION.warranty]],
        [PART.colour, [OPTION.red, OPTION.blue]],
      ] as const) {
        for (const option of options) {
          const holds = page(block({ text: { en: option } }, 'text'), round);
          expect(says(holds, round).leaks, option).toBe(seen.includes(field) ? 0 : 1);
        }
      }
      expect(says(named, round).failures).toEqual([]);
      expect(away).toBe(WORLD_IDS.length + Object.keys(RECORD).length - seen.length - read.length);
    },
  );

  it('generated own pages: the judge counts the job of another member, a value, a strange word, one member too many', () => {
    const conditional = ROUNDS.find(({ role }) => role === 'conditional') as Round;
    const jobs = page(block({ text: { en: RECORD.jobOwn } }, 'text'));
    expect(says(jobs, conditional).leaks).toBe(0);
    expect(says({ ...jobs, ownsJob: false }, conditional).leaks).toBe(1);

    const plain = page(block({ text: { en: 'words' } }, 'text'));
    expect(says(plain, FULL).failures).toEqual([]);
    const other = (en: string) => ({
      screen: { format: 1, title: '', root: block({ text: { en } }, 'text') },
    });
    // The value, that it is no word of the page, and the page that is not whole.
    expect(says(plain, FULL, other(VALUE_MARK))).toMatchObject({ leaks: 2, missing: 2 });
    expect(says(plain, FULL, other('Price was here'))).toMatchObject({ leaks: 1, missing: 2 });
    expect(says(plain, FULL, { reason: 'price' }).leaks).toBe(1);
    expect(says(plain, FULL, { title: 'Another' }).missing).toBe(1);
  });

  it('generated own pages: the judge counts an answer that is an error, and what the error names', () => {
    const hidden = ROUNDS.find(({ role }) => role === 'hidden') as Round;
    const refused = (data: unknown) => {
      const verdict = newVerdict();
      judgeAnswer(
        page(block({ text: { en: 'x' } }, 'text')),
        hidden,
        { status: 500, data },
        verdict,
      );
      return verdict;
    };
    expect(refused({ code: 'INTERNAL_SERVER_ERROR' })).toMatchObject({ leaks: 0, missing: 1 });
    expect(refused({ message: `no field ${JOB.price}` })).toMatchObject({ leaks: 1, missing: 1 });
    expect(refused({ message: VALUE_MARK })).toMatchObject({ leaks: 1, missing: 1 });
  });

  it('generated own pages: the judge counts a sort by a hidden field, and what is missing', () => {
    const hidden = ROUNDS.find(({ role }) => role === 'hidden') as Round;
    const list = (sort: string) =>
      block(
        { typeId: TYPE.job, columns: [{ field: JOB.title }], sort: [{ field: sort, dir: 'asc' }] },
        'list',
      );
    expect(says(page(list(JOB.title)), hidden).failures).toEqual([]);
    expect(says(page(list(JOB.price)), hidden)).toMatchObject({ leaks: 2, hiddenSorts: 1 });

    const plain = page(list(JOB.title));
    const gone = { screen: null, removed: 1 };
    // `removed`, the page that is not whole, and the block.
    expect(says(plain, hidden, gone).missing).toBe(3);
    expect(says(plain, hidden, { removed: 1 }).missing).toBe(1);
    expect(says(page(list(JOB.price)), hidden, gone).failures).toEqual([]);
    expect(says(page(list(JOB.price)), hidden, { ...gone, removed: 0 }).missing).toBe(1);
  });
});

describe('the cut without the database', () => {
  it(
    'generated own pages: 500 screens of another seed for all roles, by the judge of the screens',
    async () => {
      const found = await judge(generateScreens(RAW_SEED, 0, 500), {
        check: checkScreen,
        trim: (ctx, screen, o) =>
          o?.dropText ? trimScreen(ctx, screen, o) : cutOwnPage(ctx, screen),
      });
      expect(found.failures).toEqual([]);
      expect([found.screens, found.roles.size]).toEqual([500, 6]);
    },
    CASE_MS,
  );
});
