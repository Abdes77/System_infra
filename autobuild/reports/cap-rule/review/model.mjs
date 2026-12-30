#!/usr/bin/env node
// Own model of section 12 (reviewer). One file, no packages.
// Three parts that share no code or state: WORLD (platform truth), RULE (controller, sees only api answers), JUDGE (ledger of true money).
// usage: node model.mjs [--days N] [--seed S] [--class A|B] [--fault name] [--fee bp] [--trace] [--bookfee]
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i < 0 ? d : (process.argv[i + 1] ?? true); };
const DAYS = +arg('days', 200), SEED0 = +arg('seed', 1), CLASS = arg('class', 'A'), FAULT = new Set(String(arg('fault', '')).split(',').filter(Boolean));
const READDUR = +arg('readdur', 2);
const LATE = process.argv.includes('--late');
const DBG = !!process.env.DBG;
const FEEBP = +arg('fee', 0), TRACE = process.argv.includes('--trace'), BOOKFEE = process.argv.includes('--bookfee'), RESERVE = process.argv.includes('--reserve');
const W = 15, LAG = 60, RAISE_AGE = 60, LOWER_WAIT = 12, SMALL = 500, LEAST = 100, DAY = 1440, P2BOUND = +arg('p2', 50), P3BOUND = +arg('p3', 45);
function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const mostWithFee = x => Math.floor(Math.max(0, x) * 10000 / (10000 + FEEBP));
const withFee = x => x === Infinity ? Infinity : Math.ceil(x * (10000 + FEEBP) / 10000);

// ============================== WORLD: the platform's truth ==============================
function makeWorld(r, cls) {
  const plats = [{ name: 'p0', confirmed: true, down: false, unit: 100 }, { name: 'p1', confirmed: true, down: false, unit: 1 }];
  const n = 2 + (r() < 0.4 ? 1 : 0);
  const accts = [];
  for (let i = 0; i < n; i++) {
    const pre = r() < 0.3 ? Math.floor(r() * 5000) : 0; // counter older than our figures
    accts.push({ i, plat: plats[r() < 0.6 ? 0 : 1], limit: null, olds: [], counter: pre, cid: 1, S: 0, chunks: [], active: false, readable: true, rate: 20 + Math.floor(r() * 300), sets: [], nset: 0, bad: -1e9 });
  }
  const world = { plats, accts, paid: 0, refunded: 0, feeBooked: 0, feeDue: 0, late: [], events: [], lastTrouble: -1e9, r };
  world.topOf = (a, t) => { let top = a.limit === null ? Infinity : a.limit; for (const o of a.olds) if (o.until > t) top = Math.max(top, o.limit === null ? Infinity : o.limit); return top; };
  world.tick = t => { for (const a of accts) { if (!a.active) continue; const room = Math.max(0, world.topOf(a, t) - a.counter); const x = Math.min(room, Math.floor(r() * a.rate)); if (x > 0) { a.counter += x; a.S += x; world.feeDue += x * FEEBP / 10000; a.chunks.push({ at: t + (r() < 0.5 ? 0 : Math.floor(r() * LAG)), x }); } } };
  world.setLimit = (a, t, L) => { a.olds.push({ limit: a.limit, until: t + Math.floor(r() * (W + 1)) }); a.limit = L; a.olds = a.olds.filter(o => o.until > t); };
  return world;
}
// the only door of the RULE to the WORLD. Throws 'fail' (no answer, nothing done) or 'lost' (answer lost, done or not).
function makeApi(world, judge, cls, r) {
  const ok = a => { if (!a.readable || a.plat.down) { world.lastTrouble = judge.now; throw new Error('fail'); } };
  return {
    confirmed: a => a.plat.confirmed === true,
    unit: a => a.plat.unit,
    read(a, t, isReading) { ok(a); if (!isReading) return { C: a.counter, id: a.cid, L: a.limit }; for (const e of world.events) if (e.a === a && e.shown === undefined) { e.shown = t + 3; if (e.kind !== 'person') { const seen = Math.max(0, e.prevC - a.counter); e.hidden = (a.cid !== e.prevId || seen >= SMALL) ? 0 : Math.max(0, e.lost - seen); } }
      a.lastRead = t; a.lastReadC = a.counter; return { C: a.counter, id: a.cid, L: a.limit }; },
    figures(a, t) { ok(a); let f = 0; for (const c of a.chunks) if (c.at <= t) f += c.x; return f; },
    setLimit(a, t, L, changeId) {
      ok(a);
      const before = judge.pot(t);
      const rec = { t, L, changeId, conf: a.plat.confirmed, stood: a.limit, applied: false };
      a.sets.push(rec);
      const x = r();
      if (L < LEAST || x < 0.04) { a.bad = t; return 'refused'; }
      const lost = x < 0.10, lands = !lost || r() < 0.5;
      if (lost && !lands && LATE && r() < 0.5) { world.late.push({ a, at: t + 1 + Math.floor(r() * 5), L, rec }); }
      if (lands) { if (a.limit === null || L < a.limit) a.nlow = (a.nlow || 0) + 1; world.setLimit(a, t, L); rec.applied = true; a.nset++; judge.afterMore(before, t, 'cap', a); }
      if (lost) { a.bad = t; throw new Error('lost'); }
      return 'ok';
    },
    pause(a, t) { ok(a); a.active = false; a.pausedAt = t; },
    start(a, t) { ok(a); const before = judge.pot(t); a.active = true; judge.afterMore(before, t, 'start', a); },
  };
}
function worldEvents(world, t, r, cls) {
  const A = world.accts, pick = () => A[Math.floor(r() * A.length)];
  if (t === 5 || r() < 0.004) world.paid += 3000 + Math.floor(r() * 40000);
  for (const p of world.plats) { if (r() < 0.0012) p.confirmed = !p.confirmed; else if (!p.confirmed && r() < 0.02) p.confirmed = true; if (r() < 0.0008) p.down = true; else if (p.down && r() < 0.05) p.down = false; }
  for (const a of A) { if (r() < 0.0008) a.readable = false; else if (!a.readable && r() < 0.03) a.readable = true; }
  if (r() < 0.0015) { const a = pick(); if (a.limit !== null && a.limit > a.counter + 2 * LEAST) { world.setLimit(a, t, a.counter + Math.floor(r() * (a.limit - a.counter))); a.limit = Math.max(LEAST, a.limit); } } // a person lowers
  if (cls === 'B') {
    if (r() < 0.0012) { const have = world.paid - world.refunded; const x = Math.floor(r() * have * 0.6); if (x > 0) { world.refunded += x; world.events.push({ t, kind: 'refund', shown: t }); } }
    if (r() < 0.0008) { const a = pick(); if (a.counter > 0) { const ev = { t, a, kind: 'reset', lost: a.counter, prevC: a.lastReadC ?? a.counter, prevId: a.cid }; a.counter = 0; if (r() < 0.5) a.cid++; world.events.push(ev); } }
    if (r() < 0.0006) { const a = pick(); const x = Math.min(a.counter, 1 + Math.floor(r() * 2000)); if (x > 0) { world.events.push({ t, a, kind: 'fall', lost: x, prevC: a.lastReadC ?? a.counter, prevId: a.cid }); a.counter -= x; } }
    if (r() < 0.0006) { const a = pick(); if (a.limit !== null) { world.setLimit(a, t, r() < 0.3 ? null : a.limit + Math.floor(r() * 20000)); world.events.push({ t, a, kind: 'person' }); } }
  }
  if (BOOKFEE && world.feeDue - world.feeBooked >= 1 && r() < 0.05) world.feeBooked = Math.floor(world.feeDue);
}

// ============================== JUDGE: ledger of true money (reads the WORLD only) ==============================
function makeJudge(world, cls) {
  const j = { now: 0, viol: [], overSince: null, maxOver: 0, starve: world.accts.map(() => 0), maxStarve: 0, starveKind: '' };
  const have = () => world.paid - world.refunded - (BOOKFEE ? Math.ceil(world.feeDue) : 0); // with --bookfee the fee is the customer's: all fee owed counts
  j.pot = t => { let s = 0; for (const a of world.accts) s += a.S + (a.active ? Math.max(0, world.topOf(a, t) - a.counter) * (BOOKFEE ? (10000 + FEEBP) / 10000 : 1) : 0); return s; };
  const add = (p, t, m) => { if (j.viol.length < 20) j.viol.push({ p, t, m }); };
  const allow = () => world.events.reduce((x, e) => x + (e.hidden || 0), 0);
  const unshown = () => world.events.some(e => e.shown === undefined || e.shown > j.now);
  j.afterMore = (before, t, kind, a) => { // (1): a raise or a start, when it leaves
    const after = j.pot(t), R = have();
    if (after > before && after > R + allow() + 1e-6) {
      if (cls === 'A') add('P1', t, `${kind} acct ${a.i}: can leave ${after} > received ${R}`);
      else if (!unshown()) add('P1', t, `${kind} acct ${a.i}: can leave ${after} > received ${R} + hidden ${allow()}, every outside event was shown`);
    }
    if (kind === 'cap' || kind === 'late cap') {
      const s = a.sets[a.sets.length - 1];
      if (!s.conf) add('P6', t, `cap of acct ${a.i} left while not confirmed`);
    }
  };
  j.minute = t => {
    j.now = t;
    const R = have(), pot = j.pot(t);
    for (const a of world.accts) { // (6) also for refused/unapplied sends, (7)
      for (const s of a.sets) if (s.t === t) {
        if (!s.conf) add('P6', t, `cap request of acct ${a.i} sent while not confirmed`);
        const first = a.sets.find(q => q.changeId === s.changeId);
        if (first !== s && (s.L > first.L || !(s.stood === null || s.L < s.stood))) add('P7', t, `repeated step of change ${s.changeId}: ${s.L}, first ${first.L}, stood ${s.stood}`);
      }
    }
    const sAll = world.accts.reduce((x, a) => x + a.S, 0);
    if (cls === 'A' && pot > R + 1e-6) add('P1s', t, `more can leave (${pot}) than received (${R}) on a day without refund, counter fall or person's raise`);
    if (pot > R + allow() + 1e-6 && pot > sAll) {
      if (false) add('P1s', t, `more can leave (${pot}) than received (${R}) on a day without refund, counter fall or person's raise`);
      if (j.overSince === null) j.overSince = t;
      let t0 = Math.max(j.overSince, world.lastTrouble);
      let excused = false;
      for (const e of world.events) { if (e.shown === undefined || e.shown > t) excused = true; else t0 = Math.max(t0, e.shown); }
      for (const a of world.accts) if (!a.readable || a.plat.down) excused = true;
      if (!excused) { j.maxOver = Math.max(j.maxOver, t - t0); if (t - t0 > P2BOUND) add('P2/P4', t, `too much can leave for ${t - t0} minutes after it was shown (${pot} > ${R})`); }
    } else j.overSince = null;
    // (3) and (4, "none outlasts its cause"): an account that is shut or paused although true money is there
    let calm = t - world.lastTrouble > 70;
    for (const p of world.plats) if (!p.confirmed || p.down) { calm = false; p.badAt = t; } else if (t - (p.badAt ?? -1e9) <= 70) calm = false;
    for (const e of world.events) if (e.shown === undefined || t - e.shown < 150) calm = false;
    for (const a of world.accts) if (!a.readable || t - a.bad <= 70) calm = false;
    const spentAll = world.accts.reduce((s, a) => s + a.S, 0);
    world.accts.forEach((a, i) => {
      const shut = !a.active || (a.limit !== null && a.limit - a.counter < SMALL);
      if (!shut) a.shutSince = null; else if (a.shutSince == null) a.shutSince = t;
      const share = Math.floor(mostWithFee((R - spentAll) * a.w) / a.plat.unit) * a.plat.unit;
      const free = mostWithFee(R - pot);
      if (free < 2 * SMALL + a.plat.unit) j.freeSince = null; else if (j.freeSince == null) j.freeSince = t;
      const known = world.accts.every(b => (b.lastRead ?? -1) >= Math.max(j.freeSince ?? 1e9, a.shutSince ?? 1e9));
      if (calm && shut && known && share >= SMALL && free >= 2 * SMALL + a.plat.unit && world.accts.every(b => b.sets.length < 8 && (b.nlow || 0) < 4) && t > 30) {
        j.starve[i]++;
        if (j.starve[i] > j.maxStarve) { j.maxStarve = j.starve[i]; j.starveKind = a.active ? 'shut' : 'paused'; }
        if (j.starve[i] === P3BOUND + 1) add(a.active ? 'P3' : 'P4b', t, `acct ${i} ${a.active ? 'shut' : 'paused'} for ${j.starve[i]} calm minutes with free money ${free}, share ${share}`);
      } else j.starve[i] = 0;
    });
  };
  return j;
}

// ============================== RULE: section 12 as the reviewer reads it ==============================
function makeRule(api, handles, weights, getReceived, r, log) {
  const F = n => FAULT.has(n);
  const K = handles.map((p, i) => ({ i, p, w: weights[i], on: false, stillSince: -1e9, rd: null, rdAt: -1e9, base: 0, standing: null, lims: [], hiL: 0, hiC: 0, sign: false, pf: { at: -1e9, readAfter: true }, cap: null, refusedAt: -1e9, sent: 0, lowSent: 0, dues: [0], reading: null, pct: false, diff: false, Rcap: null, wasConf: true, rawL: undefined, capSince: -1e9, nextPeriodic: 0 }));
  let capId = 0;
  const conf = k => api.confirmed(k.p) || F('unconfsend');
  const fl = (k, x) => Math.floor(x / api.unit(k.p)) * api.unit(k.p);
  const tops = k => { const v = [k.standing]; if (!F('nowindow')) for (const l of k.lims) if (l.deadAt > k.rd.began) v.push(l.L); if (k.cap && (k.cap.state === 'unknown') && !F('nodoubt')) v.push(k.cap.limit); return v; };
  const mlRaw = k => { if (!k.rd) return 0; let m = 0; for (const L of tops(k)) { if (L === null) { if (k.on || k.judgeOn) return Infinity; } else m = Math.max(m, L - k.rd.C); } return m; };
  const unreadPaused = k => k.pf && !k.pf.readAfter && !F('nopausedcounts');
  const ml = k => unreadPaused(k) ? 0 : mlRaw(k);
  const mlAsOn = k => { const o = k.judgeOn; k.judgeOn = true; const m = mlRaw(k); k.judgeOn = o; return m; };
  const spent = k => !k.rd ? 0 : k.base + k.rd.C + (unreadPaused(k) && k.pf.at > 0 ? withFee(mlAsOn(k)) : 0);
  const leaves = k => !k.rd ? 0 : k.standing === null ? (k.on ? Infinity : 0) : Math.max(0, k.standing - k.rd.C);
  function facts(given) {
    const R = getReceived(); let left = R, sp = 0; for (const k of K) sp += spent(k); left -= sp;
    if (RESERVE) left -= Math.max(0, Math.ceil(sp * FEEBP / 10000) - getReceived.booked()); // the fee reserve not booked yet is no money left
    const m = K.map(k => given && given.has(k) ? given.get(k) : ml(k));
    let sum = 0; for (const x of m) sum += withFee(x);
    const f = { R, left, m, sum, fit: sum <= left, anySign: K.some(k => k.sign) };
    f.share = k => { let l = left; if (!F('notakeoff')) for (const o of K) if (o !== k && o.cantRead && o.on) { let d = 0; for (const x of o.lims) if (x.deadAt <= f.t && x.L !== null) d = Math.max(d, x.L - o.rd.C - Math.max(0, (o.standing ?? 0) - o.rd.C)); l -= Math.max(0, d); } return fl(k, mostWithFee(l * k.w)); };
    f.room = k => F('noroom') ? Infinity : mostWithFee(left - (sum - withFee(m[k.i])));
    f.want = k => fl(k, Math.min(f.share(k), f.room(k)));
    return f;
  }
  function due(k, t) { k.dues.push(t); }
  function pause(k, t, why) {
    try { api.pause(k.p, t); } catch { return false; }
    k.on = false; k.pf = { at: t, readAfter: false }; k.stillSince = t; due(k, t); if (k.sign) due(k, t + LAG);
    log(t, `pause acct ${k.i}: ${why}`); return true;
  }
  function limitFound(k, L, t) { // a reading or a step finds another limit than the one we knew
    if (L === k.standing) return;
    if (F('nopersonlimit')) return;
    k.lims.push({ L: k.standing, deadAt: t + W }); if (k.standing === null || (L !== null && k.standing > L)) due(k, t + W);
    k.standing = L; if (L !== null) k.hiL = Math.max(k.hiL, L); else k.hiL = Infinity;
    log(t, `acct ${k.i}: somebody changed the limit, found ${L}`);
  }
  function applied(k, c, t) { // the cap was found applied
    const e = k.lims.find(l => l.cap === c.id); if (e) { e.deadAt = t + W; if (e.L === null || e.L > c.limit) if (!F('noreadingdue')) due(k, t + W); }
    k.standing = c.limit; k.hiL = Math.max(k.hiL, c.limit); k.Rcap = c.R; k.cap = null; k.sent++; if (c.kind === 'lower') k.lowSent++;
    log(t, `acct ${k.i}: cap ${c.id} applied, limit ${c.limit} (${c.kind})`);
  }
  function process(k, rd, t) { // a complete reading
    const conf = api.confirmed(k.p);
    k.cantRead = false;
    if (DBG) log(t, `acct ${k.i}: reading began ${rd.began} C ${rd.C} id ${rd.id} L ${rd.L} F ${rd.F} conf ${conf} base ${k.base} prevC ${k.rd && k.rd.C} still ${k.stillSince}`);
    if (!conf && !F('unconfreads')) {
      const most = k.base + Math.max(k.hiL, k.hiC);
      const pr = k.raw; const stillU = k.stillSince !== null && rd.began - k.stillSince >= LAG;
      const s = pr && ((!stillU && (rd.id !== pr.id || rd.C < pr.C || (rd.L !== pr.L && k.capSince < pr.began))) || rd.F > most);
      k.cantRead = true; // not confirmed: the account cannot be read (share of the others)
      k.raw = rd; k.dues = k.dues.filter(d => d > rd.began || (k.pf && !k.pf.readAfter));
      if (s && !k.sign) { k.sign = true; k.base += Math.max(k.hiL, k.hiC); log(t, `acct ${k.i}: sign while not confirmed`); }
      return;
    }
    const pr = F('lastconfonly') ? k.rd : (k.raw || k.rd); k.raw = rd;
    const still = k.stillSince !== null && rd.began - k.stillSince >= LAG;
    if (!k.rd || still || F('basefalls')) { k.base = rd.F - rd.C; k.sign = false; k.hiL = rd.L ?? 0; k.hiC = rd.C; }
    else {
      const nb = Math.max(k.base, rd.F - rd.C, k.base + k.rd.C - rd.C);
      const s = rd.id !== pr.id || rd.C <= pr.C - SMALL || nb - k.base >= SMALL;
      if (s && !F('nosign')) { if (!k.sign) log(t, `acct ${k.i}: SIGN (id ${pr.id}->${rd.id}, counter ${pr.C}->${rd.C}, base +${nb - k.base})`); k.sign = true; k.base = F('nosignrise') ? nb : Math.max(nb, k.base + Math.max(k.hiL === Infinity ? k.hiC : k.hiL, k.hiC)); if (k.pf && !still) due(k, k.stillSince + LAG); }
      else k.base = nb;
    }
    const prevBegan = k.rd ? k.rd.began : -1e9;
    k.rd = rd; k.rdAt = rd.began; k.hiC = Math.max(k.hiC, rd.C);
    k.lims = k.lims.filter(l => l.deadAt > rd.began);
    if (!(k.cap && k.cap.state === 'unknown') && k.capSince < rd.began) limitFound(k, rd.L, t);
    if (k.pf && rd.began >= k.pf.at) k.pf.readAfter = true;
    k.dues = k.dues.filter(d => d > rd.began);
  }
  function readings(t) {
    for (const k of K) {
      const conf = api.confirmed(k.p); if (conf && !k.wasConf) due(k, t); k.wasConf = conf;
      if (k.reading) { const q = k.reading; if (t >= q.doneAt) { k.reading = null; try { q.F = api.figures(k.p, t); process(k, q, t); } catch { k.cantRead = true; } } continue; }
      if (t >= k.nextPeriodic) { due(k, t); k.nextPeriodic = t + 120; }
      if (k.dues.some(d => d <= t)) { try { const x = api.read(k.p, t, true); k.reading = { began: t, C: x.C, id: x.id, L: x.L, doneAt: t + Math.floor(r() * (READDUR + 1)) }; if (k.reading.doneAt === t) { const q = k.reading; k.reading = null; q.F = api.figures(k.p, t); process(k, q, t); } } catch { k.cantRead = true; } }
    }
  }
  function readBack(t) { // caps in doubt
    for (const k of K) {
      const c = k.cap; if (!c || c.state !== 'unknown') continue;
      if (r() < 0.5) continue; // the job that reads back did not run
      let live; try { live = api.read(k.p, t); } catch { continue; }
      if (live.L === c.limit) { applied(k, c, t); continue; }
      // found not there: counts like one that was replaced at that moment
      const e = k.lims.find(l => l.cap === c.id); if (e) k.lims.splice(k.lims.indexOf(e), 1);
      if (!F('notthere')) { k.lims.push({ L: c.limit, deadAt: t + W }); if (c.limit > (k.standing ?? Infinity)) due(k, t + W); }
      k.capSince = t; limitFound(k, live.L, t);
      const lower = live.L === null || c.limit < live.L;
      if (conf(k) && (lower || F('repeatraise'))) { c.state = 'written'; c.repeat = true; log(t, `acct ${k.i}: cap ${c.id} not there, repeated`); step(k, c, t); }
      else { k.cap = null; log(t, `acct ${k.i}: cap ${c.id} not there, ended`); }
    }
  }
  function step(k, c, t) { // number 4, at the platform
    if (!conf(k) && !F('unconfsend')) return;
    let live; try { live = api.read(k.p, t); } catch { return; }
    k.capSince = t;
    limitFound(k, live.L, t);
    const limit = fl(k, (F('livecounter') ? live.C : c.repeat ? c.fromC : k.rd.C) + c.more);
    if (c.repeat && limit !== c.limit) { k.cap = null; return; }
    if (limit === live.L) { k.cap = null; k.Rcap = c.R; return; }
    const lowering = live.L === null || limit < live.L;
    if (!lowering) {
      if ((!c.raising && !F('lowerasraise')) || ((live.id !== k.rd.id || live.C < k.rd.C) && !F('noliveraise')) || c.repeat && !F('repeatraise')) { due(k, t); if (c.repeat) k.cap = null; return; } // again
    }
    c.limit = limit; c.fromC = k.rd.C; c.state = 'sending';
    k.lims.push({ L: live.L, deadAt: Infinity, cap: c.id });
    let ans;
    try { ans = api.setLimit(k.p, t, limit, c.id); } catch (e) { if (e.message === 'lost') { c.state = 'unknown'; log(t, `acct ${k.i}: cap ${c.id} in doubt (${limit})`); } else { k.lims.pop(); c.state = 'written'; } return; }
    if (ans === 'refused') { k.lims.pop(); k.cap = null; k.refusedAt = t; log(t, `acct ${k.i}: cap ${c.id} refused`); return; }
    applied(k, c, t);
    if (lowering && !F('nosecond')) { // the second step of the same change
      try { const l2 = api.read(k.p, t); if (l2.id !== k.rd.id || l2.C < k.rd.C) { const lim2 = fl(k, l2.C + c.more); if (lim2 < limit && lim2 >= LEAST) { try { api.setLimit(k.p, t, lim2, c.id); } catch { } due(k, t); } } } catch { }
    }
  }
  function claim(k, t) {
    const c = k.cap; if (!c || c.state !== 'written') return;
    if (!conf(k) && !F('unconfsend')) return; // waiting, limit_unknown
    if (F('noclaim')) { c.raising = c.kind === 'raise'; return step(k, c, t); }
    const f = facts(); f.t = t;
    c.raising = c.more > leaves(k);
    if (c.raising) {
      const hold = f.anySign && !F('nofreeze') || !f.fit && !F('nofit') || t - k.rdAt > RAISE_AGE && !F('noage') || unreadPaused(k);
      if (t - k.rdAt > RAISE_AGE) due(k, t);
      if (hold) return;
      if (c.more > f.want(k)) { k.cap = null; k.overtaken = { at: t, since: c.since }; return; }
      if (k.sent >= 8) return;
    } else {
      if (c.more > f.share(k)) { k.cap = null; k.overtaken = { at: t, since: c.since }; return; }
      if (k.sent >= 8 || k.lowSent >= 4) return;
    }
    step(k, c, t);
  }
  function run(t) {
    for (let pass = 0; pass < 4; pass++) {
      let paused = false;
      for (const k of K) if (k.sign && k.on && !F('nosignpause')) paused = pause(k, t, 'sign') || paused;
      const f = facts(); f.t = t;
      const desired = new Map();
      // shut accounts that all together have no room
      let lack = false; { let free = mostWithFee(f.left - f.sum); for (const k of K) if (k.rd && leaves(k) < SMALL && f.share(k) >= SMALL) { if (free < f.share(k) - leaves(k)) lack = true; free -= Math.max(0, Math.min(free, f.share(k) - leaves(k))); } }
      for (const k of K) { // lower
        if (!k.rd) continue;
        const sh = f.share(k), lv = leaves(k);
        if (!(sh < lv)) continue;
        const must = !f.fit;
        if (!(must || lack || !k.diff)) continue;
        const under = k.cap && k.cap.state !== 'written';
        const can = conf(k) && k.sent < 8 && k.lowSent < 4 && t - k.refusedAt >= 60 && !under && fl(k, k.rd.C + sh) >= LEAST && !unreadPaused(k);
        if (can) { desired.set(k, { more: sh, kind: 'lower' }); if (!must && !lack) k.diff = true; }
        if (must && k.on && !F('nopause')) {
          const c = k.cap, since = c && c.state === 'written' && c.kind === 'lower' ? c.since : (can ? t : null);
          if (!can && !under || (under && c.state === 'unknown') || (since !== null && t - since >= LOWER_WAIT && !F('nopause12'))) paused = pause(k, t, can ? 'lowering cap held 12 minutes' : 'no lowering cap gets through') || paused;
        }
      }
      if (paused && !F('norejudge')) continue;
      const given = new Map();
      if (!f.anySign || F('nofreeze')) for (const k of K) { // raise
        if (!k.rd || desired.has(k) || (k.cap && k.cap.state !== 'written') || !conf(k) || unreadPaused(k) || t - k.refusedAt < 60 || k.sent >= 8) continue;
        if (!f.fit && !F('nofit')) continue;
        const g = facts(given); g.t = t; const want = g.want(k), lv = leaves(k);
        if (want >= SMALL && want > lv && (lv < SMALL || f.R !== k.Rcap || ((want - lv) * 20 >= lv && !k.pct))) {
          if (t - k.rdAt > RAISE_AGE && !F('noage')) { due(k, t); continue; }
          if (lv >= SMALL && f.R === k.Rcap) k.pct = true;
          desired.set(k, { more: want, kind: 'raise' }); given.set(k, Math.max(ml(k), want));
        }
      }
      for (const k of K) { // write, keep, cancel
        const d = desired.get(k), c = k.cap;
        if (c && c.state !== 'written') continue;
        if (c && d && c.more === d.more) continue;
        if (c) { k.overtaken = { at: t, since: c.since }; k.cap = null; }
        if (d) { const since = k.overtaken && t - k.overtaken.at <= 12 && d.kind === 'lower' ? k.overtaken.since : t; k.cap = { id: ++capId, more: d.more, kind: d.kind, state: 'written', since, R: f.R }; log(t, `acct ${k.i}: cap ${capId} written ${d.kind} more ${d.more} (left ${f.left}, fit ${f.fit})`); }
      }
      break;
    }
    // starts: the pause ends when number 3 lets it start
    for (const k of K) {
      if (!k.pf || k.on || !k.rd) continue;
      if (F('pausestays') && k.pf.at > 0) continue;
      if (!k.pf.readAfter && !F('nostartread')) continue;
      if (!conf(k)) continue;
      k.judgeOn = true; const f = facts(); k.judgeOn = false;
      if ((f.anySign && !F('nofreeze')) || (!f.fit && !F('nofit')) || leaves(k) < SMALL) continue;
      if (t - k.rdAt > RAISE_AGE && !F('noage')) { due(k, t); continue; }
      let live; try { live = api.read(k.p, t); } catch { continue; }
      if (!F('nostartcheck') && (live.L !== k.standing || live.id !== k.rd.id || live.C < k.rd.C)) { due(k, t); continue; }
      try { api.start(k.p, t); } catch { continue; }
      k.on = true; k.pf = null; k.stillSince = null; log(t, `start acct ${k.i}`);
    }
  }
  return { minute(t) { readings(t); readBack(t); run(t); for (const k of K) if (r() < 0.8) claim(k, t); }, K };
}

// ============================== one day ==============================
function day(seed, cls) {
  const r = rng(seed), rRule = rng(seed ^ 0x5bd1e995);
  const world = makeWorld(r, cls);
  if (process.argv.includes('--overlap')) world.accts.forEach(a => { a.w = r() < 0.5 ? 1 : r() < 0.5 ? 0.5 : 0.3; });
  else { const x = world.accts.map(() => 0.2 + r()); const sx = x.reduce((p, q) => p + q, 0); world.accts.forEach((a, i) => { a.w = Math.floor(1000 * x[i] / sx) / 1000; }); }
  const judge = makeJudge(world, cls);
  const api = makeApi(world, judge, cls, r);
  const lines = [];
  const log = (t, s) => { if (TRACE) lines.push(`${String(t).padStart(4)} ${s}`); };
  const recv = () => world.paid - world.refunded - (BOOKFEE ? world.feeBooked : 0); recv.booked = () => world.feeBooked;
  const rule = makeRule(api, world.accts, world.accts.map(a => a.w), recv, rRule, log);
  for (let t = 0; t < DAY; t++) {
    const ev = world.events.length, pd = world.paid;
    worldEvents(world, t, r, cls);
    if (TRACE) { if (world.paid !== pd) log(t, `PAID -> ${world.paid}`); for (const e of world.events.slice(ev)) log(t, `EVENT ${e.kind} ${e.a ? 'acct ' + e.a.i : ''} received ${world.paid - world.refunded}`); }
    for (const q of world.late) if (q.at === t) { const before = judge.pot(t); world.setLimit(q.a, t, q.L); q.rec.applied = true; judge.afterMore(before, t, 'late cap', q.a); }
    world.tick(t);
    rule.minute(t);
    judge.minute(t);
    if (TRACE && t % 30 === 0) log(t, `  truth: received ${world.paid - world.refunded} pot ${judge.pot(t)} ` + world.accts.map(a => `[${a.i} S${a.S} C${a.counter} L${a.limit} ${a.active ? 'on' : 'off'}${a.plat.confirmed ? '' : ' unconf'}${a.readable ? '' : ' unread'}]`).join(' '));
  }
  const spentTotal = world.accts.reduce((s, a) => s + a.S, 0);
  return { viol: judge.viol, maxOver: judge.maxOver, maxStarve: judge.maxStarve, starveKind: judge.starveKind, spentTotal, paid: world.paid - world.refunded, lines, events: world.events.length };
}
const tally = {}; let bad = 0, maxOver = 0, maxStarve = 0, spent = 0, paid = 0, first = {};
for (let d = 0; d < DAYS; d++) {
  const seed = SEED0 + d, o = day(seed, CLASS);
  maxOver = Math.max(maxOver, o.maxOver); maxStarve = Math.max(maxStarve, o.maxStarve); spent += o.spentTotal; paid += o.paid;
  if (o.viol.length) bad++;
  const seen = new Set();
  for (const v of o.viol) { if (!seen.has(v.p)) { tally[v.p] = (tally[v.p] || 0) + 1; seen.add(v.p); } if (!first[v.p]) first[v.p] = `seed ${seed} t ${v.t}: ${v.m}`; }
  if (TRACE) console.log(o.lines.join('\n'));
}
console.log(JSON.stringify({ cls: CLASS, fault: [...FAULT].join(',') || '-', days: DAYS, seed0: SEED0, badDays: bad, tally, maxOver, maxStarve, spentShare: +(spent / paid).toFixed(3), first }));
