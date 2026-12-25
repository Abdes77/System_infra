// What the tests of a refused publish share: members who edit the draft, publish it and read the
// issues of a refusal, through the API and in their own sessions.
import { expect } from 'vitest';
import type { testApp } from '../../src/testing.ts';
import { answer, DEAL, type Member, type Workspace } from './support.ts';

// biome-ignore lint/suspicious/noExplicitAny: the answers of many procedures
export type Res = { status: number; data: any };

export const en = (text: string) => ({ en: text });
/** A field of a deal, or of the record type `body.typeId` names. */
export const field = (id: string, key: string, body: object) => ({
  id,
  kind: 'field',
  key,
  body: { typeId: DEAL, name: en(key), order: 95, ...body },
});
export const add = (id: string, key: string, body: object) => ({
  op: 'add',
  object: field(id, key, body),
});
export const update = (id: string, key: string, body: object) => ({
  op: 'update',
  id,
  body: field(id, key, body).body,
});
export const remove = (id: string) => ({ op: 'remove', id });
export const shown = (id: string) => `objects.${id} exceeds_own_rights field_shown`;
export const returning = (id: string) => `objects.${id} exceeds_own_rights field_returning`;
export const unseen = (id: string) => `objects.${id} exceeds_own_rights field_hidden`;

export const ok = (res: Res) => {
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data;
};
/** The issues of a refusal, as `path code message`. */
export const refusals = (res: Res): string[] => {
  expect(res.status, JSON.stringify(res.data)).toBe(422);
  return res.data.data.issues.map((i: { path: string; code: string; message?: string }) =>
    [i.path, i.code, i.message].join(' '),
  );
};

export function publishDesk(app: ReturnType<typeof testApp>, ws: Workspace) {
  const { admin } = ws.members;
  const call = (who: Member, path: string, input?: unknown): Promise<Res> =>
    answer(app.as(who.session, ws.host).call(path, input));
  const draftOf = async () => ok(await call(admin, 'builder.draftGet')).draft;
  const apply = async (who: Member, ops: unknown[]) =>
    ok(await call(who, 'builder.draftApply', { expectedRev: (await draftOf()).rev, ops }));
  const publish = async (who: Member) => {
    const { baseVersion, rev } = await draftOf();
    return call(who, 'builder.publish', { baseVersion, expectedRev: rev });
  };
  const publishAs = async (who: Member, ops: unknown[]) => {
    await apply(who, ops);
    return publish(who);
  };
  /** Discards the draft a refused publish left open. */
  const clear = async () => {
    const draft = await draftOf();
    if (draft.open) ok(await call(admin, 'builder.draftDiscard', { expectedRev: draft.rev }));
  };
  /** The ids of the fields of a deal that a member gets. */
  const sees = async (who: Member, deal: string) =>
    Object.keys(ok(await call(who, 'records.get', { typeId: DEAL, id: deal })).values);
  return { call, draftOf, apply, publish, publishAs, clear, sees };
}
