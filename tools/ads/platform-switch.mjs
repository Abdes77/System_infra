// pnpm ads:switch -- <command> --staff <email> --reason <text> [--platform <p>|all] [--target dev|test|e2e]
// The switches over all of advertising, for staff who can reach the database (TADSS19b, Q41.1141).
// This file reads the arguments, finds the staff user, opens the transaction and prints; what a
// command does is `platformSwitch` in packages/server-admin/src/advertising/switch.ts. The output
// holds numbers and times only: no tenant, no account and no reason a person typed, because it ends
// up in chats and tickets. Run with tsx because it imports TypeScript sources.
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { ADS_PLATFORM_KEYS } from '../../packages/db/src/ads-lists.ts';
import { DbEnvError, isMigrateTarget } from '../../packages/db/src/env.ts';
import { databaseOf, ownerEnv } from '../staff/owner.mjs';

const PLATFORMS = [...ADS_PLATFORM_KEYS, 'all'];

export const USAGE =
  'usage: pnpm ads:switch -- <show|stop|start|seal|unseal|close-breaker|exposure> --staff <email> --reason <text> [--platform <p>|all] [--target dev|test|e2e]';

export const HELP = `${USAGE}

  show             how everything stands; it changes nothing and needs no --reason
  stop             pauses every campaign of ours on the platform and holds back everything else
  start            ends a stop
  seal             nothing at all is sent to the platform any more, PAUSES TOO: campaigns that run
                   there go on spending until their end day. For a leaked credential or an order of
                   the platform. To stop the spending use stop. While accounts are connected there
                   it is refused without --while-running
  unseal           ends a seal
  close-breaker    closes the breaker of the platform, also one that is open for ever
  exposure         --usd <whole dollars>: what all tenants together may still spend at worst;
                   --usd none: no managed spending

  --staff <email>  your address as an active staff user (required)
  --reason <text>  why, at most 500 characters; it is kept in the staff audit log
  --platform <p>   ${ADS_PLATFORM_KEYS.join(', ')}, or all: a switch of its
                   own that counts for every platform. show and exposure need none
  --target <t>     the local databases of dev, test or e2e. Without it the databases of the
                   environment, and the dev databases when that has no database URLs

Exit code: 0 done (also when nothing had to change), 1 refused or failed, 2 wrong arguments.`;

/** The options each command takes besides `--staff`, `--reason` and `--target`. */
const COMMANDS = {
  show: ['platform'],
  stop: ['platform'],
  start: ['platform'],
  seal: ['platform', 'while-running'],
  unseal: ['platform'],
  'close-breaker': ['platform'],
  exposure: ['platform', 'usd'],
};

const OPTIONS = {
  staff: { type: 'string' },
  reason: { type: 'string' },
  platform: { type: 'string' },
  target: { type: 'string' },
  usd: { type: 'string' },
  'while-running': { type: 'boolean' },
  help: { type: 'boolean', short: 'h' },
};

/** What a refusal means, by its code. */
const REFUSALS = {
  staff_unknown: 'no active staff user has this address',
  invalid_reason: 'the reason must be 1 to 500 characters on one line',
  unknown_platform: `the platform must be one of ${PLATFORMS.join(', ')}`,
  invalid_amount: 'the ceiling must be a whole number of dollars, or none',
  accounts_running: [
    'advertising accounts are connected there. Sealed means that nothing at all is sent, pauses',
    'too: campaigns that run there go on spending until their end day, and nobody can stop them',
    'from here. To stop the spending use stop. To seal all the same, add --while-running.',
  ].join('\n'),
};

/** The dollars of `--usd` in cents, null for `none`, undefined for anything else. */
function centsOf(text) {
  if (text === 'none') return null;
  if (!/^\d{1,15}$/.test(text)) return undefined;
  const cents = Number(BigInt(text) * 100n);
  return Number.isSafeInteger(cents) ? cents : undefined;
}

/**
 * The arguments of the command line: `{ help }`, `{ problem }`, or the command with its values. A
 * stop, a seal and the like must name their platform: a forgotten one never means all of them.
 */
export function parseSwitchArgs(argv) {
  const args = argv[0] === '--' ? argv.slice(1) : [...argv];
  let parsed;
  try {
    parsed = parseArgs({ args, options: OPTIONS, allowPositionals: true, tokens: true });
  } catch (e) {
    return { problem: e.message.split('\n')[0] };
  }
  const { values, positionals, tokens } = parsed;
  if (values.help) return { help: true };
  const names = tokens.filter((t) => t.kind === 'option').map((t) => t.name);
  const twice = names.find((name, i) => names.indexOf(name) !== i);
  if (twice) return { problem: `--${twice} is given twice` };
  const [command, ...rest] = positionals;
  if (command === undefined) return { problem: 'no command is given' };
  if (!Object.hasOwn(COMMANDS, command)) return { problem: 'the command is not known' };
  // `exposure none` is short for `exposure --usd none`.
  const none = command === 'exposure' && values.usd === undefined && rest.join() === 'none';
  if (rest.length > 0 && !none) return { problem: 'there is more than one command' };
  const usd = none ? 'none' : values.usd;
  const common = ['staff', 'reason', 'target'];
  const foreign = names.find((n) => !common.includes(n) && !COMMANDS[command].includes(n));
  if (foreign) return { problem: `${command} takes no --${foreign}` };
  if (!values.staff?.trim()) return { problem: '--staff <email> is missing' };
  if (command !== 'show' && !values.reason?.trim())
    return { problem: '--reason <text> is missing' };
  if (values.target !== undefined && !isMigrateTarget(values.target)) {
    return { problem: '--target must be dev, test or e2e' };
  }
  const platform = values.platform ?? (['show', 'exposure'].includes(command) ? 'all' : undefined);
  if (platform === undefined) return { problem: '--platform <p> is missing; all means every one' };
  if (!PLATFORMS.includes(platform)) return { problem: REFUSALS.unknown_platform };
  if (command === 'exposure' && platform !== 'all') {
    return {
      problem: 'the ceiling counts for all platforms together: exposure takes no single one',
    };
  }
  const maxUsdCents = command === 'exposure' ? centsOf(usd ?? '') : undefined;
  if (command === 'exposure' && maxUsdCents === undefined) {
    return { problem: '--usd must be a whole number of dollars, or none' };
  }
  return {
    command,
    platform,
    staff: values.staff.trim(),
    reason: values.reason,
    target: values.target,
    whileRunning: values['while-running'] === true,
    maxUsdCents,
  };
}

const count = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;

function dollars(cents) {
  const all = BigInt(cents);
  return `USD ${(all / 100n).toLocaleString('en-US')}.${String(all % 100n).padStart(2, '0')}`;
}

/** Open now: a breaker whose time has passed counts no more. */
const breakerOpen = (row, now) =>
  row.breakerUntil !== null && (row.breakerUntil === 'infinity' || row.breakerUntil > now);

/** One row of `ads_platforms` in words. */
function stateText(row, now) {
  const parts = [];
  if (row.stoppedAt) parts.push(`STOPPED since ${row.stoppedAt}`);
  if (row.sealedAt) parts.push(`SEALED since ${row.sealedAt} (nothing is sent, pauses neither)`);
  if (breakerOpen(row, now)) {
    const until = row.breakerUntil === 'infinity' ? 'staff close it' : row.breakerUntil;
    parts.push(`BREAKER OPEN until ${until} (${row.breakerReason})`);
  } else if (row.breakerUntil) {
    parts.push(`breaker ended at ${row.breakerUntil}`);
  }
  return parts.length > 0 ? parts.join('; ') : 'nothing set';
}

/** The lines of `show`: the row `all`, the platform asked for (all of them for `all`), the money. */
function overviewLines(overview, platform, now) {
  const rows = overview.platforms.filter(
    (r) => [platform, 'all'].includes(r.platform) || platform === 'all',
  );
  const { exposure } = overview;
  const max = overview.platforms.find((r) => r.platform === 'all')?.exposureMaxUsdCents ?? null;
  return [
    ...rows.map(
      (r) =>
        `${r.platform.padEnd(9)} ${stateText(r, now)}; ${count(r.accounts, 'advertising account')}, ${count(r.tenants, 'active tenant')}`,
    ),
    `ceiling   ${max === null ? 'none: no managed spending' : dollars(max)}`,
    `exposure  ${dollars(exposure.usdCents)} of ${count(exposure.tenants, 'tenant')}, of that ${dollars(exposure.closedUsdCents)} of ${count(exposure.closedTenants, 'closed tenant')} (kept until the tenant is deleted)`,
  ];
}

/** What a command did, and what it did not do although the person may think so. */
function doneLines(args, done, overview, now) {
  const { command, platform } = args;
  const lines = [
    `${command} ${platform}: ${done.changed ? 'done' : 'nothing changed, it stood so already'}`,
  ];
  if (command === 'stop' || command === 'start') {
    lines.push(`${count(done.woken, 'tenant')} woken${done.changed ? '' : ' again'}`);
  }
  if (command === 'exposure') {
    const text = (row) =>
      row.exposureMaxUsdCents === null ? 'none' : dollars(row.exposureMaxUsdCents);
    lines.push(`ceiling: ${text(done.before)} before, ${text(done.after)} now`);
  }
  // `all` and each platform are switches of their own: what is still set on another one that counts
  // here, or, after a command for `all`, on any.
  const set = (is) =>
    (overview?.platforms ?? [])
      .filter((r) => (platform === 'all' || [platform, 'all'].includes(r.platform)) && is(r))
      .map((r) => r.platform)
      .join(', ');
  const sealed = set((r) => r.sealedAt !== null);
  const still = {
    start: ['stopped', set((r) => r.stoppedAt !== null)],
    unseal: ['sealed', sealed],
    'close-breaker': ['with an open breaker', set((r) => breakerOpen(r, now))],
  }[command];
  if (still?.[1]) lines.push(`WARNING: still ${still[0]}: ${still[1]} (a switch of its own)`);
  if (command === 'stop' && sealed) {
    lines.push(`WARNING: sealed: ${sealed}. No pause is sent there until unseal`);
  }
  const closed = overview?.platforms.find((r) => r.platform === platform)?.closedAccounts ?? 0;
  if (command === 'stop' && closed > 0) {
    lines.push(
      `WARNING: ${count(closed, 'advertising account')} of closed tenants: a stop pauses nothing there`,
    );
  }
  return lines;
}

/**
 * Runs one command line and answers the exit code. `deps`: the environment (read, never written),
 * the two outputs and the present instant.
 */
export async function runPlatformSwitch(argv, deps = {}) {
  const env = deps.env ?? process.env;
  const log = deps.log ?? ((line) => console.log(line));
  const error = deps.error ?? ((line) => console.error(line));

  const args = parseSwitchArgs(argv);
  if (args.help) {
    log(HELP);
    return 0;
  }
  if (args.problem) {
    error(`${args.problem}; ${USAGE}`);
    return 2;
  }
  const refuse = (code) => {
    error(`${code}: ${REFUSALS[code]}`);
    return 1;
  };

  let effective;
  try {
    effective = ownerEnv(args.target ? ['--target', args.target] : [], env);
    const { host, name } = databaseOf(effective);
    log(`database: ${host}/${name}`);
  } catch (e) {
    // Of any other error nothing is shown: that of a URL that cannot be read holds its password.
    const why = e instanceof DbEnvError ? e.message : 'a database URL cannot be read';
    error(`database_unknown: ${why}`);
    return 1;
  }

  const { authDb } = await import('../../packages/db/src/index.ts');
  const { newId } = await import('../../packages/db/src/id.ts');
  const { listStaffUserRows } = await import('../../packages/server-admin/src/auth/user-store.ts');
  const { platformSwitch, platformSwitchOverview } = await import(
    '../../packages/server-admin/src/advertising/switch.ts'
  );
  const { adsNow } = await import('../../packages/server/src/advertising/core/clock.ts');
  const now = deps.now ?? adsNow();
  const db = authDb('admin', effective);

  try {
    // Compared as `findStaffByEmail` does, which reads the databases of `process.env` only.
    const address = args.staff.toLowerCase();
    const staff = (await listStaffUserRows(db)).find(
      (s) => !s.disabled && s.email.trim().toLowerCase() === address,
    );
    if (!staff) return refuse('staff_unknown');
    if (args.command === 'show') {
      for (const line of overviewLines(await platformSwitchOverview(db), args.platform, now))
        log(line);
      return 0;
    }
    const { command, platform, reason, whileRunning, maxUsdCents } = args;
    const done = await db.transaction((tx) =>
      platformSwitch(tx, {
        staffId: staff.staffId,
        reason,
        now,
        requestId: newId(),
        ...(command === 'exposure' ? { command, maxUsdCents } : { command, platform }),
        ...(command === 'seal' ? { whileRunning } : {}),
      }),
    );
    if (done.refused) return refuse(done.refused);
    // The command is committed: a state that cannot be read now does not make it a failure.
    const overview = await platformSwitchOverview(db).catch(() => null);
    for (const line of doneLines(args, done, overview, now)) log(line);
    if (overview) for (const line of overviewLines(overview, platform, now)) log(line);
    else error('the state now could not be read: run show');
    return 0;
  } catch (e) {
    if (e instanceof Error && e.message === 'ADS_CLOCK') {
      error(
        'ADS_CLOCK: the clock of this computer is more than 5 minutes off; nothing was written',
      );
    } else {
      // The code only: the text of a database error can hold a row.
      const code = typeof e?.code === 'string' ? e.code : (e?.name ?? 'unknown');
      error(`failed: ${code}; run show to see how everything stands`);
    }
    return 1;
  }
}

const entry = process.argv[1];
if (entry && realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url))) {
  process.exit(await runPlatformSwitch(process.argv.slice(2)));
}
