// Checks of track TPO9 (`@erp/posts`), written by the planning agent. Every step protects this file and
// `autobuild/steps/tpo9-src/`; a builder edits neither. `node autobuild/steps/tpo9-checks.mjs <mode> [step]`,
// from anywhere; exit 1 with one line per problem.
//
//   step <id>      the step's own test files exist, hold enough tests and pass with the whole package, nothing
//                  skipped; `src/index.ts` exports exactly the names of the steps so far; the answers fixed by
//                  the plan (of this step and of all before it) are right
//   verify <id>    the report has the line `Verify: exit 0 in <n> s`
//   plants         TPO9S09: `--plant all --gate` finds every planted fault, and there are as many as the rule
//                  files have numbers the check can reach (counted here, apart from the tool)
//   repairs        TPO9S09: every changed file of packages/posts/src stands under `Disagreements:` in the report
//   docs           TPO9S10: sections, decisions, KPI row and report lines are there; no line of a document deleted
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const PKG = 'packages/posts';
const ORDER = ['01', '02', '03a', '03b', '04', '05', '06a', '06b', '07', '08a', '08b'];
const errors = [];
const read = (f) => (existsSync(join(root, f)) ? readFileSync(join(root, f), 'utf8') : '');
const run = (cmd, args) => spawnSync(cmd, args, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 });
const load = (f) => import(pathToFileURL(join(root, PKG, f)).href);

/** Test files a step adds, with the least number of passing tests in each. */
const TESTS = {
  '01': { 'walk/walk.test.ts': 105, 'pure.test.ts': 25, 'surface.test.ts': 4 },
  '02': { 'rules.test.ts': 30 },
  '03a': { 'text.test.ts': 40, 'finders.test.ts': 30 },
  '03b': { 'files.test.ts': 30 },
  '04': { 'target.test.ts': 25, 'time.test.ts': 12 },
  '05': { 'kinds.test.ts': 40 },
  '06a': { 'read-doc.test.ts': 30, 'signs.test.ts': 30 },
  '06b': { 'check.test.ts': 70 },
  '07': { 'slots.test.ts': 15 },
  '08a': { 'stand-in/sending.test.ts': 60, 'stand-in/judge.test.ts': 40 },
  '08b': { 'stand-in/beside.test.ts': 30 },
};
/** Values of `src/index.ts` each step adds. */
const EXPORTS = {
  '01': ['FIGURE_KEYS', 'NETWORKS', 'NO_ACCOUNT_FACTS', 'NOTHING_PREPARED', 'OUR_LIMITS', 'POST_ISSUE_CODES', 'POST_STATES', 'TARGET_MOVES', 'TARGET_STATES'],
  '02': ['rulesOf'],
  '03a': ['countText', 'fitText', 'formOf', 'normalText'],
  '03b': ['partsOf', 'shapesFor'],
  '04': ['NEEDS_YES_HOURS', 'needsYesMark', 'nextTarget', 'postState'],
  '05': ['POST_KINDS', 'checkPostKind'],
  '06a': [],
  '06b': ['checkPost'],
  '07': ['slotRoom', 'slotsBetween'],
  '08a': [],
  '08b': [],
};

const same = (what, got, want) => {
  if (!isDeepStrictEqual(got, want)) errors.push(`${what}: ${JSON.stringify(got)}, expected ${JSON.stringify(want)}`);
};
const throws = (what, f) => {
  try {
    f();
  } catch {
    return;
  }
  errors.push(`${what}: no exception`);
};
const isFrozen = (x) => typeof x !== 'object' || x === null || (Object.isFrozen(x) && Object.values(x).every(isFrozen));

const NOW = '2027-01-04T08:00:00.000Z';
const picture = (id, width, height, more = {}) => ({ id, kind: 'picture', format: 'jpeg', codec: null, width, height, bytes: 400_000, seconds: null, ai: false, photographic: false, marked: false, ...more });
const video = (id, bytes, more = {}) => ({ ...picture(id, 1080, 1920), kind: 'video', format: 'mp4', bytes, seconds: 20, ...more });
const channel = (text, more = {}) => ({ text, title: null, link: null, linkTitle: null, mediaIds: [], wishes: {}, options: {}, ...more });
const docOf = (channels) => ({ format: 1, language: 'en', base: { text: 'Hello', link: null, hashtags: [], mediaIds: [], alt: {} }, channels, claims: [], ai: { text: false, pictures: false } });

/** The answers fixed by the plan. `P`: the package's entry. */
const ANSWERS = {
  '01'(P) {
    same('NETWORKS', [...P.NETWORKS].sort(), ['facebook', 'google_business', 'instagram', 'linkedin', 'tiktok', 'x', 'youtube']);
    same('number of issue codes', P.POST_ISSUE_CODES.length, 23);
    same('states and moves', [P.TARGET_STATES.length, P.TARGET_MOVES.length, P.POST_STATES.length], [13, 17, 11]);
    same('NOTHING_PREPARED', P.NOTHING_PREPARED, { kind: 'prepared', values: {}, draftId: null, addresses: {}, keptUntil: null });
    for (const f of ['pictureBytes', 'videoBytes', 'requestBytes']) if (!(P.OUR_LIMITS[f] > 0)) errors.push(`OUR_LIMITS.${f} is missing`);
    const cruiser = read('.dependency-cruiser.cjs');
    for (const line of [`'${PKG}'`, 'posts-core', `f === '${PKG}'`]) if (!cruiser.includes(line)) errors.push(`.dependency-cruiser.cjs has no ${line}`);
    if (!read('tools/checks/layout.mjs').includes("'posts'")) errors.push("tools/checks/layout.mjs has no 'posts'");
    if (!read(`${PKG}/package.json`).includes('tsconfig.test.json')) errors.push('the script typecheck leaves the tests out');
  },
  '02'(P) {
    const r = (n) => P.rulesOf(n);
    same('text.max', P.NETWORKS.map((n) => [n, r(n).text.max]), [['facebook', 63206], ['instagram', 2200], ['linkedin', 3000], ['google_business', 1500], ['tiktok', 2200], ['x', 280], ['youtube', 5000]]);
    same('automatic', P.NETWORKS.filter((n) => r(n).automatic === 'needs_yes'), ['linkedin', 'tiktok']);
    same('planAhead', P.NETWORKS.filter((n) => !r(n).planAhead), ['linkedin', 'tiktok']);
    same('facebook once', r('facebook').once, { text: 'look', picture: 'look', pictures: 'look', video: 'two_step' });
    same('linkedin link', r('linkedin').link, { text: 'field', picture: 'field', pictures: 'in_text', video: 'in_text' });
    same('instagram pictures', [r('instagram').pictures?.max, r('instagram').pictures?.minWidth, r('instagram').pictures?.maxWidth, r('instagram').pictures?.ratioFrom, r('instagram').pictures?.ratioTo], [10, 320, 1440, 0.8, 1.91]);
    same('price of x', r('x').price, { post: 15000, postWithLink: 200000, read: 5000 });
    same('phoneInText', P.NETWORKS.filter((n) => !r(n).phoneInText), ['google_business']);
    same('parts of tiktok', r('tiktok').video?.parts, { least: 5_000_000, most: 6_291_456, step: 1, rest: 'in_last' });
    for (const n of P.NETWORKS) {
      if (!isFrozen(r(n))) errors.push(`rulesOf(${n}) is not frozen at every depth`);
      if (!existsSync(join(root, PKG, `src/rules/${n}.json`))) errors.push(`src/rules/${n}.json is missing`);
      const max = r(n).sources.find((s) => s.what === 'text.max');
      if (!max?.page.startsWith('https://')) errors.push(`${n}: text.max has no source`);
      else if (max.confirmed !== !['facebook', 'google_business'].includes(n)) errors.push(`${n}: text.max is marked wrongly`);
    }
    for (const n of ['__proto__', 'constructor', '']) throws(`rulesOf('${n}')`, () => r(n));
  },
  async '03a'(P) {
    for (const { text, weight, exact } of JSON.parse(read('autobuild/steps/tpo9-src/test/x-weights.json'))) {
      const got = P.countText(text, 'x_weighted');
      if (exact ? got !== weight : got < weight) errors.push(`countText(${JSON.stringify(text).slice(0, 60)}, x_weighted): ${got}, X's library says ${weight}`);
    }
    same('utf16 and codepoint', [P.countText('a😀', 'utf16'), P.countText('a😀', 'codepoint')], [3, 2]);
    same('formOf', [[], ['picture'], ['picture', 'picture'], ['video'], ['video', 'video'], ['picture', 'video']].map((k) => P.formOf(k.map((kind) => ({ kind })))), ['text', 'picture', 'pictures', 'video', null, null]);
    const parts = { link: 'https://ours.example.com/a', hashtags: ['boats'], media: [], aiLine: null, aiLineAlways: false };
    const once = P.fitText('Hello', P.rulesOf('x'), parts);
    if (!once.text.startsWith('Hello') || !once.text.includes(parts.link) || !once.text.includes('#boats')) errors.push('fitText leaves a part out at X');
    same('fitText twice', P.fitText(once.text, P.rulesOf('x'), parts).text, once.text);
    same('fitText at Instagram', [P.fitText('Hello', P.rulesOf('instagram'), parts).leftOut, P.fitText('Hello', P.rulesOf('instagram'), parts).text.includes('https')], [['link'], false]);
    same('over', P.fitText('a'.repeat(300), P.rulesOf('x'), { ...parts, link: null, hashtags: [] }).over, 20);
    same('normalText', P.normalText(' e\u0301  a\r\nb\u200b '), '\u00e9 a b');
    const F = await load('src/finders.ts');
    same('hashtags', F.hashtagsIn('#boats a#b #1 https://a.example.com/#c ＃sea').length, 2);
    same('mentions', F.mentionsIn('@ours a@b.example.com https://a.example.com/@c hi @two.').length, 2);
  },
  '03b'(P) {
    const n = (bytes) => P.partsOf(bytes, P.rulesOf('tiktok').video.parts)?.length ?? null;
    same('partsOf at TikTok', [1, 4_999_999, 6_291_456, 6_291_457, 9_999_999, 10_000_000, 12_582_912, 12_582_913, 15_000_000].map(n), [1, 1, 1, null, null, 2, 2, null, 3]);
    same('partsOf at YouTube', P.partsOf(11_000_000, P.rulesOf('youtube').video.parts), [{ from: 0, to: 4_980_736 }, { from: 4_980_736, to: 9_961_472 }, { from: 9_961_472, to: 11_000_000 }]);
    const shape = (w, h, wish) => {
      const [s] = P.shapesFor([picture('p', w, h)], P.rulesOf('instagram'), wish && { p: wish });
      return s.problem ?? s.fit;
    };
    same('shapes at Instagram', [shape(1080, 1080), shape(2000, 1000), shape(800, 1176), shape(800, 1177), shape(1000, 3000), shape(300, 300), shape(1000, 3000, 'crop'), shape(2000, 1000, 'ground')], ['as_is', 'crop', 'crop', 'ground', 'ground', 'too_small', 'crop', 'ground']);
    const [wide] = P.shapesFor([picture('p', 9001, 3000)], P.rulesOf('instagram'));
    if (!(wide.width <= 1440 && wide.width / wide.height <= 1.91 && wide.maxBytes === 5_000_000)) errors.push(`a wide picture at Instagram: ${JSON.stringify(wide)}`);
    same('kinds of files', [P.shapesFor([video('v', 1000)], P.rulesOf('google_business'))[0].problem, P.shapesFor([video('v', 7_000_000)], P.rulesOf('tiktok'))[0].problem, P.shapesFor([video('v', 1000, { seconds: 91 })], P.rulesOf('facebook'))[0].problem], ['kind', 'parts', 'too_long']);
  },
  async '04'(P) {
    const want = 'prepare:waiting>preparing send:preparing>sending published:sending>published refused:preparing,sending,unsure>refused not_sent:preparing,sending,unsure>waiting lost:sending>unsure found:unsure,given_up>published again:unsure>waiting ask:waiting>needs_yes release:needs_yes,held>waiting hold:waiting,preparing,needs_yes>held lapse:needs_yes>lapsed renew:lapsed,refused>waiting give_up:waiting,preparing,needs_yes,held,unsure>given_up remove:published,remove_failed>removing removed:removing>removed not_removed:removing>remove_failed'
      .split(' ')
      .flatMap((one) => {
        const [move, from, to] = one.split(/[:>]/);
        return from.split(',').map((f) => `${f} ${move} ${to}`);
      });
    const got = P.TARGET_STATES.flatMap((f) => P.TARGET_MOVES.flatMap((m) => (P.nextTarget(f, m) === null ? [] : [`${f} ${m} ${P.nextTarget(f, m)}`])));
    same('arrows of nextTarget', got.sort(), want.sort());
    same('unknown names', [P.nextTarget('waiting', 'constructor'), P.nextTarget('__proto__', 'send')], [null, null]);
    same('postState', [[], ['waiting'], ['held'], ['published', 'published'], ['published', 'refused'], ['published', 'waiting'], ['unsure', 'published'], ['removed', 'refused'], ['removed', 'remove_failed'], ['removing', 'sending'], ['refused', 'given_up']].map((t) => P.postState(t)), ['draft', 'ready', 'held', 'published', 'partly', 'sending', 'sending', 'removed', 'partly_removed', 'removing', 'failed']);
    same('postState for later', P.postState(['waiting', 'needs_yes'], 'later'), 'planned');
    const mark = (h) => P.needsYesMark('2027-01-01T00:00:00.000Z', new Date(Date.UTC(2027, 0, 1) + h * 3_600_000 - (h % 1 ? 1 : 0)).toISOString());
    same('needsYesMark', [P.needsYesMark('2027-01-01T00:00:00.000Z', '2027-01-01T23:59:59.999Z'), mark(24), mark(71), mark(72)], ['open', 'late', 'late', 'lapsed']);
    const T = await load('src/time.ts');
    same('time.ts', [T.msOf('1970-01-02T00:00:00.000Z'), T.instantOf(0), T.isDay('2028-02-29'), T.isDay('2027-02-29'), T.isDay('2027-1-1')], [86_400_000, '1970-01-01T00:00:00.000Z', true, false, false]);
    for (const bad of ['2027-01-01', '2027-01-01T00:00:00', '2027-01-01T00:00:00+01:00', '2027-02-30T00:00:00.000Z', '']) throws(`msOf('${bad}')`, () => T.msOf(bad));
  },
  '05'(P) {
    same('POST_KINDS', P.POST_KINDS.map((k) => k.key), ['arrival', 'offer', 'news', 'tip', 'review', 'event', 'hours', 'team']);
    if (!isFrozen(P.POST_KINDS)) errors.push('POST_KINDS is not frozen at every depth');
    same('kinds that may have AI pictures', P.POST_KINDS.filter((k) => k.aiPictures).map((k) => k.key), ['news', 'tip', 'event', 'hours']);
    same('kinds that are never automatic', P.POST_KINDS.filter((k) => !k.automatic).map((k) => k.key), ['team']);
    const good = { key: 'pack.boats.launch', v: 1, names: { en: 'Launch' }, about: 'business', asks: [{ key: 'on', type: 'date', required: true, names: { en: 'Day' }, from: null }], facts: ['services'], guide: { en: 'Say when.' }, aiPictures: true, endsWith: 'on', notOn: [], automatic: true };
    same('a good kind of a pack', P.checkPostKind(good), []);
    const code = (more) => [...new Set(P.checkPostKind({ ...good, ...more }).map((i) => i.code))];
    same('codes of bad kinds', [code({ key: 'launch' }), code({ names: { sv: 'x' } }), code({ endsWith: 'x' }), code({ about: 'review' }), code({ guide: { en: 'a'.repeat(1501) } }), code({ extra: 1 }), code({ facts: ['gossip'] }), code({ key: 'pack.boats.team' })], [['key'], ['language'], ['ends_with'], ['ai_pictures'], ['too_long'], ['form'], ['facts'], ['automatic']]);
    for (const x of [null, undefined, 1, 'x', [], () => 1]) if (P.checkPostKind(x).length === 0) errors.push(`checkPostKind(${String(x)}) finds nothing`);
  },
  async '06a'() {
    const { readDoc } = await load('src/check/read-doc.ts');
    const { hiddenSigns, mailsIn, phonesIn } = await load('src/check/signs.ts');
    const good = docOf({ a: channel('Hello') });
    same('readDoc of a good document', readDoc(good), { doc: good, faults: [] });
    for (const x of [null, 1, [], {}, { ...good, format: 2 }, { ...good, extra: 1 }, JSON.parse('{"__proto__":{}}')]) {
      const { doc, faults } = readDoc(x);
      if (doc !== null || faults.length === 0) errors.push(`readDoc(${JSON.stringify(x)}) takes it`);
    }
    const half = readDoc(docOf({ a: channel('Hello'), b: channel(['x']) }));
    same('readDoc keeps the good channel', [Object.keys(half.doc?.channels ?? {}), half.faults.map((f) => f.channelId)], [['a'], ['b']]);
    same('hiddenSigns', ['a\u200bb', 'a\ud800', '\u202ea', '👨‍👩‍👧', 'می‌خواهم', 'a\u200db', 'a\nb', 'a\u0007'].map((t) => hiddenSigns(t).length), [1, 1, 1, 0, 0, 1, 0, 1]);
    same('phonesIn', ['Call +46 8 123 456 78', 'Call 08-123 456 78', '(555) 123-4567', '1 250 000 kr', '2027-03-01', '01.02.2027', 'https://a.example.com/0812345678'].map((t) => phonesIn(t).length), [1, 1, 1, 0, 0, 0, 0]);
    same('mailsIn', ['a@b.example.com', '@two', 'a @ b'].map((t) => mailsIn(t).length), [1, 0, 0]);
  },
  '06b'(P) {
    const account = P.NO_ACCOUNT_FACTS;
    const ctx = (media = []) => ({ now: NOW, at: NOW, by: 'person', kind: null, asks: [], unit: null, channels: Object.fromEntries(P.NETWORKS.map((n) => [n, { rules: P.rulesOf(n), account, earlier: [] }])), media, claims: [], own: { hosts: ['ours.example.com'], phones: [], mails: [], names: [] }, byPerson: [], aiLine: null, aiLineAlways: false });
    const codes = (channels, media, more = {}) => P.checkPost(docOf(channels), { ...ctx(media), ...more }).filter((i) => i.severity === 'error').map((i) => i.code);
    const one = [picture('p', 1080, 1080)];
    same('a good post', codes({ facebook: channel('Hello'), instagram: channel('Hello', { mediaIds: ['p'] }), x: channel('Hello https://ours.example.com/a', { link: 'https://ours.example.com/a' }) }, one), []);
    const long = P.checkPost(docOf({ x: channel('a'.repeat(281)) }), ctx()).filter((i) => i.code === 'too_long');
    same('one sign too many', [long.length, long[0]?.over, long[0]?.channelId], [1, 1, 'x']);
    same('codes', [
      codes({ x: channel('a'.repeat(280)) }),
      codes({ instagram: channel('Hello') }),
      codes({ x: channel('Hello', { link: 'https://ours.example.com/a' }) }),
      codes({ facebook: channel('Hello', { link: 'https://evil-ours.example.com.test/' }) }),
      codes({ instagram: channel('Hello', { mediaIds: ['p'] }) }, [picture('p', 300, 300)]),
      codes({ facebook: channel('a\u202eb') }),
      codes({ google_business: channel('Hello', { options: { topic: 'offer', heading: 'Sale', from: '2027-02-01', to: '2027-01-01' } }) }),
      codes({ google_business: channel('Hello', { options: { topic: 'offer', heading: 'Sale', from: '2027-01-01', to: '2027-02-01', redeem_at: 'https://other.test/' } }) }),
      codes({ nowhere: channel('Hello') }),
    ], [[], ['media_missing'], ['link_missing'], ['link_foreign'], ['media_shape'], ['hidden_character'], ['choice_missing'], ['link_foreign'], ['not_supported']]);
    for (const x of [null, undefined, 1, [], 'x', { format: 1 }]) if (P.checkPost(x, ctx())[0]?.code !== 'malformed') errors.push(`checkPost(${JSON.stringify(x)}) is not malformed`);
  },
  '07'(P) {
    const plan = (timeZone, time, more = {}) => ({ format: 1, id: 'plan-1', timeZone, language: 'en', kinds: [{ key: 'news', weight: 1 }], channels: ['c'], perWeek: 7, days: [1, 2, 3, 4, 5, 6, 7], hours: { from: time, to: time }, entries: [], pictureWords: null, ...more });
    const at = (zone, time, from, to) => P.slotsBetween(plan(zone, time), from, to);
    same('Stockholm, 28 March 2027', at('Europe/Stockholm', '02:30', '2027-03-27T12:00:00.000Z', '2027-03-29T12:00:00.000Z'), ['2027-03-28T01:30:00.000Z', '2027-03-29T00:30:00.000Z']);
    same('Stockholm, 31 October 2027', at('Europe/Stockholm', '02:30', '2027-10-30T12:00:00.000Z', '2027-11-01T12:00:00.000Z'), ['2027-10-31T00:30:00.000Z', '2027-11-01T01:30:00.000Z']);
    same('New York, 14 March 2027', at('America/New_York', '02:30', '2027-03-13T12:00:00.000Z', '2027-03-14T12:00:00.000Z'), ['2027-03-14T07:30:00.000Z']);
    same('New York, 7 November 2027', at('America/New_York', '01:30', '2027-11-06T12:00:00.000Z', '2027-11-07T12:00:00.000Z'), ['2027-11-07T05:30:00.000Z']);
    same('Lord Howe, 3 October 2027', at('Australia/Lord_Howe', '02:15', '2027-10-02T12:00:00.000Z', '2027-10-03T12:00:00.000Z'), ['2027-10-02T15:45:00.000Z']);
    const long = { hours: { from: '00:00', to: '23:59' }, perWeek: 14 };
    same('slotRoom', [P.slotRoom(plan('Europe/Stockholm', '09:00')), P.slotRoom(plan('Europe/Stockholm', '', { ...long, days: [1] })), P.slotRoom(plan('Europe/Stockholm', '', { ...long, days: [1, 2, 3, 4, 5] }))], [7, 3, 15]);
    const week = P.slotsBetween(plan('Europe/Stockholm', '', { ...long, days: [1, 2, 3, 4, 5] }), '2027-01-10T23:00:00.000Z', '2027-01-17T23:00:00.000Z');
    same('14 in a week', week.length, 14);
    for (const [i, t] of week.entries()) if (i > 0 && Date.parse(t) - Date.parse(week[i - 1]) < 10_800_000) errors.push(`two slots within 3 hours: ${t}`);
    throws('an unknown zone', () => at('Europe/Nowhere', '09:00', NOW, '2027-01-05T00:00:00.000Z'));
  },
  async '08a'(P) {
    const S = await load('src/stand-in/index.ts');
    const entries = JSON.parse(read(`${PKG}/package.json`)).exports ?? {};
    for (const e of ['./stand-in', './stand-in/contract']) if (!entries[e]) errors.push(`package.json has no entry ${e}`);
    if (typeof (await load('src/stand-in/contract.ts')).wireCases !== 'function') errors.push('stand-in/contract.ts has no wireCases');
    const account = { externalId: 'page-1', parentExternalId: null, facts: P.NO_ACCOUNT_FACTS };
    const plan = (text) => ({ account, now: NOW, sentAt: null, language: 'en', text, title: null, link: null, externalId: null, linkCode: null, media: [], options: {} });
    /** A text post on a fresh network, with a fault; what the wire says and how many posts stand there. */
    const post = (network, text, fault, times = 1) => {
      const net = S.createPretendedNetwork(P.rulesOf(network), { accounts: [{ externalId: 'page-1', parentExternalId: null, name: 'Page', token: 'token-1', facts: P.NO_ACCOUNT_FACTS }] });
      const wire = S.pretendedWire(network);
      const said = [];
      for (let i = 0; i < times; i += 1) {
        if (fault && i === 0) net.fault({ kind: fault, op: 'publish' });
        const r = wire.publish(plan(text), P.NOTHING_PREPARED, 'key-1');
        same(`${network}: accountOf`, wire.accountOf(r), 'page-1');
        const [first] = net.handle(r, { now: NOW, token: 'token-1' });
        const answer = first && wire.readPublish(first.response, plan(text), P.NOTHING_PREPARED);
        said.push(!answer ? 'nothing' : answer.ok ? answer.value.state : answer.error.class);
      }
      return [...said, net.standing(NOW, 'page-1').length];
    };
    same('facebook', [post('facebook', 'Hello'), post('facebook', 'a'.repeat(63_207)), post('facebook', 'Hello', 'lost_before'), post('facebook', 'Hello', 'lost_after'), post('facebook', 'Hello', 'server_before'), post('facebook', 'Hello', 'server_after'), post('facebook', 'Hello', 'rate'), post('facebook', 'Hello', undefined, 2)], [['published', 1], ['refused', 0], ['nothing', 0], ['nothing', 1], ['unclear', 0], ['unclear', 1], ['later', 0], ['published', 'published', 2]]);
    same('x, the same key twice', post('x', 'Hello', 'server_after', 2), ['unclear', 'published', 1]);
    same('x, one sign too many', post('x', '日'.repeat(141)), ['refused', 0]);
    same('google, a phone number', post('google_business', 'Call +46 8 123 456 78'), ['refused', 0]);
  },
  async '08b'(P) {
    const S = await load('src/stand-in/index.ts');
    for (const n of P.NETWORKS) {
      const r = P.rulesOf(n);
      const w = S.pretendedWire(n);
      same(`${n}: members of the wire`, [Boolean(w.edit), Boolean(w.remove), Boolean(w.comments), Boolean(w.figures)], [r.edit === 'text', r.remove === 'api', r.comments !== 'none', r.figures.length > 0]);
      const net = S.createPretendedNetwork(r, { accounts: ['a', 'b', 'c'].map((externalId) => ({ externalId, parentExternalId: null, name: externalId, token: 'token-1', facts: P.NO_ACCOUNT_FACTS })) });
      const found = [];
      let page = null;
      for (let i = 0; i < 10; i += 1) {
        const [answer] = net.handle(w.accounts(page), { now: NOW, token: 'token-1' });
        const said = w.readAccounts(answer.response, page);
        if (!said.ok) break;
        found.push(...said.value.items.map((one) => one.externalId));
        page = said.value.next;
        if (page === null) break;
      }
      same(`${n}: accounts`, [found, page], [['a', 'b', 'c'], null]);
    }
    const net = S.createPretendedNetwork(P.rulesOf('facebook'));
    const again = S.createPretendedNetwork(P.rulesOf('facebook'));
    again.load(JSON.parse(JSON.stringify(net.save())));
    same('save and load', again.save(), net.save());
  },
};

const modes = {
  async step(id) {
    const n = id?.replace('TPO9S', '');
    if (!ORDER.includes(n)) return errors.push(`no such step: ${id}`);
    // A step the run gave up is not asked for again by the ones that do not need it.
    const states = JSON.parse(read('autobuild/state.json') || '{}').steps ?? {};
    const isLeftOut = (s) => s !== n && ['blocked', 'skipped'].includes(states[`TPO9S${s}`]?.status);
    const until = ORDER.slice(0, ORDER.indexOf(n) + 1).filter((s) => !isLeftOut(s));
    // One run of the whole package; the files of this step and of all before it have to be in it.
    const out = '.tmp/tpo9-tests.json';
    mkdirSync(join(root, '.tmp'), { recursive: true });
    rmSync(join(root, out), { force: true });
    const r = run('pnpm', ['exec', 'vitest', 'run', PKG, '--reporter=json', `--outputFile=${out}`]);
    const result = read(out) ? JSON.parse(read(out)) : { testResults: [] };
    if (r.status !== 0) {
      errors.push(`vitest ended with ${r.status}: ${(r.stderr || r.stdout).trim().split('\n').slice(-3).join(' | ')}`);
      for (const f of result.testResults) for (const t of f.assertionResults) if (t.status === 'failed') errors.push(`failed: ${t.fullName}: ${(t.failureMessages[0] ?? '').split('\n')[0]}`);
    }
    const passed = new Map(result.testResults.map((f) => [f.name.split(`${PKG}/test/`)[1], f.assertionResults]));
    for (const s of until) {
      for (const [file, least] of Object.entries(TESTS[s])) {
        const own = (passed.get(file) ?? []).filter((t) => t.status === 'passed').length;
        if (own < least) errors.push(`test/${file} of TPO9S${s}: ${own} passing tests, at least ${least} expected`);
      }
    }
    for (const [file, all] of passed) for (const t of all) if (t.status !== 'passed' && t.status !== 'failed') errors.push(`test/${file}: "${t.fullName}" is ${t.status}`);
    if (!existsSync(join(root, PKG, 'src/index.ts'))) return errors.push(`${PKG}/src/index.ts is missing`);
    const P = await load('src/index.ts');
    same('exports of src/index.ts', Object.keys(P).sort(), until.flatMap((s) => EXPORTS[s]).sort());
    for (const s of until) {
      try {
        await ANSWERS[s](P);
      } catch (e) {
        errors.push(`answers of TPO9S${s}: ${e instanceof Error ? e.message : e}`);
      }
    }
    if (!new RegExp(`^- ${id}\\b`, 'm').test(read('docs/DECISIONS.md'))) errors.push(`docs/DECISIONS.md has no line "- ${id}..."`);
  },
  verify(id) {
    if (!/^Verify: exit 0 in [0-9][0-9.,]* s\b/m.test(read(`autobuild/reports/${id}.md`))) errors.push(`autobuild/reports/${id}.md has no line "Verify: exit 0 in <n> s"`);
  },
  plants() {
    // The numbers the check can reach, from the rule files alone.
    let least = 0;
    for (const f of ['facebook', 'instagram', 'linkedin', 'google_business', 'tiktok', 'x', 'youtube']) {
      const r = JSON.parse(read(`${PKG}/src/rules/${f}.json`) || '{}');
      const count = (x, names) => names.filter((n) => typeof x?.[n] === 'number').length;
      least += count(r.text, ['max', 'hashtags', 'mentions']) + count(r.title, ['max']);
      least += count(r.pictures, ['max', 'bytes', 'minBytes', 'minWidth', 'minHeight', 'maxWidth', 'maxPixels', 'altMax', 'ratioFrom', 'ratioTo']);
      least += count(r.video, ['bytes', 'secondsFrom', 'secondsTo', 'minWidth', 'minHeight', 'ratioFrom', 'ratioTo']);
      least += (r.video?.parts ? 1 : 0) + (r.video?.parts?.least > 1 ? 1 : 0) + (r.video?.parts?.step > 1 ? 1 : 0);
      least += (r.text?.refused?.length ? 1 : 0) + (r.choices?.some((c) => c.required) ? 1 : 0) + (r.text?.count === 'x_weighted' ? 1 : 0);
    }
    const r = run('node', ['tools/kpi/posts.mjs', '--only', 'KPO3', '--plant', 'all', '--gate']);
    const said = /^plants: ([0-9]+) of ([0-9]+) found$/m.exec(r.stdout ?? '');
    if (r.status !== 0) errors.push(`--plant all --gate ended with ${r.status}: ${(r.stderr || r.stdout).trim().split('\n').slice(-3).join(' | ')}`);
    if (!said) errors.push('no line "plants: <n> of <n> found"');
    else if (said[1] !== said[2] || Number(said[2]) < least || least < 40) errors.push(`${said[0]}; the rule files give at least ${least}`);
  },
  repairs() {
    const report = read('autobuild/reports/TPO9S09.md');
    const review = read('autobuild/reports/TPO9S09.review.md');
    if (!/^Disagreements:/m.test(report)) errors.push('the report has no line "Disagreements:" (write `none` when there was none)');
    const named = [report, review].map((t) => t.split(/^Disagreements:/m)[1] ?? '').join('\n');
    const git = (...args) => run('git', args).stdout.split('\n').filter(Boolean);
    // Uncommitted now, and, once the build is committed, what it changed.
    const changed = new Set([
      ...git('status', '--porcelain', '-uall', '--', `${PKG}/src`).map((l) => l.slice(3)),
      ...git('log', '--format=', '--name-only', '--grep=^TPO9S09:', '--', `${PKG}/src`),
    ]);
    for (const f of changed) if (!named.includes(f.split('/').at(-1))) errors.push(`${f} changed and is not named under "Disagreements:"`);
  },
  docs() {
    for (const [file, line] of [['docs/HOWTO.md', '## Add a network for posts'], ['docs/ARCHITECTURE.md', '## Posts on channels: the pure package (track TPO9)'], ['docs/BUILD_REPORT.md', '## Final build, track TPO9']]) if (!read(file).split('\n').includes(line)) errors.push(`${file} has no line "${line}"`);
    if (!/^posts +-> \(none\)/m.test(read('docs/ARCHITECTURE.md'))) errors.push('the import list of docs/ARCHITECTURE.md has no line "posts -> (none)"');
    const section = read('docs/ARCHITECTURE.md').split('## Posts on channels: the pure package (track TPO9)')[1]?.split('\n## ')[0] ?? '';
    for (const n of Object.values(EXPORTS).flat().filter((e) => !/^[A-Z]/.test(e))) if (!section.includes(n)) errors.push(`the section does not name ${n}`);
    for (const s of [...ORDER, '09']) if (!new RegExp(`^- TPO9S${s}\\b`, 'm').test(read('docs/DECISIONS.md'))) errors.push(`docs/DECISIONS.md has no line of TPO9S${s}`);
    if (!/\| TPO9S10 \| KPO3 \|.*\| target met/.test(read('docs/KPI_LOG.md'))) errors.push('docs/KPI_LOG.md has no row of KPO3 by TPO9S10 with "target met"');
    if (JSON.parse(read('autobuild/kpi.json') || '{}').KPO3?.pass !== true) errors.push('autobuild/kpi.json has no passed KPO3');
    const report = read('autobuild/reports/TPO9S10.md');
    for (const l of ['Types since TPO9S01:', 'Deploy: nothing']) if (!report.split('\n').some((x) => x.startsWith(l))) errors.push(`the report has no line "${l}"`);
    const base = run('git', ['log', '-1', '--format=%H', '--grep=^TPO9S09']).stdout.trim() || 'HEAD';
    for (const l of run('git', ['diff', '--numstat', base, '--', 'docs']).stdout.split('\n').filter(Boolean)) if (l.split('\t')[1] !== '0') errors.push(`lines deleted: ${l}`);
  },
};

const [mode, id] = process.argv.slice(2);
if (!Object.hasOwn(modes, mode ?? '')) {
  console.error(`usage: tpo9-checks.mjs ${Object.keys(modes).join(' | ')} [step]`);
  process.exit(2);
}
await modes[mode](id);
if (errors.length > 0) {
  console.error(`tpo9 ${mode} ${id ?? ''} failed:\n${errors.map((e) => `  ${e}`).join('\n')}`);
  process.exit(1);
}
console.log(`tpo9 ${mode} ${id ?? ''}: ok`);
