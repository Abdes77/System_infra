// The hosting region of a checkout (docs/design/part-31.md 2.8): `node tools/deploy/regions.mjs
// --region <hosting region> [--root <dir>]` rewrites only the `regions` list of
// apps/client/vercel.json and apps/admin/vercel.json under the root (default: this repository),
// keeping every other key and the file's own formatting. The switch-over's Vercel driver runs it on a
// temporary checkout when the API cannot choose a deployment's region (tools/standby/hosting.mjs);
// TS7B uses it for the North American project. The committed files keep `fra1`
// (tools/checks/deploy-config.mjs). A region is three letters and a digit (`lhr1`, `arn1`); any other
// value, an unknown option or a missing value exits 2; a missing or unreadable file exits 1, and then
// neither file was changed.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const REGION = /^[a-z]{3}[0-9]$/;
export const VERCEL_FILES = Object.freeze(['apps/client/vercel.json', 'apps/admin/vercel.json']);
export const REGIONS_USAGE =
  'node tools/deploy/regions.mjs --region <hosting region> [--root <dir>]';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
// The one `"regions": [ ... ]` of a file; its opening and closing text are kept as written.
const REGIONS_LIST = /("regions"\s*:\s*\[)[^\]]*(\])/g;

/** A refused rewrite; `code` is the exit code (1 a file, 2 the options). */
export class RegionsError extends Error {
  /** @param {string} message @param {number} code */
  constructor(message, code = 1) {
    super(message);
    this.name = 'RegionsError';
    this.code = code;
  }
}

/** Refuses a value that is not a hosting region; exit code 2. */
export function assertRegion(region) {
  if (typeof region !== 'string' || !REGION.test(region)) {
    throw new RegionsError(
      `"${String(region).slice(0, 20)}" is not a hosting region: three lowercase letters and a digit, such as lhr1`,
      2,
    );
  }
  return region;
}

/**
 * The text of a vercel.json (`file` names it in messages) with its `regions` list set to `[region]`.
 * Only that list changes: the result parses to the same object but for `regions`, or it throws.
 */
export function withRegion(text, region, file) {
  assertRegion(region);
  let before;
  try {
    before = JSON.parse(text);
  } catch {
    throw new RegionsError(`${file} does not parse as JSON`);
  }
  if (!before || typeof before !== 'object' || !Array.isArray(before.regions)) {
    throw new RegionsError(`${file} has no "regions" list`);
  }
  const found = [...text.matchAll(REGIONS_LIST)].length;
  if (found !== 1) {
    throw new RegionsError(`${file} has ${found} "regions" lists, not one; it was not changed`);
  }
  const out = text.replace(
    REGIONS_LIST,
    (_, open, close) => `${open}${JSON.stringify(region)}${close}`,
  );
  const after = JSON.parse(out);
  const same = JSON.stringify({ ...after, regions: before.regions }) === JSON.stringify(before);
  if (!same || after.regions.length !== 1 || after.regions[0] !== region) {
    throw new RegionsError(
      `${file}: its "regions" list is not the top-level one; it was not changed`,
    );
  }
  return out;
}

/**
 * Sets the region of both vercel.json files under `root`: both are read and rewritten in memory
 * first, so a refused file leaves the other unchanged too. Returns the files written.
 */
export function rewriteRegions({ region, root = repoRoot }) {
  assertRegion(region);
  const texts = VERCEL_FILES.map((file) => {
    const path = join(root, file);
    if (!existsSync(path)) throw new RegionsError(`${file} does not exist under ${root}`);
    return [path, file, withRegion(readFileSync(path, 'utf8'), region, file)];
  });
  for (const [path, , text] of texts) writeFileSync(path, text);
  return texts.map(([, file]) => file);
}

/** The options `{ region, root }`; throws RegionsError (exit 2) for anything else. */
export function parseRegionsArgs(argv) {
  const out = { region: undefined, root: undefined };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const option = ['--region', '--root'].find((o) => arg === o || arg.startsWith(`${o}=`));
    if (!option) throw new RegionsError(`unknown option "${String(arg).slice(0, 40)}"`, 2);
    const value = arg === option ? argv[++i] : arg.slice(option.length + 1);
    if (!value || value.startsWith('--')) throw new RegionsError(`${option} needs a value`, 2);
    out[option.slice(2)] = value;
  }
  if (out.region === undefined) throw new RegionsError('--region is required', 2);
  assertRegion(out.region);
  return out;
}

/** The command as a function: the exit code; one line a call to `log`. */
export function runRegions(argv, log = console.log) {
  try {
    const { region, root } = parseRegionsArgs(argv);
    const files = rewriteRegions({ region, root: root === undefined ? repoRoot : resolve(root) });
    for (const file of files) log(`regions: ${file} now deploys its functions in ${region}`);
    return 0;
  } catch (e) {
    if (!(e instanceof RegionsError)) throw e;
    log(`regions refused: ${e.message}`);
    if (e.code === 2) log(`usage: ${REGIONS_USAGE}`);
    return e.code;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exit(runRegions(process.argv.slice(2)));
}
