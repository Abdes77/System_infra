// The theme rule of `featureIssue` (design part 4, 4.5), on documents built by hand: without
// `builder.theme` no operation may touch a theme, wherever the theme is (the tenant's own entry in
// the draft, a tombstone of the draft over a template's theme, or a theme live in a layer below),
// and the kind is never taken from what the request states about an existing id.
import { newId } from '@erp/db/id';
import { describe, expect, it } from 'vitest';
import { featureIssue, ROLE_APPS_FEATURE, THEME_FEATURE } from '../../src/procedures/builder.ts';

const BELOW = newId();
const OWN = newId();
const HIDDEN = newId();
const GONE = newId();
const PAGE = newId();

const pageBody = { title: { en: 'P' }, params: [], vars: [], root: { id: newId(), type: 'text' } };
/** A template with two themes and a page, under a later template that removes one theme. */
const layers = [
  {
    templateId: newId(),
    version: 1,
    doc: {
      objects: [
        { id: BELOW, kind: 'theme', key: 'theme', rev: 1, body: { appName: 'Template' } },
        { id: HIDDEN, kind: 'theme', key: 'theme2', rev: 1, body: { appName: 'Hidden' } },
        { id: GONE, kind: 'theme', key: 'theme3', rev: 1, body: { appName: 'Gone' } },
        { id: PAGE, kind: 'page', key: 'page', rev: 1, body: pageBody },
      ],
    },
  },
  {
    templateId: newId(),
    version: 1,
    doc: { objects: [{ id: GONE, kind: 'theme', key: 'theme3', rev: 2, base: {}, removed: true }] },
  },
];
/** The draft: the tenant's own theme, and a tombstone over a theme of the template. */
const target = {
  layers,
  doc: {
    schemaVersion: 2,
    objects: [
      { id: OWN, kind: 'theme', key: 'x_theme', rev: 1, body: { appName: 'Own' } },
      { id: HIDDEN, kind: 'theme', key: 'theme2', rev: 2, base: {}, removed: true },
    ],
  },
} as never;

const update = (id: string, body: unknown = { appName: 'Changed' }) =>
  ({ op: 'update', id, body }) as never;
const remove = (id: string) => ({ op: 'remove', id }) as never;
const restore = (id: string) => ({ op: 'restore', id }) as never;
const add = (id: string, kind: string, body: unknown) =>
  ({ op: 'add', object: { id, kind, key: `x_${id.slice(-8)}`, body } }) as never;

/** Every feature but `builder.theme`, so only the theme rule can refuse. */
const WITHOUT_THEME = ['builder', ROLE_APPS_FEATURE];

describe('featureIssue: the theme rule', () => {
  it('refuses every kind of operation on a theme of the draft, of a tombstone and of a layer below', () => {
    for (const id of [BELOW, OWN, HIDDEN]) {
      expect(featureIssue(target, [update(id)], WITHOUT_THEME), `update ${id}`).toBe(0);
      expect(featureIssue(target, [remove(id)], WITHOUT_THEME), `remove ${id}`).toBe(0);
      expect(featureIssue(target, [restore(id)], WITHOUT_THEME), `restore ${id}`).toBe(0);
    }
    expect(featureIssue(target, [add(newId(), 'theme', { appName: 'New' })], WITHOUT_THEME)).toBe(
      0,
    );
    // The same without any feature at all: the rule does not lean on `builder.role_apps`.
    expect(featureIssue(target, [update(BELOW)], [])).toBe(0);
  });

  it('reads the kind from the stored entry, never from the request', () => {
    // An `add` that states another kind for an id that is a theme, in the draft or below.
    for (const id of [BELOW, OWN, HIDDEN]) {
      expect(featureIssue(target, [add(id, 'page', pageBody)], WITHOUT_THEME), id).toBe(0);
    }
    // An `update` of a theme with the body of a page is still an operation on a theme.
    expect(featureIssue(target, [update(BELOW, pageBody)], WITHOUT_THEME)).toBe(0);
  });

  it('names the index of the first such operation and lets everything else through', () => {
    const other = [update(PAGE, pageBody), add(newId(), 'page', pageBody), remove(PAGE)];
    expect(featureIssue(target, other, WITHOUT_THEME)).toBeNull();
    expect(featureIssue(target, [...other, restore(HIDDEN)], WITHOUT_THEME)).toBe(3);
    expect(featureIssue(target, [other[0], remove(OWN), other[1]] as never, WITHOUT_THEME)).toBe(1);
    // A theme a later layer removed is not live below: the store answers for its id.
    expect(featureIssue(target, [update(GONE)], WITHOUT_THEME)).toBeNull();
    // An id nobody knows is left to the store as well.
    expect(featureIssue(target, [update(newId())], WITHOUT_THEME)).toBeNull();
  });

  it('passes every operation on a theme with the feature', () => {
    const ops = [
      update(BELOW),
      remove(OWN),
      restore(HIDDEN),
      add(newId(), 'theme', { appName: 'New' }),
    ];
    expect(featureIssue(target, ops as never, [...WITHOUT_THEME, THEME_FEATURE])).toBeNull();
    // Also when `builder.role_apps` is off: a theme has none of its units.
    expect(featureIssue(target, ops as never, ['builder', THEME_FEATURE])).toBeNull();
  });
});
