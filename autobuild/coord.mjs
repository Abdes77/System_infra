#!/usr/bin/env node
// The shared board of the build chains (autobuild/COORDINATION.md). Several Claude accounts
// ("chains") build in this repository at once and cannot message each other, so what they must
// agree on is kept in one small file, state.json, on the branch claude/coord: who builds which
// track, whose pull request lands in main next, what the owner ordered, which part numbers are
// taken. Everything else is read from git as it is: a track is merged when main has its
// autobuild/archive/<id>/ folder; the catalog of tracks is autobuild/tracks.json on main.
//
// A write is one commit pushed without force. If another chain pushed first, the push is refused,
// and the command reads the new state and tries again: two chains can never both get the same
// track, place in the lane or part number. The branch has no history in common with main and is
// never checked out: the working tree is not touched.
//
// Plain Node, no dependencies. It works on the repository of the folder it is run in, never on
// the one this file lies in. Run from the repository root: node autobuild/coord.mjs help
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

/**
 * A chain not heard from for this many hours is away. It is longer than any five-hour limit, so
 * the account is at its weekly limit or stopped; the chains that work take over what it left.
 */
export const AWAY_H = 6;
/** The pull request at the head of the lane may be moved to the back after this many hours. */
export const LANE_HOLD_H = 3;
/** Work of a silent chain waits for it when its account's weekly limit resets within this many hours. */
export const SOON_H = 12;
/** Build steps a track is counted with before it has a plan. */
const STEPS_GUESS = 10;
const CHAIN = /^[a-z][a-z0-9]{0,11}$/;
/** The owner's own conversations: they record orders and act on them, and are never a chain. */
const OWNER = 'owner';
const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
/**
 * The accounts, as the owner gave them on 22 December 2026: the chains each runs, when its weekly
 * limit resets (UTC), and how the ids of its sessions begin. An order of the owner changes them
 * (`account`).
 */
export const ACCOUNTS = {
  first: { chains: ['a'], reset: { day: 2, hour: 16 }, sessions: '016Vp' },
  second: { chains: ['b', 'e'], reset: { day: 4, hour: 21 }, sessions: '01LiN' },
  third: { chains: ['c', 'd'], reset: { day: 2, hour: 21 }, sessions: '01Mqr' },
};

export class Refused extends Error {}
const refuse = (message) => {
  throw new Refused(message);
};
const hours = (from, to) => (Date.parse(to) - Date.parse(from)) / 3_600_000;
const age = (from, to) => `${Math.max(0, hours(from, to)).toFixed(1)} h`;

export function emptyState() {
  return {
    version: 1,
    chains: {},
    homes: { tracks: {}, parts: {}, default: 'a' },
    claims: {},
    holds: {},
    lane: [],
    laneHeadSince: null,
    orders: [],
    parts: {},
    handed: {},
    accounts: structuredClone(ACCOUNTS),
  };
}

// ---------- reading the state ----------

export const homeOf = (state, track) =>
  state.homes.tracks[track.id] ?? state.homes.parts[String(track.part)] ?? state.homes.default;
const joined = (state, chain) => Boolean(state.chains[chain]?.beat);
/** Marked away until a time, by itself or by an order of the owner (an account at its weekly limit). */
const marked = (state, chain, now) => {
  const until = state.chains[chain]?.away?.until;
  return Boolean(until) && Date.parse(until) > Date.parse(now);
};
/** Working: heard from within AWAY_H hours and not marked away. */
export const live = (state, chain, now) =>
  joined(state, chain) &&
  !marked(state, chain, now) &&
  hours(state.chains[chain].beat, now) < AWAY_H;
/** The board knows where the chain stands: it joined, or it is marked away. */
const known = (state, chain, now) => joined(state, chain) || marked(state, chain, now);
export const accountOf = (state, chain) =>
  Object.keys(state.accounts ?? {}).find((name) => state.accounts[name].chains.includes(chain)) ??
  null;
/** The last and the next weekly reset of the chain's account, or null when none is known. */
export function resets(state, chain, now) {
  const reset = state.accounts?.[accountOf(state, chain)]?.reset;
  if (!reset) return null;
  const t = new Date(now);
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate(), reset.hour));
  last.setUTCDate(last.getUTCDate() - ((t.getUTCDay() - reset.day + 7) % 7));
  if (last > t) last.setUTCDate(last.getUTCDate() - 7);
  const next = new Date(last);
  next.setUTCDate(next.getUTCDate() + 7);
  return { last: last.toISOString(), next: next.toISOString() };
}
/**
 * Away and not expected back soon, so what it left may be taken: marked away; or silent while its
 * account's reset is more than SOON_H hours off and the last reset is AWAY_H hours or more behind
 * (it had its chance to come back).
 */
export function gone(state, chain, now) {
  if (!known(state, chain, now) || live(state, chain, now)) return false;
  if (marked(state, chain, now)) return true;
  const r = resets(state, chain, now);
  return !r || (hours(r.last, now) >= AWAY_H && hours(now, r.next) > SOON_H);
}
/** Why the work of a chain that is not working cannot be taken yet. */
const waitsFor = (state, chain, now) => {
  const r = resets(state, chain, now);
  return hours(now, r.next) <= SOON_H
    ? `its account's weekly limit resets in ${age(now, r.next)}`
    : `its account's weekly limit reset ${age(r.last, now)} ago and it has ${AWAY_H} h to come back`;
};
const holdOf = (state, track) => state.holds[track.id] ?? state.holds[`part:${track.part}`] ?? null;

/**
 * One row per track of the catalog. `view` is what git says: `catalog` (the tracks of
 * autobuild/tracks.json on main), `merged` (ids with an archive on main), `branches` (branch name
 * to the time of its last commit), `progress` (branch name to steps done and in all), `landed`
 * (branches whose head is in main), `now`.
 */
export function rows(state, view) {
  const lane = new Map(state.lane.filter((e) => e.track).map((e) => [e.track, e.branch]));
  return view.catalog.map((t) => {
    const claim = state.claims[t.id] ?? null;
    const unmerged = (t.needs ?? []).filter((n) => !view.merged.has(n));
    // A need that waits in the lane has passed its closing checks: work may start from its branch.
    const open = unmerged.filter((n) => !lane.has(n));
    const from = unmerged.filter((n) => lane.has(n)).map((n) => lane.get(n));
    const hold = holdOf(state, t);
    let status = 'free';
    if (view.merged.has(t.id)) status = 'merged';
    else if (lane.has(t.id)) status = 'lane';
    else if (claim) status = live(state, claim.chain, view.now) ? 'claimed' : 'stranded';
    else if (hold) status = 'held';
    else if (t.owner_answer) status = 'answer';
    else if (open.length) status = 'waiting';
    const branch = claim?.branch ?? state.handed[t.id]?.branch ?? t.branch;
    return {
      id: t.id,
      part: t.part,
      name: t.name,
      home: homeOf(state, t),
      claim,
      open,
      from,
      hold,
      status,
      branch,
      last: view.branches[branch] ?? null,
      progress: view.progress?.[branch] ?? null,
      answer: t.owner_answer ?? null,
      priority: t.priority ?? 9,
      steps: t.steps_estimate ?? STEPS_GUESS,
    };
  });
}

/**
 * Track id to the tracks of another chain that wait for it. A track that waits for nearly
 * everything (the last of all) says nothing about what is urgent and is left out.
 */
export function wantedBy(all) {
  const wanted = new Map();
  for (const r of all) {
    if (r.status === 'merged' || r.open.length > 8) continue;
    for (const need of r.open) {
      const n = all.find((x) => x.id === need);
      if (!n) continue;
      const owner = n.claim?.chain ?? n.home;
      const asker = r.claim?.chain ?? r.home;
      if (owner === asker) continue;
      if (!wanted.has(need)) wanted.set(need, { owner, by: [] });
      wanted.get(need).by.push(`${r.id} (${asker})`);
    }
  }
  return wanted;
}

/**
 * Refuses what a chain may not claim (throws `Refused`), and changes nothing. The one rule for
 * `claim` and for what `next` offers.
 */
function checkClaim(state, { chain, track, branch, early, order }, view) {
  const t = view.catalog.find((x) => x.id === track);
  if (!t) refuse(`${track} is not in the catalog (autobuild/tracks.json on main)`);
  if (view.merged.has(track)) refuse(`${track} is already in main`);
  const hold = holdOf(state, t);
  if (hold) refuse(`${track} is held by order ${hold.order}; the owner lifts it (unhold)`);
  if (t.owner_answer && order === undefined)
    refuse(
      `${track} waits for the owner's answer: ${t.owner_answer}. It starts with the order that answers it (--order <n>)`,
    );
  const cur = state.claims[track];
  const handed = state.handed[track];
  // Work another chain wrote is continued on a copy of its branch: a session of that chain that
  // wakes up (after its limit resets) then cannot collide with the new one.
  const copyOf = (old, whose) => {
    if (!branch || branch === old)
      refuse(
        `${track} has work of chain ${whose} on ${old}: continue it on a copy, --branch ${old}-${chain} (start that branch from ${old})`,
      );
  };
  if (cur && cur.chain !== chain) {
    const old = cur.branch ?? t.branch;
    if (order === undefined) {
      if (live(state, cur.chain, view.now))
        refuse(
          `${track} is claimed by chain ${cur.chain}, heard from ${age(state.chains[cur.chain].beat, view.now)} ago`,
        );
      if (!gone(state, cur.chain, view.now))
        refuse(
          `${track} is claimed by chain ${cur.chain}, which is silent, but ${waitsFor(state, cur.chain, view.now)}: its work waits for it`,
        );
      const last = view.branches[old];
      if (!marked(state, cur.chain, view.now) && last && hours(last, view.now) < AWAY_H)
        refuse(
          `${track} is claimed by chain ${cur.chain}; its branch had a commit ${age(last, view.now)} ago`,
        );
    }
    if (view.branches[old]) copyOf(old, cur.chain);
  }
  const row = rows(state, view).find((r) => r.id === track);
  if (!cur) {
    const home = homeOf(state, t);
    const base = handed?.branch ?? t.branch;
    if (home !== chain) {
      if (order === undefined) {
        if (!known(state, home, view.now))
          refuse(
            `${track} belongs to chain ${home}, which has not joined the board: an owner order is needed (--order <n>), or the owner marks it away (away ${home} --until <time> --order <n>)`,
          );
        if (live(state, home, view.now)) {
          const own = rows(state, view).filter((r) => r.home === chain && r.status === 'free');
          if (own.length)
            refuse(
              `${track} belongs to chain ${home}; start your own free tracks first: ${own
                .slice(0, 8)
                .map((r) => r.id)
                .join(', ')}`,
            );
        } else if (!gone(state, home, view.now))
          refuse(
            `${track} belongs to chain ${home}, which is silent, but ${waitsFor(state, home, view.now)}: its work waits for it`,
          );
      }
      if (view.branches[base]) copyOf(base, handed?.from ?? home);
    } else if (handed?.copy && view.branches[base]) copyOf(base, handed.from);
    if (row.open.length && !early)
      refuse(
        `${track} needs ${row.open.join(', ')} in main or in the lane first (--early starts it before that)`,
      );
  }
  return { cur, handed, row };
}

/**
 * What a chain may start now, best first: what another chain waits for; work an away chain left
 * at least half done; its own free tracks; the rest of what away chains left; and, only when
 * nothing of its own is free, free tracks of chains that are working. It offers only what
 * `claim` allows (`checkClaim`): nothing an order holds, whoever left it. `base` is set when the
 * work continues on a copy of a branch another chain wrote.
 */
export function next(state, view, chain) {
  const all = rows(state, view);
  const wanted = wantedBy(all);
  const away = (c) => gone(state, c, view.now);
  const ownFree = all.some((r) => r.status === 'free' && r.home === chain);
  const list = [];
  for (const r of all) {
    let kind = null;
    if (r.status === 'stranded' && r.claim.chain !== chain) {
      if (
        away(r.claim.chain) &&
        (marked(state, r.claim.chain, view.now) || !r.last || hours(r.last, view.now) >= AWAY_H)
      )
        kind = 'left';
    } else if (r.status === 'free') {
      if (r.home === chain) kind = 'own';
      else if (away(r.home)) kind = 'left';
      else if (live(state, r.home, view.now) && !ownFree) kind = 'help';
    }
    if (!kind) continue;
    const copy =
      Boolean(view.branches[r.branch]) && (kind !== 'own' || Boolean(state.handed[r.id]?.copy));
    const branch = copy ? `${r.branch}-${chain}` : r.branch;
    try {
      checkClaim(state, { chain, track: r.id, ...(copy ? { branch } : {}) }, view);
    } catch (error) {
      if (error instanceof Refused) continue;
      throw error;
    }
    const left = r.progress ? r.progress.total - r.progress.done : r.steps;
    const half = kind === 'left' && r.progress && r.progress.done * 2 >= r.progress.total;
    const group = wanted.has(r.id) ? 0 : half ? 1 : kind === 'own' ? 2 : kind === 'left' ? 3 : 4;
    list.push({
      id: r.id,
      kind,
      group,
      priority: r.priority,
      left,
      owner: r.claim?.chain ?? state.handed[r.id]?.from ?? r.home,
      from: r.from,
      branch,
      base: copy ? r.branch : null,
    });
  }
  return list.sort(
    (x, y) =>
      x.group - y.group || x.priority - y.priority || x.left - y.left || (x.id < y.id ? -1 : 1),
  );
}

// ---------- changing the state: each takes the state and returns what to print ----------

function touch(state, chain, now) {
  if (!CHAIN.test(chain ?? ''))
    refuse('name your chain with --chain (a short lower-case name: a, b, c)');
  if (chain === OWNER) return;
  // A chain that writes is working: a mark "away" ends here.
  const { away: _back, ...prev } = state.chains[chain] ?? {};
  state.chains[chain] = { ...prev, joined: prev.joined ?? now, beat: now };
}

/** Drops what git shows as finished: claims of merged tracks, landed pull requests of the lane. */
export function prune(state, view) {
  for (const id of Object.keys(state.claims)) if (view.merged.has(id)) delete state.claims[id];
  const head = state.lane[0]?.pr;
  state.lane = state.lane.filter(
    (e) => !(e.track ? view.merged.has(e.track) : view.landed.has(e.branch)),
  );
  if (state.lane[0]?.pr !== head) state.laneHeadSince = state.lane.length ? view.now : null;
}

const needOrder = (state, order) => {
  if (order !== undefined && !state.orders.some((o) => o.n === order))
    refuse(`there is no order ${order} (see: orders)`);
};

const describeAccount = (acc) =>
  `chain ${acc.chains.join(' and ')}${acc.reset ? `, weekly limit resets ${DAYS[acc.reset.day]} ${String(acc.reset.hour).padStart(2, '0')}:00 UTC` : ''}`;

const notOwner = (chain) => {
  if (chain === OWNER) refuse('this is a command of a chain: name the chain with --chain');
};

export const ops = {
  beat(state, { chain, slots }, view) {
    notOwner(chain);
    touch(state, chain, view.now);
    if (slots !== undefined) {
      if (!Number.isInteger(slots) || slots < 1 || slots > 60)
        refuse('--slots is the number of track sessions the chain runs at once');
      state.chains[chain].slots = slots;
    }
    return `chain ${chain} heard from at ${view.now}`;
  },

  // An account at its weekly limit: every chain that runs on it is named.
  away(state, { chain, targets, until, order }, view) {
    touch(state, chain, view.now);
    needOrder(state, order);
    if (!targets?.length || targets.some((t) => !CHAIN.test(t)))
      refuse('name the chains that are away');
    if (!until || Number.isNaN(Date.parse(until)) || Date.parse(until) <= Date.parse(view.now))
      refuse('say until when with --until <time>, for example 2026-12-22T16:00Z');
    if (order === undefined && targets.some((t) => t !== chain))
      refuse('only the chain itself or an owner order (--order <n>) marks a chain away');
    for (const target of targets)
      state.chains[target] = {
        ...(state.chains[target] ?? {}),
        away: {
          until: new Date(until).toISOString(),
          by: chain,
          ...(order !== undefined ? { order } : {}),
        },
      };
    return `away until ${new Date(until).toISOString()}: chain ${targets.join(', ')}; the chains that work take what was left`;
  },

  claim(state, { chain, track, session, branch, early, order }, view) {
    notOwner(chain);
    touch(state, chain, view.now);
    needOrder(state, order);
    const { cur, handed, row } = checkClaim(state, { chain, track, branch, early, order }, view);
    const mine = cur?.chain === chain ? cur : null;
    const on = branch ?? mine?.branch ?? (!cur && !handed?.copy ? handed?.branch : undefined);
    state.claims[track] = {
      chain,
      at: mine?.at ?? view.now,
      ...((session ?? mine?.session) ? { session: session ?? mine.session } : {}),
      ...(on ? { branch: on } : {}),
      ...(cur && !mine ? { from: cur.chain } : {}),
      ...(order !== undefined ? { order } : {}),
    };
    delete state.handed[track];
    const start = row.from.length
      ? `; a need waits in the lane: start from ${row.from.join(', ')}`
      : '';
    return cur && !mine
      ? `${track} taken over from chain ${cur.chain} by chain ${chain}${start}`
      : `${track} is chain ${chain}'s${start}`;
  },

  release(state, { chain, track, order }, view) {
    touch(state, chain, view.now);
    needOrder(state, order);
    const cur = state.claims[track];
    if (!cur) refuse(`${track} is not claimed`);
    if (cur.chain !== chain && order === undefined)
      refuse(`${track} is chain ${cur.chain}'s; only it or an owner order (--order <n>) frees it`);
    if (state.lane.some((e) => e.track === track))
      refuse(`${track} is in the lane; leave the lane first`);
    delete state.claims[track];
    return `${track} is free`;
  },

  join(state, { chain, pr, track, what, branch, deploy, repair }, view) {
    touch(state, chain, view.now);
    if (!Number.isInteger(pr) || pr < 1) refuse('give the pull request number');
    if (state.lane.some((e) => e.pr === pr)) refuse(`pull request ${pr} is already in the lane`);
    if (!deploy?.trim())
      refuse(
        'say what the merge does to the hosted app with --deploy "<every new variable, start-up check and migration>" or --deploy nothing',
      );
    let entry;
    if (track) {
      const t = view.catalog.find((x) => x.id === track);
      if (!t) refuse(`${track} is not in the catalog`);
      if (view.merged.has(track)) refuse(`${track} is already in main`);
      const claim = state.claims[track];
      if (claim?.chain !== chain) refuse(`${track} is not claimed by chain ${chain}: claim it first`);
      entry = { pr, track, branch: branch ?? claim.branch ?? t.branch };
    } else {
      if (!what?.trim() || !branch)
        refuse('a pull request that is not a track needs --what "<what it is>" and --branch <name>');
      entry = { pr, what: what.trim(), branch };
    }
    entry = { ...entry, chain, deploy: deploy.trim(), at: view.now, ...(repair ? { repair: true } : {}) };
    // A repair of a red main goes right behind the pull request that is landing.
    if (repair && state.lane.length > 1) {
      const behind = state.lane.findIndex((e, i) => i > 0 && !e.repair);
      state.lane.splice(behind === -1 ? state.lane.length : behind, 0, entry);
    } else state.lane.push(entry);
    if (state.lane.length === 1) state.laneHeadSince = view.now;
    const place = state.lane.indexOf(entry) + 1;
    return place === 1
      ? `pull request ${pr} is at the head of the lane: merge main into its branch now and land it`
      : `pull request ${pr} is number ${place} in the lane: do not merge main yet; wait for the head`;
  },

  leave(state, { chain, pr, order }, view) {
    touch(state, chain, view.now);
    needOrder(state, order);
    const i = state.lane.findIndex((e) => e.pr === pr);
    if (i === -1) refuse(`pull request ${pr} is not in the lane`);
    if (state.lane[i].chain !== chain && order === undefined)
      refuse(`pull request ${pr} is chain ${state.lane[i].chain}'s`);
    state.lane.splice(i, 1);
    if (i === 0) state.laneHeadSince = state.lane.length ? view.now : null;
    return `pull request ${pr} left the lane`;
  },

  skip(state, { chain, pr }, view) {
    touch(state, chain, view.now);
    const head = state.lane[0];
    if (!head || head.pr !== pr) refuse(`pull request ${pr} is not at the head of the lane`);
    if (state.lane.length === 1) refuse('nothing waits behind it');
    const held = hours(state.laneHeadSince ?? head.at, view.now);
    if (held < LANE_HOLD_H)
      refuse(
        `pull request ${pr} has been at the head for ${held.toFixed(1)} h; it may be moved after ${LANE_HOLD_H} h`,
      );
    state.lane.push(state.lane.shift());
    state.laneHeadSince = view.now;
    return `pull request ${pr} moved to the back; pull request ${state.lane[0].pr} is at the head`;
  },

  order(state, { chain, text, scope = 'all', feature }, view) {
    touch(state, chain, view.now);
    if (!text?.trim()) refuse("give the owner's words");
    if (scope !== 'all' && !CHAIN.test(scope)) refuse('--scope is all or one chain');
    const n = state.orders.length + 1;
    state.orders.push({
      n,
      at: view.now,
      by: chain,
      scope,
      kind: feature ? 'feature' : 'order',
      text: text.trim(),
    });
    if (chain !== OWNER) state.chains[chain].read = n;
    return `${feature ? 'feature request' : 'order'} ${n} recorded for ${scope === 'all' ? 'every chain' : `chain ${scope}`}`;
  },

  ack(state, { chain }, view) {
    notOwner(chain);
    touch(state, chain, view.now);
    state.chains[chain].read = state.orders.length;
    return `chain ${chain} has read orders up to ${state.orders.length}`;
  },

  hold(state, { chain, targets, order, lift }, view) {
    touch(state, chain, view.now);
    if (order === undefined) refuse('a hold is set and lifted only by an owner order (--order <n>)');
    needOrder(state, order);
    if (!targets?.length) refuse('name tracks or parts (T14E, part:14)');
    for (const target of targets) {
      const part = /^part:(\d+)$/.exec(target);
      if (!part && !view.catalog.some((t) => t.id === target))
        refuse(`${target} is neither a track of the catalog nor part:<number>`);
      if (lift) delete state.holds[target];
      else state.holds[target] = { order, by: chain, at: view.now };
    }
    return `${lift ? 'lifted' : 'held'} by order ${order}: ${targets.join(', ')}`;
  },

  // Passes tracks or whole parts to another chain. A track the chain itself was building goes
  // with its branch (the chain stops its session and pushes first); one moved by an order while
  // its builder may still wake up is continued on a copy.
  home(state, { chain, targets, to, order }, view) {
    touch(state, chain, view.now);
    needOrder(state, order);
    if (!CHAIN.test(to ?? '') || to === OWNER) refuse('name the chain that gets them with --to');
    if (!targets?.length) refuse('name tracks or parts (T14E, part:14)');
    for (const target of targets) {
      const part = /^part:(\d+)$/.exec(target);
      const t = view.catalog.find((x) => x.id === target);
      if (!part && !t) refuse(`${target} is neither a track of the catalog nor part:<number>`);
      if (part) {
        const from = state.homes.parts[part[1]] ?? state.homes.default;
        if (from !== chain && order === undefined)
          refuse(`${target} belongs to chain ${from}; only it or an owner order moves it`);
        state.homes.parts[part[1]] = to;
        continue;
      }
      if (view.merged.has(target)) refuse(`${target} is already in main`);
      if (state.lane.some((e) => e.track === target)) refuse(`${target} is in the lane`);
      const cur = state.claims[target];
      const from = cur?.chain ?? homeOf(state, t);
      if (from !== chain && order === undefined)
        refuse(`${target} belongs to chain ${from}; only it or an owner order moves it`);
      const branch = cur?.branch ?? state.handed[target]?.branch ?? t.branch;
      state.homes.tracks[target] = to;
      if (from === chain) delete state.claims[target];
      if (to !== from && view.branches[branch])
        state.handed[target] = {
          from,
          branch,
          at: view.now,
          ...(from === chain ? {} : { copy: true }),
        };
    }
    return `now chain ${to}'s: ${targets.join(', ')}`;
  },

  // Which chains an account runs and when its weekly limit resets: the owner's word only.
  account(state, { chain, name, chains, reset, sessions, order }, view) {
    touch(state, chain, view.now);
    if (order === undefined) refuse('an account is changed only by an owner order (--order <n>)');
    needOrder(state, order);
    if (!CHAIN.test(name ?? '')) refuse('name the account (first, second, third)');
    const acc = { ...(state.accounts[name] ?? { chains: [] }) };
    if (chains !== undefined) {
      const list = chains.split(',').map((c) => c.trim());
      if (!list.length || list.some((c) => !CHAIN.test(c) || c === OWNER))
        refuse('--chains is a list of chain names: b,e');
      for (const other of Object.keys(state.accounts))
        if (other !== name)
          state.accounts[other].chains = state.accounts[other].chains.filter(
            (c) => !list.includes(c),
          );
      acc.chains = list;
    }
    if (reset !== undefined) {
      const m = /^(sun|mon|tue|wed|thu|fri|sat) ([01]?\d|2[0-3]):00$/.exec(reset.toLowerCase());
      if (!m) refuse('--reset is a day and a full hour in UTC: "tue 16:00"');
      acc.reset = { day: DAYS.indexOf(m[1]), hour: Number(m[2]) };
    }
    if (sessions !== undefined) acc.sessions = sessions;
    state.accounts[name] = acc;
    return `account ${name}: ${describeAccount(acc)}`;
  },

  part(state, { chain, name, order }, view) {
    notOwner(chain);
    touch(state, chain, view.now);
    needOrder(state, order);
    if (!name?.trim()) refuse('give the part a name');
    const used = [...view.catalog.map((t) => Number(t.part)), ...Object.keys(state.parts).map(Number)];
    const n = Math.max(0, ...used.filter(Number.isFinite)) + 1;
    state.parts[n] = {
      name: name.trim(),
      by: chain,
      at: view.now,
      ...(order !== undefined ? { order } : {}),
    };
    state.homes.parts[String(n)] = chain;
    return `part ${n} is "${name.trim()}" (migrations ${n}00 to ${n}99, design docs/design/part-${n}.md), chain ${chain}'s until handed on`;
  },
};

/** The first state: homes from the catalog (the owner's split of 17 December 2026), chain C's parts, chain D's and chain E's. */
export function seed(view, parts = {}) {
  const state = emptyState();
  for (const t of view.catalog) if (t.owner === 'chain-b') state.homes.tracks[t.id] = 'b';
  for (const p of [14, 15, 16, 17, 18]) state.homes.parts[String(p)] = 'c';
  state.homes.parts['40'] = 'd';
  state.homes.parts['41'] = 'e';
  state.parts = structuredClone(parts);
  return state;
}

// ---------- printing ----------

export function board(state, view) {
  const all = rows(state, view);
  const out = [`Board at ${view.now}${view.main ? `, main ${view.main}` : ''}`, '', 'Chains'];
  const names = [
    ...new Set([...Object.keys(state.chains), ...all.map((r) => r.home), 'a', 'b', 'c', 'd', 'e']),
  ].sort();
  const running = (c) => all.filter((r) => r.status === 'claimed' && r.claim.chain === c).length;
  for (const c of names) {
    const info = state.chains[c] ?? {};
    let line = 'has not joined the board';
    if (marked(state, c, view.now))
      line = `away until ${info.away.until.slice(0, 16)}Z${info.away.order ? ` (order ${info.away.order})` : ''}: the others take what it left`;
    else if (info.beat)
      line = `heard from ${age(info.beat, view.now)} ago${live(state, c, view.now) ? '' : gone(state, c, view.now) ? ` (silent over ${AWAY_H} h, so away: the others take what it left)` : ` (silent over ${AWAY_H} h, but ${waitsFor(state, c, view.now)}: its work waits for it)`}`;
    if (info.beat) line += `; orders read ${info.read ?? 0} of ${state.orders.length}`;
    if (info.slots && live(state, c, view.now))
      line += `; ${running(c)} of ${info.slots} places busy`;
    out.push(`  ${c}  ${line}`);
  }
  const accounts = Object.entries(state.accounts ?? {});
  if (accounts.length) {
    out.push('', 'Accounts (a weekly limit stops every chain of the account until its reset)');
    for (const [name, acc] of accounts) {
      const r = acc.chains.length ? resets(state, acc.chains[0], view.now) : null;
      out.push(`  ${name}  ${describeAccount(acc)}${r ? `, next in ${age(view.now, r.next)}` : ''}`);
    }
  }
  const idle = names
    .filter((c) => live(state, c, view.now) && state.chains[c].slots > running(c))
    .map((c) => [c, state.chains[c].slots - running(c), next(state, view, c)]);
  if (idle.length) {
    out.push('', 'Idle places (a chain that works never keeps one while something can start)');
    for (const [c, n, can] of idle)
      out.push(
        `  chain ${c}: ${n} idle; ${can.length ? `can start ${can.slice(0, 8).map((x) => (x.base ? `${x.id} (left by ${x.owner}, on a copy)` : x.kind === 'help' ? `${x.id} (of ${x.owner})` : x.id)).join(', ')}${can.length > 8 ? ` and ${can.length - 8} more` : ''}` : 'nothing can start: everything left waits for a need'}`,
      );
  }
  out.push('', 'Lane into main (one pull request lands at a time)');
  if (!state.lane.length) out.push('  empty');
  state.lane.forEach((e, i) => {
    const head = i === 0 ? `, at the head for ${age(state.laneHeadSince ?? e.at, view.now)}` : '';
    out.push(
      `  ${i + 1}. pull request ${e.pr}  ${e.track ?? e.what}  chain ${e.chain}${e.repair ? '  repair' : ''}${head}  deploy: ${e.deploy}`,
    );
  });
  out.push('', `Orders of the owner: ${state.orders.length}`);
  for (const o of state.orders.slice(-5))
    out.push(`  ${o.n}. ${o.at.slice(0, 16)}Z  to ${o.scope}  via ${o.by}  ${o.kind === 'feature' ? '[feature] ' : ''}${o.text}`);
  const asked = state.orders.filter(
    (o) => o.kind === 'feature' && !Object.values(state.parts).some((p) => p.order === o.n),
  );
  const undesigned = Object.entries(state.parts).filter(
    ([n]) => !view.catalog.some((t) => Number(t.part) === Number(n)),
  );
  if (asked.length || undesigned.length) {
    out.push('', 'Features asked for that are not yet tracks');
    for (const o of asked) out.push(`  order ${o.n}: no part yet: ${o.text}`);
    for (const [n, p] of undesigned)
      out.push(`  part ${n} (${p.name}), chain ${state.homes.parts[n] ?? p.by}: no track in the catalog yet`);
  }
  const wanted = wantedBy(all);
  if (wanted.size) {
    out.push('', 'Wanted by another chain (build these first)');
    for (const [id, w] of [...wanted].sort((x, y) => y[1].by.length - x[1].by.length))
      out.push(`  ${id}  chain ${w.owner}  waited for by ${w.by.join(', ')}`);
  }
  for (const c of names) {
    const mine = all.filter((r) => (r.claim?.chain ?? r.home) === c && r.status !== 'merged');
    if (!mine.length) continue;
    const count = (s) => mine.filter((r) => r.status === s).length;
    out.push(
      '',
      `Chain ${c}: ${count('claimed')} claimed, ${count('stranded')} left behind, ${count('lane')} in the lane, ${count('free')} free to start, ${count('waiting')} waiting, ${count('held') + count('answer')} held or waiting for the owner`,
    );
    for (const r of mine) {
      const steps = r.progress ? `${r.progress.done}/${r.progress.total} steps; ` : '';
      const last = r.last ? `last commit ${age(r.last, view.now)} ago` : 'no branch yet';
      let detail = '';
      if (r.status === 'claimed' || r.status === 'lane')
        detail = `${r.claim?.from ? `taken over from ${r.claim.from}; ` : ''}${steps}${last}`;
      else if (r.status === 'stranded')
        detail = `${steps}${last}; its chain is away${r.hold ? `; held by order ${r.hold.order}` : ''}`;
      else if (r.status === 'held') detail = `order ${r.hold.order}`;
      else if (r.status === 'answer') detail = `waits for the owner's answer: ${r.answer}`;
      else if (r.status === 'waiting')
        detail = `needs ${r.open.slice(0, 8).join(', ')}${r.open.length > 8 ? ` and ${r.open.length - 8} more` : ''}`;
      else if (state.handed[r.id])
        detail = `passed on by chain ${state.handed[r.id].from}; ${steps}${last}`;
      else if (r.last) detail = `not claimed; ${steps}${last}`;
      out.push(`  ${r.id.padEnd(6)} ${r.status.padEnd(8)} ${detail}`);
    }
  }
  const done = all.filter((r) => r.status === 'merged').length;
  out.push('', `In main: ${done} of ${all.length} tracks`);
  return out.join('\n');
}

/** Steps of a track that are still to build: from its run when it has one, else its estimate. */
const stepsLeft = (r) =>
  r.status === 'merged' ? 0 : r.progress ? Math.max(0, r.progress.total - r.progress.done) : r.steps;

/**
 * What is left, per part and per account, in build steps and in weeks of one account's weekly
 * usage. `view.parts` is autobuild/tracks/parts.json on main: the names of the parts and how
 * many steps one week of one account's usage has built (`usage.steps_per_week`, with the range
 * it was measured in).
 */
export function progress(state, view) {
  const all = rows(state, view);
  const usage = view.parts?.usage ?? {};
  const per = usage.steps_per_week ?? null;
  const weeks = (steps, rate = per) => (rate ? steps / rate : null);
  const sum = (list) => list.reduce((n, r) => n + stepsLeft(r), 0);
  const group = (list) => ({
    tracks: list.length,
    merged: list.filter((r) => r.status === 'merged').length,
    building: list.filter((r) => r.status === 'claimed' || r.status === 'lane' || r.progress).filter(
      (r) => r.status !== 'merged',
    ).length,
    waitingForOwner: list.filter((r) => r.status === 'answer' || r.status === 'held').length,
    stepsLeft: sum(list),
    weeks: weeks(sum(list)),
  });
  const partNumbers = [...new Set(all.map((r) => Number(r.part)))].sort((x, y) => x - y);
  const parts = partNumbers.map((n) => ({
    part: n,
    name: view.parts?.names?.[String(n)] ?? `part ${n}`,
    ...group(all.filter((r) => Number(r.part) === n)),
  }));
  const accounts = Object.entries(state.accounts ?? {}).map(([name, acc]) => {
    const mine = all.filter((r) => acc.chains.includes(r.claim?.chain ?? r.home));
    const r = acc.chains.length ? resets(state, acc.chains[0], view.now) : null;
    return {
      account: name,
      chains: acc.chains,
      working: acc.chains.some((c) => live(state, c, view.now)),
      nextReset: r?.next ?? null,
      ...group(mine),
    };
  });
  const total = group(all);
  const waiting = all
    .filter((r) => r.status === 'answer' || r.status === 'held')
    .map((r) => ({
      id: r.id,
      part: r.part,
      steps: stepsLeft(r),
      why: r.answer ?? `held by order ${r.hold.order}`,
    }));
  return {
    now: view.now,
    main: view.main ?? null,
    usage: { ...usage, steps_per_week: per },
    parts,
    accounts,
    total: {
      ...total,
      weeksLow: weeks(total.stepsLeft, usage.high ?? per),
      weeksHigh: weeks(total.stepsLeft, usage.low ?? per),
    },
    waiting,
    screens: screensOf(view.screens),
  };
}

/** Lines to convert and lines that stay in the allow file of the blocks-first check, or null. */
function screensOf(file) {
  if (!Array.isArray(file?.lines)) return null;
  return {
    convert: file.lines.filter((l) => typeof l?.track === 'string' && l.track !== '').length,
    stay: file.lines.filter((l) => l?.stays === true).length,
  };
}

/**
 * Steps finished per account in each week between two resets of its limit. A week in which the
 * account ran into its weekly limit shows what one week of usage builds.
 */
export function measure(state, history, now) {
  const weeks = new Map();
  for (const step of history) {
    const acc = state.accounts?.[step.account];
    if (!acc?.reset || !acc.chains.length) continue;
    const start = resets(state, acc.chains[0], step.at).last;
    const key = `${step.account} ${start}`;
    const w = weeks.get(key) ?? { account: step.account, start, steps: 0, first: step.at, last: step.at };
    w.steps += 1;
    if (step.at < w.first) w.first = step.at;
    if (step.at > w.last) w.last = step.at;
    weeks.set(key, w);
  }
  const out = [
    `Steps finished per account and week of its limit, at ${now.slice(0, 16)}Z`,
    'A week that ended at the weekly limit shows what one week of usage builds; put that figure in autobuild/tracks/parts.json.',
    '',
  ];
  for (const w of [...weeks.values()].sort((x, y) => (x.start < y.start ? -1 : x.start > y.start ? 1 : x.account < y.account ? -1 : 1)))
    out.push(
      `  week from ${w.start.slice(0, 16)}Z  account ${w.account.padEnd(7)} ${String(w.steps).padStart(4)} steps, first ${w.first.slice(0, 16)}Z, last ${w.last.slice(0, 16)}Z`,
    );
  return out.join('\n');
}

const wk = (n) => (n === null ? 'n/a' : n === 0 ? '0' : n < 0.995 ? n.toFixed(2) : n.toFixed(1));

/** The progress as the owner reads it. */
export function progressText(state, view) {
  const p = progress(state, view);
  const accountsN = p.accounts.length || 1;
  const out = [`Progress at ${p.now.slice(0, 16)}Z${p.main ? `, main ${p.main}` : ''}`, ''];
  out.push(
    p.usage.steps_per_week
      ? `Unit: one week of one account's usage builds about ${p.usage.steps_per_week} steps${p.usage.low ? ` (${p.usage.low} to ${p.usage.high})` : ''}. ${p.usage.measured ?? ''}`.trim()
      : 'No usage figure in autobuild/tracks/parts.json: weeks cannot be given.',
    '',
    `In main: ${p.total.merged} of ${p.total.tracks} tracks. Left: ${p.total.stepsLeft} steps, about ${wk(p.total.weeks)} weeks of one account's usage (${wk(p.total.weeksLow)} to ${wk(p.total.weeksHigh)}).`,
    ...(p.screens
      ? [`Hand-coded screens: ${p.screens.convert} to convert, ${p.screens.stay} stay`]
      : []),
    `With ${accountsN} accounts at full speed: about ${wk(p.total.weeks === null ? null : p.total.weeks / accountsN)} calendar weeks, if each uses its whole weekly allowance and no track waits long for another.`,
    '',
    'Part  Name                                         Tracks  In main  Building  Steps left  Weeks',
  );
  for (const x of p.parts)
    out.push(
      `${String(x.part).padStart(4)}  ${x.name.slice(0, 43).padEnd(43)}  ${String(x.tracks).padStart(6)}  ${String(x.merged).padStart(7)}  ${String(x.building).padStart(8)}  ${String(x.stepsLeft).padStart(10)}  ${wk(x.weeks).padStart(5)}`,
    );
  out.push('', 'By account (what its chains hold or have as home)');
  for (const a of p.accounts)
    out.push(
      `  ${a.account.padEnd(7)} chain ${a.chains.join(' and ').padEnd(7)}  ${String(a.stepsLeft).padStart(5)} steps left, ${wk(a.weeks)} weeks of its usage; ${a.building} tracks being built; ${a.working ? 'working' : 'not heard from on the board'}; weekly limit resets ${a.nextReset ? `${a.nextReset.slice(0, 16)}Z` : 'unknown'}`,
    );
  if (p.waiting.length) {
    out.push('', "Waiting for the owner (not started until the answer or the order arrives)");
    for (const w of p.waiting) out.push(`  ${w.id.padEnd(7)} part ${w.part}, ${w.steps} steps: ${w.why}`);
  }
  const uncut = Object.entries(state.parts).filter(
    ([n]) => !view.catalog.some((t) => Number(t.part) === Number(n)),
  );
  out.push(
    '',
    `Not counted: ${uncut.map(([n, x]) => `part ${n} (${x.name}), which has no tracks in main yet; `).join('')}screens put off until the mock-ups (autobuild/UI_DEFERRED.md); the owner's own list (docs/HUMAN_TODO.md).`,
    'A track without a plan counts with its estimate; a step that fails and is built again costs more than one step.',
  );
  return out.join('\n');
}

/** What people see when they open the branch on GitHub. */
export function readme(state) {
  const out = [
    '# Shared board of the build chains',
    '',
    'Written by `node autobuild/coord.mjs` (rules: `autobuild/COORDINATION.md` on `main`). Do not edit by hand.',
    '',
    "## The owner's orders (newest first)",
    '',
  ];
  if (!state.orders.length) out.push('None yet.');
  for (const o of [...state.orders].reverse())
    out.push(`${o.n}. ${o.at.slice(0, 16)}Z, to ${o.scope}, heard by chain ${o.by}${o.kind === 'feature' ? ', feature request' : ''}: ${o.text}`);
  out.push('', '## Lane into main', '');
  if (!state.lane.length) out.push('Empty.');
  state.lane.forEach((e, i) =>
    out.push(`${i + 1}. Pull request ${e.pr}, ${e.track ?? e.what}, chain ${e.chain}. Deploy: ${e.deploy}`),
  );
  out.push('', '## Who builds what', '');
  const claims = Object.entries(state.claims).sort();
  if (!claims.length) out.push('Nothing claimed.');
  for (const [id, c] of claims) out.push(`- ${id}: chain ${c.chain}, since ${c.at.slice(0, 16)}Z`);
  out.push('', '## Chains', '');
  for (const [c, info] of Object.entries(state.chains).sort())
    out.push(
      `- ${c}: ${info.beat ? `last heard from ${info.beat.slice(0, 16)}Z, orders read ${info.read ?? 0} of ${state.orders.length}` : 'has not joined'}${info.away ? `; marked away until ${info.away.until.slice(0, 16)}Z` : ''}${info.slots ? `; ${info.slots} places` : ''}`,
    );
  const holds = Object.entries(state.holds);
  if (holds.length) {
    out.push('', '## Held by the owner', '');
    for (const [target, h] of holds.sort()) out.push(`- ${target}: order ${h.order}`);
  }
  const parts = Object.entries(state.parts);
  if (parts.length) {
    out.push('', '## Part numbers given out', '');
    for (const [n, p] of parts) out.push(`- ${n}: ${p.name}`);
  }
  return `${out.join('\n')}\n`;
}

// ---------- git ----------

/** The state branch of the repository at `root`, read and written without a checkout. */
export function store(root, { remote = 'origin', branch = 'claude/coord' } = {}) {
  const ref = `refs/remotes/${remote}/${branch}`;
  // The board is read through a pipe, and node cuts a pipe off at 1 MiB unless told otherwise.
  const maxBuffer = 64 * 1024 * 1024;
  const git = (args, input, env = process.env) =>
    spawnSync('git', args, { cwd: root, encoding: 'utf8', input, env, maxBuffer });
  // A commit needs a name; a container without one configured still writes the board.
  const named = git(['config', 'user.email']).status === 0;
  const env = { ...process.env };
  if (!named)
    for (const who of ['AUTHOR', 'COMMITTER']) {
      env[`GIT_${who}_NAME`] ??= 'coord';
      env[`GIT_${who}_EMAIL`] ??= 'coord@localhost';
    }
  const run = (args, input) => {
    const r = git(args, input, env);
    // What node itself says (a cut-off pipe, no git) stands in no stderr.
    const err = [(r.stderr ?? '').trim(), r.error?.message].filter(Boolean).join(' ');
    return { ok: r.status === 0, out: (r.stdout ?? '').trim(), err };
  };
  const must = (args, input) => {
    const r = run(args, input);
    if (!r.ok) throw new Error(`git ${args.join(' ')}: ${r.err}`);
    return r.out;
  };
  // One fetch serves a command: the board's branch and every other branch, also in a clone that
  // was made to follow only one.
  let fresh = false;
  const sync = () => {
    const r = run(['fetch', '--quiet', '--prune', remote, `+refs/heads/*:refs/remotes/${remote}/*`]);
    if (!r.ok) throw new Error(`cannot reach ${remote}: ${r.err}`);
  };
  return {
    run,
    /** `{ parent, state }`, or `{ parent: null, state: null }` when the branch does not exist. */
    read() {
      sync();
      fresh = true;
      const head = run(['rev-parse', '--verify', '--quiet', ref]);
      if (!head.ok) return { parent: null, state: null };
      return { parent: head.out, state: JSON.parse(must(['show', `${head.out}:state.json`])) };
    },
    /** One commit on top of `parent`, pushed without force. False when another chain pushed first. */
    write(parent, state, message) {
      const blob = (text) => must(['hash-object', '-w', '--stdin'], text);
      const tree = must(
        ['mktree'],
        `100644 blob ${blob(readme(state))}\tREADME.md\n100644 blob ${blob(`${JSON.stringify(state, null, 1)}\n`)}\tstate.json\n`,
      );
      const commit = must(['commit-tree', tree, ...(parent ? ['-p', parent] : []), '-m', message]);
      const pushed = run(['push', '--quiet', remote, `${commit}:refs/heads/${branch}`]);
      if (pushed.ok) return true;
      // Refused because the branch moved: the caller reads again. Anything else is an error to see.
      if (/rejected|fetch first|non-fast-forward/.test(pushed.err)) return false;
      throw new Error(`the board could not be pushed to ${remote}/${branch}: ${pushed.err}`);
    },
    /**
     * Every finished step with its time and the account that ran its track, from the archives on
     * main and the track branches: what `measure` counts.
     */
    history(state) {
      const main = `${remote}/main`;
      const steps = new Map();
      const take = (spec) => {
        const r = run(['show', spec]);
        if (!r.ok) return;
        let s;
        try {
          s = JSON.parse(r.out);
        } catch {
          return;
        }
        const account =
          Object.keys(state.accounts ?? {}).find(
            (name) => state.accounts[name].sessions && String(s.runner ?? '').startsWith(state.accounts[name].sessions),
          ) ?? 'unknown';
        for (const [id, step] of Object.entries(s.steps ?? {}))
          if (step.status === 'done' && step.done_at && !steps.has(id))
            steps.set(id, { at: step.done_at, account });
      };
      for (const dir of must(['ls-tree', '--name-only', main, 'autobuild/archive/']).split('\n'))
        if (dir) take(`${main}:${dir}/state.json`);
      const heads = must(['for-each-ref', '--format=%(refname:short)', `refs/remotes/${remote}`]);
      for (const ref of heads.split('\n')) if (ref) take(`${ref}:autobuild/state.json`);
      return [...steps.values()];
    },
    /** What git says about the tracks: see `rows`. */
    view(state, now = new Date().toISOString()) {
      if (!fresh) sync();
      fresh = false;
      const main = `${remote}/main`;
      const catalog = JSON.parse(must(['show', `${main}:autobuild/tracks.json`])).tracks;
      // Parts designed after 20 December 2026 keep their tracks in a file of their own, so two
      // chains never edit the same list: autobuild/tracks/part-<NN>.json.
      const extra = run(['ls-tree', '--name-only', main, 'autobuild/tracks/']);
      let parts = null;
      for (const path of extra.ok ? extra.out.split('\n').filter(Boolean) : []) {
        const file = path.split('/').pop();
        if (file === 'parts.json') parts = JSON.parse(must(['show', `${main}:${path}`]));
        if (!/^part-\d+\.json$/.test(file)) continue;
        for (const t of JSON.parse(must(['show', `${main}:${path}`])).tracks)
          if (!catalog.some((x) => x.id === t.id)) catalog.push(t);
      }
      const merged = new Set(
        must(['ls-tree', '--name-only', main, 'autobuild/archive/'])
          .split('\n')
          .map((p) => p.split('/').pop()),
      );
      const branches = {};
      const heads = must(['for-each-ref', '--format=%(refname:short) %(committerdate:iso-strict)', `refs/remotes/${remote}`]);
      for (const line of heads.split('\n')) {
        const [name, at] = line.split(' ');
        if (name && at) branches[name.slice(remote.length + 1)] = new Date(at).toISOString();
      }
      // Steps done and in all, for the branches of the tracks that are not in main yet.
      const json = (spec) => {
        const r = run(['show', spec]);
        try {
          return r.ok ? JSON.parse(r.out) : null;
        } catch {
          return null;
        }
      };
      const progress = {};
      for (const t of catalog) {
        if (merged.has(t.id)) continue;
        const b = state?.claims?.[t.id]?.branch ?? state?.handed?.[t.id]?.branch ?? t.branch;
        if (!branches[b]) continue;
        const plan = json(`${remote}/${b}:autobuild/plan.json`);
        const run_ = plan && json(`${remote}/${b}:autobuild/state.json`);
        if (Array.isArray(plan?.steps) && run_?.steps)
          progress[b] = {
            done: Object.values(run_.steps).filter((x) => x.status === 'done').length,
            total: plan.steps.length,
          };
      }
      const landed = new Set();
      for (const e of state?.lane ?? [])
        if (!e.track && run(['merge-base', '--is-ancestor', `${remote}/${e.branch}`, main]).ok)
          landed.add(e.branch);
      return {
        now,
        catalog,
        screens: json(`${main}:tools/checks/blocks-first-allow.json`),
        merged,
        branches,
        progress,
        landed,
        parts,
        main: must(['rev-parse', '--short', main]),
      };
    },
  };
}

/** The board as it is, or as it starts when no chain has written yet. */
export function load(repo, now) {
  const { parent, state: stored } = repo.read();
  const view = repo.view(stored, now);
  const state = stored ? { ...emptyState(), ...stored } : seed(view, KNOWN_PARTS);
  prune(state, view);
  return { parent, state, view };
}

/**
 * Reads, changes and pushes; when another chain pushed first, reads again and repeats. The first
 * write of all creates the branch.
 */
export function change(repo, op, args, now) {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const { parent, state, view } = load(repo, now);
    const said = ops[op](state, args, view);
    if (repo.write(parent, state, `${op}: ${said}`)) return said;
  }
  throw new Error('the board kept changing; run the command again');
}

// ---------- command line ----------

const HELP = `node autobuild/coord.mjs <command>   (rules: autobuild/COORDINATION.md)

  board [--json]                      where everything is; changes nothing
  progress [--json]                   what is left, per part and per account, in build steps and
                                      in weeks of one account's usage; changes nothing
  measure                             steps finished per account and week of its limit
  beat --chain <c> [--slots <n>]      "this chain works"; at every check-in (the first one joins);
                                      --slots: how many track sessions it runs at once
  next --chain <c>                    what the chain may start now, best first; changes nothing
  away <chain>... --until <time> --chain <c> [--order <n>]
                                      these chains' account is at its weekly limit until then:
                                      the others take what they left (a chain's next command
                                      ends it)
  claim <track> --chain <c> [--session <id>] [--branch <name>] [--early] [--order <n>]
  release <track> --chain <c>
  lane                                the lane into main; changes nothing
  lane join <pr> --chain <c> --track <id> --deploy "<text or nothing>" [--repair]
  lane join <pr> --chain <c> --what "<text>" --branch <name> --deploy "<text or nothing>"
  lane leave <pr> --chain <c>
  lane skip <pr> --chain <c>          the head has not landed in ${LANE_HOLD_H} h: to the back
  order "<the owner's words>" --chain <c> [--scope all|<chain>] [--feature]
  orders [--chain <c> --ack]          every order; --ack marks them read by the chain
  hold <track|part:NN>... --chain <c> --order <n>      unhold the same way
  pass <track|part:NN>... --to <chain> --chain <c> [--order <n>]
                                      hands tracks or parts to another chain
  part "<name>" --chain <c> [--order <n>]              the next free part number
  account <name> [--chains b,e] [--reset "tue 16:00"] --chain <c> --order <n>
                                      which chains an account runs, when its weekly limit resets

A conversation of the owner that is not a chain uses --chain owner: it records orders and acts
on them (--order <n>), and is never counted as a chain.

The first command that writes creates the board (branch claude/coord).`;

export function parse(argv) {
  const flags = {};
  const words = [];
  const bare = new Set(['json', 'early', 'repair', 'feature', 'ack']);
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (!a.startsWith('--')) words.push(a);
    else if (bare.has(a.slice(2))) flags[a.slice(2)] = true;
    else {
      i += 1;
      if (argv[i] === undefined) refuse(`${a} needs a value`);
      flags[a.slice(2)] = argv[i];
    }
  }
  for (const k of ['order', 'pr', 'slots'])
    if (flags[k] !== undefined) {
      flags[k] = Number(flags[k]);
      if (!Number.isInteger(flags[k])) refuse(`--${k} takes a number`);
    }
  return { words, flags };
}

// Parts designed before the board existed, in branches that are not in main yet.
const KNOWN_PARTS = {
  39: { name: 'Lead finding (design in pull request 50)', by: 'a', at: '2026-12-16T11:38:40.000Z' },
  40: {
    name: 'Switching in: imports from platforms, files and documents (design in pull request 98)',
    by: 'd',
    at: '2026-12-21T15:59:49.000Z',
  },
};

export function cli(argv, root, print = console.log) {
  const { words, flags } = parse(argv);
  const [command, ...rest] = words;
  const repo = store(root, {
    remote: process.env.COORD_REMOTE ?? 'origin',
    branch: process.env.COORD_BRANCH ?? 'claude/coord',
  });
  const run = (op, args) => print(change(repo, op, { chain: flags.chain, order: flags.order, ...args }));
  const show = (render) => {
    const { state, view } = load(repo);
    print(render(state, view));
  };
  switch (command) {
    case 'board':
      return show((state, view) =>
        flags.json ? JSON.stringify({ state, rows: rows(state, view) }, null, 1) : board(state, view),
      );
    case 'progress':
      return show((state, view) =>
        flags.json ? JSON.stringify(progress(state, view), null, 1) : progressText(state, view),
      );
    case 'measure':
      return show((state, view) => measure(state, repo.history(state), view.now));
    case 'account':
      return run('account', { name: rest[0], chains: flags.chains, reset: flags.reset, sessions: flags.sessions });
    case 'beat':
      return run('beat', { slots: flags.slots });
    case 'away':
      return run('away', { targets: rest, until: flags.until });
    case 'next':
      return show((state, view) => {
        if (!CHAIN.test(flags.chain ?? '')) refuse('name your chain with --chain');
        const can = next(state, view, flags.chain);
        if (!can.length) return 'nothing can start now: everything left waits for a need';
        return can
          .map(
            (x) =>
              `${x.id.padEnd(6)} ${x.kind === 'own' ? 'own' : x.kind === 'left' ? `left by ${x.owner}` : `of ${x.owner}`}${x.base ? `  on a copy: --branch ${x.branch} (from ${x.base})` : ''}${x.from.length ? `  start from ${x.from.join(', ')}` : ''}`,
          )
          .join('\n');
      });
    case 'claim':
      return run('claim', { track: rest[0], session: flags.session, branch: flags.branch, early: flags.early });
    case 'release':
      return run('release', { track: rest[0] });
    case 'lane': {
      const pr = Number(rest[1]);
      if (rest[0] === 'join')
        return run('join', { pr, track: flags.track, what: flags.what, branch: flags.branch, deploy: flags.deploy, repair: flags.repair });
      if (rest[0] === 'leave') return run('leave', { pr });
      if (rest[0] === 'skip') return run('skip', { pr });
      if (rest[0]) refuse(`lane ${rest[0]}: not a command`);
      return show((state, view) => board(state, view).split('\n\n').find((s) => s.startsWith('Lane')));
    }
    case 'order':
      return run('order', { text: rest.join(' '), scope: flags.scope, feature: flags.feature });
    case 'orders': {
      if (flags.ack) run('ack', {});
      return show((state) =>
        state.orders.length
          ? state.orders
              .map((o) => `${o.n}. ${o.at.slice(0, 16)}Z  to ${o.scope}  via ${o.by}  ${o.kind === 'feature' ? '[feature] ' : ''}${o.text}`)
              .join('\n')
          : 'no orders yet',
      );
    }
    case 'hold':
    case 'unhold':
      return run('hold', { targets: rest, lift: command === 'unhold' });
    case 'home':
    case 'pass':
      return run('home', { targets: rest, to: flags.to });
    case 'part':
      return run('part', { name: rest.join(' ') });
    default:
      return print(HELP);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const top = spawnSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' });
    if (top.status !== 0) refuse('run it inside the repository');
    cli(process.argv.slice(2), top.stdout.trim());
  } catch (error) {
    if (!(error instanceof Refused)) throw error;
    console.error(`refused: ${error.message}`);
    process.exit(1);
  }
}
