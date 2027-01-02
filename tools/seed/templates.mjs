// pnpm seed:templates: for every folder under templates/ but `sites`, creates the template when it is
// missing and publishes a new version when its content differs from the newest published one.
// Runs as erp_admin on the platform database through the template store (configuration.md §9).
//
// The command (not the function other seeds and the tests call) refuses to publish a version that
// holds a member the version before does not hold and that a build from before the member cannot
// read (`oneWayMembers`), until it is told that the new build serves: `--new-build-serves`. Such a
// build refuses the whole configuration, it does not skip the member, and nothing tells this
// command which build the servers run, so it asks (docs/DECISIONS.md, chain F, review R8, M1).
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CONFIG_SCHEMA_VERSION, parseConfigDoc } from '../../packages/config/src/index.ts';
import { commandEnv, loadDbEnv } from '../../packages/db/src/env.ts';
import {
  createTemplate,
  getTemplateDraft,
  publishTemplateVersion,
  saveTemplateDraft,
} from '../../packages/server-admin/src/config/index.ts';
import { connectSeed } from './connect.mjs';

export const templatesDir = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'templates');

const asJson = (v) => (typeof v === 'string' ? JSON.parse(v) : v);
const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));

/** Reads one template folder: `{ id, key, name, doc }`, the objects of every file ordered by id. */
export function readTemplate(folder) {
  const meta = readJson(join(folder, 'template.json'));
  const objects = [];
  const dir = join(folder, 'objects');
  for (const file of readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort()) {
    objects.push(...readJson(join(dir, file)).objects);
  }
  objects.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return { ...meta, doc: { schemaVersion: CONFIG_SCHEMA_VERSION, objects } };
}

/** `templates/sites` holds documents of websites (the owner's draft, track TWS15), no template. */
const NO_TEMPLATES = 'sites';

/** The folders of the templates; one without its `template.json` is an error when it is read. */
export function templateFolders(root = templatesDir) {
  return readdirSync(root, { withFileTypes: true })
    .filter((e) => e.isDirectory() && e.name !== NO_TEMPLATES)
    .map((e) => join(root, e.name))
    .sort();
}

const canonical = (v) =>
  JSON.stringify(v, (_k, x) =>
    x && typeof x === 'object' && !Array.isArray(x)
      ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1)))
      : x,
  );

/** The operations that turn the document `base` into `want` (ids, kinds and keys are permanent). */
export function opsBetween(base, want) {
  const have = new Map(base.objects.map((o) => [o.id, o]));
  const wanted = new Set(want.objects.map((o) => o.id));
  const ops = [];
  for (const o of want.objects) {
    const old = have.get(o.id);
    if (!old) ops.push({ op: 'add', object: { id: o.id, kind: o.kind, key: o.key, body: o.body } });
    else if (canonical(old.body) !== canonical(o.body))
      ops.push({ op: 'update', id: o.id, body: o.body });
  }
  for (const o of base.objects) if (!wanted.has(o.id)) ops.push({ op: 'remove', id: o.id });
  return ops;
}

/**
 * The members of a configuration that are one-way for readers: a build from before the member
 * refuses the whole document that holds it (`CONFIG_FORMAT`). Today one, `via.action`: `action` on
 * an entry of a link rule (chain F repair F3). Sorted, each once.
 */
export function oneWayMembers(doc) {
  const found = new Set();
  const walk = (value, key) => {
    if (Array.isArray(value)) {
      for (const entry of value) {
        if (key === 'via' && entry && typeof entry === 'object' && Object.hasOwn(entry, 'action')) {
          found.add('via.action');
        }
        walk(entry, undefined);
      }
    } else if (value && typeof value === 'object') {
      for (const [k, v] of Object.entries(value)) walk(v, k);
    }
  };
  walk(doc, undefined);
  return [...found].sort();
}

/** The seed was asked to publish what the serving build may not read yet; nothing was written. */
export class SeedOrderError extends Error {
  constructor(key, members) {
    super(
      `seed:templates ${key}: refused, nothing was written. The new version holds ${members
        .map((m) => `"${m}"`)
        .join(', ')}, which a build from before it cannot read: that build refuses the whole ` +
        'configuration, the template and every tenant on it. This command cannot see which build ' +
        'serves. Deploy the new build of both apps first (docs/RUNBOOK.md, "Release the rule that ' +
        'the lines of a quote follow the quote"), then run it again with --new-build-serves.',
    );
    this.name = 'SeedOrderError';
    this.key = key;
    this.members = members;
  }
}

/**
 * The one-way members `want` holds and the published version `base` does not, when the caller
 * said that the new build does not serve yet (`newBuildServes === false`); else none. A first
 * version (`base` null) is read by nobody yet, and a caller that says nothing (the tests, the
 * development seed, the perf seeds) seeds for the build it runs in.
 */
export function refusedMembers(base, want, newBuildServes) {
  if (newBuildServes !== false || base === null) return [];
  const before = new Set(oneWayMembers(base));
  return oneWayMembers(want).filter((member) => !before.has(member));
}

const realStore = { createTemplate, getTemplateDraft, publishTemplateVersion, saveTemplateDraft };

/**
 * Seeds one template folder on `conn`; returns what happened. `options.newBuildServes`: `false`
 * refuses a version with a new one-way member (`SeedOrderError`, before anything is written);
 * `options.store` replaces the template store (tests). Seeds of the same template key
 * run one at a time: the seed reads the template and its newest version, then writes in several
 * transactions, so two seeds side by side (test files on a fresh database, two deploys) would
 * each add every object to the one draft and the second would be refused (`duplicate_id`). A
 * session advisory lock on `conn` keeps the whole read-and-write sequence to one seed.
 */
export async function seedTemplate(conn, actor, folder, options = {}) {
  const t = readTemplate(folder);
  const want = parseConfigDoc(t.doc);
  const lock = `platform.templates:seed:${t.key}`;
  await conn.query('select pg_advisory_lock(hashtextextended($1, 0))', [lock]);
  try {
    return await seedLocked(conn, actor, t, want, options);
  } finally {
    await conn.query('select pg_advisory_unlock(hashtextextended($1, 0))', [lock]);
  }
}

async function seedLocked(conn, actor, t, want, options) {
  const { createTemplate, getTemplateDraft, publishTemplateVersion, saveTemplateDraft } =
    options.store ?? realStore;
  const found = await conn.query('select id::text as id from platform.templates where key = $1', [
    t.key,
  ]);
  let templateId = found[0]?.id;
  if (!templateId) {
    templateId = (await createTemplate(conn, actor, { id: t.id, key: t.key, name: t.name })).id;
  }
  const draft = await getTemplateDraft(conn, templateId);
  const base =
    draft.baseVersion === null
      ? { schemaVersion: CONFIG_SCHEMA_VERSION, objects: [] }
      : parseConfigDoc(
          asJson(
            (
              await conn.query(
                `select doc from platform.template_versions
                where template_id = $1 and version = $2`,
                [templateId, draft.baseVersion],
              )
            )[0].doc,
          ),
        );
  const ops = opsBetween(base, want);
  if (ops.length === 0 && draft.baseVersion !== null) {
    return { key: t.key, published: false, version: draft.baseVersion };
  }
  const refused = refusedMembers(
    draft.baseVersion === null ? null : base,
    want,
    options.newBuildServes,
  );
  if (refused.length > 0) throw new SeedOrderError(t.key, refused);
  for (let i = 0; i < ops.length; i += 200) {
    await saveTemplateDraft(conn, actor, templateId, ops.slice(i, i + 200));
  }
  const info = await publishTemplateVersion(conn, actor, templateId);
  return { key: t.key, published: true, version: info.version };
}

/** The command's arguments: only `--new-build-serves`; anything else is refused. */
export function seedArgs(argv) {
  const unknown = argv.filter((arg) => arg !== '--new-build-serves');
  if (unknown.length > 0) {
    throw new Error(
      `usage: pnpm seed:templates [--new-build-serves] (unknown: ${unknown.join(' ')})`,
    );
  }
  return { newBuildServes: argv.includes('--new-build-serves') };
}

async function main() {
  const options = seedArgs(process.argv.slice(2));
  const { platformUrl } = loadDbEnv('admin', commandEnv(undefined));
  const sql = connectSeed(platformUrl);
  const conn = {
    query: async (text, params = []) => (await sql.unsafe(text, params)).map((r) => ({ ...r })),
  };
  const actor = { userId: null, staffId: null, requestId: 'seed-templates' };
  try {
    for (const folder of templateFolders()) {
      const r = await seedTemplate(conn, actor, folder, options);
      console.log(
        `seed:templates ${r.key}: ${r.published ? 'published' : 'unchanged at'} version ${r.version}`,
      );
    }
  } finally {
    await sql.end({ timeout: 5 });
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e) => {
    console.error(e instanceof SeedOrderError ? e.message : e);
    process.exit(1);
  });
}
