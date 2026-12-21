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

/** A chain not heard from for this many hours may be relieved of its tracks. */
export const LEASE_H = 24;
/** The pull request at the head of the lane may be moved to the back after this many hours. */
export const LANE_HOLD_H = 3;
const CHAIN = /^[a-z][a-z0-9]{0,11}$/;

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
  };
}

// ---------- reading the state ----------

export const homeOf = (state, track) =>
  state.homes.tracks[track.id] ?? state.homes.parts[String(track.part)] ?? state.homes.default;
const joined = (state, chain) => Boolean(state.chains[chain]?.beat);
export const live = (state, chain, now) =>
  joined(state, chain) && hours(state.chains[chain].beat, now) < LEASE_H;
const holdOf = (state, track) => state.holds[track.id] ?? state.holds[`part:${track.part}`] ?? null;

/**
 * One row per track of the catalog. `view` is what git says: `catalog` (the tracks of
 * autobuild/tracks.json on main), `merged` (ids with an archive on main), `branches` (branch name
 * to the time of its last commit), `landed` (branches whose head is in main), `now`.
 */
export function rows(state, view) {
  return view.catalog.map((t) => {
    const claim = state.claims[t.id] ?? null;
    const open = (t.needs ?? []).filter((n) => !view.merged.has(n));
    const hold = holdOf(state, t);
    let status = 'free';
    if (view.merged.has(t.id)) status = 'merged';
    else if (state.lane.some((e) => e.track === t.id)) status = 'lane';
    else if (claim) status = 'claimed';
    else if (hold) status = 'held';
    else if (open.length) status = 'waiting';
    const branch = claim?.branch ?? t.branch;
    return {
      id: t.id,
      part: t.part,
      name: t.name,
      home: homeOf(state, t),
      claim,
      open,
      hold,
      status,
      branch,
      last: view.branches[branch] ?? null,
    };
  });
}

// ---------- changing the state: each takes the state and returns what to print ----------

function touch(state, chain, now) {
  if (!CHAIN.test(chain ?? ''))
    refuse('name your chain with --chain (a short lower-case name: a, b, c)');
  const prev = state.chains[chain] ?? {};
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

export const ops = {
  beat(state, { chain }, view) {
    touch(state, chain, view.now);
    return `chain ${chain} heard from at ${view.now}`;
  },

  claim(state, { chain, track, session, branch, early, order }, view) {
    touch(state, chain, view.now);
    needOrder(state, order);
    const t = view.catalog.find((x) => x.id === track);
    if (!t) refuse(`${track} is not in the catalog (autobuild/tracks.json on main)`);
    if (view.merged.has(track)) refuse(`${track} is already in main`);
    const hold = holdOf(state, t);
    if (hold) refuse(`${track} is held by order ${hold.order}; the owner lifts it (unhold)`);
    const cur = state.claims[track];
    if (cur && cur.chain !== chain && order === undefined) {
      if (live(state, cur.chain, view.now))
        refuse(
          `${track} is claimed by chain ${cur.chain}, heard from ${age(state.chains[cur.chain].beat, view.now)} ago`,
        );
      const last = view.branches[cur.branch ?? t.branch];
      if (last && hours(last, view.now) < LEASE_H)
        refuse(
          `${track} is claimed by chain ${cur.chain}; its branch had a commit ${age(last, view.now)} ago`,
        );
    }
    if (!cur) {
      const home = homeOf(state, t);
      if (home !== chain && order === undefined) {
        if (!joined(state, home))
          refuse(
            `${track} belongs to chain ${home}, which has not joined the board: an owner order is needed (--order <n>)`,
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
        }
      }
      const open = (t.needs ?? []).filter((n) => !view.merged.has(n));
      if (open.length && !early)
        refuse(
          `${track} needs ${open.join(', ')} in main first (--early starts it before they merge)`,
        );
    }
    const mine = cur?.chain === chain ? cur : null;
    state.claims[track] = {
      chain,
      at: mine?.at ?? view.now,
      ...((session ?? mine?.session) ? { session: session ?? mine.session } : {}),
      ...((branch ?? mine?.branch) ? { branch: branch ?? mine.branch } : {}),
      ...(cur && !mine ? { from: cur.chain } : {}),
      ...(order !== undefined ? { order } : {}),
    };
    return cur && !mine
      ? `${track} taken over from chain ${cur.chain} by chain ${chain}`
      : `${track} is chain ${chain}'s`;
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
    state.chains[chain].read = n;
    return `${feature ? 'feature request' : 'order'} ${n} recorded for ${scope === 'all' ? 'every chain' : `chain ${scope}`}`;
  },

  ack(state, { chain }, view) {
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

  home(state, { chain, targets, to, order }, view) {
    touch(state, chain, view.now);
    needOrder(state, order);
    if (!CHAIN.test(to ?? '')) refuse('name the chain that gets them with --to');
    if (!targets?.length) refuse('name tracks or parts (T14E, part:14)');
    for (const target of targets) {
      const part = /^part:(\d+)$/.exec(target);
      const t = view.catalog.find((x) => x.id === target);
      if (!part && !t) refuse(`${target} is neither a track of the catalog nor part:<number>`);
      const from = part
        ? (state.homes.parts[part[1]] ?? state.homes.default)
        : homeOf(state, t);
      if (from !== chain && order === undefined)
        refuse(`${target} belongs to chain ${from}; only it or an owner order moves it`);
      if (part) state.homes.parts[part[1]] = to;
      else state.homes.tracks[target] = to;
    }
    return `now chain ${to}'s: ${targets.join(', ')}`;
  },

  part(state, { chain, name, order }, view) {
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

/** The first state: homes from the catalog (the owner's split of 17 December 2026 and chain C's parts). */
export function seed(view, parts = {}) {
  const state = emptyState();
  for (const t of view.catalog) if (t.owner === 'chain-b') state.homes.tracks[t.id] = 'b';
  for (const p of [14, 15, 16, 17, 18]) state.homes.parts[String(p)] = 'c';
  state.parts = structuredClone(parts);
  return state;
}

// ---------- printing ----------

export function board(state, view) {
  const all = rows(state, view);
  const out = [`Board at ${view.now}${view.main ? `, main ${view.main}` : ''}`, '', 'Chains'];
  const names = [
    ...new Set([...Object.keys(state.chains), ...all.map((r) => r.home), 'a', 'b', 'c']),
  ].sort();
  for (const c of names) {
    const info = state.chains[c];
    const beat = info?.beat
      ? `heard from ${age(info.beat, view.now)} ago${live(state, c, view.now) ? '' : ` (silent over ${LEASE_H} h: its tracks may be taken over)`}`
      : 'has not joined the board';
    const read = info?.beat ? `; orders read ${info.read ?? 0} of ${state.orders.length}` : '';
    out.push(`  ${c}  ${beat}${read}`);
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
  // A track that waits for nearly everything (the last of all) says nothing about what is urgent.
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
      `Chain ${c}: ${count('claimed')} claimed, ${count('lane')} in the lane, ${count('free')} free to start, ${count('waiting')} waiting, ${count('held')} held`,
    );
    for (const r of mine) {
      let detail = '';
      if (r.status === 'claimed' || r.status === 'lane')
        detail = `${r.claim?.from ? `taken over from ${r.claim.from}; ` : ''}${r.last ? `last commit ${age(r.last, view.now)} ago` : 'no branch yet'}`;
      else if (r.status === 'held') detail = `order ${r.hold.order}`;
      else if (r.status === 'waiting')
        detail = `needs ${r.open.slice(0, 8).join(', ')}${r.open.length > 8 ? ` and ${r.open.length - 8} more` : ''}`;
      else if (r.last) detail = `not claimed; its branch has work, last commit ${age(r.last, view.now)} ago`;
      out.push(`  ${r.id.padEnd(6)} ${r.status.padEnd(8)} ${detail}`);
    }
  }
  const done = all.filter((r) => r.status === 'merged').length;
  out.push('', `In main: ${done} of ${all.length} tracks`);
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
    out.push(`- ${c}: last heard from ${info.beat.slice(0, 16)}Z, orders read ${info.read ?? 0} of ${state.orders.length}`);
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
  const git = (args, input, env = process.env) =>
    spawnSync('git', args, { cwd: root, encoding: 'utf8', input, env });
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
    return { ok: r.status === 0, out: (r.stdout ?? '').trim(), err: (r.stderr ?? '').trim() };
  };
  const must = (args, input) => {
    const r = run(args, input);
    if (!r.ok) throw new Error(`git ${args.join(' ')}: ${r.err}`);
    return r.out;
  };
  return {
    run,
    /** `{ parent, state }`, or `{ parent: null, state: null }` when the branch does not exist. */
    read() {
      const listed = run(['ls-remote', '--exit-code', remote, `refs/heads/${branch}`]);
      if (!listed.ok) {
        if (listed.err) throw new Error(`cannot reach ${remote}: ${listed.err}`);
        return { parent: null, state: null };
      }
      must(['fetch', '--quiet', remote, `+refs/heads/${branch}:${ref}`]);
      const parent = must(['rev-parse', ref]);
      return { parent, state: JSON.parse(must(['show', `${parent}:state.json`])) };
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
    /** What git says about the tracks: see `rows`. */
    view(state, now = new Date().toISOString()) {
      // Every branch, also in a clone that was made to follow only one.
      must(['fetch', '--quiet', '--prune', remote, `+refs/heads/*:refs/remotes/${remote}/*`]);
      const main = `${remote}/main`;
      const catalog = JSON.parse(must(['show', `${main}:autobuild/tracks.json`])).tracks;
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
      const landed = new Set();
      for (const e of state?.lane ?? [])
        if (!e.track && run(['merge-base', '--is-ancestor', `${remote}/${e.branch}`, main]).ok)
          landed.add(e.branch);
      return { now, catalog, merged, branches, landed, main: must(['rev-parse', '--short', main]) };
    },
  };
}

/** The board as it is, or as it starts when no chain has written yet. */
export function load(repo, now) {
  const { parent, state: stored } = repo.read();
  const view = repo.view(stored, now);
  const state = stored ?? seed(view, KNOWN_PARTS);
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
  beat --chain <c>                    "this chain is alive"; run at every check-in (the first one joins)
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
  home <track|part:NN>... --to <chain> --chain <c> [--order <n>]
  part "<name>" --chain <c> [--order <n>]              the next free part number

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
  for (const k of ['order', 'pr'])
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
    name: 'Switching in: imports from platforms, files and documents (design on claude/youthful-faraday-hk8jed)',
    by: 'a',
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
    case 'beat':
      return run('beat', {});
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
