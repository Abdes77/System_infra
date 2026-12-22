// `dataSources.rows` in a builder preview (T09FS03; design part 9, 2.40; configuration.md §8.2,
// §8.3): a draft, or a role of a draft, gives nobody rows they do not have live. Only a holder of
// both `config.edit.workflows` and `config.publish` gets the draft's rows, and those are never kept.
import { newId } from '@erp/db/id';
import { setUserRoles } from '@erp/permissions/server';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { PREVIEW_HEADER, PREVIEW_ROLES_HEADER, ROLE_PREVIEW_FEATURE } from '../../src/context.ts';
import { rowsCache, setSourceRows } from '../../src/datasources/index.ts';
import { type OutsideServer, startServer } from './support.ts';
import {
  type App,
  actor,
  FEATURES_ON,
  roleObject,
  type SourceWorkspace,
  sourceBody,
  sourceObject,
  sourceWorkspace,
} from './workspace.ts';

const R = {
  pages: newId(),
  workflows: newId(),
  publish: newId(),
  /** Holds no grant: what a data source is limited to. */
  buyers: newId(),
  others: newId(),
};
const S = {
  /** For everyone; the draft asks `/draft` instead of `/live`. */
  changed: newId(),
  /** For the buyers; the draft gives it to everyone. */
  widened: newId(),
  /** For the buyers, live and in the draft. */
  limited: newId(),
  /** For everyone; the draft gives it to the buyers only. */
  narrowed: newId(),
  draftOnly: newId(),
  /** For everyone; the draft has removed it. */
  removed: newId(),
};
const at = (path: string) => ({ input: { method: 'GET', path }, cacheSeconds: 3600 });
const READ_ONLY = { [PREVIEW_HEADER]: '1' };
const LIVE = { [PREVIEW_HEADER]: 'live' };
const asRoles = (...ids: string[]) => ({ ...READ_ONLY, [PREVIEW_ROLES_HEADER]: ids.join(',') });

let out: OutsideServer;
let w: SourceWorkspace;
let app: App;
const wasCache = setSourceRows(rowsCache());

beforeAll(async () => {
  out = await startServer();
  w = await sourceWorkspace(
    [
      roleObject(R.pages, { 'config.edit.pages': true }),
      roleObject(R.workflows, { 'config.edit.workflows': true }),
      roleObject(R.publish, { 'config.publish': true }),
      roleObject(R.buyers),
      roleObject(R.others),
      sourceObject(S.changed, at('/live')),
      sourceObject(S.widened, { ...at('/live'), roles: [R.buyers] }),
      sourceObject(S.limited, { ...at('/live'), roles: [R.buyers] }),
      sourceObject(S.narrowed, at('/live')),
      sourceObject(S.removed, at('/live')),
    ],
    { ...FEATURES_ON, [ROLE_PREVIEW_FEATURE]: true },
  );
  await w.connect();
  const add = sourceObject(S.draftOnly, at('/draft'));
  await w.draft([
    { op: 'update', id: S.changed, body: sourceBody(at('/draft')) },
    { op: 'update', id: S.widened, body: sourceBody(at('/draft')) },
    { op: 'update', id: S.narrowed, body: sourceBody({ ...at('/draft'), roles: [R.buyers] }) },
    { op: 'remove', id: S.removed },
    { op: 'add', object: { id: add.id, kind: add.kind, key: add.key, body: add.body } },
  ] as never);
}, 180_000);

beforeEach(() => {
  setSourceRows(rowsCache());
  app = w.app();
  out.answer((req) => ({
    status: 200,
    body: JSON.stringify({ items: [{ number: req.path.replace('/v1/', '') }] }),
  }));
});

afterAll(async () => {
  setSourceRows(wasCache);
  await out?.close();
});

const hold = (...roleIds: string[]) => setUserRoles(w.ws.db, actor, w.ws.mover.userId, roleIds);
/** The cell the mover gets (`live` or `draft`: which body was asked), or the status of a refusal. */
const got = async (id: string, headers: Record<string, string> = {}): Promise<string | number> => {
  const before = out.requests.length;
  const reply = await app.rows(w.ws.mover, id, {}, headers);
  if (reply.status !== 200) {
    expect(out.requests.length, 'a refusal calls nothing').toBe(before);
    return reply.status;
  }
  return `${reply.data.rows[0]?.[0]}${reply.data.cached ? ', cached' : ''}`;
};

it('F3-14 with config.edit.pages alone: the published body, nothing the draft alone gives', async () => {
  await hold(R.pages);
  for (const headers of [READ_ONLY, LIVE]) {
    expect(await got(S.changed, headers)).toBe('live');
    expect(await got(S.changed, headers), 'a preview keeps nothing').toBe('live');
    expect(await got(S.draftOnly, headers)).toBe(404);
    expect(await got(S.widened, headers), 'given by the draft only').toBe(404);
    expect(await got(S.limited, headers)).toBe(404);
  }
  await hold(R.pages, R.buyers);
  expect(await got(S.widened, READ_ONLY)).toBe('live');
});

it('F3-15 with both grants: the rows of the draft, never kept and never given to a live call', async () => {
  await hold(R.workflows, R.publish);
  for (const headers of [READ_ONLY, LIVE]) {
    expect(await got(S.changed, headers)).toBe('draft');
    expect(await got(S.changed, headers), 'asked again').toBe('draft');
    expect(await got(S.draftOnly, headers)).toBe('draft');
    // They may give it to themselves in the draft and publish that.
    expect(await got(S.widened, headers)).toBe('draft');
    expect(await got(S.limited, headers)).toBe(404);
    expect(await got(S.removed, headers)).toBe(404);
  }
  expect(await got(S.changed), 'the live call after the previews').toBe('live');
  expect(await got(S.changed)).toBe('live, cached');
  expect(await got(S.draftOnly)).toBe(404);
  expect(await got(S.widened)).toBe(404);
  expect(await got(S.changed, READ_ONLY), 'nor the live rows to the preview').toBe('draft');
});

it('F3-15 with one of the two grants alone: the published body and nothing of the draft', async () => {
  for (const role of [R.workflows, R.publish]) {
    await hold(role);
    expect(await got(S.changed, READ_ONLY)).toBe('live');
    expect(await got(S.draftOnly, READ_ONLY)).toBe(404);
    // The draft of `config.publish` gives it to everyone: their own live access does not.
    expect(await got(S.widened, READ_ONLY)).toBe(404);
    await hold(role, R.buyers);
    expect(await got(S.widened, READ_ONLY)).toBe('live');
  }
  // The preview of a publisher is the draft: what it takes away is not shown either.
  await hold(R.publish);
  expect(await got(S.narrowed, READ_ONLY)).toBe(404);
  expect(await got(S.narrowed)).toBe('live');
  // Without a grant the header asks for nothing: an ordinary call.
  await hold(R.others);
  expect(await got(S.narrowed, READ_ONLY)).toBe('live, cached');
  expect(await got(S.draftOnly, READ_ONLY)).toBe(404);
});

it('F3-16 a preview as roles gives only what those roles are given', async () => {
  await hold(R.workflows, R.publish, R.buyers);
  expect(await got(S.limited, READ_ONLY)).toBe('live');
  expect(await got(S.limited, asRoles(R.others)), 'the previewer has it, the role not').toBe(404);
  expect(await got(S.limited, asRoles(R.buyers))).toBe('live');
  expect(await got(S.narrowed, asRoles(R.others))).toBe(404);
  expect(await got(S.narrowed, asRoles(R.buyers))).toBe('draft');
  // Who may not write the draft gets nothing more by viewing the app as a role that has it.
  for (const role of [R.pages, R.workflows, R.publish]) {
    await hold(role);
    expect(await got(S.limited, asRoles(R.buyers))).toBe(404);
    await hold(role, R.buyers);
    expect(await got(S.limited, asRoles(R.buyers))).toBe('live');
    expect(await got(S.limited, asRoles(R.others))).toBe(404);
  }
});
