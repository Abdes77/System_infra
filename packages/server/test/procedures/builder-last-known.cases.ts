// TUI02-F1 (design part 4, 4.5; part 12, 2.12, 4.1): the rule the feature keys `builder.role_apps`,
// `access.rules` and `access.tags` share. With its key off, an operation may leave the governed
// parts of an object only as they were in the last body known under its id: the draft's before the
// call (its entry's or, without an entry, the one below that the draft then shows); when the draft
// has none (a removal, or neither), the published version's; else the body live in the layers
// below; else the newest one a version of the tenant had. An id no one of them knows is new and
// compared with nothing. Under the two keys that govern access a `restore` may not take away or
// change governed parts that body has, and the published body is that body also where the draft
// shows the one below again; under `builder.role_apps`, which governs layout, a restore passes
// whatever it brings back. Held by `featureIssue` (the function, on targets built by
// hand) and by `builder.draftApply` in both storages; each key's own test file calls the cases. The
// objects are those of `builder-rollback-features.test.ts` too, which holds `builder.rollback`.
import type { ConfigObject } from '@erp/config';
import { commitVersion, getDraft, loadConfigInput } from '@erp/config/server';
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { createRoleCache } from '@erp/permissions/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { storageOf, toRows } from '../../../config/src/server/convert.ts';
import {
  ACCESS_RULES_FEATURE,
  ACCESS_TAGS_FEATURE,
  featureIssue,
  featureIssueWithHistory,
  ROLE_APPS_FEATURE,
} from '../../src/config-edit-rules.ts';
import { seedTenant, testApp } from '../../src/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { unique } from '../request-path/support.ts';
import {
  crmWorkspace,
  DEAL,
  type Member,
  NAME,
  objectOf,
  PROBABILITY,
  ROLE_IDS,
  type Workspace,
} from './support.ts';

export type Body = Record<string, unknown>;
type Kind = 'field' | 'role' | 'page';
export type Op = Record<string, unknown>;

/** One kind of object a key governs, in three bodies. */
export interface Governed {
  label: string;
  kind: Kind;
  /** With governed parts. */
  held: Body;
  /** With other governed parts. */
  other: Body;
  /** Without any. */
  bare: Body;
}
export interface GovernedKey {
  feature: string;
  objects: readonly [Governed, Governed];
  /** An object of the CRM template, as the template has it and with governed parts of the tenant. */
  changed: { id: string; kind: Kind; held: Body; bare: Body };
}

export const GOVERNING_KEYS = [ROLE_APPS_FEATURE, ACCESS_RULES_FEATURE, ACCESS_TAGS_FEATURE];
const COMPANY_FIELD = objectOf('field', 'company', DEAL).id;
const VIEWER = objectOf('role', 'viewer') as { id: string; body: Body };
const PROBABILITY_BODY = objectOf('field', 'probability', DEAL).body as Body;
/** A template field without any governed part. */
const PLAIN = { id: NAME, body: objectOf('field', 'name', DEAL).body as Body };
const read = { allow: true };
const expr = (root: Body) => ({ v: 1, root });
const linked = {
  allow: true,
  when: expr({ op: 'in', left: { field: 'ownerId' }, right: [{ var: 'user.colleagues' }] }),
  via: [{ field: COMPANY_FIELD }],
};
const field = (order: number, more: Body = {}): Body => ({
  typeId: DEAL,
  type: 'text',
  name: { en: 'Text' },
  order,
  ...more,
});
const role = (more: Body = {}): Body => ({
  name: { en: 'Reader' },
  grants: {},
  rules: {},
  ...more,
});
const BLOCK = newId();
const page = (roles?: string[]): Body => ({
  title: { en: 'Board' },
  params: [],
  vars: [],
  root: {
    id: BLOCK,
    type: 'text',
    v: 1,
    settings: { text: { en: 'Block' } },
    ...(roles === undefined ? {} : { roles }),
  },
});

export const KEYS: Record<string, GovernedKey> = {
  [ACCESS_TAGS_FEATURE]: {
    feature: ACCESS_TAGS_FEATURE,
    objects: [
      {
        label: 'a field with tags',
        kind: 'field',
        held: field(310, { tags: ['financial', 'secret'] }),
        other: field(310, { tags: ['financial'] }),
        bare: field(310),
      },
      {
        label: 'a role with tag rules',
        kind: 'role',
        held: role({
          rules: { [DEAL]: { read, tags: { personal: 'readonly' } } },
          tagRules: { financial: 'hidden' },
        }),
        other: role({
          rules: { [DEAL]: { read, tags: { personal: 'readonly' } } },
          tagRules: { financial: 'readonly' },
        }),
        bare: role({ rules: { [DEAL]: { read } } }),
      },
    ],
    changed: {
      id: PROBABILITY,
      kind: 'field',
      held: { ...PROBABILITY_BODY, tags: ['secret'] },
      bare: PROBABILITY_BODY,
    },
  },
  [ACCESS_RULES_FEATURE]: {
    feature: ACCESS_RULES_FEATURE,
    objects: [
      {
        label: 'an orgUnit field',
        kind: 'field',
        held: field(320, { type: 'orgUnit', orgUnitDefault: 'creator' }),
        other: field(320, { type: 'orgUnit' }),
        bare: field(320),
      },
      {
        label: 'a role with a link rule',
        kind: 'role',
        held: role({ rules: { [DEAL]: { read: linked, create: read } } }),
        other: role({
          rules: { [DEAL]: { read: { ...linked, via: [{ field: NAME }] }, create: read } },
        }),
        bare: role({ rules: { [DEAL]: { read, create: read } } }),
      },
    ],
    changed: {
      id: VIEWER.id,
      kind: 'role',
      held: {
        ...VIEWER.body,
        rules: {
          ...(VIEWER.body.rules as Body),
          [DEAL]: { ...((VIEWER.body.rules as Body)[DEAL] as Body), read: linked },
        },
      },
      bare: VIEWER.body,
    },
  },
  [ROLE_APPS_FEATURE]: {
    feature: ROLE_APPS_FEATURE,
    objects: [
      {
        label: 'a page with a block of a role',
        kind: 'page',
        held: page([ROLE_IDS.sales]),
        other: page([ROLE_IDS.admin]),
        bare: page(),
      },
      {
        label: 'a role with an order',
        kind: 'role',
        held: role({ order: 5 }),
        other: role({ order: 6 }),
        bare: role(),
      },
    ],
    changed: {
      id: VIEWER.id,
      kind: 'role',
      held: { ...VIEWER.body, order: 5 },
      bare: VIEWER.body,
    },
  },
};

export const renamed = (kind: Kind, body: Body): Body =>
  kind === 'page' ? { ...body, title: { en: 'Renamed' } } : { ...body, name: { en: 'Renamed' } };
export const add = (id: string, kind: Kind, body: Body, key = `x_k${id.slice(-8)}`): Op => ({
  op: 'add',
  object: { id, kind, key, body },
});
export const update = (id: string, body: Body): Op => ({ op: 'update', id, body });
export const remove = (id: string): Op => ({ op: 'remove', id });
export const restore = (id: string): Op => ({ op: 'restore', id });

/** The rule on the function, on targets built by hand: no database. */
function onTheFunction(spec: GovernedKey): void {
  const off = GOVERNING_KEYS.filter((k) => k !== spec.feature);
  /** Whether the key governs access: then a restore may take nothing of the last body known. */
  const access = spec.feature !== ROLE_APPS_FEATURE;
  const TEMPLATE = newId();
  const entry = (id: string, kind: Kind, body: Body, more: Body = {}) => ({
    id,
    kind,
    key: `k${id.slice(-8)}`,
    rev: 1,
    body,
    ...more,
  });
  const base = { layer: TEMPLATE, rev: 1 };
  const gone = (id: string, kind: Kind) => ({
    id,
    kind,
    key: `k${id.slice(-8)}`,
    rev: 2,
    base,
    removed: true,
  });
  interface Parts {
    draft?: unknown[];
    published?: unknown[];
    below?: unknown[];
    history?: unknown[];
  }
  const doc = (objects: unknown[]) => ({ schemaVersion: 2, objects });
  const judge = (parts: Parts, ops: Op[], features: string[] = off) =>
    featureIssue(
      {
        layers: parts.below ? [{ templateId: TEMPLATE, version: 1, doc: doc(parts.below) }] : [],
        doc: doc(parts.draft ?? []),
        ...(parts.published ? { published: doc(parts.published) } : {}),
      } as never,
      ops as never,
      features,
      new Map((parts.history ?? []).map((o) => [(o as { id: string }).id, o])) as never,
    );

  /** Where the last body of an object is known from, and how an operation then writes one. */
  const places = (
    o: Governed,
    id: string,
    was: Body,
  ): [string, Parts, (body: Body) => Op[], number][] => [
    [
      'the draft',
      { draft: [entry(id, o.kind, was)], published: [entry(id, o.kind, o.other)] },
      (body) => [remove(id), add(id, o.kind, body)],
      1,
    ],
    [
      'the published version, the draft without the object',
      { draft: [], published: [entry(id, o.kind, was)], history: [entry(id, o.kind, o.other)] },
      (body) => [add(id, o.kind, body)],
      0,
    ],
    // Written by an update alone where a restore before it would itself be judged.
    [
      'the published version, the object removed in the draft',
      {
        draft: [gone(id, o.kind)],
        published: [entry(id, o.kind, was, { base })],
        below: [entry(id, o.kind, o.other)],
      },
      (body) => (access ? [update(id, body)] : [restore(id), update(id, body)]),
      access ? 0 : 1,
    ],
    access
      ? [
          'the newest version that had it, the object removed in the draft and in the published version',
          {
            draft: [gone(id, o.kind)],
            published: [gone(id, o.kind)],
            below: [entry(id, o.kind, o.other)],
            history: [entry(id, o.kind, was)],
          },
          (body) => [update(id, body)],
          0,
        ]
      : [
          'the layers below, the object removed in the draft and in the published version',
          {
            draft: [gone(id, o.kind)],
            published: [gone(id, o.kind)],
            below: [entry(id, o.kind, was)],
            history: [entry(id, o.kind, o.other)],
          },
          (body) => [restore(id), update(id, body)],
          1,
        ],
    [
      'the layers below, the object removed in the draft and in the published version, no version having had it',
      {
        draft: [gone(id, o.kind)],
        published: [gone(id, o.kind)],
        below: [entry(id, o.kind, was)],
      },
      (body) => [restore(id), update(id, body)],
      1,
    ],
    [
      'the layers below, the object removed in the draft only',
      { draft: [gone(id, o.kind)], below: [entry(id, o.kind, was)] },
      (body) => [restore(id), update(id, body)],
      1,
    ],
    ['the layers below', { below: [entry(id, o.kind, was)] }, (body) => [update(id, body)], 0],
    access
      ? [
          'the published version, the draft showing the body below again',
          { published: [entry(id, o.kind, was, { base })], below: [entry(id, o.kind, o.other)] },
          (body) => [update(id, body)],
          0,
        ]
      : [
          'the layers below, which the draft shows again over a change that is published',
          { published: [entry(id, o.kind, o.other, { base })], below: [entry(id, o.kind, was)] },
          (body) => [update(id, body)],
          0,
        ],
    [
      'the history of the tenant',
      { history: [entry(id, o.kind, was)] },
      (body) => [add(id, o.kind, body)],
      0,
    ],
  ];

  describe(`featureIssue without ${spec.feature}: the last body known under an id`, () => {
    describe.each(spec.objects)('$label', (o) => {
      const id = newId();

      it('an object is compared with the last body known under its id, in either direction', () => {
        for (const [where, parts, write, index] of places(o, id, o.held)) {
          expect(judge(parts, write(o.held)), `${where}: kept`).toBeNull();
          expect(judge(parts, write(renamed(o.kind, o.held))), `${where}: renamed`).toBeNull();
          expect(judge(parts, write(o.bare)), `${where}: dropped`).toBe(index);
          expect(judge(parts, write(o.other)), `${where}: changed`).toBe(index);
        }
        for (const [where, parts, write, index] of places(o, id, o.bare)) {
          expect(judge(parts, write(o.bare)), `${where}: kept without any`).toBeNull();
          expect(judge(parts, write(o.held)), `${where}: given`).toBe(index);
        }
      });

      it('with the key, nothing is compared', () => {
        const on = [...off, spec.feature];
        for (const was of [o.held, o.bare]) {
          for (const [where, parts, write] of places(o, id, was)) {
            for (const body of [o.held, o.other, o.bare]) {
              expect(judge(parts, write(body), on), where).toBeNull();
            }
          }
        }
      });

      it('an id nobody knows is new and compared with nothing', () => {
        const elsewhere = { history: [entry(newId(), o.kind, o.held)] };
        for (const parts of [{}, elsewhere]) {
          expect(judge(parts, [add(id, o.kind, o.held)])).toBe(0);
          expect(judge(parts, [add(id, o.kind, o.bare)])).toBeNull();
          expect(judge(parts, [add(id, o.kind, o.bare), update(id, o.held)])).toBe(1);
          expect(
            judge(parts, [add(id, o.kind, o.bare), update(id, renamed(o.kind, o.bare))]),
          ).toBeNull();
        }
      });

      it('the same id written once or many times in a call is compared with the body before the call', () => {
        const parts = { draft: [entry(id, o.kind, o.held)] };
        const back = add(id, o.kind, o.held);
        expect(judge(parts, [remove(id), back, remove(id), back])).toBeNull();
        expect(judge(parts, [remove(id), back, remove(id), add(id, o.kind, o.bare)])).toBe(3);
        expect(judge(parts, [remove(id), back, remove(id), add(id, o.kind, o.other)])).toBe(3);
        expect(judge(parts, [remove(id), back, update(id, renamed(o.kind, o.held))])).toBeNull();
        expect(judge(parts, [remove(id), back, update(id, o.bare)])).toBe(2);
        expect(judge(parts, [update(id, renamed(o.kind, o.held)), update(id, o.other)])).toBe(1);
        // From the history too: the body an earlier operation wrote is never the measure.
        const past = { history: [entry(id, o.kind, o.held)] };
        expect(judge(past, [back, update(id, o.bare)])).toBe(1);
        expect(judge(past, [back, remove(id), add(id, o.kind, o.bare)])).toBe(2);
        expect(judge(past, [back, remove(id), back])).toBeNull();
      });

      it('a remove passes wherever the body is known from', () => {
        for (const [where, parts] of places(o, id, o.held)) {
          expect(judge(parts, [remove(id)]), where).toBeNull();
        }
      });

      it(
        access
          ? 'a restore takes away or changes no governed part of the last body known, nor does an update after it'
          : 'a restore passes whatever it brings back, and an update after it is compared with the draft',
        () => {
          const on = [...off, spec.feature];
          /** The tenant's change of a template object, published and in the draft. */
          const over = (mine: Body, theirs: Body): Parts => ({
            draft: [entry(id, o.kind, mine, { base })],
            published: [entry(id, o.kind, mine, { base })],
            below: [entry(id, o.kind, theirs)],
          });
          // The same parts come back, or there are none on either side.
          expect(judge(over(renamed(o.kind, o.held), o.held), [restore(id)])).toBeNull();
          expect(judge(over(renamed(o.kind, o.bare), o.bare), [restore(id)])).toBeNull();
          // Parts of the last body would go or change: refused. It had none: the template's come.
          for (const [mine, theirs] of [
            [o.held, o.bare],
            [o.held, o.other],
            [o.bare, o.held],
          ] as const) {
            const stop = access && mine === o.held ? 0 : null;
            expect(judge(over(mine, theirs), [restore(id)])).toBe(stop);
            expect(judge(over(mine, theirs), [restore(id)], on)).toBeNull();
            // An update after it in the call is compared with the body before the call.
            const after = [restore(id), update(id, renamed(o.kind, mine))];
            expect(judge(over(mine, theirs), after)).toBe(stop);
            expect(judge(over(mine, theirs), [restore(id), update(id, theirs)])).toBe(stop ?? 1);
          }
          // Removed in the draft: the published body is the measure.
          const removed = (mine: Body, theirs: Body): Parts => ({
            draft: [gone(id, o.kind)],
            published: [entry(id, o.kind, mine, { base })],
            below: [entry(id, o.kind, theirs)],
          });
          expect(judge(removed(o.held, o.bare), [restore(id)])).toBe(access ? 0 : null);
          expect(judge(removed(o.held, o.held), [restore(id)])).toBeNull();
          expect(judge(removed(o.bare, o.held), [restore(id)])).toBeNull();
          // Removed in the published version too: the newest version that had it.
          const longGone = (last: Body): Parts => ({
            draft: [gone(id, o.kind)],
            published: [gone(id, o.kind)],
            below: [entry(id, o.kind, o.bare)],
            history: [entry(id, o.kind, last)],
          });
          expect(judge(longGone(o.held), [restore(id)])).toBe(access ? 0 : null);
          expect(judge(longGone(o.bare), [restore(id)])).toBeNull();
          expect(judge(longGone(o.held), [restore(id)], on)).toBeNull();
          // In a later call, the draft showing the body below again over the published change.
          const later: Parts = {
            draft: [],
            published: [entry(id, o.kind, o.held, { base })],
            below: [entry(id, o.kind, o.bare)],
          };
          const [dropped, kept] = [renamed(o.kind, o.bare), renamed(o.kind, o.held)];
          expect(judge(later, [update(id, dropped)])).toBe(access ? 0 : null);
          expect(judge(later, [update(id, kept)])).toBe(access ? null : 0);
          // With nothing below, a restore takes the object away, as a remove does.
          expect(judge({ draft: [entry(id, o.kind, o.held, { base })] }, [restore(id)])).toBeNull();
        },
      );

      it('an object of another kind under the id may carry no governed part on either side', () => {
        const kind = o.kind === 'role' ? 'field' : 'role';
        const plain = kind === 'role' ? role() : field(399);
        const past = { history: [entry(id, o.kind, o.held)] };
        expect(judge(past, [add(id, kind, plain)])).toBe(0);
        expect(judge({ history: [entry(id, o.kind, o.bare)] }, [add(id, kind, plain)])).toBeNull();
      });
    });

    describe('what is read of the history', () => {
      const [o] = spec.objects;
      const [known, unknown, other] = [newId(), newId(), newId()];
      const target = (answer: unknown[] = []) => {
        const lastHeld = vi.fn(
          async (_ids: readonly string[]) =>
            new Map(answer.map((e) => [(e as { id: string }).id, e])),
        );
        const stack = {
          layers: [],
          doc: doc([entry(known, o.kind, o.held)]),
          published: doc([entry(known, o.kind, o.held)]),
          lastHeld,
        };
        return { stack: stack as never, lastHeld };
      };
      const judged = (t: ReturnType<typeof target>, ops: Op[], features: string[] = off) =>
        featureIssueWithHistory(t.stack, ops as never, features);

      it('nothing with the keys on', async () => {
        const t = target([entry(unknown, o.kind, o.held)]);
        const on = [...off, spec.feature];
        expect(await judged(t, [add(unknown, o.kind, o.bare)], on)).toBeNull();
        expect(t.lastHeld).not.toHaveBeenCalled();
      });

      it('nothing of the published version with the keys on, nor for an id the draft has a body of', async () => {
        let reads = 0;
        const stack = {
          layers: [],
          doc: doc([entry(known, o.kind, o.held)]),
          get published() {
            reads += 1;
            return doc([entry(known, o.kind, o.held)]);
          },
        } as never;
        const judgedOn = (ops: Op[], features: string[]) =>
          featureIssueWithHistory(stack, ops as never, features);
        const every = [
          update(known, o.bare),
          remove(known),
          add(known, o.kind, o.other),
          add(unknown, o.kind, o.held),
        ];
        expect(await judgedOn(every, [...off, spec.feature])).toBeNull();
        expect(reads).toBe(0);
        // Without the key, an id the draft has a body of is judged by the draft alone.
        expect(await judgedOn([update(known, renamed(o.kind, o.held))], off)).toBeNull();
        expect(await judgedOn([update(known, o.bare)], off)).toBe(0);
        expect(reads).toBe(0);
        // It is read for an id the draft has no body of.
        expect(await judgedOn([add(unknown, o.kind, o.bare)], off)).toBeNull();
        expect(reads).toBeGreaterThan(0);
      });

      it('nothing for an id the draft, the published version or the layers know, nor without an add', async () => {
        const t = target();
        expect(await judged(t, [remove(known), add(known, o.kind, o.bare)])).toBe(1);
        expect(await judged(t, [update(known, renamed(o.kind, o.held))])).toBeNull();
        expect(await judged(t, [remove(known)])).toBeNull();
        expect(await judged(t, [update(unknown, o.bare)])).toBeNull();
        expect(t.lastHeld).not.toHaveBeenCalled();
      });

      it(
        access
          ? 'for a restore or an update, only an id the published version has removed and the draft has no body of'
          : 'nothing for a restore or an update',
        async () => {
          const [removed, covered] = [newId(), newId()];
          const lastHeld = vi.fn(
            async (_ids: readonly string[]) => new Map([[removed, entry(removed, o.kind, o.held)]]),
          );
          const stack = {
            layers: [
              {
                templateId: TEMPLATE,
                version: 1,
                doc: doc([entry(removed, o.kind, o.bare), entry(covered, o.kind, o.bare)]),
              },
            ],
            doc: doc([gone(removed, o.kind), gone(covered, o.kind)]),
            published: doc([gone(removed, o.kind), entry(covered, o.kind, o.bare, { base })]),
            lastHeld,
          } as never;
          const judgedOn = (ops: Op[], features: string[] = off) =>
            featureIssueWithHistory(stack, ops as never, features);
          expect(await judgedOn([restore(covered), update(known, o.held)])).toBeNull();
          expect(await judgedOn([restore(removed)], [...off, spec.feature])).toBeNull();
          expect(lastHeld).not.toHaveBeenCalled();
          expect(await judgedOn([restore(covered), restore(removed)])).toBe(access ? 1 : null);
          if (!access) return expect(lastHeld).not.toHaveBeenCalled();
          expect(lastHeld).toHaveBeenCalledTimes(1);
          expect(lastHeld.mock.calls[0]?.[0]).toEqual([removed]);
          expect(await judgedOn([restore(removed), update(removed, o.held)])).toBe(0);
        },
      );

      it('once, the ids an add names that nobody else knows; its answer is the last body', async () => {
        const t = target([entry(unknown, o.kind, o.held)]);
        const ops = [
          add(unknown, o.kind, o.held),
          remove(known),
          add(known, o.kind, o.held),
          add(other, o.kind, o.bare),
          remove(unknown),
          add(unknown, o.kind, o.bare),
        ];
        expect(await judged(t, ops)).toBe(5);
        expect(t.lastHeld).toHaveBeenCalledTimes(1);
        expect([...(t.lastHeld.mock.calls[0]?.[0] ?? [])].sort()).toEqual([unknown, other].sort());
        expect(await judged(t, [add(other, o.kind, o.held)])).toBe(0);
      });
    });
  });
}

/** The rule through `builder.draftApply`, in one storage. */
function throughTheApi(spec: GovernedKey, storage: 1 | 2): void {
  describe(`builder.draftApply without ${spec.feature}, storage ${storage}: the last body known under an id`, () => {
    const actor = { userId: null, staffId: null, requestId: 'builder-last-known' };
    const TEMPLATE = newId();
    /** The tenant's own objects, and the same kinds as objects of its template. */
    const own = spec.objects.map((o) => ({ ...o, id: newId() }));
    const below = spec.objects.map((o, i) => ({ ...o, id: newId(), key: `governed${i}` }));
    /** A role of its template without governed parts, to which the tenant gave some. */
    const spare = { ...spec.objects[1], id: newId(), key: 'spare' };
    const { changed } = spec;
    /** Whether the key governs access: then a restore may take nothing of the last body known. */
    const access = spec.feature !== ROLE_APPS_FEATURE;
    let ws: Workspace;
    let app: ReturnType<typeof testApp>;

    async function call(m: Member, procedure: string, input?: unknown) {
      const res = await app.fetch(
        new Request(`https://${ws.host}/api/rpc/${procedure.split('.').join('/')}`, {
          method: 'POST',
          headers: {
            origin: `https://${ws.host}`,
            cookie: m.session.cookie,
            'content-type': 'application/json',
          },
          body: JSON.stringify({ json: input }),
        }),
      );
      const text = await res.text();
      return {
        status: res.status,
        data: text ? (JSON.parse(text) as { json?: unknown }).json : {},
      };
    }
    const admin = () => ws.members.admin;
    const draft = async () => {
      const view = await getDraft(ws.db);
      if (!view) throw new Error('the workspace has no configuration');
      return view;
    };
    const apply = async (ops: Op[]) =>
      call(admin(), 'builder.draftApply', { expectedRev: (await draft()).rev, ops });
    const applied = async (ops: Op[], label: string) => {
      const res = await apply(ops);
      expect(res.status, `${label} ${JSON.stringify(res.data)}`).toBe(200);
    };
    /** Refused at one operation, with nothing but its place and the code, and nothing applied. */
    const refused = async (ops: Op[], index: number, label: string) => {
      const before = await draft();
      const res = await apply(ops);
      expect(res.status, `${label} ${JSON.stringify(res.data)}`).toBe(422);
      expect((res.data as { data?: unknown }).data, label).toEqual({
        issues: [{ path: `ops.${index}`, code: 'feature_off' }],
      });
      expect(await draft(), `${label}: nothing applied`).toEqual(before);
    };
    const discard = async () => {
      const d = await draft();
      if (!d.open) return;
      const res = await call(admin(), 'builder.draftDiscard', { expectedRev: d.rev });
      expect(res.status, JSON.stringify(res.data)).toBe(200);
    };
    const publish = async (label: string) => {
      const { baseVersion, rev } = await draft();
      const res = await call(admin(), 'builder.publish', { baseVersion, expectedRev: rev });
      expect(res.status, `${label} ${JSON.stringify(res.data)}`).toBe(200);
    };
    /** Sets the key by override and makes a new app, which reads the tenant's features afresh. */
    async function withKey(on: boolean): Promise<void> {
      await overrideFeatures(ws.tenantId, { [spec.feature]: on });
      app = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
    }

    beforeAll(async () => {
      ws = await crmWorkspace();
      // The workspace's template with two more objects, which have governed parts of their own.
      const crm = (await loadConfigInput(ws.tenantId)).layers[0]?.doc;
      const view = await getDraft(ws.db);
      if (!crm || !view) throw new Error('the workspace has no template');
      const objects = [
        ...crm.objects,
        ...below.map(({ id, kind, key, held }) => ({ id, kind, key, rev: 1, body: held })),
        { id: spare.id, kind: spare.kind, key: spare.key, rev: 1, body: spare.bare },
      ];
      await withConn('admin', 'platform', async (c) => {
        const key = unique('lk');
        await c.query('insert into platform.templates (id, key, name) values ($1::uuid, $2, $3)', [
          TEMPLATE,
          key,
          `Governed ${key}`,
        ]);
        await c.query(
          `insert into platform.template_versions (template_id, version, status, doc, published_at)
           values ($1::uuid, 1, 'published', $2::jsonb, now())`,
          [TEMPLATE, JSON.stringify({ ...crm, objects })],
        );
      });
      await commitVersion(ws.db, actor, {
        source: 'upgrade',
        expectedVersion: view.baseVersion,
        pins: [{ templateId: TEMPLATE, version: 1 }],
        doc: view.doc,
      });
      if (storage === 2) await toRows(ws.db);
      expect(await storageOf(ws.db)).toBe(storage);
      // With every key, the tenant publishes its own objects and its change of a template object.
      await overrideFeatures(ws.tenantId, Object.fromEntries(GOVERNING_KEYS.map((k) => [k, true])));
      await withKey(true);
      await applied(
        [
          ...own.map((o) => add(o.id, o.kind, o.held)),
          update(changed.id, changed.held),
          update(spare.id, spare.held),
        ],
        'set-up',
      );
      await publish('set-up');
      await withKey(false);
    }, 180_000);
    afterAll(async () => {
      await discard();
    });

    it('an object removed and added again in one call keeps its governed parts', async () => {
      for (const o of own) {
        const back = add(o.id, o.kind, renamed(o.kind, o.held));
        await refused([remove(o.id), add(o.id, o.kind, o.bare)], 1, `${o.label}: dropped`);
        await refused([remove(o.id), add(o.id, o.kind, o.other)], 1, `${o.label}: changed`);
        await refused(
          [remove(o.id), back, remove(o.id), add(o.id, o.kind, o.bare)],
          3,
          `${o.label}: dropped the second time`,
        );
        await refused([remove(o.id), back, update(o.id, o.bare)], 2, `${o.label}: dropped after`);
        await applied([remove(o.id), back], `${o.label}: kept`);
      }
      await discard();
    }, 60_000);

    it('an object removed in one call and added in the next keeps its governed parts', async () => {
      await applied(
        own.map((o) => remove(o.id)),
        'removed',
      );
      for (const o of own) {
        await refused([add(o.id, o.kind, o.bare)], 0, `${o.label}: dropped`);
        await refused([add(o.id, o.kind, o.other)], 0, `${o.label}: changed`);
        await applied([add(o.id, o.kind, renamed(o.kind, o.held))], `${o.label}: kept`);
        await refused([update(o.id, o.bare)], 0, `${o.label}: dropped in a third call`);
      }
      await discard();
    }, 60_000);

    it('a template object removed in the draft keeps the governed parts of its template', async () => {
      await applied(
        below.map((o) => remove(o.id)),
        'removed',
      );
      for (const o of below) {
        await refused([restore(o.id), update(o.id, o.bare)], 1, `${o.label}: dropped`);
        await refused([restore(o.id), update(o.id, o.other)], 1, `${o.label}: changed`);
        await applied([restore(o.id), update(o.id, renamed(o.kind, o.held))], `${o.label}: kept`);
      }
      await discard();
    }, 60_000);

    it('a template object the tenant changed and then removed in the draft keeps the published governed parts', async () => {
      const kept = renamed(changed.kind, changed.held);
      await applied([remove(changed.id)], 'removed');
      if (access) {
        // The restore alone would show the template's body: it is held to the published one.
        await refused([restore(changed.id)], 0, 'restored');
        await refused([restore(changed.id), update(changed.id, changed.bare)], 0, 'dropped');
        await refused([restore(changed.id), update(changed.id, kept)], 0, 'restored, then kept');
      } else {
        await refused([restore(changed.id), update(changed.id, changed.bare)], 1, 'dropped');
        await applied([restore(changed.id), update(changed.id, kept)], 'kept');
      }
      await discard();
    }, 60_000);

    it(access
      ? 'a restore takes away no governed part the last body of an object had'
      : 'a restore passes whatever it brings back', async () => {
      // The tenant's change of a template object had given it governed parts.
      if (access) await refused([restore(changed.id)], 0, 'parts of the tenant would go');
      else await applied([restore(changed.id)], 'parts of the tenant go');
      await discard();
      // Objects changed in name only: the same parts come back.
      for (const o of below) {
        await applied([update(o.id, renamed(o.kind, o.held))], `${o.label}: renamed`);
        await applied([restore(o.id)], `${o.label}: the same parts back`);
      }
      // An object without any governed part.
      await applied([update(PLAIN.id, renamed('field', PLAIN.body))], 'a plain field renamed');
      await applied([restore(PLAIN.id)], 'a plain field back');
      await discard();
    }, 60_000);

    it(access
      ? 'an update after a restore is held to the published body, in the same call and in a later one'
      : 'an update after a restore is compared with the draft before its call', async () => {
      const [dropped, kept] = [
        renamed(changed.kind, changed.bare),
        renamed(changed.kind, changed.held),
      ];
      const both = (body: Body) => [restore(changed.id), update(changed.id, body)];
      if (access) {
        await refused(both(dropped), 0, 'one call, dropped');
        await refused(both(kept), 0, 'one call, the restore itself');
      } else {
        await refused(both(dropped), 1, 'one call, dropped');
        await applied(both(kept), 'one call, kept');
        await discard();
      }
      // Restored while the key was on; the update comes in a later call, without the key.
      await withKey(true);
      await applied([restore(changed.id)], 'restored with the key');
      await withKey(false);
      if (access) {
        await refused([update(changed.id, dropped)], 0, 'a later call, dropped');
        await applied([update(changed.id, kept)], 'a later call, as published');
      } else {
        await applied([update(changed.id, dropped)], 'a later call, as the draft shows it');
      }
      await discard();
    }, 60_000);

    it('a new id is compared with nothing, as before', async () => {
      for (const o of own) {
        await refused([add(newId(), o.kind, o.held)], 0, `${o.label}: governed parts on a new id`);
        await applied([add(newId(), o.kind, o.bare)], `${o.label}: none on a new id`);
      }
      await discard();
    }, 60_000);

    it('what another tenant once had under an id is not read', async () => {
      // Another tenant published the id with governed parts and without it again.
      const other = await seedTenant({
        subdomain: unique('lk'),
        plan: 'standard',
        users: [`${unique('lk')}@example.test`],
      });
      const theirs = getTenantDb(other.tenantId);
      const pins = [{ templateId: TEMPLATE, version: 1 }];
      for (const o of own) {
        const id = newId();
        const object = { id, kind: o.kind, key: `x_k${id.slice(-8)}`, rev: 1, body: o.held };
        const first = await commitVersion(theirs, actor, {
          source: o === own[0] ? 'provision' : 'upgrade',
          expectedVersion: o === own[0] ? null : 2,
          pins,
          doc: { schemaVersion: 2, objects: [object as ConfigObject] },
          ...(o === own[0] ? { storage } : {}),
        });
        await commitVersion(theirs, actor, {
          source: 'upgrade',
          expectedVersion: first.version,
          pins,
          doc: { schemaVersion: 2, objects: [] },
        });
        // Here the id is new: governed parts on it need the key, and none are asked of it.
        await refused([add(id, o.kind, o.held)], 0, `${o.label}: theirs is not ours`);
        await applied([add(id, o.kind, o.bare)], `${o.label}: a new id here`);
      }
      await discard();
    }, 60_000);

    it('with the key, an object may come back without its governed parts', async () => {
      await withKey(true);
      for (const o of own) {
        await applied([remove(o.id), add(o.id, o.kind, o.bare)], `${o.label}: one call`);
      }
      await discard();
      await withKey(false);
    }, 60_000);

    it('an object whose removal was published keeps the governed parts it last had, however long ago', async () => {
      await applied(
        own.map((o) => remove(o.id)),
        'removed',
      );
      await publish('removed');
      const again = async (when: string) => {
        for (const o of own) {
          await refused([add(o.id, o.kind, o.bare)], 0, `${o.label}: dropped, ${when}`);
          await refused([add(o.id, o.kind, o.other)], 0, `${o.label}: changed, ${when}`);
          await applied([add(o.id, o.kind, renamed(o.kind, o.held))], `${o.label}: kept, ${when}`);
          await refused([update(o.id, o.bare)], 0, `${o.label}: dropped in the next call, ${when}`);
        }
        await discard();
      };
      await again('one version later');
      // More versions that do not have the ids.
      const passing = newId();
      await applied([add(passing, 'field', field(398))], 'another field');
      await publish('another field');
      await applied([remove(passing)], 'that field removed');
      await publish('that field removed');
      await again('three versions later');
      // Published again as they were, removed again: the newest body is the measure.
      await applied(
        own.map((o) => add(o.id, o.kind, renamed(o.kind, o.held))),
        'back',
      );
      await publish('back');
      await applied(
        own.map((o) => remove(o.id)),
        'removed again',
      );
      await publish('removed again');
      await again('after a second life');
    }, 120_000);

    it(access
      ? 'an object whose removal was published comes back by a restore only with the governed parts it last had'
      : 'an object whose removal was published comes back by a restore', async () => {
      await applied([remove(spare.id), ...below.map((o) => remove(o.id))], 'removed');
      await publish('removed');
      // The tenant's change had governed parts its template has not.
      const both = [restore(spare.id), update(spare.id, renamed(spare.kind, spare.bare))];
      if (access) {
        await refused([restore(spare.id)], 0, 'parts of the tenant would go');
        await refused(both, 0, 'parts of the tenant would go, with an update');
      } else {
        await applied([restore(spare.id)], 'parts of the tenant go');
      }
      // The template's own objects come back as every version had them.
      await applied(
        below.map((o) => restore(o.id)),
        'the same parts back',
      );
      await discard();
      // With the key, also a restore that takes governed parts away.
      await withKey(true);
      await applied([restore(spare.id)], 'with the key');
      await withKey(false);
      await discard();
    }, 120_000);
  });
}

/** The cases of one key: the function, and `builder.draftApply` in both storages. */
export function lastKnownBodyCases(feature: string): void {
  const spec = KEYS[feature];
  if (!spec) throw new Error(`no cases for ${feature}`);
  onTheFunction(spec);
  throughTheApi(spec, 1);
  throughTheApi(spec, 2);
}
