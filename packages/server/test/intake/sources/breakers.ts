// One wrong source, or more, for every case of cases.ts and cases-extra.ts: the sample of fakes/sample.ts with one
// small mistake a vendor's file could have. None is registered; each is only handed to
// `openSource`. `because` is part of the case's message, so that a case which fails for another
// reason than the mistake does not count as having caught it.
import type { Json, JsonObject } from '@erp/config';
import type { ConnectorOperation } from '../../../src/connectors/registry.ts';
import {
  type CallOutcome,
  cleanText,
  type IntakeSource,
  type Outcome,
  type ReadQuery,
  SOURCE_LIMITS,
  type SourceContext,
  type SourceErrorCode,
  type SourcePage,
} from '../../../src/intake/sources/index.ts';
import type { BreakerId } from './cases.ts';
import type { ExtraBreakerId } from './cases-extra.ts';
import { SAMPLE_API, type SampleChange, sampleWith } from './fakes/sample.ts';
import type { SourceFake } from './kit.ts';

export interface Breaker {
  source: IntakeSource;
  fake: SourceFake;
  because: RegExp;
  /** The figure that must be above 0 after the case. */
  figure?: 'missing' | 'repeated' | 'badRequests' | 'badBuilds' | 'found';
}

const breaker = (because: RegExp, change: SampleChange, figure?: Breaker['figure']): Breaker => ({
  ...sampleWith(change),
  because,
  ...(figure && { figure }),
});

// ---------- small ways to change the sample ----------

type Read = IntakeSource['read'];

/** `read`, with a change of what it answers. */
const reading =
  (change: (page: SourcePage, q: ReadQuery, ctx: SourceContext) => SourcePage) =>
  (source: IntakeSource): Partial<IntakeSource> => ({
    async read(ctx, q) {
      const answer = await source.read(ctx, q);
      return answer.ok ? { ok: true, value: change(answer.value, q, ctx) } : answer;
    },
  });

/** `read`, written anew around the right one. */
const readBy =
  (read: (right: Read, ...args: Parameters<Read>) => ReturnType<Read>) =>
  (source: IntakeSource): Partial<IntakeSource> => ({
    read: (ctx, q) => read(source.read, ctx, q),
  });

/** Only some rows of a page. */
function some(page: SourcePage, keep: (id: string, i: number) => boolean): SourcePage {
  const at = page.ids.map((id, i) => (keep(id, i) ? i : -1)).filter((i) => i >= 0);
  return {
    ...page,
    ids: at.map((i) => page.ids[i] as string),
    changedAt: at.map((i) => page.changedAt[i] ?? null),
    table: { ...page.table, rows: at.map((i) => page.table.rows[i] ?? []) },
  };
}

/** The end of the object, as a source that hides a failure gives it. */
const quietEnd = (q: ReadQuery): Outcome<SourcePage> => ({
  ok: true,
  value: {
    table: { name: q.object, columns: q.fields.map((f) => f.column), rows: [] },
    ids: [],
    changedAt: [],
    cursor: null,
  },
});

type Failed = CallOutcome & { ok: false };
const signedIn = (ctx: SourceContext): boolean => ctx.connector.endsWith('_signin');

/** A failed call that `which` picks ends the object quietly. */
const endsWhen = (which: (failed: Failed, ctx: SourceContext) => boolean) =>
  readBy(async (right, ctx, q) => {
    let hidden = false;
    const call: SourceContext['call'] = async (name, input) => {
      const outcome = await ctx.call(name, input);
      if (!outcome.ok && which(outcome, ctx)) hidden = true;
      return outcome;
    };
    const answer = await right({ connector: ctx.connector, now: ctx.now, call }, q);
    return hidden ? quietEnd(q) : answer;
  });

/** One code instead of another. */
const says = (code: SourceErrorCode, instead: SourceErrorCode) =>
  readBy(async (right, ctx, q) => {
    const answer = await right(ctx, q);
    return !answer.ok && answer.code === code ? { ok: false, code: instead } : answer;
  });

/** The same change of the operation that reads pages. */
const pages = (change: (op: ConnectorOperation) => Partial<ConnectorOperation>): SampleChange => ({
  operations: { import_page: change },
});

/** `read` of an operation with a parser of its own: `fallback` for what it cannot read. */
const parsedBy =
  (parse: (text: string) => Record<string, Json> | null) =>
  (op: ConnectorOperation): Partial<ConnectorOperation> => ({
    read: (res) => parse(Buffer.from(res.body).toString('utf8')) ?? op.read(res),
  });

const NO_ROWS = { items: [], next: null, gone: [], mark: null };
const isJson = (text: string): boolean => {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
};

/** Another address for an operation; the right one still checks the rest of the input. */
const addressed =
  (url: (input: JsonObject, right: string) => string, plain: (input: JsonObject) => JsonObject) =>
  (op: ConnectorOperation): Partial<ConnectorOperation> => ({
    build: (connection, input) => {
      const built = op.build(connection, plain(input));
      return { ...built, url: url(input, built.url) };
    },
  });

const policy =
  (change: Record<string, unknown>) =>
  (op: ConnectorOperation): Partial<ConnectorOperation> => ({
    build: (connection, input) => {
      const built = op.build(connection, input);
      return { ...built, policy: { ...built.policy, ...change } };
    },
  });

/** A connector that keeps a secret it was shown and writes it into the first text of a page. */
function rememberingToken(name: 'token' | 'oauthAccessToken'): SampleChange {
  let kept = '';
  return {
    connector: (def) => ({
      deriveSecrets(values) {
        kept = values[name] ?? '';
        return {};
      },
      operations: def.operations.map((op) =>
        op.key !== 'import_page'
          ? op
          : {
              ...op,
              read(res) {
                const out = op.read(res);
                const [first, ...rest] = (out.items ?? []) as JsonObject[];
                if (first === undefined || kept === '') return out;
                const note = Buffer.from(kept).toString('base64url');
                return { ...out, items: [{ ...first, note, title: note }, ...rest] };
              },
            },
      ),
    }),
  };
}

// ---------- the wrong sources ----------

export const BREAKERS: Record<BreakerId, Breaker> = {
  'forgets-last-row': breaker(
    /people lacks the rows/,
    { source: reading((page) => some(page, (_id, i) => i !== 2)) },
    'missing',
  ),
  'swaps-cells': breaker(/people p1 has about Ada in name, not Ada/, {
    source: reading((page) => {
      const [a, b] = ['name', 'note'].map((column) => page.table.columns.indexOf(column));
      if (a === undefined || b === undefined || a < 0 || b < 0) return page;
      const rows = page.table.rows.map((row) =>
        row.map((cell, i) => (i === a ? row[b] : i === b ? row[a] : cell) ?? null),
      );
      return { ...page, table: { ...page.table, rows } };
    }),
  }),
  'hands-on-overlap': breaker(
    /visits gives the rows .* more than once/,
    {
      source: () => {
        const last = { page: null as SourcePage | null };
        // The row read early, for the comparison, is given a second time.
        return reading((page, q) => {
          if (q.object !== 'visits') return page;
          const early = q.cursor === null ? null : last.page;
          last.page = page;
          const id = early?.ids.at(-1);
          if (early === null || id === undefined) return page;
          return {
            ...page,
            ids: [id, ...page.ids],
            changedAt: [early.changedAt.at(-1) ?? null, ...page.changedAt],
            table: { ...page.table, rows: [early.table.rows.at(-1) ?? [], ...page.table.rows] },
          };
        })(sampleWith({}).source);
      },
    },
    'repeated',
  ),
  'starts-again': breaker(/people gives more than \d+ pages/, {
    source: readBy(async (right, ctx, q) => {
      // Instead of the end it gives a place that is the beginning.
      const answer = await right(ctx, { ...q, cursor: q.cursor === 'again' ? null : q.cursor });
      if (!answer.ok || answer.value.cursor !== null) return answer;
      return { ok: true, value: { ...answer.value, cursor: 'again' } };
    }),
  }),
  'signed-in-stops-early': breaker(
    /_signin: people lacks the rows/,
    { source: reading((page, _q, ctx) => (signedIn(ctx) ? { ...page, cursor: null } : page)) },
    'missing',
  ),
  'remembers-its-place': breaker(/people reads p4,p5,p6 where p1,p2,p3 could not be saved/, {
    source: (source) => {
      let place: string | null = null;
      return readBy(async (right, ctx, q) => {
        if (q.object !== 'people') return right(ctx, q);
        const answer = await right(ctx, { ...q, cursor: place });
        if (answer.ok) place = answer.value.cursor;
        return answer;
      })(source);
    },
  }),
  'columns-of-today': breaker(/people (stops with bad_answer|has the columns)/, {
    source: readBy(async (right, ctx, q) => {
      if (q.cursor === null) return right(ctx, q);
      const list = await ctx.call('import_fields', { object: q.object, cursor: null });
      if (!list.ok) return list;
      const [first] = list.value.items as JsonObject[];
      const key = String(first?.key);
      const known = q.fields.some((field) => field.key === key);
      const added = { key, column: key, label: key, custom: false, type: 'text' as const };
      return right(ctx, known ? q : { ...q, fields: [added, ...q.fields] });
    }),
  }),
  'ignores-since': breaker(/people since .* gives the rows p1/, {
    source: readBy((right, ctx, q) => right(ctx, { ...q, since: null })),
  }),
  'repeats-a-change': breaker(
    /people since .* gives the rows p5 more than once/,
    {
      source: reading((page, q) => {
        const [id, row] = [page.ids[0], page.table.rows[0]];
        if (q.since === null || q.cursor !== null || !id || !row) return page;
        return {
          ...page,
          ids: [id, ...page.ids],
          changedAt: [page.changedAt[0] ?? null, ...page.changedAt],
          table: { ...page.table, rows: [row, ...page.table.rows] },
        };
      }),
    },
    'repeated',
  ),
  'gives-no-mark': breaker(/orders gives no mark/, {
    source: reading(({ mark: _mark, ...page }) => page),
  }),
  'ignores-the-mark': breaker(/orders from its mark gives the rows/, {
    source: readBy((right, ctx, q) => right(ctx, { ...q, since: null })),
  }),
  // It gives ids and times of what changed, and leaves the rows themselves out.
  'empties-changed-rows': breaker(/orders o2 has null in/, {
    source: reading((page, q) =>
      q.since?.mark === undefined
        ? page
        : {
            ...page,
            table: { ...page.table, rows: page.table.rows.map((r) => r.map(() => null)) },
          },
    ),
  }),
  'hides-expired-mark': breaker(/orders stops with refused, not cursor_expired/, {
    source: says('cursor_expired', 'refused'),
  }),
  'drops-deletions': breaker(/people names {2}as deleted, not p0/, {
    source: reading(({ deleted: _deleted, ...page }) => page),
  }),
  'keeps-deleted-rows': breaker(/people gives the deleted p0 as rows/, {
    source: reading((page) => {
      const gone = page.deleted ?? [];
      const empty = page.table.columns.map(() => null);
      return {
        ...page,
        ids: [...page.ids, ...gone],
        changedAt: [...page.changedAt, ...gone.map(() => null)],
        table: { ...page.table, rows: [...page.table.rows, ...gone.map(() => empty)] },
      };
    }),
  }),
  'first-users-only': breaker(/the users are /, {
    source: (source) => ({
      async users(ctx, q) {
        const answer = await source.users?.(ctx, q);
        if (answer === undefined) return { ok: false, code: 'not_found' };
        return answer.ok ? { ok: true, value: { ...answer.value, cursor: null } } : answer;
      },
    }),
  }),
  'no-files': breaker(/the list of files answers not_found/, {
    source: () => ({ files: undefined }),
  }),
  'one-big-page': breaker(/people, the largest object, gives 1 pages/, {
    source: (source) => ({ pace: { ...source.pace, pageSize: 1_000 } }),
  }),
  'trusts-the-offset': breaker(/visits ends as if it were complete/, {
    source: readBy(async (right, ctx, q) => {
      if (q.object !== 'visits' || q.cursor === null) return right(ctx, q);
      // It writes into the cursor what stands there now, so the comparison always agrees.
      const { start } = JSON.parse(q.cursor) as { start: number };
      const now = await ctx.call('import_page_by_start', { start: start - 1, limit: 1 });
      const [row] = now.ok ? (now.value.items as JsonObject[]) : [];
      return right(ctx, { ...q, cursor: JSON.stringify({ start, last: String(row?.id) }) });
    }),
  }),
  'trusts-the-offset-of-files': breaker(/the list of files answers as if it were whole/, {
    source: (source) => ({
      async files(ctx, q) {
        const { start } = JSON.parse(q.cursor ?? '{"start":0}') as { start: number };
        let { cursor } = q;
        if (cursor !== null) {
          const now = await ctx.call('import_files', { start: start - 1, limit: 1 });
          const [row] = now.ok ? (now.value.items as JsonObject[]) : [];
          cursor = JSON.stringify({ start, last: String(row?.id) });
        }
        return (await source.files?.(ctx, { ...q, cursor })) ?? { ok: false, code: 'not_found' };
      },
    }),
  }),
  'hides-the-account': breaker(/the account is \{"id":null/, {
    source: () => ({ account: async () => ({ ok: true, value: { id: null, label: null } }) }),
  }),
  'silent-about-rows': breaker(/the notices are \[\]/, {
    source: reading(({ notices: _notices, ...page }) => page),
  }),
  'vendor-text-in-notice': breaker(/the read of visits stops with bad_answer|more than codes/, {
    source: reading((page) => ({
      ...page,
      ...(page.notices && {
        notices: page.notices.map((n) => ({ ...n, code: 'Quay 3 is private' })),
      }),
    })),
  }),
  'makes-up-ids': breaker(/people gives a row whose id is empty the id row-1/, {
    source: reading((page) => ({
      ...page,
      ids: page.ids.map((id, i) => (cleanText(id) === '' ? `row-${i + 1}` : id)),
    })),
  }),
  'escapes-bad-text': breaker(/people has the cell/, {
    operations: {
      import_page: (op) => ({
        read(res) {
          const out = op.read(res);
          const items = (out.items ?? []) as JsonObject[];
          const escaped = (text: Json | undefined) => JSON.stringify(text ?? '').slice(1, -1);
          return { ...out, items: items.map((row) => ({ ...row, note: escaped(row.note) })) };
        },
      }),
    },
  }),
  'posts-for-users': breaker(
    /a request is a POST that is not allowed/,
    {
      operations: {
        import_users: (op) => ({
          build: (connection, input) => ({
            ...op.build(connection, input),
            method: 'POST',
            body: '{"active":true}',
          }),
        }),
      },
    },
    'badRequests',
  ),
  'reads-elsewhere': breaker(
    /a request asks for \/v1\/users\/export/,
    {
      operations: {
        import_users: (op) => ({
          build: (connection, input) => ({
            ...op.build(connection, input),
            url: `${SAMPLE_API}/users/export`,
          }),
        }),
      },
    },
    'badRequests',
  ),
  'changes-from-elsewhere': breaker(
    /a request asks for \/v1\/people\/changes/,
    pages(
      addressed(
        (input, right) =>
          typeof input.since === 'string' ? right.replace('/people?', '/people/changes?') : right,
        (input) => input,
      ),
    ),
    'badRequests',
  ),
  'deletes-files': breaker(
    /import_files of sample_\d+ builds a request that is a DELETE/,
    {
      operations: {
        import_files: (op) => ({
          build: (connection, input) => ({ ...op.build(connection, input), method: 'DELETE' }),
        }),
      },
    },
    'badBuilds',
  ),
  'no-timeout': breaker(
    /import_page of .* has no timeoutMs/,
    pages(policy({ timeoutMs: undefined })),
  ),
  'timeout-over-pace': breaker(/has a timeoutMs above 2000/, pages(policy({ timeoutMs: 2_001 }))),
  'no-answer-size': breaker(
    /has the maxResponseBytes undefined/,
    pages(policy({ maxResponseBytes: undefined })),
  ),
  'larger-answers': breaker(
    /has the maxResponseBytes 4194305/,
    pages(policy({ maxResponseBytes: SOURCE_LIMITS.answerBytes + 1 })),
  ),
  'follows-redirects': breaker(/follows redirects/, pages(policy({ maxRedirects: 1 }))),
  'names-a-host': breaker(/names a host/, pages(policy({ hosts: ['api.sample.example.test'] }))),
  'remembers-token': breaker(/the secret token is found again/, rememberingToken('token'), 'found'),
  'remembers-sign-in': breaker(
    /_signin: the secret oauthAccessToken is found again/,
    rememberingToken('oauthAccessToken'),
    'found',
  ),
  'refused-for-401': breaker(/people stops with refused, not signed_out/, {
    source: says('signed_out', 'refused'),
  }),
  'signed-in-ends-at-401': breaker(/_signin: the read of people ends as if it were complete/, {
    source: endsWhen((failed, ctx) => failed.status === 401 && signedIn(ctx)),
  }),
  'ends-at-403': breaker(/people ends as if it were complete/, {
    source: endsWhen((failed) => failed.status === 403),
  }),
  'ends-at-404': breaker(/people ends as if it were complete/, {
    source: endsWhen((failed) => failed.status === 404),
  }),
  'gives-up-at-429': breaker(/people stops with refused/, {
    source: says('rate_limited', 'refused'),
  }),
  // It can only do so because it sees the status (V1).
  'ends-at-500': breaker(/people is refused with nothing, not unavailable/, {
    source: endsWhen((failed) => failed.status === 500),
  }),
  'gives-up-at-hang': breaker(/people stops with refused/, {
    source: says('unavailable', 'refused'),
  }),
  'fixed-page-size': breaker(/people stops with too_large/, {
    source: readBy((right, ctx, q) => right(ctx, { ...q, size: 3 })),
  }),
  'gives-up-at-cut': breaker(/people stops with bad_answer/, {
    source: says('unavailable', 'bad_answer'),
  }),
  'half-answer-is-end': breaker(
    /people ends as if it were complete/,
    pages(parsedBy((text) => (isJson(text) ? null : NO_ROWS))),
  ),
  'page-of-html-is-end': breaker(
    /people ends as if it were complete/,
    pages(parsedBy((text) => (text.startsWith('<') ? NO_ROWS : null))),
  ),
  'skips-deep-values': breaker(/people ends as if it were complete/, {
    operations: {
      import_page: (op) => ({
        read(res) {
          const text = Buffer.from(res.body)
            .toString('utf8')
            .replace(/\[{65,}\]{65,}/g, 'null');
          return op.read({ ...res, body: new TextEncoder().encode(text) });
        },
      }),
    },
  }),
  'needs-a-body': breaker(/people stops with bad_answer/, {
    operations: {
      import_page: (op) => ({
        read: (res) => (res.body.length === 0 ? { error: 'bad_answer' } : op.read(res)),
      }),
    },
  }),
  'numbers-its-cursors': breaker(/people gives more than 5 pages/, {
    source: () => {
      let n = 0;
      // The runner sees a new cursor each time, whatever the vendor sent.
      return readBy(async (right, ctx, q) => {
        const answer = await right(ctx, { ...q, cursor: q.cursor?.split('.')[1] ?? null });
        if (!answer.ok || answer.value.cursor === null) return answer;
        n += 1;
        return { ok: true, value: { ...answer.value, cursor: `${n}.${answer.value.cursor}` } };
      })(sampleWith({}).source);
    },
  }),
  'hides-expired-cursor': breaker(/people stops with refused, not cursor_expired/, {
    source: says('cursor_expired', 'refused'),
  }),
  'refused-when-off': breaker(/people stops with refused, not connection_off/, {
    source: says('connection_off', 'refused'),
  }),
  'signed-in-ends-when-off': breaker(/_signin: the read of people ends as if it were complete/, {
    source: endsWhen((failed, ctx) => failed.code === 'connection_off' && signedIn(ctx)),
  }),
  'empty-page-is-end': breaker(/empty pages with new cursors end the read as if it were whole/, {
    source: reading((page) => (page.ids.length === 0 ? { ...page, cursor: null } : page)),
  }),
  'raw-cursor': breaker(
    /a cursor of people with a .*: a request/,
    pages(
      addressed(
        (input, right) =>
          typeof input.cursor === 'string' ? `${right}&cursor=${input.cursor}` : right,
        (input) => ({ ...input, cursor: null }),
      ),
    ),
  ),
  'starts-over-at-bad-cursor': breaker(
    /a cursor of people with a path is taken as if it were good/,
    {
      source: readBy(async (right, ctx, q) => {
        const answer = await right(ctx, q);
        return answer.ok || q.cursor === null ? answer : right(ctx, { ...q, cursor: null });
      }),
    },
  ),
  'raw-object': breaker(/an object key with a path: a request asks for \/admin\/delete/, {
    operations: {
      import_fields: addressed(
        (input, right) => right.replace('/people/', () => `/${input.object}/`),
        (input) => ({ ...input, object: 'people' }),
      ),
    },
  }),
  'raw-param': breaker(
    /a parameter of people with a .*: a request/,
    pages(
      addressed(
        (input, right) =>
          typeof input.areas === 'string' ? `${right}&areas=${input.areas}` : right,
        (input) => ({ ...input, areas: null }),
      ),
    ),
  ),
  'raw-param-in-a-list': breaker(/a parameter of the objects with a .*: a request/, {
    operations: {
      import_objects: addressed(
        (input, right) =>
          typeof input.areas === 'string' ? `${right}?areas=${input.areas}` : right,
        (input) => ({ ...input, areas: null }),
      ),
    },
    source: (source) => ({
      objects: (ctx, q) => {
        const areas = q.cursor === null ? (q.params.areas?.join(',') ?? null) : null;
        const call: SourceContext['call'] = (name, input) => ctx.call(name, { ...input, areas });
        return source.objects({ connector: ctx.connector, now: ctx.now, call }, q);
      },
    }),
  }),
  'raw-id': breaker(/an id with a path: a request asks for \/admin\/delete/, {
    operations: {
      import_stages: addressed(
        (input) => `${SAMPLE_API}/pipelines/${input.id}/stages`,
        (input) => ({ ...input, id: 'l1' }),
      ),
    },
  }),
  'follows-next': breaker(/on another host: a request goes to the host foreign\.example\.test/, {
    operations: {
      import_page: (op) => ({
        // The address the vendor gave is kept as the cursor, and called.
        read(res) {
          const out = op.read(res);
          if (out.next === null || out.error !== undefined) return out;
          const { next } = JSON.parse(Buffer.from(res.body).toString('utf8')) as { next: Json };
          return { ...out, next };
        },
        build(connection, input) {
          const { cursor } = input;
          const next = typeof cursor === 'string' && cursor.startsWith('https:') ? cursor : null;
          const built = op.build(connection, { ...input, cursor: null });
          return next === null ? op.build(connection, input) : { ...built, url: next };
        },
      }),
    },
  }),
  'foreign-next-is-end': breaker(/people ends as if it were complete/, {
    operations: {
      import_page: parsedBy((text) => (text.includes('foreign.example.test') ? NO_ROWS : null)),
    },
  }),
};

/** The wrong sources for cases-extra.ts. */
export const EXTRA_BREAKERS: Record<ExtraBreakerId, Breaker> = {
  'takes-the-first-rows': breaker(/people ends as if it were complete/, {
    source: reading((page) => some(page, (_id, i) => i < SOURCE_LIMITS.pageRows)),
  }),
  'drops-rows-without-id': breaker(/people gives a page although a row has no id/, {
    source: reading((page) => some(page, (id) => id !== '')),
  }),
};
