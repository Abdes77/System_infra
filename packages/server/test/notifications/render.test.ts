// T07AS05: the text of a notification is built for its reader (docs/design/part-07.md 2.4, 4.1).
// Catalog text and author text, the placeholders `{record}`, `{actor}` and `{count}`, the title
// `.noRecord` for a record the reader may not read (no ids kept) and for a readable record whose
// label is hidden (ids kept), and the language fallback. The reader's record store is a stand-in
// here: what it returns is what the reader may read; the real store is used by the procedure
// and isolation suites.
import { NotFoundError, type RecordRow, type RecordStore } from '@erp/records';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineNotificationKind } from '../../src/notifications/kinds.ts';
import {
  pickText,
  type RenderRow,
  renderMany,
  renderNotification,
} from '../../src/notifications/render.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(() => {
  vi.resetModules();
});

// Texts of the kinds of this file, added to the English catalog for this file only.
vi.mock('../../src/notifications/locales/en.json', async (importOriginal) => {
  const original = (await importOriginal<{ default: Record<string, string> }>()).default;
  return {
    default: {
      ...original,
      'rendertest.title': '{actor} changed {record}',
      'rendertest.title.noRecord': '{actor} changed a record',
      'rendertest.body': '{record} has {count} new lines',
      'rendertest.body.noRecord': 'A record has {count} new lines',
      'rendertest.plain.title': 'Without a record {count}',
      'rendertest.day.title': 'Until {day}',
      'rendertest.day.body': 'The last day is {day}.',
      'day.unknown': 'none given',
      'rendertest.plain.title.noRecord': 'Without a record',
      'rendertest.nobody.title': 'Lines of {record}',
      'rendertest.nobody.title.noRecord': 'Lines of a record',
      'rendertest.nobody.body': 'See {record}',
    },
  };
});

const people = vi.hoisted(() => ({ calls: [] as unknown[], names: new Map<string, string>() }));
vi.mock('../../src/notifications/people.ts', () => ({
  listPeople: async (tenantId: string, q: { ids?: string[] }) => {
    people.calls.push({ tenantId, ids: q.ids });
    return (q.ids ?? []).flatMap((id) =>
      people.names.has(id) ? [{ id, name: people.names.get(id) as string }] : [],
    );
  },
}));

defineNotificationKind({
  key: 'rendertest.catalog',
  feature: 'notifications.inbox',
  defaults: { inbox: true, email: 'off', push: false },
  titleKey: 'rendertest.title',
  bodyKey: 'rendertest.body',
  link: () => '/somewhere',
});
defineNotificationKind({
  key: 'rendertest.author',
  feature: 'notifications.inbox',
  defaults: { inbox: true, email: 'off', push: false },
  titleKey: 'rendertest.title',
  authorText: true,
});
defineNotificationKind({
  key: 'rendertest.plain',
  feature: 'notifications.inbox',
  defaults: { inbox: true, email: 'off', push: false },
  titleKey: 'rendertest.plain.title',
});
defineNotificationKind({
  key: 'rendertest.day',
  feature: 'notifications.inbox',
  defaults: { inbox: true, email: 'off', push: false },
  titleKey: 'rendertest.day.title',
  bodyKey: 'rendertest.day.body',
});
defineNotificationKind({
  key: 'rendertest.nobody',
  feature: 'notifications.inbox',
  defaults: { inbox: true, email: 'off', push: false },
  titleKey: 'rendertest.nobody.title',
  bodyKey: 'rendertest.nobody.body',
});

const TYPE = '0190f300-0000-7000-8000-00000000a001';
const OTHER_TYPE = '0190f300-0000-7000-8000-00000000a002';
const UNKNOWN_TYPE = '0190f300-0000-7000-8000-00000000a003';
const REC = '0190f300-0000-7000-8000-00000000b001';
const SECRET = '0190f300-0000-7000-8000-00000000b002';
const NO_LABEL = '0190f300-0000-7000-8000-00000000b003';
const BRACES = '0190f300-0000-7000-8000-00000000b004';
const ACTOR = '0190f300-0000-7000-8000-00000000c001';
const GONE = '0190f300-0000-7000-8000-00000000c002';

/**
 * A reader's store: `REC` readable with its label, `NO_LABEL` readable with its label hidden,
 * `SECRET` not readable, `UNKNOWN_TYPE` not in the reader's schema. It counts its calls.
 */
function readerStore() {
  const calls = { getMany: [] as string[][], labels: [] as string[][] };
  const readable: Record<string, Record<string, string>> = {
    [TYPE]: { [REC]: 'Order 7', [NO_LABEL]: '', [BRACES]: 'Plan {count}  of {actor} {record}' },
    [OTHER_TYPE]: { [REC]: 'Acme' },
  };
  const store = {
    getMany: async (typeId: string, ids: string[]) => {
      calls.getMany.push([typeId, ...ids]);
      if (typeId === UNKNOWN_TYPE) throw new NotFoundError('unknown record type');
      return ids
        .filter((id) => readable[typeId]?.[id] !== undefined)
        .map((id) => ({ id, version: 1, values: {} }) as unknown as RecordRow);
    },
    labels: async (typeId: string, ids: string[]) => {
      calls.labels.push([typeId, ...ids]);
      return Object.fromEntries(
        ids
          .filter((id) => readable[typeId]?.[id] !== undefined)
          .map((id) => [id, readable[typeId]?.[id]]),
      );
    },
  } as unknown as RecordStore;
  return { store, calls };
}

const row = (over: Partial<RenderRow>): RenderRow => ({
  id: '0190f300-0000-7000-8000-00000000d001',
  kind: 'rendertest.catalog',
  actorUserId: ACTOR,
  typeId: TYPE,
  recordId: REC,
  subject: { count: 3 },
  text: null,
  ...over,
});
const names = new Map([[ACTOR, 'Ana Actor']]);

beforeEach(() => {
  people.calls = [];
  people.names = new Map([[ACTOR, 'Ana Actor']]);
});

describe('renderNotification', () => {
  it('fills the catalog text with the label, the actor and the count', async () => {
    const { store } = readerStore();
    expect(await renderNotification(row({}), store, 'en', names)).toEqual({
      title: 'Ana Actor changed Order 7',
      body: 'Order 7 has 3 new lines',
      hasRecord: true,
    });
  });

  it('gives the .noRecord title and no record for a record the reader may not read', async () => {
    const { store } = readerStore();
    const rendered = await renderNotification(row({ recordId: SECRET }), store, 'en', names);
    expect(rendered).toEqual({
      title: 'Ana Actor changed a record',
      body: 'A record has 3 new lines',
      hasRecord: false,
    });
  });

  it('treats a type unknown to the reader as not readable', async () => {
    const { store } = readerStore();
    const rendered = await renderNotification(row({ typeId: UNKNOWN_TYPE }), store, 'en', names);
    expect(rendered).toMatchObject({ title: 'Ana Actor changed a record', hasRecord: false });
  });

  it('gives the .noRecord title but keeps the record when its label is hidden for the reader', async () => {
    const { store } = readerStore();
    const rendered = await renderNotification(row({ recordId: NO_LABEL }), store, 'en', names);
    expect(rendered).toEqual({
      title: 'Ana Actor changed a record',
      body: 'A record has 3 new lines',
      hasRecord: true,
    });
  });

  it('leaves out a body that needs the label the reader may not see', async () => {
    const { store } = readerStore();
    const shown = await renderNotification(row({ kind: 'rendertest.nobody' }), store, 'en', names);
    expect(shown).toEqual({ title: 'Lines of Order 7', body: 'See Order 7', hasRecord: true });
    const hidden = await renderNotification(
      row({ kind: 'rendertest.nobody', recordId: SECRET }),
      store,
      'en',
      names,
    );
    expect(hidden).toEqual({ title: 'Lines of a record', body: null, hasRecord: false });
  });

  it('uses the plain title for a notification about no record, without reading the store', async () => {
    const { store, calls } = readerStore();
    const rendered = await renderNotification(
      row({ kind: 'rendertest.plain', typeId: null, recordId: null, subject: { count: 2 } }),
      store,
      'en',
      names,
    );
    expect(rendered).toEqual({ title: 'Without a record 2', body: null, hasRecord: false });
    expect(calls.getMany).toEqual([]);
    // No count in the subject: the placeholder is dropped, never shown.
    const noCount = await renderNotification(
      row({ kind: 'rendertest.plain', typeId: null, recordId: null, subject: {} }),
      store,
      'en',
      names,
    );
    expect(noCount.title).toBe('Without a record');
    // A text that names a record, on a notification about none: the name is dropped the same way.
    const noRecord = await renderNotification(
      row({ kind: 'rendertest.nobody', typeId: null, recordId: null }),
      store,
      'en',
      names,
    );
    expect(noRecord).toEqual({ title: 'Lines of', body: 'See ', hasRecord: false });
  });

  it('names an actor the people lookup does not know "Someone", and the system too', async () => {
    const { store } = readerStore();
    const gone = await renderNotification(row({ actorUserId: GONE }), store, 'en', names);
    expect(gone.title).toBe('Someone changed Order 7');
    const system = await renderNotification(row({ actorUserId: null }), store, 'en', names);
    expect(system.title).toBe('Someone changed Order 7');
  });

  it('uses author text in the reader language, then its base language, then en, then the first', async () => {
    const { store } = readerStore();
    const text = {
      title: { en: '{actor} moved {record}', fr: '{actor} a déplacé {record}', de: 'x' },
      body: { de: 'Anzahl {count}' },
    };
    const authored = (locale: string) =>
      renderNotification(row({ kind: 'rendertest.author', text }), store, locale, names);
    expect(await authored('fr')).toEqual({
      title: 'Ana Actor a déplacé Order 7',
      body: 'Anzahl 3',
      hasRecord: true,
    });
    expect((await authored('fr-CA')).title).toBe('Ana Actor a déplacé Order 7');
    expect((await authored('nl')).title).toBe('Ana Actor moved Order 7');
    expect(pickText({ de: 'nur Deutsch' }, 'nl')).toBe('nur Deutsch');
  });

  it('gives the kind .noRecord title in place of author text about an unreadable record', async () => {
    const { store } = readerStore();
    const rendered = await renderNotification(
      row({
        kind: 'rendertest.author',
        recordId: SECRET,
        text: { title: { en: 'About {record}' }, body: { en: 'Open {record}' } },
      }),
      store,
      'en',
      names,
    );
    expect(rendered).toEqual({ title: 'Ana Actor changed a record', body: null, hasRecord: false });
  });

  it('fills {day} from the subject, only with a day, and leaves it alone in author text', async () => {
    const { store } = readerStore();
    const none = { typeId: null, recordId: null };
    const until = async (subject: unknown) =>
      renderNotification(row({ kind: 'rendertest.day', subject, ...none }), store, 'en', names);
    expect(await until({ day: '2027-01-08' })).toEqual({
      title: 'Until 2027-01-08',
      body: 'The last day is 2027-01-08.',
      hasRecord: false,
    });
    for (const subject of [{}, null, { day: null }, { day: 'soon {actor}' }, { day: 20270108 }]) {
      expect((await until(subject)).body, JSON.stringify(subject)).toBe(
        'The last day is none given.',
      );
    }
    const text = { title: { en: 'On {day}' }, body: { en: 'Every {day}' } };
    const authored = await renderNotification(
      row({ kind: 'rendertest.author', text, subject: { day: '2027-01-08' }, ...none }),
      store,
      'en',
      names,
    );
    expect(authored).toMatchObject({ title: 'On {day}', body: 'Every {day}' });
  });

  it('ignores author text on a kind without authorText', async () => {
    const { store } = readerStore();
    const rendered = await renderNotification(
      row({ text: { title: { en: 'Injected {record}' } } }),
      store,
      'en',
      names,
    );
    expect(rendered.title).toBe('Ana Actor changed Order 7');
  });

  it('puts a label or a name that holds a placeholder into the text as it is, read once', async () => {
    const { store } = readerStore();
    // The label of the record is data: its braces and its spaces are not text to fill or tidy.
    const label = 'Plan {count}  of {actor} {record}';
    expect(await renderNotification(row({ recordId: BRACES }), store, 'en', names)).toEqual({
      title: `Ana Actor changed ${label}`,
      body: `${label} has 3 new lines`,
      hasRecord: true,
    });
    const authored = await renderNotification(
      row({
        kind: 'rendertest.author',
        recordId: BRACES,
        text: { title: { en: '{record}: {count} by {actor}' }, body: { en: '{actor} / {record}' } },
      }),
      store,
      'en',
      names,
    );
    expect(authored).toEqual({
      title: `${label}: 3 by Ana Actor`,
      body: `Ana Actor / ${label}`,
      hasRecord: true,
    });
    // A member's name is data too: it is neither filled with the label nor dropped, and it does
    // not make a body look as if it still needed the label.
    const named = new Map([[ACTOR, '{record} {count}']]);
    expect(await renderNotification(row({}), store, 'en', named)).toEqual({
      title: '{record} {count} changed Order 7',
      body: 'Order 7 has 3 new lines',
      hasRecord: true,
    });
    const unreadable = await renderNotification(
      row({
        kind: 'rendertest.author',
        recordId: SECRET,
        text: { title: { en: 'x' }, body: { en: 'By {actor}' } },
      }),
      store,
      'en',
      named,
    );
    expect(unreadable).toEqual({
      title: '{record} {count} changed a record',
      body: 'By {record} {count}',
      hasRecord: false,
    });
  });

  it('falls back to English catalog text for a language without a catalog', async () => {
    const { store } = readerStore();
    expect((await renderNotification(row({}), store, 'pt-BR', names)).title).toBe(
      'Ana Actor changed Order 7',
    );
  });

  it('gives a neutral title for a kind that is no longer defined', async () => {
    const { store } = readerStore();
    const rendered = await renderNotification(row({ kind: 'rendertest.gone' }), store, 'en', names);
    expect(rendered).toEqual({ title: 'You have a notification', body: null, hasRecord: true });
  });
});

describe('renderMany', () => {
  it('reads records once per type and the names once, in the order of the rows', async () => {
    const { store, calls } = readerStore();
    const rows = [
      row({ id: '1' }),
      row({ id: '2', recordId: SECRET }),
      row({ id: '3', typeId: OTHER_TYPE, actorUserId: GONE }),
      row({ id: '4', recordId: NO_LABEL, actorUserId: null }),
      row({ id: '5', kind: 'rendertest.plain', typeId: null, recordId: null }),
      row({ id: '6', recordId: REC }),
    ];
    const out = await renderMany(rows, store, 'en', 'tenant-x');
    expect(out.map((r) => [r.title, r.hasRecord])).toEqual([
      ['Ana Actor changed Order 7', true],
      ['Ana Actor changed a record', false],
      ['Someone changed Acme', true],
      ['Someone changed a record', true],
      ['Without a record 3', false],
      ['Ana Actor changed Order 7', true],
    ]);
    expect(out.map((r) => r.actor)).toEqual([
      { id: ACTOR, name: 'Ana Actor' },
      { id: ACTOR, name: 'Ana Actor' },
      { id: GONE, name: '' },
      null,
      { id: ACTOR, name: 'Ana Actor' },
      { id: ACTOR, name: 'Ana Actor' },
    ]);
    expect(calls.getMany).toEqual([
      [TYPE, REC, SECRET, NO_LABEL],
      [OTHER_TYPE, REC],
    ]);
    // Labels only of what the reader may read.
    expect(calls.labels).toEqual([
      [TYPE, REC, NO_LABEL],
      [OTHER_TYPE, REC],
    ]);
    expect(people.calls).toEqual([{ tenantId: 'tenant-x', ids: [ACTOR, GONE] }]);
  });

  it('reads nothing for no rows', async () => {
    const { store, calls } = readerStore();
    expect(await renderMany([], store, 'en', 'tenant-x')).toEqual([]);
    expect(calls.getMany).toEqual([]);
    expect(people.calls).toEqual([]);
  });
});
