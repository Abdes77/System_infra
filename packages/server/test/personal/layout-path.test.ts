// The whole path of a user's arrangement (TUP1S08; docs/design/part-47.md, sections 5 and 6): a
// change over HTTP, the answer of `config.resolved`, and what `applyPersonalNav` and
// `applyPersonalPage` draw from that answer, with two members of one role. It stands in the place of
// a browser test (docs/DECISIONS.md, TUP1S08); the drawing in a page, a drawer and a modal is
// packages/runtime/test/personal/personal.test.tsx and apps/client/test/personal-layout.test.tsx,
// and `path 4` holds the answer those are drawn from to the server.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { PersonalAnswer } from '@erp/api-contract';
import {
  applyPersonalNav,
  applyPersonalPage,
  type BlockNode,
  type DraftOp,
  type NavItemBody,
  type PageBody,
  type PersonalOp,
  type ResolvedConfig,
  type ResolvedNavItem,
  type ResolvedPage,
} from '@erp/config';
import { applyDraftOps, publish } from '@erp/config/server';
import type { TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { setUserRoles } from '@erp/permissions/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { accessDigest } from '../../src/ai/access.ts';
import { permissionsVersion } from '../../src/context.ts';
import { NAVIGATION } from '../../src/personal/layouts.ts';
import { COMPANY, LIMITED_ROLE, objectOf, ROLE_IDS } from '../procedures/support.ts';
import { removeSupportStaff } from '../support/staff-member.ts';
import { createPersonalWorld, type Person, type PersonalWorld, setLayout } from './support.ts';

afterAll(removeSupportStaff);

const actor = { userId: null, staffId: null, requestId: 'layout-path-tests' };

/** The answer that apps/client/test/personal-layout.test.tsx draws; `path 4` compares it. */
const RECORDING = fileURLToPath(
  new URL('../../../../apps/client/test/personal-answer.json', import.meta.url),
);
const ROOT = fileURLToPath(new URL('../../../../', import.meta.url));
/** Only the command of `OLD_RECORDING` writes the file; every other run compares. */
const RECORD = process.env.WRITE_GOLDEN === '1';
const OLD_RECORDING =
  'apps/client/test/personal-answer.json is not what the server answers now. When the CRM template or the answer was changed on purpose, the recording is old: renew it with `WRITE_GOLDEN=1 pnpm test packages/server/test/personal/layout-path.test.ts` and read its difference';

const CONTACT = objectOf('record_type', 'contact').id;
const navItem = (key: string) => objectOf('nav_item', key).id;
const [DASHBOARD, SALES, COMPANIES, CONTACTS, TASKS, NOTES] = [
  'nav_dashboard',
  'nav_sales',
  'nav_companies',
  'nav_contacts',
  'nav_tasks',
  'nav_notes',
].map(navItem) as [string, string, string, string, string, string];
const companyField = (key: string) => objectOf('field', key, COMPANY).id;
const contactField = (key: string) => objectOf('field', key, CONTACT).id;

/** The page of a company: tabs, in them a detail with two sections, and lists. It opens in a drawer. */
const DETAIL = objectOf('page', 'company_detail').id;
/** The list of the companies, whose rows open that drawer. */
const LIST = objectOf('page', 'company_list').id;
const bodyOf = (page: string) => objectOf('page', page).body as PageBody;
const TABS = bodyOf('company_detail').root;
const { details: IN_DETAILS, contacts: IN_CONTACTS } = TABS.slots as Record<string, BlockNode[]>;
const [FIELDS, PANELS] = IN_DETAILS as [BlockNode, BlockNode];
const [PEOPLE] = IN_CONTACTS as [BlockNode];
const COLUMNS = bodyOf('company_list').root;

const hide = (container: string, id: string): PersonalOp => ({ op: 'hide', container, id });
const place = (container: string, id: string, after: string | null): PersonalOp => ({
  ...{ op: 'place', container, id, after },
});

const MENU_OPS = [
  place('root', TASKS, null),
  hide('root', DASHBOARD),
  place(SALES, COMPANIES, null),
  hide(SALES, CONTACTS),
];
const PAGE_OPS = [
  place(`${TABS.id}#tabs`, 'deals', null),
  hide(`${TABS.id}#tabs`, 'notes'),
  place(`${TABS.id}/details`, PANELS.id, null),
  place(`${FIELDS.id}#fields`, companyField('website'), null),
  hide(`${FIELDS.id}#fields`, companyField('phone')),
  place(`${FIELDS.id}#fields`, companyField('owner'), companyField('industry')),
  place(`${PEOPLE.id}#columns`, contactField('job_title'), null),
  hide(`${PEOPLE.id}#columns`, contactField('email')),
];
const COMPANY_MENU =
  'nav_today nav_dashboard nav_sales(nav_deals(nav_deals_board nav_deals_list) nav_companies nav_contacts nav_quotes) nav_tasks nav_notes nav_settings(nav_workspace)';
const OWN_MENU =
  'nav_tasks nav_today nav_sales(nav_companies nav_deals(nav_deals_board nav_deals_list) nav_quotes) nav_notes nav_settings(nav_workspace)';
/** What the page draws, by the keys of the fields, and what the company has there. */
const COMPANY_PAGE = {
  tabs: ['details', 'activity', 'contacts', 'deals', 'notes'],
  details: ['detail', 'module_panels', 'timeline'],
  sections: [
    ['Main', 'name', 'website', 'phone', 'email'],
    ['Details', 'industry', 'size', 'address', 'owner'],
  ],
  people: ['first_name', 'last_name', 'email', 'job_title'],
};
const OWN_PAGE = {
  tabs: ['deals', 'details', 'activity', 'contacts'],
  details: ['module_panels', 'detail', 'timeline'],
  sections: [
    ['Main', 'website', 'name', 'email'],
    ['Details', 'industry', 'owner', 'size', 'address'],
  ],
  people: ['job_title', 'first_name', 'last_name'],
};

let w: PersonalWorld;
let db: TenantDb;
let me: Person;

beforeAll(async () => {
  w = await createPersonalWorld();
  ({ db } = w.a);
  me = w.owner;
}, 240_000);

beforeEach(async () => {
  for (const { userId } of [me, w.colleague]) await setLayout(db, userId, null, null);
});

// ---------- calls, and what is drawn from the answer ----------

interface Start {
  version: number;
  config: ResolvedConfig;
  personal: PersonalAnswer;
}
async function ask(who: Person, procedure: string, input?: unknown): Promise<unknown> {
  const { status, data } = await w.call(who, procedure, input);
  expect(status, `${procedure}: ${JSON.stringify(data)}`).toBe(200);
  return data;
}
const start = (who: Person) => ask(who, 'config.resolved') as Promise<Start>;
const change = (who: Person, target: string, ops: PersonalOp[]) =>
  ask(who, 'personal.layout.change', { target, ops });
async function arrange(who: Person): Promise<void> {
  await change(who, NAVIGATION, MENU_OPS);
  await change(who, DETAIL, PAGE_OPS);
}

const outline = (items: readonly ResolvedNavItem[]): string =>
  items
    .map(({ key, children }) => (children.length > 0 ? `${key}(${outline(children)})` : key))
    .join(' ');
const ownOf = ({ personal: { fields, pages } }: Start) => ({ fields, pages });
/** The menu as the client draws it from an answer. */
const menuOf = (answer: Start) =>
  outline(
    applyPersonalNav(
      answer.config.navigation,
      answer.personal.layouts[NAVIGATION] ?? {},
      ownOf(answer),
    ),
  );

function pageIn({ config }: Start, id: string): ResolvedPage {
  const page = config.pages.find((one) => one.id === id);
  if (!page) throw new Error(`the answer has no page ${id}`);
  return page;
}
const laid = (answer: Start, id: string) =>
  applyPersonalPage(pageIn(answer, id), answer.personal.layouts[id] ?? {}, ownOf(answer));

type Settings = {
  tabs: { id: string }[];
  sections: { title: { en: string }; fields: string[] }[];
  columns: { field: string }[];
};
const settingsOf = (node: BlockNode | undefined) => node?.settings as unknown as Settings;
/** The page of a company as the client draws it from an answer: `COMPANY_PAGE` has the form. */
function drawnPage(answer: Start) {
  const { root } = laid(answer, DETAIL);
  const names = new Map(
    answer.config.recordTypes.flatMap(({ fields }) => fields.map(({ id, key }) => [id, key])),
  );
  const details = root.slots?.details ?? [];
  const [people] = root.slots?.contacts ?? [];
  return {
    tabs: settingsOf(root).tabs.map(({ id }) => id),
    details: details.map(({ type }) => type),
    sections: settingsOf(details.find(({ id }) => id === FIELDS.id)).sections.map(
      ({ title, fields }) => [title.en, ...fields.map((id) => names.get(id))],
    ),
    people: settingsOf(people).columns.map(({ field }) => names.get(field)),
  };
}

/** What decides what a member may do and see. */
async function accessOf(who: Person) {
  const { config, policy, configVersion, attributesHash } = await w.contextOf(who);
  return {
    config,
    configVersion,
    permissionsVersion: permissionsVersion(config.heldRoleIds, configVersion, attributesHash),
    accessDigest: accessDigest(config.heldRoleIds, policy),
  };
}

describe('the whole path of an arrangement', () => {
  it('path 1: the menu and a page with a list, sections and tabs are drawn from the answer as the owner arranged them', async () => {
    const before = await start(me);
    expect(before.personal.layouts).toEqual({});
    expect(menuOf(before)).toBe(COMPANY_MENU);
    expect(drawnPage(before)).toEqual(COMPANY_PAGE);

    await arrange(me);
    const after = await start(me);
    expect(Object.keys(after.personal.layouts).sort()).toEqual([DETAIL, NAVIGATION].sort());
    expect(menuOf(after)).toBe(OWN_MENU);
    expect(drawnPage(after)).toEqual(OWN_PAGE);
    // The configuration beside it is the role's, as it was.
    expect({ ...after, personal: { ...after.personal, layouts: {} } }).toEqual(before);
  });

  it('path 2: the colleague of the same role gets the answer they had, and nobody has other rights', async () => {
    const both = [me, w.colleague] as const;
    const access = () => Promise.all(both.map(accessOf));
    // Once without anything of their own, once with an arrangement that is not the owner's.
    for (const theirs of [[], [hide('root', NOTES)]]) {
      if (theirs.length > 0) await change(w.colleague, NAVIGATION, theirs);
      await ask(me, 'personal.layout.reset', { target: null });
      const [answer, rights] = [await start(w.colleague), await access()];
      expect(Object.keys(answer.personal.layouts)).toHaveLength(theirs.length);
      expect(rights[0]?.accessDigest).toBe(rights[1]?.accessDigest);
      await arrange(me);
      expect(menuOf(await start(me))).toBe(OWN_MENU);
      const now = await start(w.colleague);
      expect(Object.keys(now)).toEqual(Object.keys(answer));
      expect(now).toStrictEqual(answer);
      expect(await access()).toStrictEqual(rights);
    }
  });

  it('path 3: what the admin publishes appears at its place, and what was hidden stays hidden', async () => {
    await arrange(me);
    const before = await start(me);
    const [page, vat, terms] = [newId(), newId(), newId()];
    const field = (id: string, key: string, order: number): DraftOp => ({
      op: 'add',
      object: {
        ...{ id, kind: 'field', key },
        body: { typeId: COMPANY, type: 'text', name: { en: key }, order },
      },
    });
    const body = structuredClone(bodyOf('company_detail'));
    const [detail] = body.root.slots?.details ?? [];
    const [people] = body.root.slots?.contacts ?? [];
    // Behind the first column; the last column of the company is the first of the owner.
    settingsOf(people).columns.splice(1, 0, { field: contactField('phone') });
    settingsOf(detail).sections.splice(1, 0, { title: { en: 'Billing' }, fields: [vat, terms] });
    const tasks = objectOf('nav_item', 'nav_tasks').body as NavItemBody;
    const text = { id: newId(), type: 'text', v: 1, settings: { text: { en: 'News' } } };
    const draft = await applyDraftOps(db, actor, {
      expectedRev: 0,
      ops: [
        field(vat, 'x_vat', 90),
        field(terms, 'x_terms', 100),
        { op: 'update', id: DETAIL, body },
        {
          op: 'add',
          object: {
            ...{ id: page, kind: 'page', key: 'x_news' },
            body: { title: { en: 'News' }, params: [], vars: [], root: text },
          },
        },
        {
          op: 'add',
          object: {
            ...{ id: newId(), kind: 'nav_item', key: 'x_nav_news' },
            body: { label: { en: 'News' }, order: tasks.order + 1, pageId: page },
          },
        },
      ] as DraftOp[],
    });
    await publish(db, actor, { baseVersion: before.version, expectedRev: draft.rev });

    const after = await start(me);
    expect(after.version).toBe(before.version + 1);
    // Behind the tasks, which the owner has first; behind the first name; between the two sections.
    expect(menuOf(after)).toBe(OWN_MENU.replace('nav_tasks', 'nav_tasks x_nav_news'));
    const [main, details] = OWN_PAGE.sections;
    expect(drawnPage(after)).toEqual({
      ...OWN_PAGE,
      sections: [main, ['Billing', 'x_vat', 'x_terms'], details],
      people: ['job_title', 'first_name', 'phone', 'last_name'],
    });
    // The colleague, who arranged nothing, has the new things where the company put them.
    const theirs = await start(w.colleague);
    expect(menuOf(theirs)).toBe(COMPANY_MENU.replace('nav_tasks', 'nav_tasks x_nav_news'));
    expect(drawnPage(theirs).people).toEqual([
      ...['first_name', 'phone', 'last_name', 'email', 'job_title'],
    ]);
  });

  it('path 4: a page that opens in a drawer is laid from its own id, and the answer TUP1S07 draws is the one of the server', async () => {
    // Another workspace on the same template, whose app nobody changed.
    const who = w.stranger;
    await change(who, NAVIGATION, [
      place('root', TASKS, null),
      hide('root', DASHBOARD),
      place(SALES, COMPANIES, null),
      hide(SALES, CONTACTS),
    ]);
    await change(who, LIST, [
      place(`${COLUMNS.id}#columns`, companyField('phone'), null),
      hide(`${COLUMNS.id}#columns`, companyField('industry')),
    ]);
    const ofList = await start(who);
    expect(pageIn(ofList, LIST).root.on?.rowClick).toMatchObject({
      ...{ do: 'openDrawer', pageId: DETAIL },
    });
    // The arrangement of the page behind the drawer is not that of the page in it.
    expect(ofList.personal.layouts[DETAIL]).toBeUndefined();
    expect(drawnPage(ofList)).toEqual(COMPANY_PAGE);
    await change(who, DETAIL, [
      place(`${TABS.id}#tabs`, 'deals', null),
      hide(`${TABS.id}#tabs`, 'notes'),
      place(`${FIELDS.id}#fields`, companyField('website'), null),
      hide(`${FIELDS.id}#fields`, companyField('phone')),
    ]);
    const answer = await start(who);
    expect(drawnPage(answer)).toEqual({
      ...COMPANY_PAGE,
      tabs: OWN_PAGE.tabs,
      sections: [OWN_PAGE.sections[0], COMPANY_PAGE.sections[1]],
    });
    expect(answer.personal.layouts[LIST]).toEqual(ofList.personal.layouts[LIST]);
    expect(laid(answer, LIST)).toEqual(laid(ofList, LIST));

    // The file is cut to the two pages, the record types they name and the role held
    // (the head of apps/client/test/personal-layout.test.tsx).
    const { config } = answer;
    const pages = config.pages.filter(({ id }) => id === LIST || id === DETAIL);
    const named = JSON.stringify(pages);
    const cut = {
      ...answer,
      config: {
        ...config,
        pages,
        recordTypes: config.recordTypes.filter(({ id }) => named.includes(`"typeId":"${id}"`)),
        roles: config.roles.filter(({ id }) => config.heldRoleIds.includes(id)),
      },
    };
    if (RECORD) {
      writeFileSync(RECORDING, `${JSON.stringify(cut, null, 2)}\n`);
      execFileSync('node_modules/.bin/biome', ['format', '--write', RECORDING], { cwd: ROOT });
    }
    const drawn = JSON.parse(readFileSync(RECORDING, 'utf8')) as Start;
    const keysOf = (value: object) => Object.keys(value).sort();
    expect(keysOf(drawn.config), OLD_RECORDING).toEqual(keysOf(config));
    for (const key of Object.keys(config) as (keyof ResolvedConfig)[]) {
      expect(drawn.config[key], `${key}: ${OLD_RECORDING}`).toStrictEqual(cut.config[key]);
    }
    expect(drawn.personal, OLD_RECORDING).toStrictEqual(cut.personal);
    expect(drawn, OLD_RECORDING).toStrictEqual(cut);
  });

  it('path 5: undo, undo again, the reset of one target and the reset of all are drawn', async () => {
    const drawn = async () => {
      const answer = await start(me);
      return [menuOf(answer), drawnPage(answer).tabs] as const;
    };
    const company = await drawn();
    const { tabs } = COMPANY_PAGE;
    const once = company[0].replace(' nav_notes', '');
    const twice = once.replace(' nav_tasks', '');
    await change(me, NAVIGATION, [hide('root', NOTES)]);
    await change(me, NAVIGATION, [hide('root', TASKS)]);
    await change(me, DETAIL, [hide(`${TABS.id}#tabs`, 'contacts')]);
    const without = tabs.filter((tab) => tab !== 'contacts');
    expect(await drawn()).toEqual([twice, without]);
    await ask(me, 'personal.layout.undo', { target: NAVIGATION });
    expect(await drawn()).toEqual([once, without]);
    await ask(me, 'personal.layout.undo', { target: NAVIGATION });
    expect(await drawn()).toEqual([twice, without]);
    await ask(me, 'personal.layout.reset', { target: DETAIL });
    expect(await drawn()).toEqual([twice, tabs]);
    await change(me, DETAIL, [hide(`${TABS.id}#tabs`, 'contacts')]);
    await ask(me, 'personal.layout.reset', { target: null });
    expect(await drawn()).toEqual(company);
    expect((await start(me)).personal.layouts).toEqual({});
  });

  it('path 6: without the role nothing of its pages is in the answer, and with it the arrangement is back', async () => {
    await arrange(me);
    const before = await start(me);
    const gone = [DETAIL, TABS.id, FIELDS.id, PANELS.id, PEOPLE.id, SALES, COMPANIES, DASHBOARD];
    for (const id of gone) expect(JSON.stringify(before.personal.layouts), id).toContain(id);
    const roles = (id: string) => setUserRoles(db, actor, me.userId, [id]);
    await roles(LIMITED_ROLE);
    try {
      const between = await start(me);
      expect(between.config.heldRoleIds).toEqual([LIMITED_ROLE]);
      const text = JSON.stringify(between);
      for (const id of gone) expect(text.includes(id), id).toBe(false);
      // What they still have keeps its order, and of the page nothing is told.
      expect(Object.keys(between.personal.layouts)).toEqual([NAVIGATION]);
    } finally {
      await roles(ROLE_IDS.admin);
    }
    expect(await start(me)).toStrictEqual(before);
    expect(menuOf(before)).toContain('nav_sales(nav_companies nav_deals');
  });
});
