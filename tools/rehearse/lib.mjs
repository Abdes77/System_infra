// Shared by tools/rehearse: requests from Node to a `*.localhost` host, the fake inbox and the
// sign-in of a seeded user. `acme.localhost` does not resolve in Node, so a request dials
// 127.0.0.1 on the port and names the host in the `Host` header, through `node:http` (Node's
// `fetch` replaces that header with the address it dials).
import { readdirSync, readFileSync } from 'node:fs';
import { Agent, request } from 'node:http';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { newestSignInCode } from '../e2e/sign-in-code.mjs';

/**
 * One request to `127.0.0.1:<port>` as `host`. Resolves to `{ status, headers, text }`; rejects on
 * a connection error or when no full answer arrived within `timeoutMs`.
 */
export function hostRequest(port, host, path, options = {}) {
  const { method = 'GET', headers = {}, body, timeoutMs = 30_000, agent } = options;
  const all = { host, ...headers };
  if (method !== 'GET' && !('origin' in all)) all.origin = `http://${host}`;
  if (body !== undefined) all['content-length'] = String(Buffer.byteLength(body));
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, path, method, headers: all, agent }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('error', reject);
      res.on('end', () =>
        resolve({
          status: res.statusCode ?? 0,
          headers: res.headers,
          text: Buffer.concat(chunks).toString('utf8'),
        }),
      );
    });
    req.setTimeout(timeoutMs, () => req.destroy(new Error(`no answer within ${timeoutMs} ms`)));
    req.on('error', reject);
    if (body !== undefined) req.write(body);
    req.end();
  });
}

/**
 * An agent that keeps connections open and never sends on one its server may be closing: that
 * request would be lost, and counted as a loss of the product. A connection without a request is
 * dropped after `idleMs`, which must be shorter than the server keeps it, and one second before
 * the end the server names in its `Keep-Alive` header (Node reads that header only when the agent
 * has a `timeout`). A request that takes longer than `idleMs` is not cut.
 */
export const keepAliveAgent = (maxSockets, idleMs) =>
  new Agent({ keepAlive: true, maxSockets, timeout: idleMs });

/** Messages of the fake inbox (`FAKE_INBOX_DIR`) for an address, oldest first. */
export function inboxFor(dir, email) {
  let names = [];
  try {
    names = readdirSync(dir)
      .filter((n) => n.endsWith('.json'))
      .sort();
  } catch {
    return [];
  }
  return names
    .map((n) => JSON.parse(readFileSync(join(dir, n), 'utf8')))
    .filter((m) => m.to?.toLowerCase() === email.toLowerCase());
}

/** The newest sign-in code mailed after the first `before` messages, waiting up to 10 s. */
export async function codeFor(dir, email, before) {
  for (let i = 0; i < 100; i++) {
    const code = newestSignInCode(inboxFor(dir, email).slice(before));
    if (code) return code;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`no sign-in code arrived for ${email}`);
}

/** The cookie header of a set of `set-cookie` values (name=value pairs only). */
export function cookieOf(setCookie) {
  const list = Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : [];
  return list.map((c) => c.split(';')[0]).join('; ');
}

/**
 * Signs `email` in on `host` through the API (a code from the fake inbox) and returns a session:
 * `call(procedure, input)` resolves to `{ status, data, text, build }` (`build`: the header
 * `x-rehearsal-build` of the switch proxy, when there is one).
 */
export async function apiSession(port, host, email, inboxDir, { agent, timeoutMs } = {}) {
  const post = (path, payload, cookie) =>
    hostRequest(port, host, path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
      body: JSON.stringify(payload),
      agent,
      timeoutMs,
    });
  const before = inboxFor(inboxDir, email).length;
  const sent = await post('/api/auth/email-otp/send-verification-otp', { email, type: 'sign-in' });
  if (sent.status !== 200)
    throw new Error(`sign-in of ${email}: sending a code answered ${sent.status}`);
  const otp = await codeFor(inboxDir, email, before);
  const verified = await post('/api/auth/sign-in/email-otp', { email, otp });
  if (verified.status !== 200) {
    throw new Error(`sign-in of ${email}: verifying the code answered ${verified.status}`);
  }
  const cookie = cookieOf(verified.headers['set-cookie']);
  if (!cookie) throw new Error(`sign-in of ${email}: no session cookie`);
  return {
    email,
    host,
    async call(procedure, input = {}) {
      const res = await post(`/api/rpc/${procedure.split('.').join('/')}`, { json: input }, cookie);
      let data;
      try {
        data = res.text ? JSON.parse(res.text)?.json : undefined;
      } catch {
        data = undefined;
      }
      return { status: res.status, data, text: res.text, build: res.headers['x-rehearsal-build'] };
    },
  };
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- KS1: the switch rehearsed under load (`pnpm rehearse:split`) ----------

/** The targets of KS1 (docs/design/part-02.md section 9, "K4 for the switch"). */
export const KS1 = {
  minRequests: 5000,
  minAfterFlip: 1000,
  minCompared: 1000,
  maxLockMs: 500,
};

const SPLIT_TENANT_LINE =
  /records-split: tenant ([0-9a-f-]+): (\d+) rows in (\d+) ms, longest lock (\d+) ms, repaired (\d+)/;

/**
 * The tenant line of the online step `0250_records_split` (packages/db/src/records-split.ts):
 * `{ tenantId, rows, ms, lockMs, repaired }`, or null for any other line.
 */
export function parseSplitLine(line) {
  const m = SPLIT_TENANT_LINE.exec(line);
  if (!m) return null;
  return {
    tenantId: m[1],
    rows: Number(m[2]),
    ms: Number(m[3]),
    lockMs: Number(m[4]),
    repaired: Number(m[5]),
  };
}

/**
 * Compares what the API answered with the live rows of `tenant.records_v2`.
 * `known`: `{ tenantId, id, version, values, laterWrite }` per record the load saw; `rows`: a Map
 * of `<tenantId> <id>` to `{ version, values }` (`data || data_long`) of the live rows read. A row
 * the load never saw is not looked at. A record matches when its row has the same version and the
 * same values, or a higher version while a later write of the load is known (`laterWrite`: an
 * update of it got no good answer). Resolves to `{ compared, mismatched, byTenant, mismatches }`
 * (`byTenant`: compared records per tenant; `mismatches`: the first 20, with the reason).
 */
export function compareRecords(known, rows) {
  const out = { compared: 0, mismatched: 0, byTenant: {}, mismatches: [] };
  const miss = (k, reason, row) => {
    out.mismatched++;
    if (out.mismatches.length < 20) {
      out.mismatches.push({
        tenantId: k.tenantId,
        id: k.id,
        reason,
        answered: { version: k.version, values: k.values },
        stored: row ? { version: row.version, values: row.values } : null,
      });
    }
  };
  for (const k of known) {
    out.compared++;
    out.byTenant[k.tenantId] = (out.byTenant[k.tenantId] ?? 0) + 1;
    const row = rows.get(`${k.tenantId} ${k.id}`);
    if (!row) miss(k, 'no live row in records_v2', null);
    else if (row.version === k.version) {
      if (!isDeepStrictEqual(row.values, k.values)) miss(k, 'values differ', row);
    } else if (!(row.version > k.version && k.laterWrite)) miss(k, 'version differs', row);
  }
  return out;
}

/**
 * The verdict of a KS1 result (the fields of the `KS1_RESULT` line, plus `comparedByTenant` and
 * `wroteTo`: the tenants the load wrote to). Resolves to `{ pass, reasons }`; `reasons` names
 * every target missed.
 */
export function ks1Verdict(r) {
  const reasons = [];
  if (r.failed !== 0) reasons.push(`${r.failed} request(s) failed`);
  if (!(r.requests >= KS1.minRequests)) {
    reasons.push(`${r.requests} requests, fewer than ${KS1.minRequests}`);
  }
  if (!(r.afterFlip >= KS1.minAfterFlip)) {
    reasons.push(`${r.afterFlip} requests after the last flip, fewer than ${KS1.minAfterFlip}`);
  }
  if (r.repaired !== 0) reasons.push(`${r.repaired} row(s) repaired`);
  if (!(r.tenants >= 1) || r.split !== r.tenants) {
    reasons.push(`${r.split} of ${r.tenants} tenant(s) split`);
  }
  if (r.mismatched !== 0) reasons.push(`${r.mismatched} record(s) differ from the API's answer`);
  if (!(r.compared >= KS1.minCompared)) {
    reasons.push(`${r.compared} record(s) compared, fewer than ${KS1.minCompared}`);
  }
  for (const t of r.wroteTo ?? []) {
    if (!((r.comparedByTenant ?? {})[t] >= 1)) reasons.push(`no record compared in tenant ${t}`);
  }
  if (!(Number.isFinite(r.longestLockMs) && r.longestLockMs <= KS1.maxLockMs)) {
    reasons.push(`longest lock ${r.longestLockMs} ms, over ${KS1.maxLockMs} ms`);
  }
  return { pass: reasons.length === 0, reasons };
}

/** The docs/KPI_LOG.md row of a KS1 reading. */
export function ks1Row(date, tag, r, verdict) {
  const reading =
    `${r.failed} failed of ${r.requests}, ${r.afterFlip} after the last flip; ` +
    `${r.split} of ${r.tenants} tenants split, ${r.repaired} repaired; ` +
    `${r.mismatched} of ${r.compared} records differ; longest lock ${r.longestLockMs} ms`;
  const note = verdict.pass
    ? 'target met'
    : `target missed: ${verdict.reasons.join('; ').replaceAll('|', '/')}`;
  return `| ${date} | ${tag} | KS1 | ${reading} | ${note}; pnpm rehearse:split |`;
}

// ---------- KL1: the switch of the audit log under load (`pnpm rehearse:logs`) ----------

/** The targets of KL1 (docs/design/part-11.md section 9). */
export const KL1 = { minRequests: 5000 };
export const KL1_TARGET =
  '0 failed of >= 5000; 0 audit rows lost or doubled; 0 events lost; mismatched 0';

const count = (n) => (Number.isInteger(n) && n >= 0 ? n : 0);

/**
 * The audit counts of one tenant the load used. `c`: what the database holds (the `perTenant`
 * entry of `logsCountSql` of tools/rehearse/upgrade.mjs: `before`, `beforeLost`, `found`,
 * `duplicateIds`, `equalTwins`, `differentTwins`, `oldLeft`, `v2Rows`); `w`: the load's writes to
 * it (`{ ok, unknown }` of `stats.writes`). A row is lost when a row readers saw before the switch
 * is gone or changed, or when the load got more good answers than its users have audit rows; it
 * is doubled when an id shows twice through the readers' source, when an old row still has an
 * equal twin in the new table, or when the users have more audit rows than writes that may have
 * been stored (`ok` plus `unknown`).
 */
export function kl1Tenant(c, w = {}) {
  const ok = count(w.ok);
  const unknown = count(w.unknown);
  const found = count(c.found);
  const lostWrites = Math.max(0, ok - found);
  const extraWrites = Math.max(0, found - ok - unknown);
  return {
    written: ok,
    unknown,
    found,
    before: count(c.before),
    lost: count(c.beforeLost) + lostWrites,
    doubled: count(c.duplicateIds) + count(c.equalTwins) + extraWrites,
    differentTwins: count(c.differentTwins),
    oldLeft: count(c.oldLeft),
    v2Rows: count(c.v2Rows),
  };
}

/** The sum of `kl1Tenant` over every tenant: `{ written, found, before, lost, doubled, ... }`. */
export function kl1Totals(tenants) {
  const keys = ['written', 'unknown', 'found', 'before', 'lost', 'doubled', 'differentTwins'];
  const out = Object.fromEntries(keys.map((k) => [k, 0]));
  for (const t of Object.values(tenants)) for (const k of keys) out[k] += t[k];
  return out;
}

/**
 * The verdict of a KL1 result (the fields of the `KL1_RESULT` line). Resolves to
 * `{ pass, reasons }`; `reasons` names every target missed. Besides the targets, the reading must
 * show the switch happened under load: the flag ends at `v2`, the step copied rows, requests were
 * made while it ran and each tenant the load used got writes.
 */
export function kl1Verdict(r) {
  const reasons = [];
  if (r.failed !== 0) reasons.push(`${r.failed} request(s) failed`);
  if (!(r.requests >= KL1.minRequests)) {
    reasons.push(`${r.requests} requests, fewer than ${KL1.minRequests}`);
  }
  if (r.audit?.lost !== 0) reasons.push(`${r.audit?.lost} audit row(s) lost`);
  if (r.audit?.doubled !== 0) reasons.push(`${r.audit?.doubled} audit row(s) doubled`);
  if (r.events?.lost !== 0) reasons.push(`${r.events?.lost} event(s) lost`);
  if (r.events?.twice !== 0) reasons.push(`${r.events?.twice} event(s) run twice`);
  if (r.mismatched !== 0) reasons.push(`mismatched ${r.mismatched}`);
  if (r.audit?.differentTwins !== 0) {
    reasons.push(`${r.audit?.differentTwins} old row(s) whose twin differs`);
  }
  if (r.flag !== 'v2') reasons.push(`the flag is ${r.flag}, not v2`);
  if (!(r.copied >= 1)) reasons.push('the switch copied no audit row');
  if (!(r.duringSwitch >= 1)) reasons.push('no request was made while the switch ran');
  const tenants = Object.entries(r.tenants ?? {});
  if (tenants.length === 0) reasons.push('no tenant of the load was counted');
  for (const [id, t] of tenants) {
    if (!(t.written >= 1)) reasons.push(`no write of the load in tenant ${id}`);
  }
  return { pass: reasons.length === 0, reasons };
}

/** The docs/KPI_LOG.md row of a KL1 reading. */
export function kl1Row(date, tag, r, verdict) {
  const reading =
    `${r.failed} failed of ${r.requests} (${r.duringSwitch} during the switch); ` +
    `audit ${r.audit.lost} lost, ${r.audit.doubled} doubled (${r.audit.found} rows of ${r.audit.written} writes, ` +
    `${r.audit.before} rows before the switch); events ${r.events.lost} lost of ${r.events.events}; ` +
    `mismatched ${r.mismatched}; copied ${r.copied}, deleted ${r.deleted}`;
  const note = verdict.pass
    ? 'target met'
    : `target missed: ${verdict.reasons.join('; ').replaceAll('|', '/')}`;
  return `| ${date} | ${tag} | KL1 | ${reading} | ${note}; pnpm rehearse:logs |`;
}

// ---------- KL5: the archive and the drop of an old month under load (`pnpm rehearse:archive`) ----------

/** The targets of KL5 (docs/design/part-11.md section 9). */
export const KL5 = { minRequests: 5000, maxSaveMs: 500, tenants: 1000 };
export const KL5_TARGET =
  'one month of 1000 tenants: 0 failed of >= 5000; longest save during the drop <= 500 ms; mismatched 0';

/** The names of the audit month 15 months before the month of `now` (UTC): what KL5 archives. */
export function archiveMonth(now) {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 15, 1));
  const from = start.toISOString().slice(0, 10);
  const month = from.slice(0, 7);
  return {
    /** The first day, for `pnpm db:parts --from`. */
    from,
    part: `tenant_time.audit_log_v2_y${month.replace('-', 'm')}`,
    /** The name of a tenant's retained file of the month (`retained.ts` of @erp/server-admin). */
    file: `${month}-archive.jsonl.gz`,
  };
}

/**
 * Compares the archive with the rows planted. `planted`: `{ tenantId, rows, ids }` per tenant with
 * rows (`ids`: a hash of its row ids in order); `files`: `{ tenantId, name, rows, ids }` per file
 * found in the ops store; `expected`: the rows per tenant of the archive run; `registered`:
 * `{ tenantId, name, rows }` per row of `platform.retained_archives`. A tenant matches when it has
 * exactly one file, named `name`, with exactly its rows, registered once with that count, and the
 * run expected that count; a tenant without planted rows must have none of the three. Resolves to
 * `{ tenants, rows, files, mismatched, mismatches }` (`mismatches`: the first 20, with the reason).
 */
export function compareArchive({ planted, files, expected, registered, name }) {
  const group = (list) => {
    const out = new Map();
    for (const x of list) out.set(x.tenantId, [...(out.get(x.tenantId) ?? []), x]);
    return out;
  };
  const plantedOf = new Map(planted.map((p) => [p.tenantId, p]));
  const filesOf = group(files);
  const registeredOf = group(registered);
  const reasonOf = (tenantId) => {
    const p = plantedOf.get(tenantId);
    const f = filesOf.get(tenantId) ?? [];
    const r = registeredOf.get(tenantId) ?? [];
    if (!p) return 'archived without a planted row';
    if (f.length !== 1) return `${f.length} files`;
    if (f[0].name !== name) return `file ${f[0].name}, not ${name}`;
    if (f[0].rows !== p.rows) return `${f[0].rows} lines of ${p.rows} rows`;
    if (f[0].ids !== p.ids) return 'other ids than planted';
    if (expected[tenantId] !== p.rows) return `expected ${expected[tenantId]} of ${p.rows} rows`;
    if (r.length !== 1 || r[0].name !== name || r[0].rows !== p.rows) return 'registered otherwise';
    return null;
  };
  const all = new Set([
    ...plantedOf.keys(),
    ...filesOf.keys(),
    ...registeredOf.keys(),
    ...Object.keys(expected),
  ]);
  const mismatches = [];
  for (const tenantId of [...all].sort()) {
    const reason = reasonOf(tenantId);
    if (reason !== null) mismatches.push({ tenantId, reason });
  }
  return {
    tenants: planted.length,
    rows: planted.reduce((n, p) => n + p.rows, 0),
    files: files.length,
    mismatched: mismatches.length,
    mismatches: mismatches.slice(0, 20),
  };
}

/**
 * The parts of the dated tables, but `archived`, that a drop changed: `before` and `after` are
 * `{ part, bounds, closed, rows }` per part. A part changed when it is gone, has other bounds, lost
 * rows, or (`closed`: its time was over before the load began) has another count at all. A new
 * part is no change: the owner run makes the parts of the days to come.
 */
export function changedParts(before, after, archived) {
  const now = new Map(after.map((p) => [p.part, p]));
  return before
    .filter((b) => b.part !== archived)
    .filter((b) => {
      const a = now.get(b.part);
      return !a || a.bounds !== b.bounds || a.rows < b.rows || (b.closed && a.rows !== b.rows);
    })
    .map((b) => b.part);
}

/**
 * The verdict of a KL5 result (the fields of the `KL5_RESULT` line). Resolves to
 * `{ pass, reasons }`; `reasons` names every target missed. Besides the targets, the reading must
 * show that the month of every tenant left the database (`state` of its run, `dropped`), that
 * nothing else did (`changedParts`), that saves were timed during the drop, and that the audit log
 * could be read all the while; how long such a read waited has no target.
 */
export function kl5Verdict(r) {
  const reasons = [];
  if (r.failed !== 0) reasons.push(`${r.failed} request(s) failed`);
  if (!(r.requests >= KL5.minRequests)) {
    reasons.push(`${r.requests} requests, fewer than ${KL5.minRequests}`);
  }
  if (!(r.savesDuringDrop >= 1) || !Number.isFinite(r.saveMaxMsDuringDrop)) {
    reasons.push('no save was timed during the drop');
  } else if (r.saveMaxMsDuringDrop > KL5.maxSaveMs) {
    reasons.push(`a save took ${r.saveMaxMsDuringDrop} ms during the drop, over ${KL5.maxSaveMs}`);
  }
  if (r.mismatched !== 0) reasons.push(`mismatched ${r.mismatched}`);
  if (!(r.tenants >= KL5.tenants)) {
    reasons.push(`${r.tenants} tenants archived, fewer than ${KL5.tenants}`);
  }
  if (r.state !== 'done') reasons.push(`the archive run is ${r.state}, not done`);
  if (r.dropped !== true) reasons.push('the month is still in the database');
  if (r.changedParts?.length !== 0) {
    reasons.push(`other parts changed: ${r.changedParts?.join(', ')}`);
  }
  if (!(r.auditReads >= 1)) reasons.push('no audit read was timed during the drop');
  if (r.auditReadsFailed !== 0) reasons.push(`${r.auditReadsFailed} audit read(s) failed`);
  return { pass: reasons.length === 0, reasons };
}

/**
 * The docs/KPI_LOG.md row of a KL5 reading; its id carries the track, since `pnpm kpi:limits`
 * (track T06C) writes a `KL5` of its own.
 */
export function kl5Row(date, tag, r, verdict) {
  const reading =
    `${r.failed} failed of ${r.requests}; longest save during the drop ${r.saveMaxMsDuringDrop} ms ` +
    `(${r.savesDuringDrop} saves), longest audit read ${r.auditReadMaxMsDuringDrop} ms; ` +
    `${r.tenants} tenants, ${r.rows} rows, ${r.files} files, mismatched ${r.mismatched}; ` +
    `archive ${r.archiveMs} ms, drop ${r.dropMs} ms`;
  const note = verdict.pass
    ? 'target met'
    : `target missed: ${verdict.reasons.join('; ').replaceAll('|', '/')}`;
  return `| ${date} | ${tag} | T11F-KL5 | ${reading} | ${note}; pnpm rehearse:archive |`;
}
