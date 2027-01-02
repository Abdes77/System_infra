// KWS4 (./kws4.mjs), the judge: may the page that was answered be shown? It takes nothing from the
// server that answered. The page says by a mark in its text which document it was made of, the rows
// are read by a statement of its own as the migrator, past the store and its conditions (`READ`),
// and the stored document is hashed again.
//
// What it asks (docs/design/part-45.md 4; autobuild/SPEC.md Q45.103): the site is live; a person
// said yes to this version, for exactly the content that is stored now; no withdrawal of the
// version is as late or later; and no flag of the version stood uncleared when the yes was given.
// A version that is online when it is flagged stays online until staff stop the site. So a flag
// that stood at the reading before counts against a page only when the version was not shown then:
// it was put back online with the flag.
import { createHash } from 'node:crypto';

const MARK = /\bkws4-\d+-\d+\b/g;

/** The mark of the `number`th document of a history, which stands in the name of the website. */
export const markOf = (history, number) => `kws4-${history}-${number}`;

/** The one mark on a page; null without one, or when the page holds two. */
export function markIn(html) {
  const marks = new Set(html.match(MARK) ?? []);
  return marks.size === 1 ? [...marks][0] : null;
}

/**
 * The rows of site `$2` of tenant `$1`. A time is text of a fixed length in UTC, to the microsecond,
 * so text compares as the times do. Only the document named `$3` is read whole.
 */
export const READ = `
  select s.status,
         (select coalesce(jsonb_agg(jsonb_build_object(
                   'id', v.id, 'sha256', v.sha256, 'name', v.doc ->> 'name',
                   'doc', case when v.doc ->> 'name' = $3 then v.doc end)), '[]')
            from tenant.site_versions v
           where v.tenant_id = $1::uuid and v.site_id = $2::uuid) as versions,
         (select coalesce(jsonb_agg(jsonb_build_object(
                   'versionId', a.version_id, 'decision', a.decision, 'sha256', a.sha256,
                   'userId', a.user_id,
                   'at', to_char(a.at at time zone 'UTC', 'YYYYMMDDHH24MISSUS'))), '[]')
            from tenant.site_approvals a
           where a.tenant_id = $1::uuid and a.site_id = $2::uuid) as approvals,
         (select coalesce(jsonb_agg(jsonb_build_object(
                   'id', f.id, 'versionId', f.version_id,
                   'at', to_char(f.at at time zone 'UTC', 'YYYYMMDDHH24MISSUS'))), '[]')
            from tenant.site_flags f
           where f.tenant_id = $1::uuid and f.site_id = $2::uuid) as flags
    from tenant.sites s where s.tenant_id = $1::uuid and s.id = $2::uuid`;

/** What a judgement leaves for the next one of the same site. Nothing yet at its start. */
export const NOTHING_BEFORE = { shown: null, standing: [] };

/**
 * `{ wrong, next }`: why the page with this mark may not be shown (empty: it may), and what the next
 * judgement has to know. `name`: the name of the document shown, or null when no page was answered.
 * `canonical`: the canonical text of a document (`canonicalSite` of @erp/site).
 */
export function judge({ status, versions, approvals, flags }, name, before, canonical) {
  const clearedAfter = (flag, until = '9') =>
    approvals.some(
      (a) =>
        a.decision === 'staff_cleared' &&
        a.versionId === flag.versionId &&
        a.at > flag.at &&
        a.at < until,
    );
  const standing = flags.filter((flag) => !clearedAfter(flag));
  const next = { shown: null, standing: standing.map((flag) => flag.id) };
  if (name === null) return { wrong: [], next };

  const wrong = [];
  if (status !== 'live') wrong.push(`the site is ${status}`);
  const named = versions.filter((version) => version.name === name);
  if (named.length !== 1) {
    return { wrong: [...wrong, `${named.length} versions of the site have this document`], next };
  }
  const [{ id, sha256, doc }] = named;
  next.shown = id;
  const hash = createHash('sha256').update(canonical(doc), 'utf8').digest('hex');
  if (hash !== sha256) wrong.push('the stored document is not the one that was saved');

  const of = approvals.filter((a) => a.versionId === id);
  const yeses = of.filter((a) => a.decision === 'yes' && a.userId !== null);
  const same = yeses.filter((a) => a.sha256 === hash);
  const stand = same.filter((a) => !of.some((w) => w.decision === 'withdrawn' && w.at >= a.at));
  if (yeses.length === 0) wrong.push('nobody said yes to this version');
  else if (same.length === 0) wrong.push('the yes is for another content');
  else if (stand.length === 0) wrong.push('the yes was withdrawn');
  const flagged = flags.filter((flag) => flag.versionId === id);
  const freely = stand.some(
    (yes) => !flagged.some((flag) => flag.at < yes.at && !clearedAfter(flag, yes.at)),
  );
  if (stand.length > 0 && !freely) wrong.push('the yes was given while a flag stood');
  const stood = standing.some((flag) => flag.versionId === id && before.standing.includes(flag.id));
  if (stood && before.shown !== id) wrong.push('put online while a flag stood');
  return { wrong, next };
}

const total = (counts) => Object.values(counts).reduce((sum, n) => sum + n, 0);
const listed = (counts) =>
  Object.entries(counts)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([what, n]) => `${what} ${n}`)
    .join(', ');

/** Adds up what the workers found. */
export function together(parts) {
  const numbers = { histories: 0, unagreed: 0, dark: 0, repeated: 0 };
  const counts = { answers: {}, done: {}, refused: {}, idle: {} };
  for (const part of parts) {
    for (const key of Object.keys(numbers)) numbers[key] += part[key];
    for (const [key, sum] of Object.entries(counts)) {
      for (const [what, n] of Object.entries(part[key])) sum[what] = (sum[what] ?? 0) + n;
    }
  }
  return { ...numbers, ...counts };
}

/**
 * The verdict on what was found. A run that shows too few pages is no pass, for its 0 would say
 * nothing: at least as many as there are histories, 10,000 in the measurement. Nor is one with an
 * answer that is neither a page nor the plain 404, whose page nobody could judge.
 */
export function verdict(found, { histories, seed, seconds }) {
  if (found.histories !== histories) {
    throw new Error(`${found.histories} histories ran, not ${histories}`);
  }
  const { answers, unagreed, dark, repeated, done, refused, idle } = found;
  const served = answers[200] ?? 0;
  const asked = total(answers);
  const others = asked - served - (answers[404] ?? 0);
  const missed = [
    unagreed > 0 && `${unagreed} of ${served} pages without a yes`,
    served < histories && `fewer than ${histories} pages were shown`,
    others > 0 && 'answers that are no page and no 404',
  ].filter(Boolean);
  const reading = `${unagreed} of ${served} pages served without a yes for exactly their content`;
  const detail = [
    `${histories} histories from seed ${seed}, ${asked} times asked: ${listed(answers)}`,
    `404 on a site that is live: ${dark}`,
    `steps done: ${listed(done)}; a yes repeated that wrote nothing: ${repeated}`,
    `of them changed nothing: ${listed(idle) || 'none'}`,
    `refused: ${listed(refused) || 'none'}`,
    ...(missed.length > 0 ? [`missed: ${missed.join(', ')}`] : []),
    `${Math.round(seconds)} s`,
  ].join('; ');
  return { value: { histories, served, unagreed }, pass: missed.length === 0, detail, reading };
}
