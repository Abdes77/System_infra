// The overrides of the upgrade rehearsal (docs/design/part-04.md 9, K4), run with tsx:
//
//   tsx tools/rehearse/overrides.ts --publish [--target rehearsal]
//       before the load: in acme and in globex (seeded in storage 1, `pnpm seed --storage 1`)
//       publishes through the store a whole-body override of the template page `company_list`
//       (its title) and of the role `viewer` (its name): in storage 1 an `update` of a template
//       object is one
//   tsx tools/rehearse/overrides.ts --verify [--target rehearsal]
//       after `pnpm db:online`: each of them is in storage 2, both overrides are patch entries of
//       the published version, nothing whole-body is left of an object live below, and the page
//       and the role still show what was published
//
// One line per tenant; exits 1 when anything is not so.
import { fileURLToPath } from 'node:url';
import type { ConfigDoc, ConfigObject, DraftOp } from '../../packages/config/src/contract.ts';
import { commandEnv, localDbEnv, targetFromArgs } from '../../packages/db/src/env.ts';

export const TENANTS = ['acme', 'globex'];
const DOMAIN = 'localhost';
export const PAGE_KEY = 'company_list';
export const ROLE_KEY = 'viewer';
export const PAGE_TITLE = 'Our companies';
export const ROLE_NAME = 'Our viewers';
const ACTOR = { userId: null, staffId: null, requestId: 'rehearsal-overrides' };

/** The template objects the rehearsal overrides, found by key among the live objects below. */
export function targetsOf(below: readonly ConfigObject[]): {
  page: ConfigObject;
  role: ConfigObject;
} {
  const page = below.find((o) => o.kind === 'page' && o.key === PAGE_KEY);
  const role = below.find((o) => o.kind === 'role' && o.key === ROLE_KEY);
  if (!page || !role) throw new Error(`the template has no page ${PAGE_KEY} or role ${ROLE_KEY}`);
  return { page, role };
}

/** The two `update` operations: the page's title and the role's name, the rest of each body kept. */
export function overrideOps(page: ConfigObject, role: ConfigObject): DraftOp[] {
  const pageBody = page.body as Record<string, unknown>;
  const roleBody = role.body as Record<string, unknown>;
  return [
    { op: 'update', id: page.id, body: { ...pageBody, title: { en: PAGE_TITLE } } },
    { op: 'update', id: role.id, body: { ...roleBody, name: { en: ROLE_NAME } } },
  ] as DraftOp[];
}

async function main(argv: string[]): Promise<number> {
  const mode = argv.includes('--publish') ? 'publish' : argv.includes('--verify') ? 'verify' : null;
  if (!mode)
    throw new Error('usage: tsx tools/rehearse/overrides.ts --publish | --verify [--target <t>]');
  const target = targetFromArgs(argv) ?? 'rehearsal';
  commandEnv(target); // refuses an unknown target
  Object.assign(process.env, localDbEnv(target as 'rehearsal'));

  const db = await import('../../packages/db/src/index.ts');
  const { tenantDbFor } = await import('../../packages/db/src/tenant-db.ts');
  const cfg = await import('../../packages/config/src/server/index.ts');
  const { layersOf } = await import('../../packages/config/src/server/tenant-store.ts');
  const convert = await import('../../packages/config/src/server/convert.ts');
  const { effectiveConfig, isPatchEntry } = await import('../../packages/config/src/index.ts');
  const platform = db.platformApi();

  let failed = 0;
  for (const name of TENANTS) {
    const found = await platform.resolve_host(`${name}.${DOMAIN}`);
    if (!found) throw new Error(`no tenant ${name}`);
    const tdb = db.getTenantDb(found.tenantId);
    const migrator = tenantDbFor(found.tenantId, 'migrator');
    const published = await cfg.getPublished(tdb);
    if (!published) throw new Error(`${name} has no configuration`);
    const layers = await layersOf(published.pins);
    const empty: ConfigDoc = { schemaVersion: 2, objects: [] };
    const { page, role } = targetsOf(effectiveConfig({ layers, doc: empty }).objects);
    const storage = await convert.storageOf(migrator);
    const problems: string[] = [];

    if (mode === 'publish') {
      if (storage !== 1) problems.push(`in storage ${storage}, not 1`);
      else {
        const draft = await cfg.getDraft(tdb);
        const view = await cfg.applyDraftOps(tdb, ACTOR, {
          expectedRev: draft?.rev ?? 0,
          ops: overrideOps(page, role),
        });
        const info = await cfg.publish(tdb, ACTOR, {
          baseVersion: view.baseVersion,
          expectedRev: view.rev,
          note: 'rehearsal: overrides before the conversion',
        });
        const now = await cfg.getPublished(tdb);
        const whole = convert.legacyOverrides(layers, now?.doc ?? empty);
        for (const o of [page, role]) {
          if (!whole.includes(o.id)) problems.push(`${o.kind} ${o.key} is no whole-body override`);
        }
        if (problems.length === 0) {
          console.log(
            `overrides: ${name}: version ${info.version} overrides page ${PAGE_KEY} and role ${ROLE_KEY} with whole bodies`,
          );
        }
      }
    } else {
      if (storage !== 2) problems.push(`in storage ${storage}, not 2`);
      const left = await convert.legacyOverridesOf(migrator);
      if (left && left.published.length + left.draft.length > 0) {
        problems.push(`whole-body overrides left: ${[...left.published, ...left.draft].join(' ')}`);
      }
      for (const o of [page, role]) {
        const entry = published.doc.objects.find((e) => e.id === o.id);
        if (!entry || !isPatchEntry(entry)) problems.push(`${o.kind} ${o.key} is no patch entry`);
      }
      const live = effectiveConfig({ layers, doc: published.doc }).objects;
      const title = (live.find((o) => o.id === page.id)?.body as { title?: { en?: string } })?.title
        ?.en;
      const roleName = (live.find((o) => o.id === role.id)?.body as { name?: { en?: string } })
        ?.name?.en;
      if (title !== PAGE_TITLE) problems.push(`page ${PAGE_KEY} shows "${title}"`);
      if (roleName !== ROLE_NAME) problems.push(`role ${ROLE_KEY} shows "${roleName}"`);
      if (problems.length === 0) {
        console.log(
          `overrides: ${name}: storage 2, version ${published.version} holds page ${PAGE_KEY} and role ${ROLE_KEY} as patches, showing the same`,
        );
      }
    }
    for (const p of problems) console.log(`overrides: ${name}: FAILED: ${p}`);
    if (problems.length > 0) failed += 1;
  }
  return failed > 0 ? 1 : 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  let code = 1;
  try {
    code = await main(process.argv.slice(2));
  } catch (error) {
    console.error(`overrides: ${(error as Error).message}`);
  }
  // The connection pools of the tenant handles stay open; the command ends here.
  process.exit(code);
}
