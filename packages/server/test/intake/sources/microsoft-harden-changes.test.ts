import type { Json, JsonObject } from '@erp/config';
import { closeConnections } from '@erp/db/testing';
import { afterAll, describe, expect, it, vi } from 'vitest';
import {
  ALDRE_ID,
  DEFAULT_ID,
  GROUP_IDS,
  HOME_ID,
  KUNDER_ID,
  KUNDER_PERSON_ID,
  LEVERANTOR_PERSON_ID,
  LEVERANTORER_ID,
  type MicrosoftWorld,
  type MicrosoftWorldOptions,
  NORR_ID,
  NORR_PERSON_ID,
  PRIVAT_ID,
  PRIVAT_PERSON_ID,
} from './fakes/microsoft.ts';
import { type Fault, faults } from './kit.ts';

import {
  both,
  codes,
  contextOf,
  deltaLink,
  drain,
  fieldsOf,
  HOME_DELTA,
  ids,
  list,
  microsoftContacts,
  type Options,
  only,
  onlyOurs,
  prepare,
  type Read,
  read,
  removed,
  type Said,
  says,
  small,
  smallMailbox,
  sorted,
  start,
  type Vendor,
  when,
  whole,
  without,
  worldOf,
} from './microsoft-harden-kit.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});
prepare();

// ---------- H8 ----------

/** What happens to the mailbox, a step at a time, each `every` pages after the one before. */
interface Change {
  name: string;
  options?: MicrosoftWorldOptions;
  before?: (world: MicrosoftWorld, mailbox: Map<string, string>) => void;
  steps: ((world: MicrosoftWorld, mailbox: Map<string, string>) => void)[];
}

const person =
  (id: string, to: string): Change['steps'][number] =>
  (world, mailbox) => {
    world.movePerson(id, to);
    mailbox.set(id, to);
  };
/** The folder the step before made. */
const newest = (mailbox: Map<string, string>) => mailbox.get(DEFAULT_ID(3)) ?? '';
const intoNew: Change['steps'][number] = (world, mailbox) => {
  const [folder = ''] = world.addFolders(1, KUNDER_ID);
  world.movePerson(DEFAULT_ID(3), folder);
  mailbox.set(DEFAULT_ID(3), folder);
};
const emptied = (defaultListed: boolean): Change => ({
  name: `the default folder is empty at first and filled later (listed: ${defaultListed})`,
  options: { defaultListed },
  before: (world, mailbox) => {
    world.emptyDefault();
    without(mailbox, HOME_ID);
  },
  steps: [person(KUNDER_PERSON_ID(1), HOME_ID), person(PRIVAT_PERSON_ID(1), HOME_ID)],
});

const CHANGES: Change[] = [
  { name: 'a folder put below another', steps: [(w) => w.moveFolder(LEVERANTORER_ID, KUNDER_ID)] },
  {
    name: 'a folder with folders put below the default one, and a person into it',
    steps: [(w) => w.moveFolder(NORR_ID, HOME_ID), person(DEFAULT_ID(1), NORR_ID)],
  },
  {
    name: 'a folder renamed, and a person into it',
    steps: [(w) => w.renameFolder(NORR_ID, 'Söder'), person(LEVERANTOR_PERSON_ID(1), NORR_ID)],
  },
  {
    name: 'a folder removed with the folders below it',
    steps: [
      (world, mailbox) => {
        world.removeFolder(KUNDER_ID);
        without(mailbox, KUNDER_ID, NORR_ID);
      },
    ],
  },
  {
    name: 'a person into a new folder, which is then removed',
    steps: [
      intoNew,
      (world, mailbox) => {
        world.removeFolder(newest(mailbox));
        mailbox.delete(DEFAULT_ID(3));
      },
    ],
  },
  {
    name: 'a person into a new folder, and on into one read before or after',
    steps: [intoNew, person(DEFAULT_ID(3), KUNDER_ID), person(DEFAULT_ID(3), LEVERANTORER_ID)],
  },
  emptied(true),
  emptied(false),
];

describe('H8 nothing is lost without a word', () => {
  it.each(CHANGES)(
    '$name: at every stage of a whole read and of one of changes, right after the next',
    async ({ options, before, steps }) => {
      const t = await start(options, true);
      /** One read; one that says that it has lost its place is made anew, from nothing. */
      const settled = async (
        mark: string | null,
        table: Map<string, string | null>,
        after?: Options['after'],
      ): Promise<Read> => {
        const r = await read(t, { size: 2, mark, table, ...(after && { after }) });
        if (r.code === null) return r;
        expect(r.code).toBe('cursor_expired');
        table.clear();
        const anew = await read(t, { size: 2, table });
        expect(anew.code).toBeNull();
        return anew;
      };
      for (const during of ['whole', 'changes'] as const) {
        let pages = 1;
        for (let stage = 0; stage <= pages; stage += 1) {
          const world = small(t, options);
          const mailbox = smallMailbox();
          before?.(world, mailbox);
          const table = new Map<string, string | null>();
          const left = [...steps];
          const step = (page: number) => {
            // Two pages lie between two steps, so that each can fall into a lookup.
            if (page >= stage && (page - stage) % 2 === 0) left.shift()?.(world, mailbox);
          };
          let mark: string | null = null;
          if (during === 'changes') mark = (await read(t, { size: 2, table })).mark;
          step(0);
          const first = await settled(mark, table, step);
          pages = Math.max(pages, first.pages);
          for (const late of left.splice(0)) late(world, mailbox);
          const next = await settled(first.mark, table);
          expect({ during, stage, ids: sorted(table.keys()) }).toEqual({
            during,
            stage,
            ids: sorted(mailbox.keys()),
          });
          if (stage % 5 > 0) continue;
          // And nothing is left to say.
          const quiet = await read(t, { mark: next.mark });
          expect([quiet.code, ids(quiet), quiet.deleted]).toEqual([null, [], []]);
        }
        expect(pages).toBeGreaterThan(8);
      }
    },
    600_000,
  );

  it('a folder of the mark that answers 404, wherever it is asked: never folder_gone', async () => {
    const t = await start();
    const world = small(t);
    const mark = (await read(t)).mark as string;
    world.movePerson(DEFAULT_ID(1), NORR_ID);
    world.movePerson(DEFAULT_ID(2), KUNDER_ID);
    for (const folder of [HOME_ID, KUNDER_ID, NORR_ID, ALDRE_ID, LEVERANTORER_ID, PRIVAT_ID]) {
      const at = `/me/contactFolders/${folder}`;
      const named = [NORR_ID, KUNDER_ID].includes(folder) ? [at] : [];
      for (const path of [`${at}/childFolders`, `${at}/contacts/delta`, ...named]) {
        t.s.fault = only(path, faults.status(404));
        const r = await read(t, { mark });
        expect([path, r.code, codes(r)]).toEqual([path, 'cursor_expired', []]);
      }
    }
  });

  it('a name that is gone after a page of its people was handed on: read anew, not passed over', async () => {
    const t = await start();
    small(t);
    let asked = 0;
    t.s.fault = only(`/me/contactFolders/${KUNDER_ID}`, (req, real) => {
      asked += 1;
      return asked === 1 ? real() : faults.status(404)(req, real);
    });
    const r = await read(t, { size: 2 });
    // The first two would stay in the table for good, since no token of the folder is kept.
    expect(ids(r)).toContain(KUNDER_PERSON_ID(1));
    expect([r.code, codes(r)]).toEqual(['cursor_expired', []]);
  });

  it('a new folder that goes after a lookup handed on a person of it: read anew', async () => {
    const t = await start();
    const world = small(t);
    const table = new Map<string, string | null>();
    const mark = (await read(t, { table })).mark;
    const [folder = ''] = world.addFolders(1);
    world.movePerson(DEFAULT_ID(1), folder);
    const r = await read(t, {
      mark,
      table,
      after: (_n, { page }) => {
        if (page.ids.includes(DEFAULT_ID(1))) world.removeFolder(folder);
      },
    });
    expect([r.code, codes(r)]).toEqual(['cursor_expired', []]);
    // Without a person handed on, a new folder that goes is passed over and said.
    const [other = ''] = world.addFolders(1);
    t.s.fault = only(`/me/contactFolders/${other}/contacts/delta`, faults.status(404));
    const calm = await read(t);
    expect([calm.code, codes(calm)]).toEqual([null, ['folder_gone']]);
  });

  it('`delta` for an id: bad_answer, never a row or a name, and nobody is asked for it', async () => {
    const t = await start();
    small(t);
    for (const id of ['delta', 'Delta']) {
      const cases: [Fault, string][] = [
        [only(HOME_DELTA, list([whole(id, { displayName: 'x' })], deltaLink())), 'contacts'],
        [only(HOME_DELTA, list([removed(id)], deltaLink())), 'contacts'],
        [only('/me/contactFolders', list([{ id }])), 'contacts'],
        [only('/me/distributionLists', list([{ id }])), 'contact_groups'],
      ];
      for (const [fault, object] of cases) {
        t.s.fault = fault;
        const r = await read(t, { object });
        expect([r.code, ids(r).includes(id)]).toEqual(['bad_answer', false]);
      }
    }
    const asked = t.s.requests.map((q) => decodeURIComponent(q.path));
    expect(asked.filter((path) => /(contacts|Folders|Lists)\/delta$/i.test(path))).toEqual(
      asked.filter((path) => path === `/v1.0${HOME_DELTA}`),
    );
    // A list in place of the one thing that was asked for is no person and no group either.
    for (const id of ['delta', 'Delta']) {
      t.s.fault = only(`/me/distributionLists/${GROUP_IDS.styrelsen}`, says({ id }));
      const r = await read(t, { object: 'contact_groups' });
      expect([r.code, ids(r).includes(id)]).toEqual(['bad_answer', false]);
    }
    const people = [whole('p1')];
    t.s.fault = both(
      only(HOME_DELTA, list([removed('p1')], deltaLink())),
      only('/me/contacts/p1', list(people)),
      only(`/me/distributionLists/${GROUP_IDS.styrelsen}`, list([{ id: 'g' }])),
    );
    expect(await read(t)).toMatchObject({ code: 'bad_answer', rows: [], deleted: [] });
    expect(await read(t, { object: 'contact_groups' })).toMatchObject({
      code: 'bad_answer',
      rows: [],
    });
  });

  it('a person in the answers of two folders is there once, as the later one says', async () => {
    const t = await start();
    const world = small(t);
    const table = new Map<string, string | null>();
    const twice = whole(KUNDER_PERSON_ID(1), { parentFolderId: HOME_ID });
    t.s.fault = only(HOME_DELTA, list([twice], deltaLink()));
    const r = await read(t, { table });
    expect(r.code).toBeNull();
    expect(ids(r).filter((id) => id === KUNDER_PERSON_ID(1))).toHaveLength(2);
    expect(table.get(KUNDER_PERSON_ID(1))).toBe('Kunder');
    expect(world).toBe(worldOf(t));
  });

  it.each([204, 304])(
    'an empty %i at every place of every list',
    async (status) => {
      const empty = faults.empty(status);
      const t = await start();
      const calm = await read(t);
      // The question for the default folder is no list of the read: its people name it as well.
      t.s.fault = only('/me/contacts', empty);
      const unnamed = await read(t);
      expect([unnamed.code, codes(unnamed), ids(unnamed).length]).toEqual([
        null,
        [],
        ids(calm).length,
      ]);
      // An empty body is no list, at the first request of one either: what it holds would be lost.
      for (const path of [
        HOME_DELTA,
        '/me/contactFolders',
        `/me/contactFolders/${KUNDER_ID}/childFolders`,
        `/me/contactFolders/${KUNDER_ID}/contacts/delta`,
      ]) {
        t.s.fault = only(path, empty);
        for (const mark of [null, calm.mark]) {
          const r = await read(t, { mark });
          expect([path, r.code, r.mark, r.deleted]).toEqual([path, 'bad_answer', null, []]);
        }
      }
      t.s.fault = only('/me/distributionLists', empty);
      expect((await read(t, { object: 'contact_groups' })).code).toBe('bad_answer');

      // With a token or a number of a list: its rest would be lost.
      for (const lists of ['skip', 'token'] as const) {
        await t.s.close();
        const u = await start({ lists });
        worldOf(u).longTokens(40);
        worldOf(u).addFolders(101, KUNDER_ID);
        worldOf(u).addGroups(100);
        const going = (path: string) =>
          when((p, url) => p === `/v1.0${path}` && /skip(token)?=/.test(url), empty);
        for (const [path, object] of [
          [HOME_DELTA, 'contacts'],
          [`/me/contactFolders/${KUNDER_ID}/childFolders`, 'contacts'],
          ['/me/distributionLists', 'contact_groups'],
        ] as const) {
          u.s.fault = going(path);
          expect([path, (await read(u, { object })).code]).toEqual([path, 'bad_answer']);
        }
      }
    },
    240_000,
  );
});

// ---------- H17 ----------

describe('H17 folders left out of the list', () => {
  /** A mailbox that says of anybody who left a folder only that: gone, moved or in the bin. */
  interface Box {
    folders: string[];
    /** Where each person is; whoever is not here answers 404. */
    people: Map<string, string>;
    /** Whom each folder names as removed: a list for each page. */
    left: Record<string, string[][]>;
  }
  const HOME = 'home';
  const vendorOf = (box: Box): Vendor => ({
    import_home: () => ({ rows: [{ id: 'h1', parentFolderId: HOME }] }),
    import_folders: ({ folder, skip_token: skip }): Said => {
      if (folder !== undefined) return { rows: [] };
      const from = Number(String(skip ?? 'l0').slice(1));
      const rows = box.folders.slice(from, from + 100).map((id) => ({ id }));
      return from + 100 < box.folders.length ? { rows, next: `l${from + 100}` } : { rows };
    },
    import_page: ({ folder, skip_token: skip }): Said => {
      const at = Number(String(skip ?? 's0').slice(1));
      const pages = box.left[String(folder)] ?? [];
      const rows = (pages[at] ?? []).map(removed);
      return at + 1 < pages.length ? { rows, next: `s${at + 1}` } : { rows, delta: 'd' };
    },
    import_person: ({ person }) => {
      const parentFolderId = box.people.get(String(person));
      return parentFolderId === undefined
        ? 404
        : { person: whole(String(person), { parentFolderId }) };
    },
    import_folder: () => ({ folder: { displayName: 'x' } }),
  });
  const named = (n: number, chars: number) =>
    Array.from({ length: n }, (_, i) => `f${i}-`.padEnd(chars, 'x'));
  /** Of `kind`, one person in each place somebody can be after leaving a folder. */
  const leavers = (kind: string, folders: string[]): [string, string | undefined][] => [
    [`${kind}-last`, folders.at(-1)],
    [`${kind}-dead`, undefined],
    [`${kind}-last2`, folders.at(-1)],
    [`${kind}-bin`, 'deleteditems'],
    [`${kind}-first`, folders[0]],
    [`${kind}-last3`, folders.at(-1)],
  ];
  /** Before the walk of a whole read nobody knows the folders: that has a test of its own. */
  const boxOf = (folders: string[], home: boolean): Box => {
    const box: Box = { folders, people: new Map(), left: {} };
    // The default folder names them on two pages, the first folder and the last but one too.
    for (const [folder, kinds] of [
      [HOME, home ? ['h', 'i'] : []],
      [folders[0] as string, ['j']],
      [folders.at(-2) as string, ['k']],
    ] as const) {
      box.left[folder] = kinds.map((kind) =>
        leavers(kind, folders).map(([id, at]) => {
          if (at !== undefined) box.people.set(id, at);
          return id;
        }),
      );
    }
    return box;
  };
  const of = (box: Box, ...ends: string[]) => {
    const all = Object.values(box.left).flat(2);
    return sorted(all.filter((id) => ends.includes(id.split('-')[1] as string)));
  };
  const BOUNDS: [string, number, number][] = [
    ['200 folders', 200, 10],
    ['40,000 characters', 78, 500],
  ];

  it.each(
    BOUNDS.flatMap((bound) => (['whole', 'changes'] as const).map((r) => [...bound, r] as const)),
  )(
    'at the bound of %s (%i of %i characters), a read %s: nothing is left out, the bin is deleted',
    async (_what, fit, chars, during) => {
      const folders = named(fit, chars);
      const empty = { folders, people: new Map(), left: {} };
      const mark = during === 'whole' ? null : (await drain(vendorOf(empty))).mark;
      const box = boxOf(folders, during === 'changes');
      const r = await drain(vendorOf(box), { mark });
      expect([r.code, codes(r)]).toEqual([null, []]);
      expect(sorted(r.deleted)).toEqual(of(box, 'bin', 'dead'));
      expect(sorted(r.ids)).toEqual(of(box, 'first', 'last', 'last2', 'last3'));
    },
  );

  it.each(
    BOUNDS.flatMap((bound) => (['whole', 'changes'] as const).map((r) => [...bound, r] as const)),
  )(
    'one folder over the bound of %s (%i of %i characters), a read %s: only a 404 is deleted',
    async (_what, fit, chars, during) => {
      const folders = named(fit + 1, chars);
      const before = { folders: folders.slice(0, fit), people: new Map(), left: {} };
      const mark = during === 'whole' ? null : (await drain(vendorOf(before))).mark;
      const box = boxOf(folders, during === 'changes');
      const vendor = vendorOf(box);
      const r = await drain(vendor, { mark });
      expect([r.code, codes(r)]).toEqual([null, ['too_many_folders']]);
      expect(sorted(r.deleted)).toEqual(of(box, 'dead'));
      expect(sorted(r.ids)).toEqual(of(box, 'first'));
      // The next read of changes walks anew and meets the same bound.
      const again = await drain(vendor, { mark: r.mark });
      expect([again.code, codes(again)]).toEqual([null, ['too_many_folders']]);
      expect(sorted(again.deleted)).toEqual(of(box, 'dead'));
      // One folder less, and the one that was left out is read; its people come as rows.
      const fits = boxOf(folders, true);
      fits.folders = folders.slice(1);
      fits.left = { [folders.at(-2) as string]: [['k-last', 'k-bin']] };
      const {
        home,
        token,
        folders: marked,
      } = JSON.parse(again.mark as string) as JsonObject & {
        folders: Json[];
      };
      const less = JSON.stringify({ v: 1, home, token, folders: marked.slice(1) });
      const then = await drain(vendorOf(fits), { mark: less });
      expect([then.code, codes(then), then.ids, then.deleted]).toEqual([
        null,
        [],
        ['k-last'],
        ['k-bin'],
      ]);
    },
  );

  it('through the gate: who moved into the folder left out stays, on every page and in the next reads', async () => {
    const t = await start();
    const world = small(t);
    world.longTokens(40);
    const table = new Map<string, string | null>();
    const mark = (await read(t, { table })).mark;
    // Below the folder that is walked last, so that no folder of the mark is left out for them.
    const known = JSON.parse(mark as string) as { folders: [string, string][] };
    const folders = world.addFolders(201, known.folders.at(-1)?.[0]);
    const last = folders.at(-1) as string;
    for (const id of [DEFAULT_ID(1), KUNDER_PERSON_ID(1), PRIVAT_PERSON_ID(1)]) {
      world.movePerson(id, last);
    }
    world.binPerson(LEVERANTOR_PERSON_ID(1));
    world.deleteRow('contacts', DEFAULT_ID(3));
    world.deleteRow('contacts', KUNDER_PERSON_ID(2));
    world.movePerson(KUNDER_PERSON_ID(3), NORR_ID);
    const r = await read(t, { mark, table });
    expect([r.code, codes(r)]).toEqual([null, ['too_many_folders']]);
    expect(sorted(r.deleted)).toEqual(sorted([DEFAULT_ID(3), KUNDER_PERSON_ID(2)]));
    expect(new Set(ids(r))).toEqual(new Set([KUNDER_PERSON_ID(3)]));
    // The one in Deleted Items cannot be told from the others, and stays with them.
    const stay = [DEFAULT_ID(1), LEVERANTOR_PERSON_ID(1), KUNDER_PERSON_ID(1), PRIVAT_PERSON_ID(1)];
    for (const id of stay) expect(table.has(id)).toBe(true);

    world.movePerson(NORR_PERSON_ID(1), last);
    world.deleteRow('contacts', NORR_PERSON_ID(2));
    const next = await read(t, { mark: r.mark, table });
    expect([next.code, codes(next), next.deleted]).toEqual([
      null,
      ['too_many_folders'],
      [NORR_PERSON_ID(2)],
    ]);
    const all = await read(t);
    expect([all.code, codes(all), all.deleted]).toEqual([null, ['too_many_folders'], []]);
    onlyOurs(t);
  });

  it('a cursor written before the place knew of it is read on, as it was then', async () => {
    const box = boxOf(named(201, 10), true);
    const place = {
      v: 1,
      s: 'end',
      home: HOME,
      token: 'd',
      folders: box.folders.slice(0, 200).map((id) => [id, 'd']),
      q: ['h-last', 'h-first'],
    };
    const ask = (cursor: object) =>
      microsoftContacts.read(contextOf(vendorOf(box), []), {
        object: 'contacts',
        fields: fieldsOf('contacts'),
        params: {},
        size: 100,
        since: null,
        cursor: JSON.stringify(cursor),
      });
    expect(await ask(place)).toMatchObject({ ok: true, value: { deleted: ['h-last'] } });
    const now = await ask({ ...place, cut: true });
    expect(now).toMatchObject({ ok: true, value: { ids: [] } });
    expect(now.ok && now.value.deleted).toBeUndefined();
  });

  it.each([
    ['somebody was named for want of room', true, 'cursor_expired'],
    ['nobody was', undefined, null],
  ])(
    'a saved cursor whose default folder was taken back before the walk, and %s',
    async (_what, out, code) => {
      const box: Box = { folders: ['f'], people: new Map([['held', 'true-home']]), left: {} };
      const place = { v: 1, s: 'top', home: null, me: true, token: 'd', folders: [], out };
      const r = await drain(vendorOf(box), {
        cursor: JSON.stringify({ ...place, held: ['held'] }),
      });
      expect([r.code, r.deleted]).toEqual([code, []]);
    },
  );

  /** Of the people the default folder names before the walk, each at `at`; `more`: later pages of it. */
  const early = (
    folders: string[],
    who: [string, string | undefined][],
    more: string[][] = [[]],
  ) => ({
    folders,
    people: new Map(who.filter((one): one is [string, string] => one[1] !== undefined)),
    left: { [HOME]: [who.map(([id]) => id), ...more] },
  });

  it.each(BOUNDS)(
    'somebody named before the walk of a whole read, one folder over the bound of %s: spared, and the read ends',
    async (_what, fit, chars) => {
      const folders = named(fit + 1, chars);
      const who: [string, string | undefined][] = [
        ['last', folders.at(-1)],
        ['first', folders[0]],
        ['bin', 'deleteditems'],
        ['home', HOME],
        ['dead', undefined],
      ];
      // Who is named so in every read must not keep the account from ever being read.
      const vendor = vendorOf(early(folders, who));
      for (let i = 0; i < 2; i += 1) {
        const r = await drain(vendor);
        expect([r.code, r.deleted, r.ids, codes(r)]).toEqual([
          null,
          ['dead'],
          ['home'],
          ['too_many_folders'],
        ]);
        expect(r.mark).not.toBeNull();
      }
      // With every folder listed only those outside the list are deleted, and once each.
      const fits = await drain(vendorOf(early(folders.slice(0, fit), who)));
      expect([fits.code, codes(fits), sorted(fits.deleted)]).toEqual([
        null,
        [],
        ['bin', 'dead', 'last'],
      ]);
      expect(fits.ids).toEqual(['home', 'first']);
    },
  );

  it('of somebody who is held, the later word wins', async () => {
    const folders = named(3, 10);
    const box = early(
      folders,
      [
        ['back', 'bin'],
        ['dead', 'bin'],
        ['gone', 'bin'],
      ],
      [['dead'], []],
    );
    const vendor = vendorOf(box);
    const reads = vendor.import_page as NonNullable<Vendor['import_page']>;
    vendor.import_page = (input) => {
      const said = reads(input);
      // On the second page one is back in the default folder, and one is no longer anywhere.
      if (input.folder !== HOME || input.skip_token !== 's1') return said;
      box.people.set('back', HOME);
      box.people.delete('dead');
      return {
        ...(said as object),
        rows: [whole('back', { parentFolderId: HOME }), removed('dead')],
      } as Said;
    };
    const r = await drain(vendor);
    expect([r.code, r.ids, r.deleted]).toEqual([null, ['back'], ['dead', 'gone']]);
  });

  it('an address book without other folders: who is held is named on the last page', async () => {
    const r = await drain(vendorOf(early([], [['bin', 'deleteditems']])));
    expect([r.code, r.deleted, r.mark === null]).toEqual([null, ['bin'], false]);
  });

  it.each([
    ['held', 60, null],
    ['more than are held', 80, 'cursor_expired'],
  ])(
    '%s before the walk (%i): nobody alive is named in a read that ends done',
    async (_what, count, code) => {
      const pages = [0, 1].map((page) =>
        Array.from({ length: count / 2 }, (_, i) => `${page}-${i}-`.padEnd(150, 'x')),
      );
      const away = (at: string) => (page: string[]) => page.map((id): [string, string] => [id, at]);
      const box = (folders: string[]): Box => ({
        folders,
        people: new Map(pages.flatMap(away(folders.at(-1) as string))),
        left: { [HOME]: [...pages, []] },
      });
      const over = await drain(vendorOf(box(named(201, 10))));
      expect(over.code).toBe(code);
      if (over.code === null) expect(over.deleted).toEqual([]);
      const fits = await drain(vendorOf(box(named(200, 10))));
      expect(fits.code).toBeNull();
      // Whoever found no room was named at once, and is a row when that folder is read.
      expect(fits.deleted).toHaveLength(code === null ? 0 : 15);
      expect(sorted([...fits.ids, ...fits.deleted])).toEqual(sorted(pages.flat()));
    },
  );

  it.each([
    ['the default folder', HOME],
    ['a folder of the list', 'f1-xxxxxxx'],
  ])(
    'who is held and moves into %s before the walk ends is a row, never deleted',
    async (_what, to) => {
      const box = early(named(3, 10), [
        ['back', 'f0-xxxxxxx'],
        ['bin', 'deleteditems'],
      ]);
      const vendor = vendorOf(box);
      const lists = vendor.import_folders as NonNullable<Vendor['import_folders']>;
      vendor.import_folders = (input) => {
        // The default folder has been read by now, and says it to the next read of changes only.
        box.people.set('back', to);
        return lists(input);
      };
      const r = await drain(vendor);
      expect([r.code, r.ids, r.deleted]).toEqual([null, ['back'], ['bin']]);
    },
  );

  it.each([
    ['somebody named by it', 'true-home', 'cursor_expired', []],
    ['nobody named by it', undefined, null, ['who']],
  ])(
    'a read of changes whose default folder is taken back, with %s: nobody alive is named',
    async (_what, at, code, deleted) => {
      const calm = vendorOf({ folders: [], people: new Map(), left: {} });
      calm.import_home = () => ({ rows: [] });
      const { mark } = await drain(calm);
      expect(JSON.parse(mark as string)).toMatchObject({ home: null, me: true });
      const people = new Map(at === undefined ? [] : [['who', at]]);
      const vendor = vendorOf({ folders: ['elsewhere'], people, left: {} });
      const pages = vendor.import_page as NonNullable<Vendor['import_page']>;
      vendor.import_home = () => ({ rows: [] });
      vendor.import_page = (input) => {
        if (input.folder !== undefined) return pages(input);
        return input.skip_token === undefined
          ? { rows: [whole('odd', { parentFolderId: 'elsewhere' }), removed('who')], next: 's1' }
          : { rows: [whole('late', { parentFolderId: 'true-home' })], delta: 'd' };
      };
      const r = await drain(vendor, { mark });
      expect(r.code).toBe(code);
      if (code === null) expect(r.deleted).toEqual(deleted);
    },
  );

  it('a folder of the list that answers 404 in the walk: who is held is named all the same, once', async () => {
    const vendor = vendorOf(early(named(3, 10), [['bin', 'deleteditems']]));
    const lists = vendor.import_folders as NonNullable<Vendor['import_folders']>;
    vendor.import_folders = (input) => (input.folder === 'f1-xxxxxxx' ? 404 : lists(input));
    const r = await drain(vendor);
    expect([r.code, r.deleted, codes(r)]).toEqual([null, ['bin'], ['folder_gone']]);
  });

  /** `box`, with `rows` for the first page of a folder and `then` just before it is asked for. */
  const withRows = (
    box: Box,
    rows: Record<string, () => JsonObject[]>,
    then: Record<string, () => void> = {},
    delta = 'd',
  ): { vendor: Vendor; persons: string[] } => {
    const say = vendorOf(box);
    const persons: string[] = [];
    const vendor: Vendor = {
      ...say,
      import_page: (input) => {
        const folder = String(input.folder);
        if (input.skip_token === undefined) then[folder]?.();
        const said = say.import_page?.(input) as { rows: Json[]; delta?: string };
        const more = input.skip_token === undefined ? (rows[folder]?.() ?? []) : [];
        return {
          ...said,
          rows: [...more, ...said.rows],
          ...(said.delta !== undefined && { delta }),
        };
      },
      import_person: (input) => {
        persons.push(String(input.person));
        return say.import_person?.(input) as Said;
      },
    };
    return { vendor, persons };
  };
  const inFolder = (box: Box, folder: string) => () =>
    [...box.people]
      .filter(([, at]) => at === folder)
      .map(([id, parentFolderId]) => whole(id, { parentFolderId }));

  it('folders left out: a row, then held, then deleted before the folder is read: named', async () => {
    const folders = named(201, 10);
    const [first, second] = folders as [string, string];
    const who: [string, string][] = [
      ['gone', first],
      ['lives', second],
      ['out', folders.at(-1) as string],
      ['bin', 'deleteditems'],
    ];
    const box = early(folders, []);
    // The first page of the default folder gives them as rows, the second says that they left.
    box.left[HOME] = [[], who.map(([id]) => id), []];
    for (const [id, at] of who) box.people.set(id, at);
    const { vendor, persons } = withRows(
      box,
      {
        [HOME]: () => who.map(([id]) => whole(id, { parentFolderId: HOME })),
        [second]: inFolder(box, second),
      },
      { [first]: () => box.people.delete('gone') },
    );
    const r = await drain(vendor);
    expect([r.code, r.deleted, codes(r)]).toEqual([null, ['gone'], ['too_many_folders']]);
    expect(r.ids).toEqual(['gone', 'lives', 'out', 'bin', 'lives']);
    // Whom a page gave in between is not asked for again.
    expect(persons.filter((id) => id === 'lives')).toHaveLength(1);
  });

  it('the last look believes no 404 alone: who answers again is not named, and the read is not done', async () => {
    const folders = named(201, 10);
    const { vendor, persons } = withRows(early(folders, [['held', folders[0]]]), {});
    const person = vendor.import_person as NonNullable<Vendor['import_person']>;
    vendor.import_person = (input) => {
      const said = person(input);
      return persons.length === 2 ? 404 : said;
    };
    const r = await drain(vendor);
    expect([r.code, r.deleted, persons.length]).toEqual(['unavailable', [], 3]);
  });

  it.each([
    ['whole', 0, 'd'],
    ['whole, all tokens dropped', 0, 'd'.repeat(8_000)],
    ['of changes, the folder new', 3, 'd'],
  ])(
    'a read %s: a row of a folder still to be read, deleted before that: named, and nobody alive',
    async (_what, before, delta) => {
      const folders = named(10, 10);
      const [first, later] = [folders[0], folders[8]] as [string, string];
      const calm = { folders: folders.slice(0, before), people: new Map(), left: {} };
      const mark = before === 0 ? null : (await drain(vendorOf(calm))).mark;
      const left = ['gone', 'moved', 'lives', 'bin'];
      const box: Box = {
        folders,
        people: new Map(left.map((id) => [id, later])),
        left: { [first]: [left] },
      };
      const { vendor, persons } = withRows(
        box,
        { [later]: inFolder(box, later) },
        {
          [later]: () => {
            box.people.delete('gone');
            // Into a folder made after the walk; from here it looks like the one in Deleted Items.
            box.people.set('moved', 'made-later');
            box.people.set('bin', 'deleteditems');
          },
        },
        delta,
      );
      const r = await drain(vendor, { mark });
      expect([r.code, r.deleted, r.ids]).toEqual([null, ['gone'], [...left, 'lives']]);
      expect(codes(r)).toEqual(delta === 'd' ? [] : ['changes_not_kept']);
      expect(persons.filter((id) => id === 'lives')).toHaveLength(1);
    },
  );

  it.each([
    ['held', 1, null],
    ['more than are held', 80, 'cursor_expired'],
  ])(
    'the id of the default folder is taken back, with %s (%i): nobody alive is named',
    async (_what, count, code) => {
      const who = Array.from({ length: count }, (_, i) => `${i}-`.padEnd(150, 'x'));
      const people = new Map([...who, 'late'].map((id) => [id, 'true-home']));
      const vendor = vendorOf({ folders: named(2, 10), people, left: {} });
      vendor.import_home = () => ({ rows: [] });
      const pages = vendor.import_page as NonNullable<Vendor['import_page']>;
      vendor.import_page = (input) => {
        if (input.folder !== undefined) return pages(input);
        // The first page names another folder than the last.
        const half = Math.ceil(count / 2);
        if (input.skip_token === undefined) {
          const odd = whole('odd', { parentFolderId: 'elsewhere' });
          return { rows: [odd, ...who.slice(0, half).map(removed)], next: 's1' };
        }
        return input.skip_token === 's1'
          ? { rows: who.slice(half).map(removed), next: 's2' }
          : { rows: [whole('late', { parentFolderId: 'true-home' })], delta: 'd' };
      };
      const r = await drain(vendor);
      expect(r.code).toBe(code);
      if (code !== null) return;
      expect([r.deleted, r.ids]).toEqual([[], ['odd', 'late']]);
      expect(codes(r)).toEqual(['default_folder_unknown']);
    },
  );

  /**
   * A mailbox that keeps a log: a folder's token is a place in it, and a read from there names who is
   * in the folder now and who left it. `haunted`: also its first read names everybody who ever left.
   */
  function logged(folders: string[], start: [string, string][], haunted: boolean) {
    const people = new Map(start);
    const log: [folder: string, id: string][] = [];
    let asked = 0;
    let when = -1;
    let then = (): void => {};
    const move = (id: string, to: string | undefined): void => {
      const from = people.get(id);
      if (from !== undefined) log.push([from, id]);
      if (to === undefined) people.delete(id);
      else {
        people.set(id, to);
        log.push([to, id]);
      }
    };
    const say: Vendor = {
      ...vendorOf({ folders, people, left: {} }),
      import_page: ({ folder, skip_token: skip, delta_token: delta }): Said => {
        const at = String(folder);
        const [from, seen, end] = String(skip ?? `${delta ?? 'd-1'}.0.${log.length}`)
          .slice(1)
          .split('.')
          .map(Number) as [number, number, number];
        const logs = log.slice(Math.max(from, 0), end).filter(([where]) => where === at);
        const past = from < 0 && !haunted ? [] : logs.map(([, id]) => id);
        const here = from < 0 ? [...people].filter(([, where]) => where === at) : [];
        const all = [...new Set([...past, ...here.map(([id]) => id)])].sort();
        const rows = all
          .slice(seen, seen + 2)
          .map((id) => (people.get(id) === at ? whole(id, { parentFolderId: at }) : removed(id)));
        return seen + 2 < all.length
          ? { rows, next: `s${from}.${seen + 2}.${end}` }
          : { rows, delta: `d${end}` };
      },
    };
    const vendor: Vendor = Object.fromEntries(
      Object.entries(say).map(([name, answer]) => [
        name,
        (input: JsonObject) => {
          if (asked === when) then();
          asked += 1;
          return answer(input);
        },
      ]),
    );
    /** `what` happens just before request `n`, counted from now. */
    const before = (n: number, what: () => void): void => {
      asked = 0;
      when = n;
      then = what;
    };
    /** Now, when the read ended before that request. */
    const since = (): void => {
      if (asked <= when) then();
      when = -1;
    };
    return { vendor, people, move, before, since };
  }

  it.each(
    BOUNDS.flatMap((bound) => (['whole', 'changes'] as const).map((r) => [...bound, r] as const)),
  )(
    'one folder over the bound of %s (%i of %i characters), a read %s: a move at any request deletes nobody alive',
    async (_what, fit, chars, during) => {
      const folders = named(fit + 1, chars);
      const [first, last, out] = [folders[0], folders.at(-2), folders.at(-1)] as string[];
      const places = [HOME, first, last] as string[];
      const start = (): [string, string][] =>
        places.flatMap((at, i) =>
          ['a', 'b', 'c', 'd'].map((x) => [`${x}${i}`, at] as [string, string]),
        );
      for (const haunted of [false, true]) {
        const calm = logged(folders, start(), haunted);
        const requests = (await drain(calm.vendor)).asked.length + 8;
        // Every request around the first page of folders and the first folders, and some of the rest.
        const points = Array.from({ length: requests }, (_, n) => n).filter(
          (n) => n < 14 || n > requests - 14 || n % 23 === 0,
        );
        for (const n of points) {
          const box = logged(folders, start(), haunted);
          // Somebody left the default folder before any read, and somebody is dead.
          box.move('d0', out);
          box.move('c0', undefined);
          const mark = during === 'whole' ? null : (await drain(box.vendor)).mark;
          box.before(n, () => {
            box.move('a0', out);
            box.move('a1', out);
            box.move('a2', out);
            box.move('b0', last);
            box.move('b2', HOME);
            box.move('b1', undefined);
          });
          const r = await drain(box.vendor, { mark });
          expect([n, r.code, codes(r)]).toEqual([n, null, ['too_many_folders']]);
          expect([n, r.deleted.filter((id) => box.people.has(id))]).toEqual([n, []]);
          box.since();
          // Who really died in a folder that is read is named by then, or by the next read.
          const more = await drain(box.vendor, { mark: r.mark });
          expect([n, more.code, more.deleted.filter((id) => box.people.has(id))]).toEqual([
            n,
            null,
            [],
          ]);
          const given = during === 'changes' || r.ids.includes('b1');
          if (given) expect([n, [...r.deleted, ...more.deleted].includes('b1')]).toEqual([n, true]);
        }
      }
    },
  );
});
