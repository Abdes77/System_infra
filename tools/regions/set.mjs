// pnpm regions:set --id <id> --open true|false [--target <t>]
// pnpm regions:set --list [--target <t>]
// Opens or closes a region for new tenants (docs/design/part-31.md 2.15, requirement Q31.42, step
// TS7BS11): one update of `platform.regions.open` as the migrator, on the environment's platform
// database (or `--target <t>`, as `pnpm db:databases`). It needs the platform URL only, no key. A
// region that could not take a tenant is not opened: `platform.tenants_place` (3002) would refuse
// every signup there with NO_DATABASE. While `OPENING_WAITS_FOR` names anything, no region but `eu`
// is opened on a platform database that is not on this machine.
// No output holds a URL or a password: every refusal is fixed text with ids of the table, and any
// other error is scrubbed before it is shown. Exits 0 on success, 1 with one line otherwise.
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import postgres from 'postgres';
import { commandEnv, DbEnvError } from '../../packages/db/src/env.ts';
import { JSON_TYPES } from '../../packages/db/src/json-types.ts';
import { connect } from '../../packages/db/src/migrate.ts';
import { CONTROL_PLANE_REGION, REGIONS } from '../../packages/db/src/regions.ts';
import { passwordsOf, scrubUrlText } from '../../packages/db/src/url-scrub.ts';

const USAGE =
  'usage: pnpm regions:set --id <id> --open true|false [--target <t>] | --list [--target <t>]';

/**
 * What must land before a region beside `eu` may be opened on a hosted platform database
 * (autobuild/archive/TS6B/TS7B-JOIN.md, section 8): six findings of autobuild/FINDINGS.md are repaired:
 * - TS7B-F2: Meta's webhook knows one address per app;
 * - TS7B-F4: the staff server deletes and exports a workspace of the control plane's region only;
 * - TS6B-F6: for the same reason the automatic deletion passes over a closed workspace of another
 *   region; and where the archive of a North American database lies (today the EU's ops store) needs
 *   a decision of its own;
 * - TS6B-F15: Stripe knows one event address for connected accounts, the EU's, which takes and drops an
 *   event of a tenant of another region: a dispute or a refund of a payment older than the daily
 *   look's 3 days is lost until North America has an address and a signing secret of its own there;
 * - TS6B-F23: the audit row of a cancelled second subscription of a workspace of another region is
 *   never written, and nothing writes it later;
 * - TS6B-F26: Stripe knows one event address for the platform's own account too, the EU's, which drops
 *   an event about prepaid advertising money of a tenant of another region: a refund made at Stripe or
 *   a first dispute of an invoice older than 150 days is never booked, and nobody is told of a paid
 *   invoice that no charge holds.
 * The rule: a finding that loses a customer's work or an audit row stands here. One that only delays
 * stands in the runbook under "What does not work there yet" (TS6B-F22: a workspace opened again).
 * A track takes its own name out when it lands, a finding goes out with its repair. Track TS6C is in:
 * the jobs, the staff jobs and the nightly copy reach every registered database, on two conditions
 * the operator keeps (docs/RUNBOOK.md, "Open the North American region", steps 3 and 6): the queue
 * URLs of the region's databases and `BACKUP_DATABASES=registry`. When nothing is left, this list,
 * `refuseHostedOpening` and its cases go.
 */
export const OPENING_WAITS_FOR = [
  'TS7B-F2',
  'TS7B-F4',
  'TS6B-F6',
  'TS6B-F15',
  'TS6B-F23',
  'TS6B-F26',
];

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);

/** A refusal with a fixed sentence; never holds a value the operator typed. */
export class RegionsError extends Error {
  constructor(message) {
    super(message);
    this.name = 'RegionsError';
  }
}

const OPTIONS = {
  id: { type: 'string' },
  open: { type: 'string' },
  list: { type: 'boolean' },
  target: { type: 'string' },
};

/**
 * Reads the command line: `{ list: true, target }` or `{ list: false, id, open, target }`. Throws
 * `RegionsError` on an unknown, repeated or missing option, on a value that is not one, and on an
 * argument that holds a URL; no sentence repeats what was typed.
 */
export function parseRegionsArgs(argv) {
  if (argv.length === 0) throw new RegionsError(USAGE);
  if (argv.some((a) => a.includes('://'))) {
    throw new RegionsError(`a URL was given as an argument; this command takes none; ${USAGE}`);
  }
  let parsed;
  try {
    parsed = parseArgs({ args: argv, options: OPTIONS, strict: true, tokens: true });
  } catch (e) {
    throw new RegionsError(`the command line is not valid: ${e?.code ?? 'unknown'}; ${USAGE}`);
  }
  const { values, tokens } = parsed;
  const names = tokens.filter((t) => t.kind === 'option').map((t) => t.name);
  const repeated = names.find((name, i) => names.indexOf(name) !== i);
  if (repeated) throw new RegionsError(`--${repeated} is given more than once; ${USAGE}`);
  if (values.list) {
    if (values.id !== undefined || values.open !== undefined) {
      throw new RegionsError(`--list takes neither --id nor --open; ${USAGE}`);
    }
    return { list: true, target: values.target };
  }
  if (!values.id) throw new RegionsError(`--id is missing; ${USAGE}`);
  if (values.open === undefined) throw new RegionsError(`--open is missing; ${USAGE}`);
  if (values.open !== 'true' && values.open !== 'false') {
    throw new RegionsError('--open must be true or false');
  }
  return { list: false, id: values.id, open: values.open === 'true', target: values.target };
}

/**
 * The platform URL of the migrator. Not `loadDbEnv`, which also asks for the URL of the tenant
 * database `main`: this command reaches none.
 */
function platformUrlFrom(vars) {
  const url = vars.MIGRATOR_PLATFORM_DATABASE_URL || vars.PLATFORM_DATABASE_URL;
  if (url) return url;
  throw new DbEnvError('MIGRATOR_PLATFORM_DATABASE_URL or PLATFORM_DATABASE_URL is not set');
}

/**
 * Whether the URL names this machine and no other. No host and several hosts are not this machine,
 * and the hosts the driver itself read must agree: a `host` of the query, for one, wins over the
 * URL's own. A URL that cannot be read is nobody's: `connect` refuses it.
 */
function isThisMachine(url) {
  let own;
  try {
    own = new URL(url).hostname;
  } catch {
    return true;
  }
  const local = (host) => LOCAL_HOSTS.has(host.toLowerCase().replace(/^\[(.*)\]$/, '$1'));
  // Making the client connects to nothing: the driver connects at the first statement.
  const { host: hosts } = postgres(url, { types: JSON_TYPES }).options;
  return local(own) && hosts.length === 1 && hosts.every(local);
}

/** Refuses to open a region beside `eu` on a hosted platform database (`OPENING_WAITS_FOR`). */
function refuseHostedOpening({ id, open }, url) {
  if (OPENING_WAITS_FOR.length === 0 || !open || id === CONTROL_PLANE_REGION) return;
  if (isThisMachine(url)) return;
  const region = Object.hasOwn(REGIONS, id) ? `region ${id}` : 'a region';
  throw new RegionsError(
    `${region} is not opened on a hosted platform database before these have landed: ${OPENING_WAITS_FOR.join(', ')}; see docs/RUNBOOK.md, "Open the North American region"`,
  );
}

/**
 * Every region, `eu` first, with the ids of the databases a new tenant of it can be placed on and
 * the number of its signups that are not provisioned yet.
 */
export async function listRegions(sql) {
  const rows = await sql.unsafe(
    `select r.id, r.serving_region, r.open, r.hosting_region,
            array(select d.id from platform.databases d
                   where d.region = r.id and d.kind = 'shared' and d.state = 'active'
                     and d.accepts_new
                   order by d.id) as accepting,
            (select count(*)::int from platform.signups s
              where s.region = r.id and s.status <> 'provisioned') as waiting
       from platform.regions r
      order by r.id <> $1, r.id`,
    [CONTROL_PLANE_REGION],
  );
  return rows.map((r) => ({
    id: r.id,
    servingRegion: r.serving_region,
    open: r.open,
    hostingRegion: r.hosting_region,
    accepting: [...r.accepting],
    waitingSignups: r.waiting,
  }));
}

/** One line per region. */
export function formatRegionList(rows) {
  return rows.map((r) =>
    [
      r.id,
      `serving=${r.servingRegion}`,
      `open=${r.open ? 'yes' : 'no'}`,
      `hosting=${r.hostingRegion ?? '-'}`,
      `accepting_databases=${r.accepting.join(',') || '-'}`,
      `waiting_signups=${r.waitingSignups}`,
    ].join(' '),
  );
}

/**
 * Sets `open` of one region in one transaction; resolves to whether it changed. The region's row is
 * locked first, so two runs wait for each other. Opening reads a database that takes new tenants
 * `for share`, the condition of rule 3 of `platform.tenants_place`: a database being closed at the
 * same moment is waited for and then no longer counts, and none closes before the commit. A region
 * that is open already is checked all the same, so "already open" is never said of one whose
 * signups fail.
 */
export async function setRegionOpen(sql, { id, open }) {
  return await sql.begin(async (tx) => {
    const [region] = await tx.unsafe(
      'select id, serving_region, open from platform.regions where id = $1 for update',
      [id],
    );
    if (!region) {
      const known = (await listRegions(tx)).map((r) => r.id).join(', ');
      throw new RegionsError(`no region has that id; the regions are ${known}`);
    }
    if (region.serving_region !== region.id) {
      throw new RegionsError(
        `region ${region.id} is served by ${region.serving_region}; it has no signup of its own`,
      );
    }
    if (!open && region.id === CONTROL_PLANE_REGION) {
      throw new RegionsError(`region ${region.id} stays open: every deployment needs it`);
    }
    if (open) {
      const [database] = await tx.unsafe(
        `select d.id from platform.databases d
          where d.region = $1 and d.kind = 'shared' and d.state = 'active' and d.accepts_new
          order by d.id limit 1 for share`,
        [region.id],
      );
      if (!database) {
        const already = region.open ? ' (it is open already, so every signup there fails)' : '';
        throw new RegionsError(
          `no shared database of region ${region.id} takes new tenants; create one with pnpm db:create, then open it with pnpm db:databases set${already}`,
        );
      }
    }
    if (region.open === open) return false;
    await tx.unsafe('update platform.regions set open = $2 where id = $1', [region.id, open]);
    return true;
  });
}

/**
 * What the command prints after `setRegionOpen`. Closing stops new signups only: `provision_tenant`
 * takes the region a signup stored while it was open, because refusing there would leave a customer
 * who paid without a workspace. `waitingSignups` says how many may still land there.
 */
export function formatChange({ id, open }, changed, waitingSignups = 0) {
  if (open && !changed) return [`region ${id} is already open`];
  if (!open) {
    const lines = [
      changed
        ? `region ${id} is closed: tenants there go on working, only new ones are refused`
        : `region ${id} is already closed`,
    ];
    if (waitingSignups > 0) {
      lines.push(
        `- signups that chose it and have no workspace yet: ${waitingSignups}; each still gets one there when its payment or its code arrives`,
      );
    }
    return lines;
  }
  return [
    `region ${id} is open for new tenants; before people sign up, all of this must be true:`,
    '- the jobs, the staff jobs and the nightly copies (BACKUP_DATABASES=registry) reach its database (docs/RUNBOOK.md)',
    `- its client project is deployed with APP_REGION=${id} (docs/RUNBOOK.md, "Open the North American region")`,
    `- HOSTING_PROJECT_ID_${id.toUpperCase()} and HOSTING_API_TOKEN are set on the EU client project and the admin project`,
  ];
}

/**
 * Runs the command; resolves to its exit code. `io` has `stdout` and `stderr` (objects with
 * `write(text)`; default the process streams). `env` is the process environment.
 */
export async function main(argv, io = {}, env = process.env) {
  const stdout = io.stdout ?? process.stdout;
  const stderr = io.stderr ?? process.stderr;
  let secrets = [];
  let sql;
  try {
    const args = parseRegionsArgs(argv);
    const url = platformUrlFrom(commandEnv(args.target, env));
    secrets = passwordsOf(url);
    if (!args.list) refuseHostedOpening(args, url);
    sql = connect(url);
    let lines;
    if (args.list) lines = formatRegionList(await listRegions(sql));
    else {
      const changed = await setRegionOpen(sql, args);
      // Read after the commit: a signup that stored the region just before it is counted too.
      const row = args.open ? undefined : (await listRegions(sql)).find((r) => r.id === args.id);
      lines = formatChange(args, changed, row?.waitingSignups);
    }
    for (const line of lines) stdout.write(`${line}\n`);
    return 0;
  } catch (e) {
    // A refused connection has no message of its own, only a code.
    const message = (e instanceof Error && e.message) || e?.code || 'failed';
    const line = e instanceof RegionsError ? message : scrubUrlText(message, secrets);
    stderr.write(`regions:set: ${line.split('\n')[0]}\n`);
    return 1;
  } finally {
    if (sql) await sql.end({ timeout: 5 }).catch(() => {});
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exit(await main(process.argv.slice(2)));
}
