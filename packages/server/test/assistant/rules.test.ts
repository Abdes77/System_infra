// The rows that say how the assistant may use each procedure (docs/design/part-46.md D2, D4, 4.1):
// the registry, the form of every row, and the records the `read` rows of this step name. That no
// procedure is forgotten and no class is too low is the check `assistant-actions`.
import { readdirSync, readFileSync } from 'node:fs';
import { contract, contractToJson } from '@erp/api-contract';
import { closeConnections } from '@erp/db/testing';
import { afterAll, describe, expect, it, vi } from 'vitest';
import {
  idsOf,
  mergeGrounds,
  refGrounds,
  rowGrounds,
  rowsGrounds,
} from '../../src/assistant/rules/grounds.ts';
import { type ActionRule, allRules, defineRules, ruleOf } from '../../src/assistant/rules/index.ts';
import { assistantText } from '../../src/assistant/text.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const RULES = 'packages/server/src/assistant/rules';
const LINE_MAX = 160;
const rules = [...allRules()];
const never: ActionRule = { class: 'never', why: 'A test.' };

const A = '00000000-0000-7000-8000-00000000000a';
const B = '00000000-0000-7000-8000-00000000000b';
const R1 = '00000000-0000-7000-8000-000000000001';
const R2 = '00000000-0000-7000-8000-000000000002';
const R3 = '00000000-0000-7000-8000-000000000003';

describe('the registry', () => {
  it('refuses a path defined twice and keeps nothing of that call', () => {
    const before = ruleOf('records.list');
    expect(before?.class).toBe('read');
    expect(() => defineRules('records', { brandNew: never, list: never })).toThrow(
      /"records\.list" has a row already/,
    );
    expect(ruleOf('records.list')).toBe(before);
    expect(ruleOf('records.brandNew')).toBeUndefined();
  });

  it('has no row for a path nobody defined', () => {
    expect(ruleOf('records.nothing')).toBeUndefined();
    expect(ruleOf('constructor')).toBeUndefined();
  });

  it('imports every group file, and the files import nothing at run time but each other', () => {
    const files = readdirSync(RULES);
    const index = readFileSync(`${RULES}/index.ts`, 'utf8');
    const groups = files.filter(
      (f) => !['index.ts', 'registry.ts', 'types.ts', 'grounds.ts'].includes(f),
    );
    expect(groups).toContain('records.ts');
    for (const file of groups) expect(index, file).toContain(`import './${file}';`);
    for (const file of files) {
      const text = readFileSync(`${RULES}/${file}`, 'utf8');
      for (const [, start, from] of text.matchAll(
        /^((?:import|export)\b[^;]*?)['"]([^'"]+)['"];/gm,
      )) {
        const typesOnly = /^(import|export) type\b/.test(start as string);
        // `covers` of the records asks the one rule of the permits, which is pure (below).
        const isRule = file === 'records.ts' && from === '../decide.ts';
        expect(
          typesOnly || isRule || /^\.\/[\w-]+\.ts$/.test(from as string),
          `${file}: ${from}`,
        ).toBe(true);
      }
    }
    const decide = readFileSync(`${RULES}/../decide.ts`, 'utf8');
    const imports = decide
      .split('\n')
      .filter((l) => /^import\b|\bfrom '|\b(import|require)\(/.test(l));
    expect(imports).toEqual([
      "import type { ActionClass, CoversOf, Permit } from './rules/types.ts';",
    ]);
  });
});

describe('the rows', () => {
  it('say in one line what the action does, or why it is not offered', () => {
    expect(rules.length).toBeGreaterThan(0);
    for (const [path, rule] of rules) {
      const line = rule.class === 'never' ? rule.why : rule.about;
      expect(line.trim(), path).toBe(line);
      expect(line.length, path).toBeGreaterThan(0);
      expect(line.length, `${path}: ${line}`).toBeLessThanOrEqual(LINE_MAX);
      expect(line, path).not.toMatch(/[\r\n]/);
    }
  });

  it('repeat by command id exactly when the input takes one, or say why not', () => {
    // `command` promises that the same command gives the first result, and that evidence of it is found.
    // A row here breaks that promise and runs once at most: the stricter of the two.
    const ONCE: Readonly<Record<string, string>> = {
      'personal.pages.create':
        'the page is the only memory of its command: the same one makes a second page after a removal',
    };
    const inputs = new Map(contractToJson(contract).procedures.map((p) => [p.path, p.input]));
    const once: string[] = [];
    for (const [path, rule] of rules) {
      if (rule.class !== 'write' && rule.class !== 'always') continue;
      const takesOne = JSON.stringify(inputs.get(path)).includes('"commandId":');
      if (takesOne && rule.repeat === 'once' && Object.hasOwn(ONCE, path)) once.push(path);
      else expect(rule.repeat === 'command', path).toBe(takesOne);
    }
    expect(once).toEqual(Object.keys(ONCE));
  });

  // A proposal waits up to an hour: without the version the user saw, its Confirm would replace what a
  // colleague saved meanwhile, unseen.
  it('need every version that the contract leaves optional, or say why not', () => {
    const WITHOUT: Readonly<Record<string, string>> = {
      'finance.periods.lock':
        'its card shows the day the lock stands at now, so another lock is another card',
      'invoicing.settings.set':
        'its handler refuses a change without the version once settings are saved (`stale_version`)',
      'money.packs.apply':
        'it brings the entity to the one shipped version, whatever was applied: no choice to lose',
      'org.groupSave': 'its handler refuses a change without the version (`version_required`)',
      'org.unitSave': 'its handler refuses a change without the version (`version_required`)',
    };
    const inputs = new Map(contractToJson(contract).procedures.map((p) => [p.path, p.input]));
    const left: string[] = [];
    const asked: string[] = [];
    for (const [path, rule] of rules) {
      if (rule.class !== 'write' && rule.class !== 'always') continue;
      const { properties = {}, required = [] } = (inputs.get(path) ?? {}) as {
        properties?: Record<string, unknown>;
        required?: string[];
      };
      // No row needs what its input does not have, or what the contract asks for already.
      for (const name of Object.keys(rule.needs ?? {})) {
        expect(Object.keys(properties), path).toContain(name);
        expect(required, path).not.toContain(name);
      }
      for (const name of Object.keys(properties)) {
        if (!/version$|rev$/i.test(name) || required.includes(name)) continue;
        (rule.needs?.[name] ? asked : left).push(path);
      }
    }
    expect(asked).toEqual(['builder.rollback']);
    expect(left.sort()).toEqual(Object.keys(WITHOUT));
  });

  it('name only pages the client has', () => {
    const router = readFileSync('apps/client/src/router.tsx', 'utf8');
    // The pages found by file, whose address is the name of the file (`screenPath`).
    expect(router).toContain("screenRoutes(import.meta.glob('./screens/*.tsx')");
    const routes = [
      ...[...router.matchAll(/\bpath: '([^']+)'/g)].map((m) => m[1]),
      ...readdirSync('apps/client/src/screens')
        .filter((file) => file.endsWith('.tsx'))
        .map(
          (file) =>
            `/${file
              .replace(/\.tsx$/, '')
              .split('.')
              .join('/')}`,
        ),
    ];
    expect(routes).toContain('/settings/members');
    expect(routes).toContain('/settings/imports');
    for (const [path, rule] of rules) {
      if (rule.class === 'never' && rule.page !== undefined) {
        expect(routes, path).toContain(rule.page);
      }
    }
  });

  it('name the page where the secret of a channel is typed', () => {
    for (const path of ['inbox.channels.create', 'inbox.channels.update']) {
      expect(Object.fromEntries(rules)[path], path).toMatchObject({
        class: 'never',
        page: '/settings/channels',
      });
    }
  });

  // Written out here too: the check reads its own lists, so a change of one would answer for itself.
  it('the closed lists are these and no more', () => {
    const write = [
      'inbox.leads.markRead',
      'notifications.archive',
      'notifications.markRead',
      'notifications.prefsSet',
      'personal.layout.change',
      'personal.layout.reset',
      'personal.layout.undo',
      'print.outputAttach',
      'print.render',
      'records.create',
      'records.update',
      'reports.export',
    ];
    const covers = ['records.create', 'records.update'];
    const asking = ['delete', 'invite', 'pay', 'post', 'publish', 'remove', 'rollback', 'send'];
    const paths = (is: (rule: ActionRule) => boolean) =>
      [...rules].flatMap(([path, rule]) => (is(rule) ? [path] : [])).sort();
    expect(paths((rule) => rule.class === 'write')).toEqual(write);
    expect(paths((rule) => 'covers' in rule && rule.covers !== undefined)).toEqual(covers);
    const check = readFileSync('tools/checks/assistant-actions.mjs', 'utf8');
    const listOf = (name: string) =>
      [
        ...(new RegExp(`const ${name} = \\[([^\\]]*)\\]`).exec(check)?.[1] ?? '').matchAll(
          /'([^']+)'/g,
        ),
      ]
        .map((m) => m[1])
        .sort();
    expect(listOf('WRITE_ROWS')).toEqual(write);
    expect(listOf('COVERS_ROWS')).toEqual(covers);
    expect(listOf('ASKING_NAMES')).toEqual(asking);
  });

  it('the assistant is offered nothing of its own switch, conversations and files', () => {
    const own = [...rules].filter(([path]) => /^assistant[A-Za-z]*\./.test(path));
    expect(own.length).toBeGreaterThan(1);
    expect(own.filter(([, rule]) => rule.class !== 'never').map(([path]) => path)).toEqual([]);
    // One file writes the switch: a second one would need a look at what the assistant may call.
    const files = readdirSync('packages/server/src', { recursive: true, encoding: 'utf8' });
    const naming = (sql: RegExp) =>
      files
        .filter(
          (file) =>
            file.endsWith('.ts') && sql.test(readFileSync(`packages/server/src/${file}`, 'utf8')),
        )
        .sort();
    const write = /\b(insert into|update|delete from|truncate)\s+tenant\.assistant_settings\b/;
    expect(naming(write)).toEqual(['procedures/assistant.ts']);
    // The one other file that names the table reads it, for the settings page and before each save.
    expect(naming(/assistant_settings/)).toEqual(['assistant/state.ts', 'procedures/assistant.ts']);
  });

  it('of class write are listed in docs/HOWTO.md as in the check', () => {
    const check = readFileSync('tools/checks/assistant-actions.mjs', 'utf8');
    const listed = /const WRITE_ROWS = \[([^\]]*)\]/.exec(check)?.[1] ?? '';
    const closed = [...listed.matchAll(/'([^']+)'/g)].map((m) => m[1]);
    expect(closed).toContain('records.create');
    const howto = readFileSync('docs/HOWTO.md', 'utf8');
    const told = /`write` is a closed list,[^:]*:([\s\S]*?)\. A new one/.exec(howto)?.[1] ?? '';
    expect([...told.matchAll(/`([^`]+)`/g)].map((m) => m[1])).toEqual(closed);
  });

  // TUP1-F2: with "move" among its words, the row of a member's own arrangement stood before
  // `records.update` for "move a deal" (find.test.ts), by the order of the paths alone.
  it('of the personal layer are found by none of the words that find a row of records', () => {
    const wordsOf = (group: string) =>
      new Set(
        rules
          .filter(([path]) => path.startsWith(`${group}.`))
          .flatMap(([, rule]) => ('words' in rule ? (rule.words ?? []) : []))
          .flatMap((words) => words.split(' ')),
      );
    const records = wordsOf('records');
    expect(records.has('move')).toBe(true);
    expect(wordsOf('personal').size).toBeGreaterThan(5);
    expect([...wordsOf('personal')].filter((word) => records.has(word))).toEqual([]);
    // Nor by "company", which a workspace says of its customers: in a title it counted the most,
    // and "edit a company" found the two resets before `records.update`.
    const titles = rules
      .filter(([path]) => path.startsWith('personal.'))
      .map(([path]) => assistantText(`assistant.actions.${path}`));
    expect(titles).toHaveLength(9);
    expect(titles.filter((title) => /compan/i.test(title))).toEqual([]);
  });
});

describe('the grounds helpers', () => {
  it('name each record once, under its type, in lower case', () => {
    expect(idsOf(A, [])).toEqual({});
    expect(idsOf(A.toUpperCase(), [R1, R1.toUpperCase(), R2])).toEqual({ [A]: [R1, R2] });
    expect(rowGrounds(null)).toEqual({});
    expect(refGrounds(null)).toEqual({});
    expect(rowsGrounds([])).toEqual({});
    expect(
      mergeGrounds(
        { [A]: [R1] },
        {},
        { [B]: [R3], [A]: [R2, R1] },
        refGrounds({ typeId: B, recordId: R1 }),
      ),
    ).toEqual({ [A]: [R1, R2], [B]: [R3, R1] });
  });
});

describe('the grounds of the rows', () => {
  const groundsOf = (path: string, output: unknown, input: unknown = {}) => {
    const rule = ruleOf(path);
    if (rule?.class !== 'read') throw new Error(`${path} is no read row`);
    return typeof rule.grounds === 'function' ? rule.grounds(output, input) : rule.grounds;
  };
  const row = (typeId: string, id: string) => ({ typeId, id, values: {} });
  const ref = (typeId: string, recordId: string) => ({ record: { typeId, recordId, label: 'x' } });

  it('of records', () => {
    expect(groundsOf('records.list', { rows: [row(A, R1), row(A, R2)], nextCursor: null })).toEqual(
      {
        [A]: [R1, R2],
      },
    );
    expect(groundsOf('records.get', row(A, R1))).toEqual({ [A]: [R1] });
    expect(groundsOf('records.get', null)).toEqual({});
    expect(groundsOf('records.search', { rows: [row(A, R1), row(B, R2)] })).toEqual({
      [A]: [R1],
      [B]: [R2],
    });
    // Only the records that were answered, not those asked for.
    expect(groundsOf('records.labels', { [R1]: 'One' }, { typeId: A, ids: [R1, R2] })).toEqual({
      [A]: [R1],
    });
    expect(
      groundsOf(
        'records.uniqueStatus',
        { fields: [{ sample: [R1, R2] }, { sample: [] }, { sample: [R2, R3] }] },
        { typeId: A },
      ),
    ).toEqual({ [A]: [R1, R2, R3] });
    expect(groundsOf('records.importStatus', {})).toBe('none');
  });

  it('of a history: the record, and the records its changes came from', () => {
    const entries = [
      {},
      { cause: { kind: 'number' } },
      { cause: { kind: 'link', typeId: B, recordId: R2 } },
    ];
    expect(groundsOf('records.history', { entries }, { typeId: A, id: R1 })).toEqual({
      [A]: [R1],
      [B]: [R2],
    });
    expect(groundsOf('records.history', { entries: [] }, { typeId: A, id: R1 })).toEqual({
      [A]: [R1],
    });
  });

  it('of what is made of records it does not name: overflow', () => {
    for (const path of ['records.totals', 'records.computed', 'workflows.runGet']) {
      expect(groundsOf(path, {}), path).toBe('overflow');
    }
  });

  it('of comments, workflows and approvals', () => {
    expect(
      groundsOf('comments.list', { entries: [], nextCursor: null }, { typeId: A, recordId: R1 }),
    ).toEqual({ [A]: [R1] });
    const items = [ref(A, R1), { record: null }, ref(B, R2), ref(A, R1)];
    expect(groundsOf('workflows.runs', { items })).toEqual({ [A]: [R1], [B]: [R2] });
    expect(groundsOf('approvals.list', { items })).toEqual({ [A]: [R1], [B]: [R2] });
    expect(groundsOf('approvals.get', ref(B, R3))).toEqual({ [B]: [R3] });
    expect(groundsOf('approvals.get', { record: null })).toEqual({});
  });

  it('of an output without its shape: an error, never "no records"', () => {
    for (const path of ['records.list', 'records.search', 'workflows.runs', 'approvals.list']) {
      expect(() => groundsOf(path, {}), path).toThrow(TypeError);
    }
    expect(() => groundsOf('records.get', undefined)).toThrow(TypeError);
  });
});

describe('the grounds of the rows of files and inbox', () => {
  const groundsOf = (path: string, output: unknown, input: unknown = {}) => {
    const rule = ruleOf(path);
    if (rule?.class !== 'read') throw new Error(`${path} is no read row`);
    return typeof rule.grounds === 'function' ? rule.grounds(output, input) : rule.grounds;
  };
  const item = (typeId: string, id: string) => ({ row: { typeId, id, values: {} } });

  it('name the record of the files and the rows of conversations and leads', () => {
    expect(groundsOf('files.info', { files: [] }, { typeId: A, recordId: R1 })).toEqual({
      [A]: [R1],
    });
    const items = [item(A, R1), item(A, R2)];
    expect(groundsOf('inbox.conversations.list', { items })).toEqual({ [A]: [R1, R2] });
    expect(groundsOf('inbox.leads.list', { items })).toEqual({ [A]: [R1, R2] });
    expect(groundsOf('inbox.conversations.get', item(B, R3))).toEqual({ [B]: [R3] });
  });

  it('are overflow for a page of leads whose cursor holds a lead it does not show', () => {
    const cursor = (id: string) =>
      Buffer.from(JSON.stringify({ v: 1, u: 1, at: '', id })).toString('base64url');
    const items = [item(A, R1), item(A, R2)];
    expect(groundsOf('inbox.leads.list', { items, nextCursor: cursor(R2) })).toEqual({
      [A]: [R1, R2],
    });
    expect(groundsOf('inbox.leads.list', { items, nextCursor: cursor(R3) })).toBe('overflow');
    expect(groundsOf('inbox.leads.list', { items: [], nextCursor: cursor(R3) })).toBe('overflow');
    expect(groundsOf('inbox.leads.list', { items: [], nextCursor: null })).toEqual({});
    // A suggestion names both its leads.
    const pair = {
      leads: [
        { typeId: A, id: R1 },
        { typeId: A, id: R3 },
      ],
    };
    expect(groundsOf('inbox.leads.suggestions.list', { items: [pair] })).toEqual({ [A]: [R1, R3] });
  });

  it('are those its handler told for the view of the leads, whose rows say no type', () => {
    const rule = ruleOf('views.inbox.leads');
    if (rule?.class !== 'read' || typeof rule.grounds !== 'function') throw new Error('no read');
    expect(rule.grounds({ rows: [] }, {}, { [A]: [R1] })).toEqual({ [A]: [R1] });
    expect(rule.grounds({ rows: [] }, {}, {})).toEqual({});
    // A handler that told nothing left the records unknown.
    expect(rule.grounds({ rows: [] }, {})).toBe('overflow');
  });

  // Messages name their conversation without its type, a call's path and a sent message can hold
  // a record's values.
  it('are overflow where the output does not name every record', () => {
    for (const path of [
      'inbox.messages.list',
      'inbox.leads.assessment.get',
      'inbox.leads.timeline',
      'connections.calls',
      'emailLog.list',
    ]) {
      expect(groundsOf(path, {}), path).toBe('overflow');
    }
  });
});

describe('the grounds of the rows of notifications, portal users and schedule', () => {
  const groundsOf = (path: string, output: unknown) => {
    const rule = ruleOf(path);
    if (rule?.class !== 'read') throw new Error(`${path} is no read row`);
    return typeof rule.grounds === 'function' ? rule.grounds(output, {}) : rule.grounds;
  };

  it('name the records of the items, users and bookings answered', () => {
    const items = [
      { typeId: A, recordId: R1 },
      { typeId: null, recordId: null },
      { typeId: B, recordId: R2 },
    ];
    expect(groundsOf('notifications.list', { items })).toEqual({ [A]: [R1], [B]: [R2] });
    // The id of a record is in the answer also when its label is hidden.
    const users = [{ record: { typeId: A, id: R1, label: null } }, { record: null }];
    expect(groundsOf('portalUsers.list', { users })).toEqual({ [A]: [R1] });
    expect(
      groundsOf('schedule.bookings.upcoming', { rows: [{ typeId: B, id: R3, values: {} }] }),
    ).toEqual({ [B]: [R3] });
  });

  // A rendered page, free times made of bookings, and a working set's filter that can name a
  // record.
  // Conditions, deliveries and counters hold ids without their type; a scheduled
  // import's own JSON and the filters of a screen can. The answer to how a conversation can be
  // answered tells the times of its messages, the checks of a VAT number whose it is.
  it('are overflow for what main brought that can hold a record nobody names', () => {
    for (const path of [
      'access.explain',
      'access.viewers',
      'finance.vat.history',
      'importSchedules.list',
      'inbox.conversations.replyOptions',
      // names the lines of an invoice without their type
      'invoicing.documents.calculate',
      // names the invoice of each payment without its type
      'invoicing.payments.list',
      'money.numbering.list',
      'personal.pages.get',
      'personal.pages.list',
      'screens.check',
      'screens.sharedList',
      'webhooks.deliveries',
    ]) {
      expect(groundsOf(path, {}), path).toBe('overflow');
    }
    for (const path of [
      'finance.periods.list',
      'finance.tax.codes.list',
      'finance.tax.registrations.list',
      'finance.tax.settings.get',
      'inbox.whatsapp.templates.list',
      'invoicing.settings.get',
      'knowledge.playbook.get',
      'knowledge.profile.get',
      'money.packs.defaults',
      'money.packs.list',
      'money.packs.status',
      'webhooks.events',
    ]) {
      expect(groundsOf(path, {}), path).toBe('none');
    }
  });

  it('are overflow where the output does not name every record', () => {
    for (const path of [
      'print.preview',
      'print.emailPreview',
      'schedule.slots',
      'offline.policy',
      'offline.settingsGet',
    ]) {
      expect(groundsOf(path, {}), path).toBe('overflow');
    }
  });
});

describe('the rows whose second call does more than the first', () => {
  // `safe` lets a killed call run again by itself (docs/design/part-46.md D10).
  it('are never repeated: they send, count, or reach what came after the first call', () => {
    for (const path of [
      'builder.rollback',
      'connections.test',
      // calls an outside system and counts against the month
      'dataSources.rows',
      'emailDomains.check',
      'emailSettings.sendTest',
      // names the version only when the caller sends it: it could lock what was reopened since
      'finance.periods.lock',
      // asks the EU's service, and counts against the day
      'finance.vat.check',
      'inbox.channels.test',
      'inbox.channels.verify',
      'inbox.conversations.release',
      'inbox.conversations.takeOver',
      // costs AI tokens, and counts against the day
      'inbox.leads.assessNow',
      'inbox.leads.markRead',
      'inbox.messages.retry',
      'inbox.test.receive',
      'inbox.whatsapp.templates.sync',
      'knowledge.items.create',
      'knowledge.playbook.override',
      'knowledge.playbook.reset',
      'knowledge.sources.crawl',
      // names no account: again it would close one connected after the first call
      'payments.account.disconnect',
      // every notification of the caller, also one that came after the first call
      'notifications.markRead',
      'notifications.test',
      // a unit without a code is created again
      'org.unitSave',
      // also takes away what the member arranged after the first call
      'personal.admin.reset',
      // a second one brings back what the first took away
      'personal.layout.undo',
      'portalUsers.invite',
      'portalUsers.resendInvitation',
      // also ends a session started after the first call
      'portalUsers.sessionsEnd',
      'members.invite',
      // counts the version of the settings up
      'schedule.settings.bind',
      'schedule.calendars.list',
      // a call killed after Calendly answered left a subscription there; again makes a second one
      'schedule.calendly.connect',
      // each sends events to an address outside the workspace
      'webhooks.redeliver',
      'webhooks.resume',
      'webhooks.test',
    ]) {
      const rule = ruleOf(path);
      expect(rule !== undefined && 'repeat' in rule && rule.repeat, path).toBe('once');
    }
  });

  // These replace who has access without a version of what was read: a second call would give back
  // access that a colleague took away after the first one.
  it('are never repeated where they can give access back', () => {
    for (const path of [
      'members.setRoles',
      'offline.settingsSet',
      'org.groupMembersSet',
      'org.membershipSet',
      'portalUsers.enable',
      'portalUsers.update',
    ]) {
      const rule = ruleOf(path);
      expect(rule !== undefined && 'repeat' in rule && rule.repeat, path).toBe('once');
    }
  });

  // A list or an update of outgoing webhooks holds the address itself, which may be all it takes to
  // post there; keys and what is about them sign a program in.
  it('leave out what holds a secret, a key or an address that works by itself', () => {
    // F-55: `me.get` notes the first opening of a workspace and tells how the user signed in.
    expect(ruleOf('me.get')?.class).toBe('never');
    // Notes in the same way that the person opened a colleague's link (docs/DECISIONS.md).
    expect(ruleOf('screens.sharedGet')?.class).toBe('never');
    // F-57: the audit log repeats what the rows of keys and of signing in keep back.
    expect(ruleOf('audit.list')?.class).toBe('never');
    const never = ['webhooks.create', 'webhooks.list', 'webhooks.rotateSecret', 'webhooks.update'];
    for (const [path] of allRules()) if (path.startsWith('apiKeys.')) never.push(path);
    expect(never).toHaveLength(9);
    for (const path of never) expect(ruleOf(path)?.class, path).toBe('never');
  });

  // Money of the workspace's customers: a link into its Stripe account, and money given back.
  it('leave the paying of customers to people, and what is part of the assistant itself', () => {
    for (const path of [
      'payments.account.connect',
      'payments.refund',
      'shell.module',
      'voice.recordingList',
      'voice.recordingRemove',
      'voice.speak',
      'voice.transcribe',
    ]) {
      expect(ruleOf(path)?.class, path).toBe('never');
    }
    expect(ruleOf('payments.account.disconnect')?.class).toBe('always');
    expect(ruleOf('knowledge.profile.update')?.class).toBe('always');
  });

  // No card can show whether two leads are one person, and a merge is not undone.
  it('leave the merging of leads to people', () => {
    for (const path of ['inbox.leads.merge', 'inbox.leads.suggestions.accept']) {
      expect(ruleOf(path), path).toEqual({
        class: 'never',
        why: 'It joins two customers for good; no card here can show whether they are one person.',
      });
    }
    expect(ruleOf('inbox.leads.suggestions.dismiss')?.class).toBe('always');
  });

  // The handler refuses a report's file (`report_not_attachable`).
  it('say that only a printed file can be attached to a record', () => {
    const rule = ruleOf('print.outputAttach');
    expect(rule !== undefined && 'about' in rule && rule.about).toMatch(/not a report/);
  });

  it('say that reading the website costs money, also when it is added', () => {
    for (const path of ['knowledge.sources.add', 'knowledge.sources.crawl']) {
      const rule = ruleOf(path);
      expect(rule !== undefined && 'about' in rule && rule.about, path).toMatch(/costs money/);
    }
  });
});
