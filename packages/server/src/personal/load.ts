// The member `personal` of `config.resolved` (configuration.md §5.14; docs/design/part-47.md,
// section 6): what the signed-in user made of the app for themselves. It stands beside the
// configuration, which it never changes, and nothing here is kept between two requests. The user is
// the one `personalReader` answers. Whatever goes wrong, the app opens without the layer.
import { type PersonalAnswer, personalSchema } from '@erp/api-contract';
import { appIds, type PersonalOwn, type ResolvedConfig } from '@erp/config';
import {
  ownRows,
  type PersonalPart,
  type PersonalUser,
  type TenantDb,
  type TenantReadTx,
} from '@erp/db';
import { reportableError, throttledReport } from '@erp/jobs';
import { type RequestContext, type TenantContext, tenantContext } from '../middleware/context.ts';
import { type ErrorReporter, reportError } from '../middleware/report.ts';
import { moduleSettingsFor } from '../settings-module/resolver.ts';
import { type AllowedParts, allowedParts } from './caller.ts';
import { personalReader } from './makers.ts';
import { PERSONAL_PARTS, type PersonalPartEntry } from './parts.ts';
import { PERSONAL_KEEP_VISIBLE, PERSONAL_MODULE } from './settings.ts';
import { personalSwitch } from './switch.ts';

export interface LoadPersonalOptions {
  /** Tests only; default `PERSONAL_PARTS`. */
  parts?: readonly PersonalPartEntry[];
  /** Who is told of a failure (throttled, without the error's text); default `reportError`. */
  report?: ErrorReporter;
}

/** Which parts have something of the user and are on; `share` has no mark. */
type PartsToLoad = Readonly<Record<PersonalPart, boolean>>;

/** What the parts answered, as they answered it; absent for a part that was not asked. */
interface Loaded {
  fields?: unknown;
  pages?: unknown;
  layouts?: unknown;
}

/**
 * `db`, all of whose reads share one read transaction from the first of them until `end`. The
 * settings and the user's row are both read at each start of the app, and a transaction of its own
 * for each cost more than the reading (KUP4, TUP5S08a). Nothing is opened when nothing is read, and
 * what `end` meets is of no interest: each read has answered or thrown by then. The stop is waited
 * for first (from memory but once in 5 s): its read may take 4 s, and starts that held a connection
 * of the tenant's pool meanwhile would leave none for the rest of the workspace.
 */
function oneTransaction(db: TenantDb): { db: TenantDb; end(): Promise<void> } {
  let opened: Promise<TenantReadTx> | undefined;
  let whole: Promise<void> | undefined;
  let release = () => {};
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  const open = () => {
    opened ??= personalSwitch().then(
      () =>
        new Promise((resolve, reject) => {
          whole = db.read((tx) => {
            resolve(tx);
            return released;
          });
          whole.catch(reject);
        }),
    );
    return opened;
  };
  return {
    db: { ...db, read: async (fn) => fn(await open()) },
    async end() {
      release();
      await whole?.catch(() => {});
    },
  };
}

/** The user's row by its key; null without one. `gone_since` says nothing here: the user is back. */
async function partsToLoad(
  tx: TenantReadTx,
  who: PersonalUser,
  can: AllowedParts,
): Promise<PartsToLoad | null> {
  const own = ownRows('personal_users', who);
  const [has] = await tx.query<Record<PersonalPart, boolean>>(
    `select has_fields as fields, has_pages as pages, has_layout as layout
       from tenant.personal_users where ${own.text}`,
    [...own.params],
  );
  if (has === undefined) return null;
  return {
    fields: has.fields && can.fields,
    pages: has.pages && can.pages,
    layout: has.layout && can.layout,
  };
}

/** What `fields` and `pages` answer, one after the other, and what of it is the user's own. */
async function loadOwnParts(
  tx: TenantReadTx,
  who: PersonalUser,
  ctx: TenantContext,
  on: PartsToLoad,
  parts: readonly PersonalPartEntry[],
): Promise<{ loaded: Loaded; own: PersonalOwn }> {
  const loaded: Loaded = {};
  const own: PersonalOwn = { fields: [], pages: [] };
  for (const key of ['fields', 'pages'] as const) {
    const part = parts.find((p) => p.key === key);
    if (!on[key] || part?.load === undefined) continue;
    loaded[key] = await part.load(tx, who, ctx, own);
    const { fields = [], pages = [] } = part.own?.(loaded[key]) ?? {};
    own.fields.push(...fields);
    own.pages.push(...pages);
  }
  return { loaded, own };
}

/**
 * The own fields and pages of `who`, exactly as the loader hands them to the part `layout`: for
 * `personal.layout.change`, which judges the ids it is sent by them. `ctx` is the context
 * `personalCaller` was asked with, so the settings are known and the open transaction waits for no
 * other connection.
 */
export async function loadOwn(
  tx: TenantReadTx,
  who: PersonalUser,
  ctx: TenantContext,
  parts: readonly PersonalPartEntry[] = PERSONAL_PARTS,
): Promise<PersonalOwn> {
  const on = await partsToLoad(tx, who, await allowedParts(ctx));
  if (on === null) return { fields: [], pages: [] };
  return (await loadOwnParts(tx, who, ctx, on, parts)).own;
}

/**
 * The ids of the setting `keep_visible` that stand in `config`, the app this user gets. The others
 * are left out: the workspace's list names things of roles this user does not hold. The registry
 * keeps an id as it was sent; ids of a configuration are in lower case.
 */
async function keptIds(ctx: TenantContext, config: ResolvedConfig): Promise<string[]> {
  const reader = moduleSettingsFor(ctx);
  const listed = await reader.value<readonly string[]>(PERSONAL_MODULE, PERSONAL_KEEP_VISIBLE);
  if (listed.length === 0) return [];
  const here = appIds(config);
  return listed.map((id) => id.toLowerCase()).filter((id) => here.has(id));
}

/**
 * The member `personal` for the user of `ctx`, whose app is `config`; undefined when there is
 * nothing to say (`personalReader`: every feature off, then nothing is read; a preview; no member;
 * switched off) and when it cannot be read. It never throws: a failure is logged and reported with
 * the name of the error alone, because its message could hold a value.
 */
export async function loadPersonal(
  ctx: RequestContext,
  config: ResolvedConfig,
  options: LoadPersonalOptions = {},
): Promise<PersonalAnswer | undefined> {
  const { parts = PERSONAL_PARTS, report = reportError } = options;
  const one = ctx.db ? oneTransaction(ctx.db) : null;
  try {
    // The same request, but for the transaction it reads in. The parts get it too: its settings are
    // known, and what they read waits for no second connection while this one is held.
    const asked = one ? { ...ctx, db: one.db } : ctx;
    const reader = await personalReader(asked);
    if (reader === null) return undefined;
    const { who, can } = reader;
    const member = tenantContext(asked);
    const { fields, pages, layouts } = await member.db.read(async (tx): Promise<Loaded> => {
      const on = await partsToLoad(tx, who, can);
      if (on === null) return {};
      const { loaded, own } = await loadOwnParts(tx, who, member, on, parts);
      const layout = on.layout ? parts.find((p) => p.key === 'layout') : undefined;
      return { ...loaded, layouts: await layout?.load?.(tx, who, member, own) };
    });
    // Judged here and not only by the contract, where a part's mistake would fail the whole call.
    return personalSchema.parse({
      can,
      layouts: layouts ?? {},
      keep: await keptIds(member, config),
      fields: fields ?? [],
      pages: pages ?? [],
    });
  } catch (error) {
    const { requestId } = ctx;
    const safe = reportableError(error, 'personal: load failed');
    console.error('personal.load_failed', {
      tenantId: ctx.tenant?.id ?? null,
      requestId,
      error: safe.name,
    });
    throttledReport(report, 'personal:load', safe, { requestId });
    return undefined;
  } finally {
    await one?.end();
  }
}
