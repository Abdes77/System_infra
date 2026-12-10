// Shared by tools/rehearse: requests from Node to a `*.localhost` host, the fake inbox and the
// sign-in of a seeded user. `acme.localhost` does not resolve in Node, so a request dials
// 127.0.0.1 on the port and names the host in the `Host` header, through `node:http` (Node's
// `fetch` replaces that header with the address it dials).
import { readdirSync, readFileSync } from 'node:fs';
import { request } from 'node:http';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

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

/** The six-digit code of the newest message after the first `before` ones, waiting up to 10 s. */
export async function codeFor(dir, email, before) {
  for (let i = 0; i < 100; i++) {
    const message = inboxFor(dir, email).slice(before).at(-1);
    const code = `${message?.subject ?? ''} ${message?.text ?? ''}`.match(/\b(\d{6})\b/)?.[1];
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
