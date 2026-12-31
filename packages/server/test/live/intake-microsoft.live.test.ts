// The live check of the connector `microsoft_contacts` (Q40.262): the requests its operations build,
// sent through the real gate, to settle what the connector's head and the report of TIMPVMS01 list
// as not confirmed, as far as reading can. Only GETs go out. It prints counts, statuses, lengths,
// member names and Microsoft's own codes: never a name, an address, an id or a token.
//
// Run with `INTAKE_MICROSOFT_ACCESS_TOKEN=... pnpm test:live intake-microsoft`: an access token of a
// test account with sample data, with `Contacts.Read` and `User.Read`, made by hand and good for
// about an hour (docs/HUMAN_TODO.md). Skipped without it.
//
// Removals need two runs. The first one keeps the folders' tokens of changes in
// `.tmp/intake-microsoft-live.json` (ids and tokens of changes, never the access token; .tmp is not
// committed). Then delete one contact and move another by hand, and run again: the second run asks
// for the changes since the first and looks up everyone reported as removed.
import { existsSync, mkdirSync, readFileSync, writeFileSync, writeSync } from 'node:fs';
import type { Json, JsonObject } from '@erp/config';
import { type EgressResponse, egressFromEnv } from '@erp/egress';
import { describe, expect, it } from 'vitest';
import { policyFor } from '../../src/connectors/index.ts';
import { microsoftContacts, PEOPLE_SELECT } from '../../src/connectors/types/microsoft.ts';

const token = process.env.INTAKE_MICROSOFT_ACCESS_TOKEN;
if (!token) {
  writeSync(2, 'live intake-microsoft: skipped, INTAKE_MICROSOFT_ACCESS_TOKEN is not set\n');
}

const STATE = new URL('../../../../.tmp/intake-microsoft-live.json', import.meta.url);
const MEMBERS = PEOPLE_SELECT.split(',');
/** Bounds of what is read; more is reported, never cut without a word. */
const MOST_PAGES = 100;
const MOST_FOLDERS = 200;
const MOST_LOOKUPS = 20;
const PAUSE_MS = 250;

const say = (line: string) => writeSync(2, `live intake-microsoft: ${line}\n`);

const isObject = (value: unknown): value is JsonObject =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const rowsOf = (body: JsonObject): JsonObject[] =>
  Array.isArray(body.value) ? body.value.filter(isObject) : [];
const textOf = (value: Json | undefined): string => (typeof value === 'string' ? value : '');
/** A word of Microsoft's own, safe to print; anything else is not. */
const word = (value: Json | undefined): string =>
  /^[@A-Za-z0-9_.]{1,60}$/.test(textOf(value)) ? textOf(value) : 'other';

interface Answer {
  /** 0: nothing was answered; `code` says why. */
  status: number;
  code: string;
  body: JsonObject;
  applied: string;
  read: Record<string, Json>;
}

/** One operation through the gate. `change` rewrites the address the operation built. */
async function send(
  key: string,
  input: JsonObject,
  change?: (url: string) => string,
): Promise<Answer> {
  await new Promise((resolve) => setTimeout(resolve, PAUSE_MS));
  const none = { status: 0, body: {}, applied: 'none', read: {} };
  const op = microsoftContacts.operations.find((o) => o.key === key);
  if (!op) throw new Error(`${key} missing`);
  let res: EgressResponse;
  try {
    const { policy: extra, ...req } = op.build(
      { host: 'graph.microsoft.com', settings: {} },
      input,
    );
    res = await egressFromEnv().request(
      {
        ...req,
        url: change ? change(req.url) : req.url,
        secrets: { oauthAccessToken: token as string },
      },
      { ...policyFor(microsoftContacts, {}), ...extra },
    );
  } catch (error) {
    // The code only: a message may quote what was sent.
    return { ...none, code: word((error as { code?: string }).code) };
  }
  let body: JsonObject = {};
  try {
    const value: unknown = JSON.parse(new TextDecoder().decode(res.body));
    if (isObject(value)) body = value;
  } catch {
    // No JSON: the status says enough.
  }
  const error = isObject(body.error) ? word(body.error.code) : '';
  return {
    status: res.status,
    code: error,
    body,
    applied: res.headers['preference-applied'] ?? 'none',
    read: op.read(res),
  };
}

const status = (a: Answer) => `status ${a.status}${a.code ? ` ${a.code}` : ''}`;

const tokenPattern = new RegExp(
  microsoftContacts.operations
    .find((o) => o.key === 'import_page')
    ?.input.find((field) => field.name === 'skip_token')?.pattern ?? '$^',
);

/** Which link an answer has, how long its token is and whether our pattern takes it. */
function linkOf(body: JsonObject): string {
  for (const name of ['@odata.nextLink', '@odata.deltaLink']) {
    const link = body[name];
    if (typeof link !== 'string') continue;
    for (const part of (link.split('?')[1] ?? '').split('&')) {
      const [written = ''] = part.split('=', 1);
      try {
        const place = decodeURIComponent(written).toLowerCase();
        if (!['$skiptoken', '$deltatoken', '$skip'].includes(place)) continue;
        const value = decodeURIComponent(part.slice(written.length + 1));
        const ours = Number(tokenPattern.test(value));
        return `${name} with ${place}, ${value.length} characters, pattern takes it ${ours}`;
      } catch {
        return `${name} that cannot be decoded`;
      }
    }
    return `${name} without a known place`;
  }
  return 'no link';
}

/** What our own `read` says against an answer, such as a link of a form it does not take. */
const refused = (a: Answer) =>
  a.status === 200 && a.read.error ? `, our read: ${word(a.read.error)}` : '';

const page = (a: Answer) =>
  `${status(a)}, rows ${rowsOf(a.body).length}, ${linkOf(a.body)}${refused(a)}`;

const whole = (row: JsonObject) => MEMBERS.every((name) => Object.hasOwn(row, name));

interface Folder {
  /** `null`: the default folder, read at `/me/contacts/delta`. */
  folder: string | null;
  delta: string;
}

/** Every page of a folder's delta, from the start or from a token of changes. */
async function changes(folder: string | null, delta?: string) {
  const rows: JsonObject[] = [];
  let at: JsonObject = delta === undefined ? {} : { delta_token: delta };
  for (let pages = 0; pages < MOST_PAGES; pages += 1) {
    const a = await send('import_page', { size: 1000, ...(folder !== null && { folder }), ...at });
    rows.push(...rowsOf(a.body));
    const { next, delta: end } = a.read;
    if (typeof next === 'string') at = { skip_token: next };
    else return { a, rows, end: typeof end === 'string' ? end : null };
  }
  say(`a folder has more than ${MOST_PAGES} pages; the rest is not counted`);
  return { a: null, rows, end: null };
}

/** Every page of a list of folders: the top one, or the children of one. */
async function folderList(folder: string | null) {
  const rows: JsonObject[] = [];
  const places = new Set<string>();
  let at: JsonObject = {};
  let a: Answer;
  let pages = 0;
  do {
    a = await send('import_folders', { ...(folder !== null && { folder }), ...at });
    rows.push(...rowsOf(a.body));
    pages += 1;
    const { next } = a.read;
    if (typeof next === 'number') places.add('$skip');
    if (typeof next === 'string') places.add('$skiptoken');
    at =
      typeof next === 'number'
        ? { skip: next }
        : typeof next === 'string'
          ? { skip_token: next }
          : {};
  } while (Object.keys(at).length > 0 && pages < MOST_PAGES);
  // A list that ends on an answer that is no page was not read to its end.
  if (Object.keys(at).length > 0) places.add(`cut after ${MOST_PAGES} pages`);
  else if (a.status !== 200 || a.read.error) places.add(`${page(a)}, not read to its end`);
  return { a, rows, goesOn: [...places].join(' and ') || 'does not go on', pages };
}

/** The changes since an earlier run, and what one person answers for each one removed. */
async function removals(home: string | null) {
  if (!existsSync(STATE)) {
    say('removals: no earlier run kept; delete one contact, move one, and run again');
    return;
  }
  let kept: Folder[];
  try {
    kept = (JSON.parse(readFileSync(STATE, 'utf8')) as { folders: Folder[] }).folders;
  } catch {
    say('removals: the file of the earlier run cannot be read');
    return;
  }
  const count = new Map<string, number>();
  const add = (line: string) => count.set(line, (count.get(line) ?? 0) + 1);
  let looked = 0;
  for (const { folder, delta } of kept) {
    const { a, rows } = await changes(folder, delta);
    if (a === null) continue;
    add(`changes of a folder: ${status(a)}${refused(a)}`);
    for (const row of rows) {
      const removed = row['@removed'];
      if (!isObject(removed)) {
        add('a row that is not removed');
        continue;
      }
      if (looked >= MOST_LOOKUPS) {
        add(`removed, not looked up (more than ${MOST_LOOKUPS})`);
        continue;
      }
      looked += 1;
      const one = await send('import_person', { person: textOf(row.id) });
      const parent = textOf(one.body.parentFolderId);
      const where =
        one.status !== 200
          ? ''
          : parent === (folder ?? home)
            ? ', the same folder'
            : ', another folder';
      add(`removed (${word(removed.reason)}), one person: ${status(one)}${where}`);
    }
  }
  if (count.size === 0) say('removals: no folder of the earlier run could be asked');
  for (const [line, n] of count) say(`removals: ${line}: ${n}`);
}

describe.skipIf(!token)('live intake-microsoft', () => {
  it('reads the account, the folders, their people and the groups', async () => {
    const failures: string[] = [];
    const must = (what: string, a: Answer) => {
      if (a.status !== 200 || a.read.error) failures.push(`${what}: ${status(a)}${refused(a)}`);
    };

    const account = await send('current_user', {});
    say(
      `account: ${status(account)}, members given ` +
        ['id', 'displayName', 'mail', 'userPrincipalName']
          .filter((name) => textOf(account.body[name]) !== '')
          .join(' '),
    );
    // Without an account the token is no good, and nothing else is tried.
    if (account.status !== 200) throw new Error(`account: ${status(account)}`);

    const first = await send('import_home', {});
    must('import_home', first);
    const home = textOf(rowsOf(first.body)[0]?.parentFolderId) || null;
    say(`import_home: ${status(first)}, default folder known ${Number(home !== null)}`);

    await removals(home);

    // ---------- folders ----------
    const top = await folderList(null);
    must('top list of folders', top.a);
    const topIds = top.rows.map((row) => textOf(row.id));
    const lengths = topIds.map((id) => id.length);
    say(`top list: ${status(top.a)}, folders ${topIds.length}, pages ${top.pages}, ${top.goesOn}`);
    if (home !== null) {
      const same = topIds.filter((id) => id === home).length;
      const otherCase = topIds.filter((id) => id.toLowerCase() === home.toLowerCase()).length;
      say(
        `top list names the default folder ${same}, ignoring case ${otherCase}; ` +
          `its id has ${home.length} characters, listed ids ` +
          (lengths.length ? `${Math.min(...lengths)} to ${Math.max(...lengths)}` : 'none'),
      );
      const below = top.rows.filter((row) => row.parentFolderId === home).length;
      say(`top list names subfolders of the default one: ${below}`);
    }

    const above = top.rows.map((row) => textOf(row.parentFolderId)).find((id) => id !== '');
    if (above !== undefined) {
      const root = await folderList(above);
      const has = root.rows.filter((row) => row.id === home).length;
      say(
        `children of the folder above the top list: ${status(root.a)}, ` +
          `folders ${root.rows.length}, default among them ${has}`,
      );
    }
    const ofHome = home === null ? null : await folderList(home);
    if (ofHome !== null) {
      say(
        `children of the default folder: ${status(ofHome.a)}, folders ${ofHome.rows.length}, ` +
          ofHome.goesOn,
      );
    }

    // The walk: every folder below the top ones and below the default one.
    const others: string[] = [];
    const nested = new Set<string>();
    const seen = new Set<string>(home === null ? [] : [home]);
    let left = 0;
    const note = (rows: JsonObject[], below: boolean) => {
      for (const row of rows) {
        const id = textOf(row.id);
        if (id === '' || seen.has(id)) continue;
        seen.add(id);
        if (others.length >= MOST_FOLDERS) {
          left += 1;
          continue;
        }
        others.push(id);
        if (below) nested.add(id);
      }
    };
    note(top.rows, false);
    note(ofHome?.rows ?? [], true);
    const ways = new Set<string>([top.goesOn, ofHome?.goesOn ?? 'does not go on']);
    for (const id of others) {
      const children = await folderList(id);
      must('children of a folder', children.a);
      ways.add(children.goesOn);
      note(children.rows, true);
    }
    say(`folders besides the default one: ${others.length}, in a folder ${nested.size}`);
    if (left > 0) say(`folders not read (more than ${MOST_FOLDERS}): ${left}`);
    say(`lists of folders: ${[...ways].join(', ')}`);

    // ---------- the default folder ----------
    const addresses: [string, JsonObject][] = [['/me/contacts/delta', {}]];
    if (home !== null) addresses.push(["the default folder's own delta", { folder: home }]);
    for (const [what, where] of addresses) {
      const a = await send('import_page', { ...where, size: 100 });
      must(what, a);
      say(`${what}: ${page(a)}, preference-applied ${a.applied}`);
    }
    const where: JsonObject = home === null ? {} : { folder: home };
    for (const size of [100, 200, 1000]) {
      const a = await send('import_page', { ...where, size });
      say(`page size ${size}: ${page(a)}, preference-applied ${a.applied}`);
    }

    const small = await send('import_page', { ...where, size: 2 });
    if (typeof small.read.next === 'string') {
      const second = await send('import_page', {
        ...where,
        size: 2,
        skip_token: small.read.next,
      });
      must('second page', second);
      const rows = rowsOf(second.body);
      say(`second page: ${page(second)}, rows with every member ${rows.filter(whole).length}`);
    } else {
      say(`second page: none after a page of 2 (${status(small)})`);
    }

    const withPrimary = await send('import_page', { ...where, size: 100 }, (url) => {
      const changed = new URL(url);
      changed.searchParams.set(
        '$select',
        `${changed.searchParams.get('$select')},primaryEmailAddress`,
      );
      return changed.href;
    });
    const primary = rowsOf(withPrimary.body).filter((row) =>
      Object.hasOwn(row, 'primaryEmailAddress'),
    ).length;
    say(`primaryEmailAddress selected: ${page(withPrimary)}, rows with it ${primary}`);

    // ---------- every folder's people ----------
    const kept: Folder[] = [];
    const people: { folder: string | null; row: JsonObject }[] = [];
    for (const folder of [home, ...others]) {
      const { a, rows, end } = await changes(folder);
      if (a !== null) must('delta of a folder', a);
      people.push(...rows.map((row) => ({ folder, row })));
      if (end !== null) kept.push({ folder, delta: end });
    }
    const rows = people.map(({ row }) => row);
    say(`people: ${rows.length}, with every member ${rows.filter(whole).length}`);
    const parents = people.filter(({ folder, row }) => row.parentFolderId === (folder ?? home));
    say(`people whose parentFolderId is their folder's id: ${parents.length} of ${rows.length}`);

    const one = others.find((id) => !nested.has(id));
    for (const [what, folder] of [
      ['delta of a folder', one],
      ['delta of a folder in a folder', [...nested][0]],
    ] as const) {
      if (folder === undefined) say(`${what}: there is none`);
      else say(`${what}: ${page(await send('import_page', { folder, size: 100 }))}`);
    }

    const start = kept.find((entry) => entry.folder === home);
    if (start !== undefined) {
      const again = await send('import_page', { ...where, size: 100, delta_token: start.delta });
      must('a delta token at once', again);
      const fresh = typeof again.read.delta === 'string' && again.read.delta !== start.delta;
      say(`a delta token at once: ${page(again)}, a new token ${Number(fresh)}`);
      const damaged = `${start.delta.slice(0, -1)}${start.delta.endsWith('A') ? 'B' : 'A'}`;
      const bad = await send('import_page', { ...where, size: 100, delta_token: damaged });
      say(`a damaged token: ${status(bad)}`);
    }

    const years = { '1': 0, '1604': 0, '4500 on': 0 };
    let internal = 0;
    for (const row of rows) {
      const date = textOf(row.birthday);
      const year = /^\d{4}-/.test(date) ? Number(date.slice(0, 4)) : null;
      if (year === 1) years['1'] += 1;
      if (year === 1604) years['1604'] += 1;
      if (year !== null && year >= 4500) years['4500 on'] += 1;
      const list = Array.isArray(row.emailAddresses) ? row.emailAddresses : [];
      internal += list.filter(
        (entry) => isObject(entry) && /^\/o=/i.test(textOf(entry.address)),
      ).length;
    }
    say(
      `birthdays with the year 1: ${years['1']}, 1604: ${years['1604']}, ` +
        `4500 on: ${years['4500 on']}; addresses that start with /o=: ${internal}`,
    );

    // ---------- one person by id ----------
    for (const [what, found] of [
      ['of the default folder', people.find((p) => p.folder === home)],
      ['of another folder', people.find((p) => p.folder !== home)],
    ] as const) {
      if (found === undefined) {
        say(`one person ${what}: there is none`);
        continue;
      }
      const a = await send('import_person', { person: textOf(found.row.id) });
      must(`one person ${what}`, a);
      const missing = MEMBERS.filter((name) => !Object.hasOwn(a.body, name));
      const folder = found.folder ?? home;
      say(
        `one person ${what}: ${status(a)}, members ${MEMBERS.length - missing.length} of ` +
          `${MEMBERS.length}${missing.length ? `, missing ${missing.join(' ')}` : ''}, ` +
          `parentFolderId is the folder's id ${Number(a.body.parentFolderId === folder)}`,
      );
    }

    // ---------- distribution lists ----------
    // An account that does not give them is an answer too, so nothing here fails the run.
    const groups = await send('import_groups', {});
    const ids = rowsOf(groups.body).map((row) => textOf(row.id));
    say(`distribution lists: ${page(groups)}`);
    let shown = false;
    for (const id of ids.slice(0, MOST_LOOKUPS)) {
      const a = await send('import_group', { group: id });
      const members = Array.isArray(a.body.members) ? a.body.members.filter(isObject) : [];
      if (a.status === 200 && members.length === 0) continue;
      const names = new Set(members.flatMap((member) => Object.keys(member).map(word)));
      say(`one list: ${status(a)}, members ${members.length}, named ${[...names].join(' ')}`);
      shown = true;
      break;
    }
    if (!shown) say(`one list: none with members in ${Math.min(ids.length, MOST_LOOKUPS)} asked`);

    mkdirSync(new URL('./', STATE), { recursive: true });
    writeFileSync(STATE, JSON.stringify({ folders: kept }), { mode: 0o600 });
    say(`kept the tokens of changes of ${kept.length} folders for a second run`);

    expect(failures).toEqual([]);
  }, 600_000);
});
