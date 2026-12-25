// The wire under test as the shared cases can call it: each name they hand in becomes the URN of
// `names.ts`, each such URN in what a reader says becomes the name again. Nothing else is touched;
// `named.test.ts` proves it. A plain object, for the shared cases derive others from it.
import type { CommentNotice, FoundComment, PostWire, SendPlan } from '@erp/posts';
import { nameOf, urnOf } from './names.ts';

export function named(wire: PostWire): PostWire {
  const { edit, remove, comments, figures } = wire;
  const orNull = (change: (id: string) => string) => (id: string | null) =>
    id === null ? null : change(id);
  const [toUrn, toName] = [orNull(urnOf), orNull(nameOf)];
  const planIn = (t: SendPlan): SendPlan =>
    t.externalId === null ? t : { ...t, externalId: urnOf(t.externalId) };
  const others = (x: { otherIds?: readonly string[] }) =>
    x.otherIds === undefined ? {} : { otherIds: x.otherIds.map(nameOf) };
  /** What a reader said, `change`d where it is an answer. */
  const told = <T>(
    said: { ok: true; value: T } | Extract<ReturnType<PostWire['readLook']>, { ok: false }>,
    change: (value: T) => T,
  ) => (said.ok ? { ...said, value: change(said.value) } : said);
  const commentOut = (one: FoundComment): FoundComment => ({
    ...one,
    externalId: nameOf(one.externalId),
    postExternalId: nameOf(one.postExternalId),
    parentExternalId: toName(one.parentExternalId),
    authorRef: toName(one.authorRef),
  });
  const noticeOut = (one: CommentNotice): CommentNotice => ({
    ...one,
    externalId: nameOf(one.externalId),
    postExternalId: toName(one.postExternalId),
    comment: one.comment === null ? null : commentOut(one.comment),
  });

  const changed: PostWire = {
    ...wire,
    prepare: (t, done) => wire.prepare(planIn(t), done),
    readPrepare: (r, t, done) => wire.readPrepare(r, planIn(t), done),
    publish: (t, done, key) => wire.publish(planIn(t), done, key),
    readPublish: (r, t, done) =>
      told(wire.readPublish(r, planIn(t), done), (x) =>
        x.state === 'published'
          ? { ...x, externalId: nameOf(x.externalId), ...others(x) }
          : { ...x, externalId: toName(x.externalId), ...others(x) },
      ),
    look: (t, done, step) => wire.look(planIn(t), done, step),
    readLook: (r, t, done, step) =>
      told(wire.readLook(r, planIn(t), done, step), (x) => {
        if (x.state === 'published') {
          return { ...x, externalId: toName(x.externalId), ...others(x) };
        }
        if (x.state !== 'candidates') return x;
        const posts = x.posts.map((one) => ({ ...one, externalId: nameOf(one.externalId) }));
        return { ...x, posts };
      }),
  };
  if (edit) changed.edit = (account, id, text) => edit(account, urnOf(id), text);
  if (remove) changed.remove = (account, id) => remove(account, urnOf(id));
  if (figures) {
    changed.figures = {
      ...figures,
      request: (account, ids) => figures.request(account, ids.map(urnOf)),
      read: (r, ids) =>
        told(figures.read(r, ids.map(urnOf)), (rows) =>
          rows.map((one) => ({ ...one, externalId: nameOf(one.externalId) })),
        ),
    };
  }
  if (comments === undefined) return changed;

  const { hook, list, notices, one, answer, names } = comments;
  const own: NonNullable<PostWire['comments']> = {
    ...comments,
    answer: {
      ...answer,
      request: (account, { post, comment }, text) =>
        answer.request(account, { post: urnOf(post), comment: urnOf(comment) }, text),
      read: (r) => told(answer.read(r), (x) => ({ ...x, externalId: nameOf(x.externalId) })),
    },
  };
  if (hook) {
    own.hook = { ...hook, read: (body) => hook.read(body)?.map(noticeOut) ?? null };
  }
  if (list) {
    own.list = {
      ...list,
      request: (account, post, under, page) =>
        list.request(account, urnOf(post), toUrn(under), page),
      read: (r, account, post, under, page) =>
        told(list.read(r, account, urnOf(post), toUrn(under), page), (x) => ({
          ...x,
          items: x.items.map(commentOut),
        })),
    };
  }
  if (notices) {
    own.notices = {
      ...notices,
      read: (...asked) =>
        told(notices.read(...asked), (x) => ({ ...x, items: x.items.map(noticeOut) })),
    };
  }
  if (one) {
    own.one = {
      ...one,
      request: (account, comment) => one.request(account, urnOf(comment)),
      read: (r, account, comment) => told(one.read(r, account, urnOf(comment)), commentOut),
    };
  }
  if (names) {
    own.names = {
      ...names,
      request: (account, refs, page) => names.request(account, refs.map(urnOf), page),
      read: (r, refs, page) =>
        told(names.read(r, refs.map(urnOf), page), (x) => ({
          ...x,
          items: x.items.map((item) => ({ ...item, ref: nameOf(item.ref) })),
        })),
    };
  }
  changed.comments = own;
  return changed;
}
