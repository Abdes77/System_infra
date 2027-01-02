// What a restore brings back and whose access it changes (track TUI19, QU19.7, QU19.8): the question
// before the start, every refusal of the preview and the start, and every member of the report, on
// the real client with `fetch` faked. The contract hands the report on as it is, so its shape and the
// rules behind the question are read here from the server's own files: what changes there turns red.
import { readFileSync } from 'node:fs';
import { adminContract, type RestoreRunDetail, restoreRunSchema } from '@erp/api-contract-admin';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  accessSaid,
  accessToReview,
  configIdsOf,
  deletedOf,
  giveBackOf,
} from '../src/views/care/restore/report-read';
import { RestoreReport } from '../src/views/care/restore/report-view';
import { whyFailed } from '../src/views/care/restore/run/why';
import {
  type Answers,
  accessProblems,
  button,
  buttonsIn,
  click,
  dialog,
  dialogs,
  endCase,
  field,
  i18n,
  loadStaff,
  mount,
  refusal,
  refusalAt,
  renderStaffOverFetch,
  settle,
  tx,
  type,
  until,
} from './care-support';

let page: { host: HTMLElement; unmount: () => Promise<void> } | null = null;
afterEach(async () => {
  await endCase();
  page = null;
  vi.restoreAllMocks();
});

const T1 = '11111111-1111-4111-8111-111111111111';
const DEAL = '22222222-2222-4222-8222-222222222222';
const ROLE = '33333333-3333-4333-8333-333333333333';
const PAGE = '44444444-4444-4444-8444-444444444444';
const UNIT = '55555555-5555-4555-8555-555555555555';
const OWNER = ['tenants.read', 'tenants.restore', 'plans.write', 'audit.read', 'config.edit'];
const ADDRESS = `/tenants/${T1}?tab=restore`;
// Loading the console takes seconds on a cold start; they are not the first case's.
await loadStaff(ADDRESS);
const HOUR = 3_600_000;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();

const TENANT = {
  id: T1,
  name: 'Globex Holdings',
  subdomain: 'globex',
  status: 'active',
  planKey: 'pro',
  planName: 'Pro',
  createdAt: '2025-01-02T03:04:05.000Z',
  closedAt: null,
  hostnames: [],
  billing: {
    pastDueSince: null,
    graceDays: 14,
    graceUntil: null,
    locked: false,
    billingUserId: null,
  },
  features: [],
  limits: {},
  members: [
    { userId: 'u1', name: 'Ann Member', email: 'ann@globex.test', joinedAt: '2025-02-01' },
    { userId: 'u2', name: 'Bo Member', email: 'bo@globex.test', joinedAt: '2025-02-01' },
  ],
  config: null,
};
const ALLOWED = {
  features: [
    {
      key: 'tenant_restore',
      description: null,
      inPlan: false,
      override: true,
      enabled: true,
      source: 'override_on',
    },
  ],
};
/** The names of the customer's configuration, as `tenants.objectNames` answers them. */
const NAMES: Record<string, object> = {
  [DEAL]: { name: { en: 'Deal' }, pluralName: { en: 'Deals' } },
  [ROLE]: { name: { en: 'Seller' } },
  [PAGE]: { name: { en: 'Margins' } },
};

type Part = Record<string, unknown>;
const taken = (total: number, ids: string[] = []) => ({ total, ids, complete: true });
const deleted = (records: number, comments: number, files: number, more: Part = {}) => ({
  deleted: {
    ...taken(records),
    byType: records === 0 ? {} : { [DEAL]: records },
    comments: taken(comments),
    files: taken(files),
    ...more,
  },
});

/** The report of a preview that found nothing: what `emptyCount` and `ACCESS_LISTS` begin with. */
const NOTHING = {
  tables: {},
  records: {},
  ...deleted(0, 0, 0),
  changedRecords: {},
  keepLive: {},
  outbox: { setAside: 0, byTopic: {}, ids: [] },
  access: {
    tenantRolesChanged: [] as string[],
    roleDefinitionsChanged: [] as Part[],
    orgUnitsChanged: [] as string[],
    configAccessChanged: [] as Part[],
    review: [] as string[],
    giveBack: [] as string[],
    membersRemoved: [] as string[],
    membersNotRestored: [] as string[],
    membersGone: [] as string[],
    membersRestored: [] as string[],
    rolesLowered: [] as string[],
    rolesRaised: [] as string[],
    rolesKeptLive: [] as string[],
    invitationsRemoved: [] as string[],
    sessionsEnded: [] as string[],
  },
  links: { revoked: 0 },
  objects: { checked: false, missing: 0, missingIds: [], newerKept: 0, newerIds: [] },
  schema: { migrationsSince: [], onlineStepsSince: [] },
};
const access = (more: Part) => ({ access: { ...NOTHING.access, ...more } });

/** A run as the contract's own schema takes it: a member that drifts fails here. */
const run = (more: Partial<RestoreRunDetail> = {}): RestoreRunDetail =>
  restoreRunSchema.strict().parse({
    id: 'run-1',
    tenantId: T1,
    at: '2026-12-20T10:00:00.000Z',
    dryRun: true,
    previewId: null,
    state: 'done',
    reason: 'Wrong import',
    options: {},
    report: NOTHING,
    errorCode: null,
    requestedBy: 'staff-1',
    via: 'api',
    createdAt: ago(2 * HOUR),
    startedAt: null,
    swappedAt: null,
    finishedAt: ago(HOUR),
    ...more,
  });
const preview = (report: Part = {}) => run({ report: { ...NOTHING, ...report } });

/** The input as the contract's own schema takes it, with nothing that it does not know. */
const inputOf = (name: 'preview' | 'start') =>
  (
    adminContract.tenantRestore[name]['~orpc'].inputSchema as unknown as {
      strict: () => { parse: (value: unknown) => unknown };
    }
  ).strict();

const one = (selector: string): string | null =>
  document.querySelector(selector)?.textContent ?? null;
const text = () => page?.host.textContent ?? '';

async function open(shown: RestoreRunDetail | null, more: Answers = {}, permissions = OWNER) {
  const seen = await renderStaffOverFetch(
    shown === null ? ADDRESS : `${ADDRESS}&run=run-1`,
    {
      'tenants.get': TENANT,
      'tenants.plans': { plans: [] },
      'overrides.get': ALLOWED,
      'tenantRestore.list': { rows: [], nextCursor: null },
      'tenantRestore.get': (input: { runId: string }) =>
        input.runId === 'run-1' ? shown : run({ id: 'run-2', state: 'requested', dryRun: false }),
      'tenantRestore.start': { runId: 'run-2' },
      'tenants.objectNames': ({ ids }: { ids: string[] }) => ({
        names: Object.fromEntries(ids.flatMap((id) => (NAMES[id] ? [[id, NAMES[id]]] : []))),
      }),
      ...more,
    },
    permissions,
  );
  page = seen;
  await until(() => {
    expect(document.querySelector('[data-care-page="care-page:restore"]')).not.toBeNull();
    expect(text()).not.toContain(tx('restore.loading'));
    expect(text()).not.toContain(tx('restore.run.loading'));
  });
  await settle();
  return seen;
}

const ask = () => click(button(document.body, tx('restoreRun.start.open')));
const subdomain = (value = 'globex') =>
  type(field(dialog(), tx('restoreRun.start.subdomain', { subdomain: 'globex' })), value);
const start = () => click(button(dialog(), tx('restoreRun.start.confirm')));
const pick = (label: string) => click(field(dialog(), label) as HTMLElement);
const radios = () => [...dialog().querySelectorAll<HTMLInputElement>('input[type="radio"]')];
const STAY = () => tx('restoreRun.start.stay');
const BACK = () => tx('restoreRun.start.back');
const FILES = (count: number) => tx('restoreRun.start.files', { count });
const REVIEW = () => tx('restoreRun.start.review');
const hasField = (label: string) =>
  [...dialog().querySelectorAll('label')].some((l) => l.textContent?.trim() === label);

/** The bodies of `start` that were sent; each is one that the contract takes. */
const bodies = (seen: Awaited<ReturnType<typeof open>>) =>
  seen.sent('tenantRestore/start').map(({ input }) => {
    expect(inputOf('start').parse(input)).toEqual(input);
    return input;
  });
const BODY = {
  previewRunId: 'run-1',
  confirmSubdomain: 'globex',
  restoreRemovedAccess: false,
  confirmAccessChanges: false,
};

// ---------- the server's own files ----------

const server = (file: string) => readFileSync(`packages/server-admin/src/${file}`, 'utf8');
const between = (source: string, from: string, to: string): string => {
  const start = source.indexOf(from);
  const end = source.indexOf(to, start);
  expect(start, from).toBeGreaterThan(-1);
  expect(end, to).toBeGreaterThan(start);
  return source.slice(start, end);
};
/** The code alone: without comments, spaces and line ends. */
const bare = (source: string) => source.replace(/^\s*\/\/.*$/gm, '').replace(/\s+/g, '');
const codes = (source: string): string[] => [
  ...[...source.matchAll(/refuse\('(\w+)'\)/g)].map((m) => m[1] as string),
  ...[...source.matchAll(/refuse: '(\w+)'/g)].map((m) => m[1] as string),
  ...[...source.matchAll(/RestoreError\('\w+', '(\w+)'\)/g)].map((m) => m[1] as string),
];

/** Each refusal of the preview and of the start: the answer's kind, its code and its field. */
type Refusal = [code: string, kind: string, path: string | null];
const PREVIEW_REFUSALS: Refusal[] = [
  ['invalid_id', 'VALIDATION', 'tenantId'],
  ['invalid_time', 'VALIDATION', 'at'],
  ['reason_length', 'VALIDATION', 'reason'],
  ['at_in_future', 'VALIDATION', 'at'],
  ['at_too_old', 'VALIDATION', 'at'],
  ['source_unavailable', 'VALIDATION', 'at'],
  ['tenant_not_found', 'NOT_FOUND', null],
  ['other_region', 'CONFLICT', null],
  ['run_open', 'CONFLICT', null],
  ['deletion_begun', 'CONFLICT', null],
];
const START_REFUSALS: Refusal[] = [
  ['invalid_id', 'VALIDATION', 'previewRunId'],
  ['preview_required', 'VALIDATION', 'previewRunId'],
  ['preview_expired', 'VALIDATION', 'previewRunId'],
  ['preview_used', 'VALIDATION', 'previewRunId'],
  ['subdomain_mismatch', 'VALIDATION', 'confirmSubdomain'],
  ['access_review_required', 'VALIDATION', 'confirmAccessChanges'],
  ['deleted_review_required', 'VALIDATION', 'confirmDeleted'],
  ['keep_deleted_unknown', 'VALIDATION', 'keepDeleted'],
  ['at_too_old', 'VALIDATION', 'at'],
  ['source_unavailable', 'VALIDATION', 'at'],
  ['tenant_not_found', 'NOT_FOUND', null],
  ['other_region', 'CONFLICT', null],
  ['lifecycle_operation_open', 'CONFLICT', null],
  ['run_open', 'CONFLICT', null],
  ['deletion_begun', 'CONFLICT', null],
];
/** As `mapped` of `procedures/tenant-restore.ts` answers; NOT_FOUND names no code. */
const answer = ([code, kind, path]: Refusal): Error =>
  path !== null
    ? refusal(kind, { issues: [{ path, code }] })
    : refusal(kind, kind === 'NOT_FOUND' ? undefined : { reason: code });

describe('what the server does, as its files stand', () => {
  it('it refuses a preview and a start with these codes and no others', () => {
    // `requestRun` with the time it reads and the choice about deleted things, and the feature. The
    // region and the lifecycle guard are constants there.
    const engine = server('restore/engine.ts');
    const found = new Set([
      ...codes(between(engine, 'function timeOf', '// ---- the phase table')),
      ...codes(between(server('restore/deleted.ts'), 'export function deletedChoice', '// ----')),
      ...codes(server('restore/feature.ts')),
      ...codes(server('procedures/tenant-restore.ts')).filter((code) => code !== 'run_not_found'),
    ]);
    const request = between(engine, 'export async function requestRun', '// ---- the phase table');
    for (const [name, file, code] of [
      ['OTHER_REGION', 'lifecycle/operations.ts', 'other_region'],
      ['open', 'lifecycle/operations.ts', 'lifecycle_operation_open'],
    ] as const) {
      expect(request).toContain(`throw new RestoreError('CONFLICT', ${name})`);
      expect(server(file)).toContain(`= '${code}'`);
      found.add(code);
    }
    // Every other refusal there is spelled out: none hides behind a variable.
    expect([...request.matchAll(/refuse\((?!')([^)]*)\)/g)].map((m) => m[1])).toEqual([
      'choice.refuse',
    ]);
    const known = [...PREVIEW_REFUSALS, ...START_REFUSALS].map(([code]) => code);
    expect([...found].sort()).toEqual([...new Set([...known, 'feature_off'])].sort());
  });

  it('it names these fields', () => {
    const paths = bare(
      between(server('procedures/tenant-restore.ts'), 'function pathOf', '/** Runs'),
    );
    for (const [code, kind, path] of [...PREVIEW_REFUSALS, ...START_REFUSALS]) {
      if (kind !== 'VALIDATION' || code === 'invalid_id') continue;
      expect(paths).toMatch(new RegExp(`case'${code}':(case'\\w+':)*return'${path}'`));
    }
  });

  it('its report has these parts, each shown or left out for a reason', () => {
    const parts = between(server('restore/count.ts'), 'function emptyCount', '\n}\n');
    const top = [...parts.matchAll(/^ {4}(\w+):/gm)].map((m) => m[1]);
    expect(top.sort()).toEqual(Object.keys(NOTHING).sort());
    const inner = between(parts, 'access: {', '},');
    const lists = between(server('restore/access.ts'), 'export const ACCESS_LISTS', '] as const');
    expect(
      [
        ...[...inner.matchAll(/(\w+): \[/g)].map((m) => m[1]),
        ...[...lists.matchAll(/'(\w+)'/g)].map((m) => m[1]),
      ].sort(),
    ).toEqual(Object.keys(NOTHING.access).sort());
    const swap = between(server('restore/swap.ts'), 'function reportSwap', '\n}\n');
    expect([...swap.matchAll(/^ {4}(\w+):/gm)].map((m) => m[1])).toEqual([
      'swap', // milliseconds and the tables' counts again: not shown
      'undoAt', // the undo point (run-view.tsx)
      'keptDeleted',
      'keptAlong',
      'keptComments',
      'links',
      'outbox',
    ]);
  });

  it('asks for a confirmation of access by the rule of this page', () => {
    // The page's `accessToReview` counts the same entries. Read it again when this turns red.
    const rule = between(server('restore/review.ts'), 'export function accessToReview', '\n}\n');
    expect(bare(rule)).toBe(
      bare(`export function accessToReview(access: JsonObject): string[] {
        if (Array.isArray(access.review)) return texts(access.review);
        const roles = Array.isArray(access.roleDefinitionsChanged) ? access.roleDefinitionsChanged : [];
        return [
          ...texts(access.tenantRolesChanged).map((id) => \`user:\${id.toLowerCase()}\`),
          ...roles.flatMap((entry) => {
            const id = (entry as { roleId?: unknown } | null)?.roleId;
            return typeof id === 'string' ? [\`role:\${id.toLowerCase()}\`] : [];
          }),
        ];`),
    );
    expect(accessToReview({})).toEqual([]);
    expect(accessToReview({ access: { review: [], tenantRolesChanged: ['u1'] } })).toEqual([]);
    expect(accessToReview({ access: { review: ['unit:x:1'] } })).toHaveLength(1);
    expect(
      accessToReview({
        access: { tenantRolesChanged: ['u1'], roleDefinitionsChanged: [{ roleId: ROLE }, null] },
      }),
    ).toHaveLength(2);
  });

  it('asks for a choice about deleted things by the rule of this page', () => {
    const rule = bare(
      between(server('restore/deleted.ts'), 'export function deletedChoice', '\n}\n'),
    );
    for (const line of [
      "if (report.deleted === undefined) return { refuse: 'preview_expired' };",
      'const files = count(asObject(deleted.files).total);',
      'const total = count(deleted.total) + count(comments.total);',
      "if (keep === 'all') { if (files > 0 && choice.confirmDeleted !== true) return { refuse: 'deleted_review_required' };",
      'if ((ids.length < total || files > 0) && choice.confirmDeleted !== true) {',
    ]) {
      expect(rule).toContain(bare(line));
    }
    // `givenBack`: `member:<user>:<role>`, `raise:<user>:<role now>:<role then>`.
    const back = between(server('auth/tenant-restore.ts'), 'function givenBack', '\n}\n');
    expect([...back.matchAll(/`(.*)`/g)].map((m) => m[1]?.replace(/[${}]/g, ''))).toEqual([
      'member:m.userId:m.role',
      'raise:c.userId:c.from:c.to',
    ]);
  });
});

// ---------- what was deleted ----------

describe('what was deleted since', () => {
  it.each([
    ['nothing', NOTHING, null, null, {}],
    ['records, they stay', deleted(3, 0, 0), STAY, null, { keepDeleted: 'all' }],
    ['records, they come back', deleted(3, 0, 0), BACK, null, { confirmDeleted: true }],
    ['a comment, it stays', deleted(0, 1, 0), STAY, null, { keepDeleted: 'all' }],
    ['a comment, it comes back', deleted(0, 1, 0), BACK, null, { confirmDeleted: true }],
    ['files alone', deleted(0, 0, 2), null, 2, { confirmDeleted: true }],
    [
      'records and a file, the records stay',
      deleted(3, 1, 1),
      STAY,
      1,
      { keepDeleted: 'all', confirmDeleted: true },
    ],
    ['records and a file, all come back', deleted(3, 1, 1), BACK, 1, { confirmDeleted: true }],
    [
      'more than the list holds, they stay',
      deleted(12_000, 0, 0, { complete: false, ids: ['a'] }),
      STAY,
      null,
      { keepDeleted: 'all' },
    ],
  ] as const)('%s: what is sent', async (_, report, choice, files, sent) => {
    const seen = await open(preview(report));
    await ask();
    expect(accessProblems(dialog())).toEqual([]);
    // Nothing is chosen for them, and only what the server asks is asked.
    expect(radios().map((radio) => radio.checked)).toEqual(choice === null ? [] : [false, false]);
    expect(dialog().querySelector('[aria-checked="true"]')).toBeNull();
    if (choice !== null) await pick(choice());
    if (files !== null) await pick(FILES(files));
    await subdomain();
    await start();
    await until(() => expect(dialogs()).toBe(0));
    expect(bodies(seen)).toEqual([{ ...BODY, ...sent }]);
  });

  it('sends nothing without the choice, marks it, and then without the tick for the files', async () => {
    const seen = await open(preview(deleted(3, 1, 2)));
    await ask();
    // Untouched the button does nothing at all.
    expect(button(dialog(), tx('restoreRun.start.confirm')).disabled).toBe(true);
    await subdomain();
    await start();
    expect(document.activeElement).toBe(radios()[0]);
    for (const radio of radios()) {
      expect(refusalAt(radio)).toBe(tx('restoreRun.start.choose'));
      expect(radio.checked).toBe(false);
    }
    const tick = () => field(dialog(), FILES(2));
    expect(refusalAt(tick())).toBe(tx('restoreRun.start.tickFiles'));
    expect(tick().getAttribute('aria-invalid')).toBe('true');
    expect(dialog().textContent).toContain(tx('restoreRun.start.missing'));
    expect(accessProblems(dialog())).toEqual([]);
    // Pressed again without a change: still nothing, and still said.
    await start();
    expect(bodies(seen)).toEqual([]);
    await pick(STAY());
    expect(refusalAt(radios()[0] as Element)).toBeUndefined();
    await start();
    expect(bodies(seen)).toEqual([]);
    expect(document.activeElement).toBe(tick());
    await pick(FILES(2));
    expect(dialog().textContent).not.toContain(tx('restoreRun.start.missing'));
    await start();
    await until(() => expect(dialogs()).toBe(0));
    expect(bodies(seen)).toEqual([{ ...BODY, keepDeleted: 'all', confirmDeleted: true }]);
  });

  it('forgets the choice when the question closes', async () => {
    await open(preview(deleted(1, 0, 1)));
    await ask();
    await pick(BACK());
    await pick(FILES(1));
    await click(button(dialog(), tx('restoreRun.start.keep')));
    await until(() => expect(dialogs()).toBe(0));
    await ask();
    expect(radios().map((radio) => radio.checked)).toEqual([false, false]);
    expect(dialog().querySelector('[aria-checked="true"]')).toBeNull();
  });

  it('says how much of what, that nobody knows who deleted it, and what each choice does', async () => {
    await open(preview(deleted(3, 1, 2)));
    await ask();
    const part = one('[data-slot="start-deleted"]');
    for (const words of [
      tx('restore.report.deleted.records', { count: 3 }),
      'Deals: 3',
      tx('restore.report.deleted.comments', { count: 1 }),
      tx('restore.report.deleted.files', { count: 2 }),
      'Who deleted the records and comments, and why, is not known here. Ask the customer which of them a person asked to have deleted: those must not come back.',
      tx('restoreRun.start.stayHelp'),
      tx('restoreRun.start.backHelp'),
      tx('restoreRun.start.some'),
      tx('restoreRun.start.filesHelp'),
    ]) {
      expect(part).toContain(words);
    }
  });

  it('never says that files can stay deleted', async () => {
    await open(preview(deleted(0, 0, 2)));
    const report = one('[data-slot="report-deleted"]');
    expect(report).toContain(tx('restore.report.filesAsk'));
    expect(report).not.toContain(tx('restore.report.deletedAsk'));
    await ask();
    const part = one('[data-slot="start-deleted"]');
    expect(part).toContain(tx('restoreRun.start.filesHelp'));
    expect(part).not.toContain(tx('restore.report.deletedAsk'));
  });

  it('asks for what the preview does not know, as if there was some', async () => {
    const known = NOTHING.deleted;
    const seen = await open(
      preview({ deleted: { total: 0, byType: {}, ids: [], complete: known.complete } }),
    );
    await ask();
    const part = one('[data-slot="start-deleted"]');
    expect(part).toContain(tx('restore.report.deletedUnknown.comments'));
    expect(part).toContain(tx('restore.report.deletedUnknown.files'));
    expect(part).not.toContain(tx('restore.report.deletedNone'));
    await subdomain();
    await start();
    expect(bodies(seen)).toEqual([]);
    await pick(STAY());
    await pick(tx('restoreRun.start.filesUnknown'));
    await start();
    await until(() => expect(dialogs()).toBe(0));
    expect(bodies(seen)).toEqual([{ ...BODY, keepDeleted: 'all', confirmDeleted: true }]);
  });

  it('is not started from a preview that the server refuses whatever is chosen', async () => {
    const { deleted: _, ...before } = NOTHING;
    await open(run({ report: before }));
    expect(one('[data-slot="restore-start"]')).toBe(tx('restoreRun.start.notCounted'));
    expect(buttonsIn(document.body, tx('restoreRun.start.open'))).toHaveLength(0);
  });
});

// ---------- whose access ----------

const people = () => one('[data-slot="start-people"]') ?? '';

describe('whose access changes', () => {
  it('says "nobody" only when the server says nobody and nothing', async () => {
    const seen = await open(preview());
    await ask();
    expect(people()).toBe(tx('restoreRun.start.nobody'));
    expect(hasField(REVIEW())).toBe(false);
    await subdomain();
    await start();
    await until(() => expect(dialogs()).toBe(0));
    expect(bodies(seen)).toEqual([BODY]);
  });

  it.each([
    ['membersRemoved', { membersRemoved: ['u1'] }],
    ['membersNotRestored', { membersNotRestored: ['gone'] }],
    ['rolesLowered', { rolesLowered: ['u1'] }],
    ['rolesKeptLive', { rolesKeptLive: ['u1'] }],
    ['invitationsRemoved', { invitationsRemoved: ['i1'] }],
    ['tenantRolesChanged', { tenantRolesChanged: ['u1'], review: ['user:u1:x'] }],
    [
      'roleDefinitionsChanged',
      { roleDefinitionsChanged: [{ roleId: ROLE }], review: [`role:${ROLE}:x`] },
    ],
    ['orgUnitsChanged', { orgUnitsChanged: [UNIT], review: [`unit:${UNIT}:x`] }],
    [
      'configAccessChanged',
      { configAccessChanged: [{ kind: 'page', id: PAGE }], review: [`page:${PAGE}:x`] },
    ],
  ])('%s is not nobody, and is confirmed only where the server asks', async (key, more) => {
    await open(preview(access(more)));
    await ask();
    expect(people()).not.toContain(tx('restoreRun.start.nobody'));
    expect(one(`[data-slot="start-people"] [data-access="${key}"]`)).toContain(
      tx(`restore.report.${key}`, { count: 1 }),
    );
    expect(hasField(REVIEW())).toBe('review' in more);
    expect(accessProblems(dialog())).toEqual([]);
  });

  it('counts the public links that end', async () => {
    await open(preview({ links: { revoked: 2 } }));
    await ask();
    expect(people()).toContain(tx('restore.report.linksRevoked', { count: 2 }));
    expect(people()).not.toContain(tx('restoreRun.start.nobody'));
  });

  it('says what a preview leaves out', async () => {
    const { roleDefinitionsChanged: _, ...rest } = NOTHING.access;
    await open(preview({ access: rest }));
    await ask();
    expect(people()).toBe(tx('restoreRun.start.accessUnknown'));
    expect(accessSaid({ ...NOTHING, links: undefined })).toBe('part');
    expect(accessSaid({})).toBe('part');
    expect(accessSaid(NOTHING)).toBe('nobody');
    expect(accessSaid({ ...NOTHING, ...access({ review: ['later:x'] }) })).toBe('all');
  });

  const CHANGES = access({
    tenantRolesChanged: ['u2'],
    roleDefinitionsChanged: [{ roleId: ROLE, apiKeys: 2, portalUsers: 0, webhookEndpoints: 1 }],
    orgUnitsChanged: [UNIT],
    configAccessChanged: [
      { kind: 'page', id: PAGE },
      { kind: 'brand_new', id: UNIT },
    ],
    review: ['user:u2:x', `role:${ROLE}:x`, `unit:${UNIT}:x`, `page:${PAGE}:x`],
  });

  it('names them, and sends the confirmation only when it was ticked', async () => {
    const seen = await open(preview(CHANGES), {
      'tenantRestore.start': (input: { confirmAccessChanges: boolean }) =>
        input.confirmAccessChanges
          ? { runId: 'run-2' }
          : answer(['access_review_required', 'VALIDATION', 'confirmAccessChanges']),
    });
    await ask();
    for (const words of [
      'Bo Member',
      'Role Seller, 2 API keys, 1 webhook',
      `Org unit ${UNIT.slice(-8)}`,
      'Page Margins',
      `brand_new ${UNIT.slice(-8)}`,
    ]) {
      expect(people()).toContain(words);
    }
    await subdomain();
    await start();
    await until(() =>
      expect(refusalAt(field(dialog(), REVIEW()))).toBe(
        tx('restoreRun.issue.access_review_required'),
      ),
    );
    expect(document.activeElement).toBe(field(dialog(), REVIEW()));
    await pick(REVIEW());
    await start();
    await until(() => expect(dialogs()).toBe(0));
    expect(bodies(seen)).toEqual([BODY, { ...BODY, confirmAccessChanges: true }]);
  });

  it('shows ids to who may not read the configuration', async () => {
    const seen = await open(preview(CHANGES), {}, ['tenants.read', 'tenants.restore']);
    await ask();
    expect(people()).toContain(`Role ${ROLE.slice(-8)}`);
    expect(seen.sent('tenants/objectNames')).toEqual([]);
  });

  it('names exactly who gets access back, once that is ticked', async () => {
    const seen = await open(
      preview(
        access({
          membersNotRestored: ['u1', 'gone'],
          rolesKeptLive: ['u2'],
          giveBack: ['member:u1:admin', 'raise:u2:member:owner'],
        }),
      ),
    );
    await ask();
    const part = (key: string) => one(`[data-slot="start-people"] [data-access="${key}"] ul`);
    expect(part('membersNotRestored')).toContain('Ann Member');
    expect(part('membersRestored')).toBeNull();
    expect(part('rolesKeptLive')).toBe('Bo Member');
    await pick(tx('restoreRun.start.removed'));
    expect(part('membersRestored')).toBe('Ann Member');
    expect(part('membersNotRestored')).toBe(tx('restore.report.formerMember'));
    expect(part('rolesRaised')).toBe('Bo Member');
    expect(part('rolesKeptLive')).toBeNull();
    expect(part('membersMayReturn')).toBeNull();
    await subdomain();
    await start();
    await until(() => expect(dialogs()).toBe(0));
    expect(bodies(seen)).toEqual([{ ...BODY, restoreRemovedAccess: true }]);
  });
});

// ---------- the refusals ----------

/** Sentences that say nothing about this refusal; none of them may stand on the page. */
const EMPTY_WORDS = () => [
  tx('pageParts.issue.unknown'),
  tx('pageParts.issue.check'),
  tx('restoreRun.issue.unknown'),
  'which this page has no words for',
  'marked fields',
];
const keyOf = (code: string) => (code === 'tenant_not_found' ? 'not_found' : code);

describe('a refused start', () => {
  it.each(START_REFUSALS)('says %s (%s at %s) in words of its own', async (...given) => {
    const [code, , path] = given;
    // Everything is asked, so that every field is on the page.
    const seen = await open(
      preview({
        ...deleted(1, 0, 1),
        ...access({ tenantRolesChanged: ['u1'], review: ['user:u1'] }),
      }),
      { 'tenantRestore.start': answer(given) },
    );
    await ask();
    await pick(STAY());
    await pick(FILES(1));
    await pick(REVIEW());
    await subdomain();
    await start();
    const words = tx(`restoreRun.issue.${keyOf(code)}`);
    await until(() => expect(dialog().textContent).toContain(words));
    for (const empty of EMPTY_WORDS()) expect(dialog().textContent).not.toContain(empty);
    const at = {
      confirmSubdomain: () =>
        field(dialog(), tx('restoreRun.start.subdomain', { subdomain: 'globex' })),
      confirmAccessChanges: () => field(dialog(), REVIEW()),
      confirmDeleted: () => radios()[0] as Element,
      keepDeleted: () => radios()[0] as Element,
    }[path ?? ''];
    if (at) {
      expect(refusalAt(at())).toBe(words);
      expect(document.activeElement).toBe(at());
    } else {
      expect(dialog().querySelector('[aria-invalid="true"], [data-invalid="true"]')).toBeNull();
    }
    expect(bodies(seen)).toHaveLength(1);
    expect(accessProblems(dialog())).toEqual([]);
    // Something is changed: the refusal is gone, what was given stays.
    await pick(BACK());
    expect(dialog().textContent).not.toContain(words);
    expect(radios().map((radio) => radio.checked)).toEqual([false, true]);
  });

  it.each([
    ['confirmDeleted', 'deleted_review_required'],
    ['confirmAccessChanges', 'access_review_required'],
    ['brandNew', 'brand_new'],
  ])('never points at the field %s that is not there', async (path, code) => {
    await open(preview(), { 'tenantRestore.start': answer([code, 'VALIDATION', path]) });
    await ask();
    await subdomain();
    await start();
    await until(() =>
      expect(dialog().textContent).toContain(tx('restoreRun.issue.notShown', { code })),
    );
    expect(dialog().querySelector('[aria-invalid="true"]')).toBeNull();
  });

  it('marks the tick for the files where nothing else is asked', async () => {
    await open(preview(deleted(0, 0, 1)), {
      'tenantRestore.start': answer(['deleted_review_required', 'VALIDATION', 'confirmDeleted']),
    });
    await ask();
    await pick(FILES(1));
    await subdomain();
    await start();
    await until(() =>
      expect(refusalAt(field(dialog(), FILES(1)))).toBe(
        tx('restoreRun.issue.deleted_review_required'),
      ),
    );
  });

  it.each([
    ['a new reason', refusal('CONFLICT', { reason: 'brand_new' }), 'unknownCode', 'brand_new'],
    [
      'a new issue of the preview',
      refusal('VALIDATION', { issues: [{ path: 'previewRunId', code: 'brand_new' }] }),
      'unknownCode',
      'brand_new',
    ],
    ['a moving customer', refusal('TENANT_MOVING'), 'tenant_moving', ''],
    ['too many requests', refusal('RATE_LIMITED'), 'rate_limited', ''],
    ['no permission', refusal('FORBIDDEN'), 'forbidden', ''],
    [
      'a fault of the server',
      refusal('INTERNAL_SERVER_ERROR'),
      'unconfirmedCode',
      'INTERNAL_SERVER_ERROR',
    ],
  ])('says %s', async (_, error, key, code) => {
    await open(preview(), { 'tenantRestore.start': error });
    await ask();
    await subdomain();
    await start();
    const words = tx(`restoreRun.issue.${key}`, { code });
    await until(() => expect(dialog().textContent).toContain(words));
    expect(words).toContain(code);
  });

  it('is sent once for two clicks, with the choice', async () => {
    const seen = await open(preview(deleted(2, 0, 0)));
    await ask();
    await pick(STAY());
    await subdomain();
    const confirm = button(dialog(), tx('restoreRun.start.confirm'));
    await act(async () => {
      confirm.click();
      confirm.click();
    });
    await until(() => expect(dialogs()).toBe(0));
    expect(bodies(seen)).toEqual([{ ...BODY, keepDeleted: 'all' }]);
  });

  it('is not sent as somebody else, whose choice it was not', async () => {
    const seen = await open(preview(deleted(2, 0, 0)));
    await ask();
    await pick(BACK());
    await subdomain();
    seen.staff.somebodyElse();
    await start();
    await settle(20);
    expect(bodies(seen)).toEqual([]);
  });
});

describe('a refused preview', () => {
  const request = async () => {
    await type(document.getElementById('restore-at-date') as HTMLInputElement, '2026-12-20');
    await type(document.getElementById('restore-at-time') as HTMLInputElement, '10:00');
    await type(field(document.body, tx('restore.form.reason')), 'Wrong import');
    await click(button(document.body, tx('restore.form.show')));
    await click(button(dialog(), tx('restore.form.show')));
  };

  it.each(PREVIEW_REFUSALS)('says %s (%s at %s) in words of its own', async (...given) => {
    const [code, , path] = given;
    const seen = await open(null, { 'tenantRestore.preview': answer(given) });
    await request();
    const words = tx(`restore.issue.${keyOf(code)}`);
    const at =
      path === 'at' || path === 'reason' ? `#restore-${path}-error` : '[data-slot="form-problem"]';
    await until(() => expect(one(at)).toContain(words));
    for (const empty of EMPTY_WORDS()) expect(text()).not.toContain(empty);
    const [sent] = seen.sent('tenantRestore/preview');
    expect(inputOf('preview').parse(sent?.input)).toEqual(sent?.input);
  });

  it.each([
    ['a code without words', refusal('CONFLICT', { reason: 'brand_new' }), 'unknownCode'],
    ['a fault', refusal('INTERNAL_SERVER_ERROR'), 'unconfirmedCode'],
  ])('names %s', async (_, error, key) => {
    const seen = await open(null, { 'tenantRestore.preview': error });
    const lists = seen.sent('tenantRestore/list').length;
    await request();
    const code = key === 'unknownCode' ? 'brand_new' : 'INTERNAL_SERVER_ERROR';
    await until(() =>
      expect(one('[data-slot="form-problem"]')).toBe(tx(`restoreRun.issue.${key}`, { code })),
    );
    // "Look at the past restores": they are read again when the server may have begun one.
    await settle();
    expect(seen.sent('tenantRestore/list').length > lists).toBe(key === 'unconfirmedCode');
  });
});

// ---------- the report ----------

describe('the report', () => {
  const draw = async (report: Part, dryRun = true) => {
    page = await mount(
      <RestoreReport
        run={{ report, dryRun }}
        members={TENANT.members}
        typeNames={{ [DEAL]: 'Deals', [ROLE]: 'Seller', [PAGE]: 'Margins' }}
      />,
    );
  };
  const report = (key: string, count: number) => tx(`restore.report.${key}`, { count });
  const titles = () => [...document.querySelectorAll('h3')].map((h) => h.textContent);

  const FULL = {
    ...NOTHING,
    ...deleted(3, 2, 1, {
      ids: ['rec-1', 'rec-2', 'rec-3'],
      comments: taken(2, ['com-1', 'com-2']),
      files: taken(1, ['file-1']),
    }),
    changedRecords: { [DEAL]: 4 },
    outbox: { setAside: 2, byTopic: { 'record.updated': 2 }, ids: ['e1', 'e2'] },
    objects: {
      checked: true,
      missing: 1,
      missingIds: ['lost-1'],
      newerKept: 1,
      newerIds: ['new-1'],
    },
    ...access({
      roleDefinitionsChanged: [{ roleId: ROLE, apiKeys: 1, portalUsers: 2, webhookEndpoints: 0 }],
      orgUnitsChanged: [UNIT],
      configAccessChanged: [{ kind: 'page', id: PAGE }],
      giveBack: ['member:u1:admin', 'raise:u2:member:owner', 'nonsense'],
      membersGone: ['gone'],
    }),
    links: { revoked: 5 },
  };

  it('shows every member of a preview, what is deleted and whose access first', async () => {
    await draw(FULL);
    expect(titles()).toEqual(
      [
        'deletedTitle',
        'accessTitle',
        'filesTitle',
        'changedTitle',
        'recordsTitle',
        'eventsTitle',
        'tablesTitle',
        'keptTitle',
        'schemaTitle',
      ].map((key) => tx(`restore.report.${key}`)),
    );
    const part = one('[data-slot="report-deleted"]');
    for (const words of [
      report('deleted.records', 3),
      'Deals: 3',
      report('deleted.comments', 2),
      report('deleted.files', 1),
      tx('restore.report.deletedAsk'),
      tx('restore.report.filesAsk'),
      tx('restore.report.deletedChoice'),
      'rec-3',
      'com-2',
      'file-1',
    ]) {
      expect(part).toContain(words);
    }
    // Nothing is kept or brought back yet.
    expect(document.querySelector('[data-slot="report-kept"]')).toBeNull();
    expect(one('[data-access="roleDefinitionsChanged"]')).toContain(
      'Role Seller, 1 API key, 2 portal users',
    );
    expect(one('[data-access="orgUnitsChanged"] ul')).toBe(`Org unit ${UNIT.slice(-8)}`);
    expect(one('[data-access="configAccessChanged"] ul')).toBe('Page Margins');
    expect(one('[data-access="linksRevoked"] p')).toBe(report('linksRevoked', 5));
    expect(one('[data-access="membersGone"] p')).toBe(report('membersGone', 1));
    expect(one('[data-access="giveBack"] ul')).toBe(
      'Ann Member: member again, as adminBo Member: from member to owner',
    );
    expect(one('[data-slot="report-changed"]')).toContain(report('changedRecords', 4));
    expect(one('[data-slot="report-changed"]')).toContain('Deals: 4');
    expect(one('[data-slot="report-events"]')).toContain('record.updated: 2');
    expect(text()).toContain('lost-1');
    expect(text()).toContain('new-1');
    expect(accessProblems(page?.host as Element)).toEqual([]);
  });

  it('says "none" of a report that found nothing', async () => {
    await draw(NOTHING);
    expect(one('[data-slot="report-deleted"]')).toBe(
      `${tx('restore.report.deletedTitle')}${tx('restore.report.deletedNone')}`,
    );
    for (const row of document.querySelectorAll('[data-access] p')) {
      expect(row.textContent).toBe(tx('restore.report.none'));
    }
    expect(document.querySelectorAll('[data-access]')).toHaveLength(15);
    expect(one('[data-slot="report-changed"] p')).toBe(tx('restore.report.none'));
  });

  it('says nothing of what an old run did not count', async () => {
    const { deleted: _d, changedRecords: _c, links: _l, ...old } = NOTHING;
    await draw({ ...old, access: { membersRemoved: [] } }, false);
    expect(document.querySelector('[data-slot="report-deleted"]')).toBeNull();
    expect(document.querySelector('[data-slot="report-changed"]')).toBeNull();
    expect(
      [...document.querySelectorAll('[data-access]')].map((row) => row.getAttribute('data-access')),
    ).toEqual(['membersRemoved']);
    expect(text()).not.toMatch(/deleted|link/i);
  });

  it('says after the exchange what stayed deleted, what was done, and what is left to do', async () => {
    await draw(
      {
        ...FULL,
        keptDeleted: 3,
        keptAlong: 1,
        keptComments: 2,
        outbox: { ...FULL.outbox, reopened: 6 },
        snapshotLeft: true,
        access: { ...FULL.access, ownersKept: ['u1'], appliedAt: '2026-12-23T10:05:00.000Z' },
      },
      false,
    );
    expect(one('[data-slot="report-kept"]')).toBe(
      `${report('keptDeleted', 3)}${report('keptAlong', 1)}${report('keptComments', 2)}`,
    );
    const part = one('[data-slot="report-deleted"]');
    expect(part).toContain(tx('restore.report.filesAgain'));
    expect(part).not.toContain(tx('restore.report.deletedChoice'));
    expect(part).not.toContain(tx('restore.report.deletedAsk'));
    expect(one('[data-access="ownersKept"] ul')).toBe('Ann Member');
    // The lists say what was done; what could have been given back is past.
    expect(document.querySelector('[data-access="giveBack"]')).toBeNull();
    expect(one('[data-slot="report-events"]')).toContain(report('reopened', 6));
    expect(one('[data-slot="report-copy"]')).toContain(tx('restore.report.snapshotLeft'));
    await page?.unmount();
    await draw({ ...FULL, keptDeleted: 0, keptAlong: 0, keptComments: 0 }, false);
    expect(one('[data-slot="report-kept"]')).toBe(
      `${tx('restore.report.keptDeletedNone')}${tx('restore.report.keptCommentsNone')}`,
    );
  });

  it('asks nothing more about deleted things once the restore was started', async () => {
    // Before the exchange nothing is kept yet, but the choice is made.
    await draw(FULL, false);
    const part = one('[data-slot="report-deleted"]');
    expect(part).toContain(report('deleted.records', 3));
    for (const key of ['deletedAsk', 'filesAsk', 'deletedChoice']) {
      expect(part).not.toContain(tx(`restore.report.${key}`));
    }
  });

  it('lists the first ids of very many and says how many are left out', async () => {
    const ids = Array.from({ length: 10_000 }, (_, at) => `rec-${at}`);
    await draw({ ...NOTHING, ...deleted(12_000, 0, 0, { ids, complete: false }) });
    expect(document.querySelectorAll('[data-slot="ids"] li')).toHaveLength(200);
    expect(one('[data-slot="ids"] p')).toBe(report('idsMore', 11_800));
    expect(text()).toContain(report('deleted.records', 12_000));
  });

  it('reads nothing into parts of another form', () => {
    expect(deletedOf({ deleted: 'x' })).toBeNull();
    expect(deletedOf({ deleted: { total: '3' } })?.records.total).toBeNull();
    expect(giveBackOf({})).toBeNull();
    expect(giveBackOf({ giveBack: ['member:u1', 'raise:u1:member', 7] })).toEqual([]);
  });
});

describe('the ids whose names are asked for', () => {
  it('are those of the configuration that the report shows, each once', () => {
    const report = {
      ...NOTHING,
      records: { [DEAL]: {} },
      changedRecords: { [DEAL]: 2 },
      ...access({
        roleDefinitionsChanged: [{ roleId: ROLE }],
        configAccessChanged: [{ kind: 'page', id: PAGE }],
        rolesLowered: ['u2'],
        giveBack: ['member:u1:admin'],
      }),
      notConfirmed: [`role:${ROLE}:print`, 'user:u1:print', `unit:${UNIT}:print`, 'record:rec-1'],
    };
    expect(configIdsOf(report)).toEqual([DEAL, ROLE, PAGE].sort());
    expect(configIdsOf(NOTHING)).toEqual([]);
    expect(configIdsOf(null)).toEqual([]);
  });

  it('are sent, and no others', async () => {
    const report = { ...deleted(3, 0, 0), ...access({ rolesLowered: ['u2'] }) };
    const seen = await open(preview(report));
    await until(() => expect(text()).toContain('Deals'));
    expect(seen.sent('tenants/objectNames').map((r) => r.input)).toEqual([
      { tenantId: T1, ids: [DEAL] },
    ]);
  });
});

describe('a restore that failed', () => {
  it('names what the preview had not shown', async () => {
    await open(
      run({
        dryRun: false,
        previewId: 'run-0',
        state: 'failed',
        errorCode: 'access_review_required',
        report: {
          ...NOTHING,
          notConfirmed: [
            'user:u1:print',
            `role:${ROLE}:print`,
            `unit:${UNIT}:print`,
            'member:gone:admin',
            'raise:u2:member:owner',
            'record:rec-1',
            'file:file-1',
            'file:file-1',
          ],
        },
      }),
    );
    await until(() => expect(one('[data-slot="run-changed"]')).toContain('Role Seller'));
    const items = [...document.querySelectorAll('[data-slot="run-changed"] li')];
    expect(items.map((li) => li.textContent)).toEqual([
      tx('restoreRun.changed.user', { name: 'Ann Member' }),
      'Role Seller',
      `Org unit ${UNIT.slice(-8)}`,
      tx('restoreRun.changed.member', { name: tx('restore.report.formerMember') }),
      tx('restoreRun.changed.raise', { name: 'Bo Member' }),
      tx('restoreRun.changed.record', { id: 'rec-1' }),
      tx('restoreRun.changed.file', { id: 'file-1' }),
    ]);
  });

  it('has words for every code that a run can end with', () => {
    // The known codes of errors.ts, and those that the command has words for (explain.ts), without
    // the ones that refuse a request or leave the run where it is.
    const known = between(server('restore/errors.ts'), 'const KNOWN_CODES', ']);');
    const words = between(server('restore/explain.ts'), 'const WORDS', '\n};');
    // These refuse a request and end a run as well.
    const both = ['access_review_required', 'deleted_review_required', 'source_unavailable'];
    both.push('lifecycle_operation_open', 'deletion_begun', 'feature_off', 'no_owner_after');
    const notOfARun = new Set([
      ...[...PREVIEW_REFUSALS, ...START_REFUSALS].map(([code]) => code),
      ...['needs_command', 'swap_busy', 'swap_running', 'run_busy', 'not_cancellable'],
      // The run waits, as it is, for a host that reaches the workspace's database (T12H).
      'database_unreached',
    ]);
    const ofARun = [
      ...[...known.matchAll(/'(\w+)'/g)].map((m) => m[1] as string),
      ...[...words.matchAll(/^ {2}(\w+):/gm)].map((m) => m[1] as string),
      'changed_since:records',
      'online_step_since:0250',
      'replay_missing:x',
    ].filter((code, at, all) => all.indexOf(code) === at);
    const say = i18n.getFixedT('en', 'admin');
    const without = [...both, ...ofARun.filter((code) => !notOfARun.has(code))].filter(
      (code) => whyFailed(code, say) === tx('restore.run.code', { code }),
    );
    expect(ofARun.length).toBeGreaterThan(25);
    expect(without).toEqual([]);
  });
});
