// @vitest-environment node
// Ids beyond JavaScript's safe numbers in every list, and cursors that somebody changed. An id that
// lost a digit is somebody else's; a list that ends early hides what is still spending money.
import { describe, expect, it } from 'vitest';
import {
  answerFault,
  type BuildFixture,
  json,
  leavesOf,
  MEMBERS,
  type Member,
  member,
  type ParseFixture,
  randomOf,
  response,
  SEED,
  sentOf,
  treeOf,
  withAt,
} from './common.ts';

console.log(`harden/ids-cursors: seed ${SEED}`);

const LISTS = MEMBERS.filter(({ builds }) =>
  builds.some(({ input }) => Object.hasOwn(input as object, 'cursor')),
);
const cursorOf = (input: unknown) => (input as { cursor?: string | null }).cursor ?? null;
const withCursor = (input: unknown, cursor: string | null) => ({ ...(input as object), cursor });
const parse = ({ operation }: Member, { ctx, input }: ParseFixture, body: string) =>
  operation.parse(ctx, input, response(body));
/** Numbers that a double holds wrongly, the largest of 64 bits among them. */
const LONG = ['7000000000000000001', '9007199254740993', '9223372036854775807'];

// ---------- ids ----------

describe('an id of 19 digits', () => {
  const readers = MEMBERS.filter(({ operation }) => operation.effect === 'read');

  it.each(readers.map((one) => [one.name, one] as const))(
    '%s: is the same as a number and as text, digit for digit',
    (_name, one) => {
      for (const fixture of one.answers) {
        const tree = treeOf(fixture);
        if (tree === undefined) continue;
        const text = JSON.stringify(tree);
        // Ids of pictures, videos and identities are texts and have letters.
        const numbers = text.replace(/"(\d{16,})"(?!:)/g, '$1');
        expect(parse(one, fixture, numbers), fixture.file).toEqual(parse(one, fixture, text));
      }
    },
  );

  it.each<[string, string, string]>([
    ['listObjects', 'answer-campaigns.json', 'campaign_id'],
    ['listObjects', 'answer-ad-groups.json', 'adgroup_id'],
    ['listObjects', 'answer-ads.json', 'smart_plus_ad_id'],
    ['listLeadForms', 'answer.json', 'page_id'],
    ['listConversions', 'answer-crm.json', 'event_set_id'],
    ['manager.findAccounts', 'answer-all.json', 'advertiser_id'],
    ['readFigures', 'answer-campaigns.json', 'campaign_id'],
    ['findTargets', 'answer-places.json', 'geo_id'],
  ])('%s, %s: %s comes out whole', (name, file, key) => {
    const one = member(name);
    const fixture = one.answers.find((own) => own.file === file) as ParseFixture;
    const tree = treeOf(fixture);
    const [path = []] =
      leavesOf(tree).find(([at, value]) => at.at(-1) === key && String(value) !== '0') ?? [];
    for (const id of LONG) {
      const text = JSON.stringify(withAt(tree, path, id));
      for (const body of [text, text.replace(`"${id}"`, id)]) {
        const answer = parse(one, fixture, body);
        expect(JSON.stringify(answer), body.slice(0, 300)).toContain(id);
      }
    }
  });

  it('goes through the cursors of listAccounts, and asks for that account', () => {
    const one = member('listAccounts');
    const fixture = one.answers.find(({ file }) => file === 'answer-assets.json') as ParseFixture;
    for (const id of LONG) {
      const row = `{"asset_id":${id},"advertiser_role":"ADMIN"}`;
      const body = `{"code":0,"data":{"list":[${row}],"page_info":{"page":1,"total_page":1}}}`;
      const answer = parse(one, fixture, body);
      if (!answer.ok) throw new Error(answer.error.message);
      const cursor = cursorOf({ cursor: (answer.value as { nextCursor: string }).nextCursor });
      const request = one.operation.build(fixture.ctx, { cursor });
      expect(sentOf(request).advertiser_ids).toEqual([id]);
    }
  });

  it('is kept in the file of leads, whichever column it stands in', () => {
    const one = member('listLeads');
    const fixture = one.answers.find(({ file }) => file === 'answer-csv.json') as ParseFixture;
    const head =
      'lead id,created_time,ad_id,ad_name,adgroup_id,adgroup_name,campaign_id,campaign_name,form_id,form_name,Number';
    for (const id of LONG) {
      const row = `${id},2026-12-20 10:00:00(UTC+00:00),${id},,${id},,${id},,1,,${id}`;
      const answer = parse(one, fixture, `${head}\n${row}\n`);
      if (!answer.ok) throw new Error(answer.error.message);
      const [lead] = (answer.value as { items: Record<string, unknown>[] }).items;
      const { id: own, adId, adGroupId, campaignId, fields } = lead ?? {};
      expect([own, adId, adGroupId, campaignId]).toEqual([id, id, id, id]);
      expect(fields).toEqual([{ name: 'Number', value: id }]);
    }
    for (const id of ['7.0e18', '0', '00', '-1', `${LONG[0]} `, "'7", '7'.repeat(40)]) {
      const row = `${id},2026-12-20 10:00:00(UTC+00:00),1,,1,,1,,1,,x`;
      expect(parse(one, fixture, `${head}\n${row}\n`).ok, id).toBe(false);
    }
  });

  it('of nobody: 0 is how TikTok writes that there is none', () => {
    const one = member('getAccount');
    const fixture = one.answers[0] as ParseFixture;
    const tree = treeOf(fixture);
    for (const none of ['0', 0, '000']) {
      const body = JSON.stringify(withAt(tree, ['data', 'list', '0', 'owner_bc_id'], none));
      const answer = one.operation.parse({ ...fixture.ctx, managerId: null }, {}, response(body));
      expect(answer.ok && (answer.value as { managerId: unknown }).managerId).toBeNull();
    }
  });
});

// ---------- cursors ----------

const own = LISTS.flatMap(({ name, builds, answers }) => {
  const given = builds.map(({ input }) => cursorOf(input));
  const made = answers.map((fixture) =>
    fixture.kind === 'answer' ? (fixture.value as { nextCursor: string | null }).nextCursor : null,
  );
  return [...new Set([...given, ...made])]
    .filter((cursor) => cursor !== null)
    .map((cursor) => [name, cursor] as const);
});

describe('a cursor', () => {
  /** Whether `build` takes it; a refusal is that of the cursor. */
  function takes({ operation }: Member, { ctx, input }: BuildFixture, cursor: string): boolean {
    try {
      operation.build(ctx, withCursor(input, cursor));
      return true;
    } catch (error) {
      expect((error as Error).message, cursor).toBe('ads-wire-tiktok: cursor: cursor');
      return false;
    }
  }
  const bases = LISTS.flatMap((one) => one.builds.map((base) => [one, base] as const));

  it('of one list is refused by every other', () => {
    expect(own.length).toBeGreaterThan(10);
    for (const [owner, cursor] of own) {
      for (const [one, base] of bases) {
        if (one.name !== owner) {
          expect(takes(one, base, cursor), `${cursor} of ${owner} in ${one.name}`).toBe(false);
        }
      }
    }
  });

  it.each(own)('%s, cut or changed: %s', (name, cursor) => {
    const [one, base] = bases.find(
      ([{ name: other }, { input }]) => other === name && cursorOf(input) !== undefined,
    ) as (typeof bases)[number];
    const random = randomOf();
    const texts = Array.from({ length: cursor.length }, (_, end) => cursor.slice(0, end));
    for (const other of [' ', ':', '%', '0', '\n', '\u0661', '-', '\ud83d', '%30']) {
      const place = random(cursor.length + 1);
      texts.push(cursor.slice(0, place) + other + cursor.slice(place));
    }
    texts.push(cursor.toUpperCase(), `${cursor}:1`, encodeURIComponent(cursor), `x${cursor}`);
    for (const text of texts) {
      if (!takes(one, base, text)) continue;
      // A shorter number is still a cursor. It must read as itself and ask for whole ids.
      const request = one.operation.build(base.ctx, withCursor(base.input, text));
      for (const [path, value] of leavesOf(sentOf(request))) {
        if (path[0] === 'page')
          expect(Number.isSafeInteger(Number(value)) && Number(value)).toBeGreaterThan(0);
        expect(String(value), `${text}: ${path}`).not.toMatch(/^(?:undefined|NaN|null)?$/);
      }
    }
  });

  it('that is no cursor at all is refused, and `parse` gives an error for it', () => {
    const wrong = ['', ' ', ':', '__proto__', 'constructor:1', 'toString', 'page:1e3:0', 'smart:0'];
    wrong.push('smart:-1', 'smart:01', 'smart:9007199254740993', 'forms:99999999999999999999');
    wrong.push(`found:${'9'.repeat(10_000)}`, 'accounts:1:2', 'account:1::1:1:1', 'assets::1:0');
    for (const [one, base] of bases) {
      for (const cursor of wrong) {
        expect(takes(one, base, cursor), `${one.name}: ${cursor}`).toBe(false);
        const answer = one.operation.parse(base.ctx, withCursor(base.input, cursor), json({}));
        expect(answer.ok).toBe(false);
        expect(answerFault(one.name, answer)).toBeNull();
      }
    }
  });
});

// ---------- the pages of a list ----------

describe('the list of objects', () => {
  const one = member('listObjects');
  const find = member('findByMarker');
  const smart = one.builds.find(({ file }) => file === 'build-ad-groups.json') as BuildFixture;
  const PARENT = '7300000000000000001';
  const ACCOUNT = smart.ctx.accountId;
  const input = { kind: 'ad_group', parentId: PARENT, cursor: null };
  const rows = (count: number, changes: object = {}) =>
    Array.from({ length: count }, (_, i) => ({
      advertiser_id: ACCOUNT,
      campaign_id: PARENT,
      adgroup_id: `73000000000001${String(i).padStart(5, '0')}`,
      adgroup_name: `Group ${i} [mk1234567890]`,
      operation_status: 'ENABLE',
      ...changes,
    }));
  const page = (list: object[], info: object) => json({ list, page_info: info });
  const codeOf = (operation: Member, given: object, answer: ReturnType<typeof page>) => {
    const read = operation.operation.parse(smart.ctx, given, answer);
    return read.ok ? (read.value as { items: unknown[] }).items.length : read.error.code;
  };
  const both = (given: object, answer: ReturnType<typeof page>) => [
    codeOf(one, given, answer),
    codeOf(find, { ...given, marker: 'mk1234567890' }, answer),
  ];

  it('is not whole when TikTok counts more rows than it gives', () => {
    const INCOMPLETE = ['answer_incomplete', 'answer_incomplete'];
    const last = { page: 1, page_size: 200, total_page: 1 };
    expect(both(input, page(rows(3), { ...last, total_number: 3 }))).toEqual([3, 3]);
    // "Nothing found" leads to making it a second time.
    expect(both(input, page([], { ...last, total_number: 0 }))).toEqual([0, 0]);
    expect(both(input, page([], { ...last, total_number: 1 }))).toEqual(INCOMPLETE);
    expect(both(input, page(rows(2), { ...last, total_number: 3 }))).toEqual(INCOMPLETE);
    // The rows of the pages before count too, and TikTok may give smaller pages when it says so.
    const third = { page: 3, page_size: 100, total_page: 3, total_number: 250 };
    const at = (cursor: string, answer: ReturnType<typeof page>) =>
      codeOf(one, { ...input, cursor }, answer);
    expect(at('smart:3', page(rows(50), third))).toBe(50);
    expect(at('smart:3', page(rows(49), third))).toBe('answer_incomplete');
    expect(at('manual:3', page(rows(49), third))).toBe('answer_incomplete');
    // Without the count nothing can be said.
    expect(both(input, page(rows(2), { total_page: 1 }))).toEqual([2, 2]);
  });

  it('getObject does not say "not there" when TikTok counts a row it does not give', () => {
    const get = member('getObject');
    const wanted = { kind: 'ad_group', id: '7300000000000000005', parentId: null };
    const read = (total_number: number) =>
      get.operation.parse(smart.ctx, wanted, page([], { page: 1, total_page: 1, total_number }));
    expect(read(0)).toEqual({ ok: true, value: null });
    expect(read(1).ok).toBe(false);
  });

  it('is an error when TikTok gives another page than was asked for', () => {
    const later = { page: 1, page_size: 200, total_page: 2, total_number: 201 };
    for (const { operation, builds, name } of LISTS) {
      if (name === 'listLeads' || name === 'listConversions') continue;
      for (const { ctx, input: given } of builds) {
        const list = json({
          list: [],
          identity_list: [],
          advertiser_account_list: [],
          page_info: { ...later, page: 9 },
        });
        const cursor = cursorOf(given);
        if (cursor?.startsWith('account:')) continue; // one account, no page
        const answer = operation.parse(ctx, given, list);
        expect(answer.ok, `${name}: ${cursor}`).toBe(false);
      }
    }
  });

  it('is an error when a row belongs to another account or another parent', () => {
    const info = { page: 1, total_page: 1 };
    const other = '7999999999999999999';
    for (const changes of [{ advertiser_id: other }, { campaign_id: other }]) {
      const mixed = [...rows(1), { ...rows(2)[1], ...changes }];
      expect(both(input, page(mixed, info)), JSON.stringify(changes)).toEqual([
        'answer_differs',
        'answer_differs',
      ]);
    }
    const all = { ...input, parentId: null };
    expect(codeOf(one, all, page(rows(2, { campaign_id: other }), info))).toBe(2);
  });
});

describe('the list of the Business Center', () => {
  const find = member('manager.findAccounts');
  const { ctx } = find.builds[0] as BuildFixture;
  const MARKER = 'mk1234567890';
  const row = (i: number) => ({
    advertiser_id: `70000000000001${String(i).padStart(5, '0')}`,
    advertiser_name: `Somebody else ${i}`,
    advertiser_status: 'SHOW_ACCOUNT_STATUS_APPROVED',
    currency: ctx.currency,
    timezone: 'America/New_York',
    account_balance: 10,
  });
  const rows = (count: number) => Array.from({ length: count }, (_, i) => row(i));
  const page = (list: object[], info: object) =>
    json({
      advertiser_account_list: list,
      page_info: { page: 1, page_size: 50, total_page: 1, ...info },
    });
  const codeOf = (one: Member, context: object, input: object, answer: ReturnType<typeof page>) => {
    const read = one.operation.parse({ ...ctx, ...context }, input, answer);
    return read.ok ? 'success' : `${read.error.code} ${read.error.outcome}`;
  };

  it('is not whole when TikTok counts more accounts than it gives', () => {
    // "Nothing found" leads to opening a second account for the same customer.
    const found = (cursor: string | null, answer: ReturnType<typeof page>) =>
      codeOf(find, {}, { marker: MARKER, cursor }, answer);
    expect(found(null, page([], { total_page: 0, total_number: 0 }))).toBe('success');
    expect(found(null, page(rows(2), { total_number: 2 }))).toBe('success');
    expect(found(null, page(rows(2), { total_number: 3 }))).toBe('answer_incomplete unknown');
    // TikTok counts 120 accounts, but only one page of them.
    expect(found(null, page(rows(50), { total_number: 120 }))).toBe('answer_incomplete unknown');
    const second = { page: 2, total_page: 2, total_number: 60 };
    expect(found('accounts:2', page(rows(10), second))).toBe('success');
    expect(found('accounts:2', page(rows(9), second))).toBe('answer_incomplete unknown');
    expect(found('accounts:2', page([], second))).toBe('answer_incomplete unknown');
    // A page before the last leads on, and without the count nothing can be said.
    expect(found(null, page(rows(3), { total_page: 2, total_number: 60 }))).toBe('success');
    expect(found(null, page(rows(3), {}))).toBe('success');
  });

  it('does not say for certain that an account is missing when a row is', () => {
    const one = member('manager.readBalance');
    const input = { accountId: '7999999999999999999' };
    const read = (total_number: number) => codeOf(one, {}, input, page(rows(1), { total_number }));
    expect(read(1)).toBe('account_not_listed not_applied');
    expect(read(2)).toBe('answer_incomplete unknown');
    // An account that is there has its balance, whatever else is left out.
    const own = { accountId: row(0).advertiser_id };
    expect(codeOf(one, {}, own, page(rows(1), { total_number: 2 }))).toBe('success');
  });
});
