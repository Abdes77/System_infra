// The build id of a build: `<UTC timestamp>-<short hash>`, for example `20261205T101500Z-ab12cd3`
// (docs/ARCHITECTURE.md section 4, item 2). The server compares ids as strings, so the timestamp
// comes first. Every build script takes its id from here: `BUILD_ID` when it is set (a build that
// must keep an id, for example one made on another machine), otherwise now and the short hash of
// the checked-out commit.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const BUILD_ID_FORMAT = /^\d{8}T\d{6}Z-[0-9a-f]{7}$/;

/** The UTC timestamp of `date` as `20261205T101500Z`. */
export function buildTimestamp(date = new Date()) {
  return `${date.toISOString().slice(0, 19).replace(/[-:]/g, '')}Z`;
}

function shortHash(seed) {
  try {
    const out = execFileSync('git', ['rev-parse', '--short=7', 'HEAD'], {
      stdio: ['ignore', 'pipe', 'ignore'],
      encoding: 'utf8',
    }).trim();
    if (/^[0-9a-f]{7}$/.test(out)) return out;
  } catch {
    // no git or no commit: fall through
  }
  return createHash('sha1').update(seed).digest('hex').slice(0, 7);
}

/** The id for this build; throws when `BUILD_ID` is set to something that is not an id. */
export function buildId(env = process.env, now = new Date()) {
  const given = (env.BUILD_ID ?? '').trim();
  if (given) {
    if (!BUILD_ID_FORMAT.test(given)) {
      throw new Error(`BUILD_ID "${given}" is not <UTC timestamp>-<short hash>`);
    }
    return given;
  }
  const stamp = buildTimestamp(now);
  return `${stamp}-${shortHash(stamp)}`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  console.log(buildId());
}
