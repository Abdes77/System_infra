// Import rules of docs/ARCHITECTURE.md section 2, generated from one list of all app and package folders.
// Used by tools/checks/imports.mjs (`pnpm check:imports`), which also fails when an
// app or package folder is missing from `folders`.

const folders = [
  'apps/client',
  'apps/admin',
  'apps/portal',
  'apps/site',
  'apps/worker',
  'apps/workspace',
  'packages/ads',
  'packages/ads-signals',
  'packages/ads-text',
  'packages/experiments',
  'packages/ads-wire-linkedin',
  'packages/ads-wire-meta',
  'packages/ads-wire-tiktok',
  'packages/ads-wire-microsoft',
  'packages/ads-wire-google',
  'packages/ai-evals',
  'packages/api-contract',
  'packages/api-contract-admin',
  'packages/automations',
  'packages/blocks',
  'packages/blocks-staff',
  'packages/builder',
  'packages/config',
  'packages/country-packs',
  'packages/db',
  'packages/egress',
  'packages/einvoice',
  'packages/finder',
  'packages/experiment-rules',
  'packages/formula',
  'packages/i18n',
  'packages/industry-packs',
  'packages/intake-docs',
  'packages/intake-files',
  'packages/inbox-widget-chat',
  'packages/inbox-widget-client',
  'packages/intake',
  'packages/jobs',
  'packages/knowledge',
  'packages/ledger',
  'packages/linkedin-restli',
  'packages/market',
  'packages/module-registry',
  'packages/money',
  'packages/permissions',
  'packages/posts-wire-google',
  'packages/posts',
  'packages/posts-wire-meta',
  'packages/posts-wire-linkedin',
  'packages/print',
  'packages/purchasing',
  'packages/records',
  'packages/regions',
  'packages/runtime',
  'packages/scheduling',
  'packages/script-sandbox',
  'packages/script-sdk',
  'packages/server',
  'packages/server-admin',
  'packages/settings-registry',
  'packages/site',
  'packages/stock',
  'packages/tax',
  'packages/ui',
  'packages/units',
  'packages/workflow',
];

// `@erp/site` is the package of the pages, so the app that serves them is `@erp/site-app`.
const short = (f) => (f === 'apps/site' ? 'site-app' : f.split('/')[1]);
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Matches a module of folder `f`, whether unresolved (`@erp/db/id`) or resolved to a file.
const inFolder = (f) => `(@erp/${esc(short(f))}(/|$)|${esc(f)}/)`;
// Matches the given subpaths of folder `f`: `@erp/records/expr` or `packages/records/src/expr.ts`.
const subpaths = (f, subs) =>
  `(@erp/${esc(short(f))}/(${subs.join('|')})(/|$)|${esc(f)}/src/(${subs.join('|')})([/.]|$))`;

const p = (n) => `packages/${n}`;
const exprModel = ['expr', 'model'];
const idOnly = ['id'];
// Browser code reaches the formula package only through entries without the parser (design 2.12).
const browserFormula = { subs: ['index', 'eval', 'print', 'dates'] };
// target folder -> { subs: only these subpaths, fromSub: only files under this subpath may import }
const any = {};
const T = (name, opts = any) => [p(name), opts];
const allowed = {
  // Pure advertising arithmetic (TADKS01, design part 41 14.4): money and canonical JSON only.
  'packages/ads': [T('money'), T('workflow', { subs: ['canonical'] })],
  'packages/ads-signals': [],
  'packages/experiment-rules': [T('ads-signals')],
  'packages/experiments': [],
  'packages/ads-wire-meta': [],
  // The website chat in a visitor's browser (TWEM): no dependency at all.
  'packages/inbox-widget-client': [],
  // What the visitor sees of it (TUI18S15): the client and nothing else.
  'packages/inbox-widget-chat': [T('inbox-widget-client')],
  // Pure Google wire (TADGS02): imports no workspace package.
  'packages/ads-wire-google': [],
  // Pure evaluation package (TEVLS01): only the pure HTML escaping of the print package.
  'packages/ai-evals': [T('print', { subs: ['html'] })],
  'packages/ads-text': [],
  'packages/automations': [],
  'packages/ads-wire-tiktok': [],
  'packages/ads-wire-microsoft': [],
  'packages/db': [],
  'packages/egress': [],
  'packages/einvoice': [],
  'packages/finder': [],
  // The currency check of the price norms (TKNW2S03), in `src/playbooks/` only.
  'packages/knowledge': [T('money')],
  'packages/formula': [],
  'packages/i18n': [],
  // The industry-pack format (part 48): pure, `zod` only.
  'packages/industry-packs': [],
  // Server-only reading of documents (TIMPU1): only the table types of intake (Q40.430).
  'packages/intake-docs': [T('intake')],
  // Pure documents and rules of the marketplace (TSHO18S01): money (currency codes) and zod.
  'packages/market': [T('money')],
  'packages/money': [],
  'packages/purchasing': [],
  'packages/script-sdk': [],
  // Server-only; imports the script SDK (root and /runtime, added below) and Node built-ins.
  'packages/script-sandbox': [],
  // Pure stock valuation (T16V): imports nothing; T16C lets server and blocks import it.
  'packages/stock': [],
  // Pure rules and types of a unit (TIP9S01): imports nothing; server reads it.
  'packages/units': [],
  'packages/ads-wire-linkedin': [],
  // Reads customer files, Node only (part 40, TIMPR): imports no folder; TIMPS lets server
  // import it.
  'packages/intake-files': [T('intake')],
  'packages/tax': [],
  'packages/country-packs': [T('money'), T('tax')],
  'packages/ledger': [],
  // Understanding tables (TIMPKS01): browser-safe; only the currency and zone helpers of money.
  'packages/intake': [T('money')],
  'packages/scheduling': [T('formula', { subs: ['dates'] })],
  'packages/ui': [T('i18n')],
  'packages/jobs': [T('db')],
  // `packages/workflow` (its `canonicalJson`, for the rollup definition hash) must stay free of
  // workspace imports: it is allowed below records, and below config, which records may not reach.
  'packages/records': [T('db'), T('formula'), T('money'), T('workflow')],
  'packages/regions': [T('db', { subs: idOnly })],
  // Requests to Google Business Profile for a post (TPO12): pure, only the contract of posts.
  'packages/posts-wire-google': [T('posts')],
  // Posts on channels (TPO9): pure types, rules and wires' contract; imports no folder.
  'packages/posts': [],
  // Requests to Meta for a post and what its answers say (TPO10): pure, only the contract of posts.
  'packages/posts-wire-meta': [T('posts')],
  // Rest.li's encoding, handed on by a neutral package: the one file of advertising's wire (TPO11).
  'packages/linkedin-restli': [T('ads-wire-linkedin', { subs: ['restli'] })],
  // Requests to LinkedIn for a post and what its answers say (TPO11): pure.
  'packages/posts-wire-linkedin': [T('posts'), T('linkedin-restli')],
  'packages/permissions': [T('records', { subs: exprModel }), T('db', { fromSub: 'server' })],
  'packages/config': [
    T('records', { subs: ['expr', 'model', 'formula'] }),
    T('formula', { subs: ['index', 'parse', 'check'] }),
    T('permissions'),
    T('db', { fromSub: 'server' }),
    T('money'),
    T('workflow'),
    T('module-registry', { subs: ['names'] }),
  ],
  'packages/print': [
    T('records', { subs: exprModel }),
    T('config'),
    T('formula', { subs: ['parse', 'check', 'eval'] }),
    // The digits of a currency (`currencyDigits`): one table for every place that shows money.
    T('money'),
  ],
  'packages/api-contract': [
    T('records', { subs: exprModel }),
    T('permissions'),
    T('config'),
    // The knowledge categories only (TKNWS09): the file imports nothing, so no parser reaches
    // the contract or the browser bundle.
    T('knowledge', { subs: ['categories'] }),
    // Types only (`import type`, TIMPS1): no parser, phone library or dictionary of the package
    // reaches the contract or the browser bundle.
    T('intake'),
    T('module-registry'),
  ],
  'packages/blocks': [
    T('formula', browserFormula),
    T('ui'),
    T('i18n'),
    // `/formula` is the browser-safe half; `blocks-formula-server` below keeps the rest out.
    T('records', { subs: [...exprModel, 'formula'] }),
    T('config'),
    T('print'),
    T('db', { subs: idOnly }),
    T('money'),
    T('tax'),
    T('country-packs'),
    T('ledger'),
  ],
  'packages/runtime': [
    T('formula', browserFormula),
    T('blocks'),
    T('ui'),
    T('i18n'),
    T('config'),
    T('print'),
    T('api-contract'),
    T('records', { subs: exprModel }),
    T('db', { subs: idOnly }),
    T('money'),
    T('tax'),
    T('country-packs'),
    T('ledger'),
    T('module-registry'),
  ],
  'packages/builder': [
    // The function list of the formula editor, nothing else of the language (TUI04S03b).
    T('formula', { subs: ['functions'] }),
    T('runtime'),
    T('blocks'),
    T('ui'),
    T('i18n'),
    T('config'),
    T('print'),
    T('api-contract'),
    T('records', { subs: exprModel }),
    T('db', { subs: idOnly }),
    T('money'),
    T('workflow'),
    T('tax'),
    T('country-packs'),
    T('ledger'),
    T('module-registry'),
  ],
  'packages/server': [
    T('db'),
    T('jobs'),
    T('records'),
    T('formula'),
    T('permissions'),
    T('config'),
    T('print'),
    T('api-contract'),
    T('money'),
    T('workflow'),
    T('egress'),
    T('einvoice'),
    T('settings-registry'),
    T('tax'),
    T('country-packs'),
    T('script-sandbox'),
    T('regions'),
    T('scheduling'),
    T('knowledge'),
    T('ledger'),
    T('ads-wire-linkedin'),
    T('ads-text'),
    // Import of files (part 40, TIMPS1): reading customer files; understanding tables is below.
    T('intake-files'),
    T('experiment-rules'),
    T('experiments'),
    T('ads-signals'),
    T('site'),
    T('intake'),
    T('units'),
    // Types only (`import type`): the package loads pdf.js and a canvas.
    T('intake-docs'),
    T('module-registry'),
    T('automations'),
  ],
  'packages/api-contract-admin': [T('api-contract'), T('config'), T('module-registry')],
  'packages/server-admin': [
    T('server'),
    T('db'),
    T('jobs'),
    T('records'),
    T('formula'),
    T('permissions'),
    T('config'),
    T('api-contract'),
    T('api-contract-admin'),
    T('script-sandbox'),
    T('settings-registry'),
    T('regions'),
    T('experiment-rules'),
    T('experiments'),
    T('knowledge'),
    T('module-registry'),
    T('automations'),
  ],
  // Shared parts of the staff pages (TUI19); of config its types only.
  'packages/blocks-staff': [T('blocks'), T('ui'), T('i18n'), T('config')],
  // Browser-safe settings declarations (design part 37, M6): money, and only the canonical JSON
  // of workflow.
  'packages/settings-registry': [T('money'), T('workflow', { subs: ['canonical'] })],
  // The views and operations modules name (design part 60, 4.1): pure and browser-safe. The blocks
  // know no module, so `packages/blocks` may not import it.
  'packages/module-registry': [T('settings-registry'), T('records', { subs: exprModel })],
  // Tenant websites as data (TWS7S01): pure, and rendered on the server only.
  'packages/site': [
    T('blocks', { subs: ['blocks/text/markdown'] }),
    T('config', { subs: ['design'] }),
    T('i18n', { subs: ['text'] }),
    T('workflow', { subs: ['canonical'] }),
  ],
  'packages/workflow': [],
  // The client worker runs the product's jobs: it reaches the queue, the jobs and the server.
  'apps/worker': [T('db'), T('jobs'), T('server')],
  // The staff workspace (TUI19): the client app and the workspace entry of the staff blocks, put
  // together. Which files of the client, and that only its server entry reaches the server and the
  // database package, say the rules `workspace-...` below.
  'apps/workspace': [
    T('blocks'),
    T('blocks-staff', { subs: ['workspace'] }),
    T('ui'),
    T('i18n'),
    T('server'),
    T('db'),
    ['apps/client', any],
  ],
  'apps/client': [], // filled below
  'apps/admin': [], // filled below
  'apps/portal': [], // filled below
  // The server of the tenants' websites (track TWS1): never the member API's contract or a screen.
  'apps/site': [T('db'), T('server'), T('site')],
};
const staff = [
  'packages/blocks-staff',
  'packages/api-contract-admin',
  'packages/server-admin',
  'apps/admin',
];
// No app imports the worker entry, nor a server-only package (browser code), nor the staff
// workspace app: it only puts the client app and the staff workspace's blocks together (TUI19).
// The console may import every folder that is not here, the client none of `staff` either: a new
// folder is open to both until it is named.
const serverOnly = [
  'apps/worker',
  'apps/site',
  'apps/workspace',
  'packages/egress',
  'packages/einvoice',
  'packages/script-sandbox',
  'packages/ai-evals',
  'packages/regions',
  'packages/intake-docs',
  'packages/site',
  'packages/intake-files',
  // Loaded by strangers' pages from an address of its own, never by an app (TUI18S15).
  'packages/inbox-widget-chat',
];
for (const f of folders) {
  if (f === 'apps/client') {
    allowed[f] = folders
      .filter((x) => x !== f && !serverOnly.includes(x) && !staff.includes(x))
      .map((x) => [x, any]);
  } else if (f === 'apps/portal') {
    // The portal's server and its screens (design part 20, 4.7): contract, blocks and runtime, the
    // configuration's types and design packs (`portal-config-types` below), the database package,
    // the server and the UI kit; no builder, no staff package.
    allowed[f] = [
      'packages/api-contract',
      'packages/blocks',
      'packages/config',
      'packages/db',
      'packages/i18n',
      'packages/runtime',
      'packages/server',
      'packages/ui',
    ].map((x) => [x, any]);
  } else if (f === 'apps/admin') {
    allowed[f] = folders.filter((x) => x !== f && !serverOnly.includes(x)).map((x) => [x, any]);
  }
}

// `@erp/script-sdk` imports no workspace package (`allowed` above) and every folder may import it;
// the one named rule `script-sdk-runtime-only-sandbox` below keeps all but its root types
// (`@erp/script-sdk`, `packages/script-sdk/src/index.ts`) for `packages/script-sandbox`.
for (const f of folders) {
  if (f === 'packages/script-sdk') continue;
  // @erp/stock imports nothing at all (Q16.1), not even the script SDK's types.
  if (f === 'packages/stock') continue;
  // @erp/industry-packs imports nothing of the workspace (Q48.101).
  if (f === 'packages/industry-packs') continue;
  // @erp/intake-docs reads documents and imports no workspace package (Q40.400) but the table
  // types of @erp/intake (Q40.430).
  if (f === 'packages/intake-docs') continue;
  // @erp/units imports nothing at all either (TIP9S01).
  if (f === 'packages/units') continue;
  // @erp/intake-files imports no workspace package either (part 40, 14.2).
  if (f === 'packages/intake-files') continue;
  // @erp/intake imports @erp/money and nothing else of the workspace (Q40.1).
  if (f === 'packages/intake') continue;
  // @erp/inbox-widget-chat imports the chat's client and nothing else (TUI18S15).
  if (f === 'packages/inbox-widget-chat') continue;
  // @erp/posts-wire-google imports @erp/posts and nothing else of the workspace (TPO12).
  if (f === 'packages/posts-wire-google') continue;
  // @erp/market imports @erp/money and nothing else of the workspace (TSHO18S01).
  if (f === 'packages/market') continue;
  // @erp/posts imports no workspace package (TPO9).
  if (f === 'packages/posts') continue;
  // @erp/module-registry imports only what `allowed` names above (design part 60, 4.1).
  if (f === 'packages/module-registry') continue;
  // @erp/posts-wire-meta imports @erp/posts and nothing else of the workspace (TPO10).
  if (f === 'packages/posts-wire-meta') continue;
  // The two packages of LinkedIn's posting import what `allowed` names and nothing else (TPO11).
  if (f === 'packages/linkedin-restli' || f === 'packages/posts-wire-linkedin') continue;
  allowed[f] = [...(allowed[f] ?? []), T('script-sdk')];
}

const fromPattern = (f) => (f.startsWith('apps/') ? `^${esc(f)}/` : `^${esc(f)}/(?!test/)`);

/**
 * Every module of the folders `closed`. The folder of `apps/site` has the name of another one's
 * package, so it is named by itself.
 */
function closedTo(closed) {
  const names = closed.map((t) => esc(short(t))).join('|');
  const site = closed.includes('apps/site') ? '|^apps/site(/|$)' : '';
  return `^(@erp|apps|packages)/(${names})(/|$)${site}`;
}

const forbidden = [];
for (const f of folders) {
  const rules = new Map((allowed[f] ?? []).map(([t, o]) => [t, o]));
  // One rule per folder for everything it may not import at all, not one per pair, in one short
  // expression: at each start the tool parses the expressions of all rules, which took most of a
  // small run. tools/checks/imports.mjs names the pair (`not-allowed:ui->db`) with `folderOf`.
  const closed = folders.filter((t) => t !== f && !rules.has(t));
  if (closed.length > 0) {
    forbidden.push({
      name: `not-allowed:${short(f)}`,
      comment: `${f} may not import these folders (ARCHITECTURE section 2)`,
      severity: 'error',
      from: { path: fromPattern(f) },
      to: { path: closedTo(closed) },
    });
  }
  for (const t of folders) {
    const opts = rules.get(t);
    if (t === f || !opts) continue;
    const to = { path: `^${inFolder(t)}` };
    const from = { path: fromPattern(f) };
    if (opts.subs) {
      forbidden.push({
        name: `subpath:${short(f)}->${short(t)}`,
        comment: `${f} reaches ${t} only through /${opts.subs.join(' and /')}`,
        severity: 'error',
        from,
        to: { ...to, pathNot: `^${subpaths(t, opts.subs)}` },
      });
    } else if (opts.fromSub) {
      forbidden.push({
        name: `subpath:${short(f)}->${short(t)}`,
        comment: `${f} reaches ${t} only from ${f}/${opts.fromSub}`,
        severity: 'error',
        from: {
          path: fromPattern(f),
          pathNot: `^${esc(f)}/src/${opts.fromSub}([/.]|$)`,
        },
        to,
      });
    }
  }
}

// Browser code never reaches the server-only subpaths.
const serverSubpath = `^(@erp/(config|permissions)/server(/|$)|packages/(config|permissions)/src/server([/.]|$))`;
for (const f of [
  'ui',
  'i18n',
  'blocks',
  'blocks-staff',
  'runtime',
  'builder',
  'api-contract',
  'print',
]) {
  forbidden.push({
    name: `browser-server-subpath:${f}`,
    comment: `${p(f)} is browser code and may not import a /server subpath`,
    severity: 'error',
    from: { path: fromPattern(p(f)) },
    to: { path: serverSubpath },
  });
}

// Only the workflow check of `@erp/config` loads the formula parser and checker (design part 7,
// 2.12; part 8, 2.24): the rest of the package stays free of them, so the client shell is too.
forbidden.push({
  name: 'config-parser-only-in-workflow-check',
  comment:
    'packages/config/src reaches @erp/formula/parse and /check only from src/workflow-check.ts',
  severity: 'error',
  from: { path: '^packages/config/src/', pathNot: '^packages/config/src/workflow-check\\.ts$' },
  to: { path: `^${subpaths('packages/formula', ['parse', 'check'])}` },
});

// Only the calculated columns of the report table load the formula parser and checker in
// `@erp/print` (design part 10, 2.24 and 4.3): no settings half and no block of the shell loads them
// through print (K6).
forbidden.push({
  name: 'print-parser-only-in-report-calc',
  comment: 'packages/print/src reaches @erp/formula/parse and /check only from src/report/calc.ts',
  severity: 'error',
  from: { path: '^packages/print/src/', pathNot: '^packages/print/src/report/calc\\.ts$' },
  to: { path: `^${subpaths('packages/formula', ['parse', 'check'])}` },
});

// The admin boundary (R46): apps/client, tests included, reaches no staff-only package.
forbidden.push({
  name: 'client-reaches-staff',
  comment:
    'apps/client may not import blocks-staff, api-contract-admin, server-admin or apps/admin',
  severity: 'error',
  from: { path: '^apps/client/' },
  to: { path: `^(${staff.map(inFolder).join('|')})` },
});

// The staff side can never open a box (design 2.14): no secret box, connector call, connection
// store or egress adapter, by path or through an `@erp/server` subpath.
forbidden.push({
  name: 'staff-opens-no-box',
  comment:
    'the staff packages import neither connectors/secret-box, call, store nor adapters/egress of packages/server',
  severity: 'error',
  from: { path: `^(${staff.map(esc).join('|')})/` },
  to: {
    path: '^(packages/server/src/(connectors/(secret-box|call|store)|adapters/egress)([/.]|$)|@erp/server/(connectors/(secret-box|call|store)|adapters/egress)(/|$))',
  },
});

// Only the sandbox adapters read the runtime files of the script SDK (design part 19, 4.1): nothing
// else imports `@erp/script-sdk/runtime`, `packages/script-sdk/src/runtime.ts` or
// `packages/script-sdk/runtime/**`; the root types are open to every folder. Holds before and after
// `packages/script-sandbox` (T19AS04) exists; the SDK's own tests may reach its own files.
forbidden.push({
  name: 'script-sdk-runtime-only-sandbox',
  comment:
    'only packages/script-sandbox imports the runtime of @erp/script-sdk; everyone else its root types',
  severity: 'error',
  from: { path: '^(apps|packages|tools)/', pathNot: '^packages/(script-sdk|script-sandbox)/' },
  to: { path: '^(@erp/script-sdk/.+|packages/script-sdk/(?!src/index\\.ts$).+)' },
});

// Blocks reach data only through the hook context.
forbidden.push({
  name: 'blocks-ban',
  comment: 'blocks and blocks-staff never import api-contract, runtime, or an oRPC or fetch client',
  severity: 'error',
  from: { path: '^packages/blocks(-staff)?/' },
  to: {
    path: `^(${inFolder('packages/api-contract')}|${inFolder('packages/runtime')}|@orpc/|axios(/|$)|ky(/|$)|ofetch(/|$)|node-fetch(/|$)|cross-fetch(/|$)|undici(/|$)|got(/|$)|superagent(/|$)|swr(/|$)|@tanstack/(react-)?query(/|$))`,
  },
});

// Blocks evaluate plans, they never make them (design part 7, 2.12 and 4.4): of the formula adapter
// of records only the browser-safe entry, not the half with the parser and `@erp/db`, which the
// subpath rule `subpath:blocks->records` would let through.
forbidden.push({
  name: 'blocks-formula-server',
  comment: 'blocks and blocks-staff reach @erp/records/formula, never its server half',
  severity: 'error',
  from: { path: '^packages/blocks(-staff)?/src/' },
  to: {
    path: '^(@erp/records/formula/server(/|$)|packages/records/src/formula/(server|load|plans|issues)\\.ts$)',
  },
});

// The rollup module stays browser-safe (design part 32, 4.2): no `@erp/db`, no other workspace
// package but `@erp/workflow` and `@erp/formula/eval`, nothing of the store, SQL or server half
// of records. `src/contract.ts`, `src/expr/` and `src/model/` stay allowed (type-only `@erp/db`).
const rollupFrom = { path: '^packages/records/src/rollup/' };
forbidden.push({
  name: 'records-rollup-browser',
  comment:
    'packages/records/src/rollup is browser code (design part 32, 4.2): no @erp/db, server package, store, SQL or formula half of records',
  severity: 'error',
  from: rollupFrom,
  to: {
    path: `^(${folders
      .filter((f) => f !== 'packages/records')
      .map(inFolder)
      .join(
        '|',
      )}|@erp/records($|/(testing|system|formula)(/|$))|packages/records/src/(store|sql|formula)/|packages/records/src/(testing|index|index-fill|system)\\.ts$)`,
    pathNot: `^(${inFolder('packages/workflow')}|${subpaths('packages/formula', ['eval'])})`,
  },
});
// The same module imports no Node built-in (design part 32, 4.2).
forbidden.push({
  name: 'records-rollup-browser-core',
  comment: 'packages/records/src/rollup is browser code (design part 32, 4.2): no Node built-in',
  severity: 'error',
  from: rollupFrom,
  to: { dependencyTypes: ['core'] },
});

// The workflow format and its editor model are browser code (design part 8, 4.2a): no Node built-in.
forbidden.push({
  name: 'workflow-browser-core',
  comment: 'packages/workflow/src is browser code (design part 8, 4.2a): no Node built-in',
  severity: 'error',
  from: { path: '^packages/workflow/src/' },
  to: { dependencyTypes: ['core'] },
});

// The wire for Google Business Profile is as pure as the posts package (TPO12): no Node built-in.
forbidden.push({
  name: 'posts-wire-google-core',
  comment: 'packages/posts-wire-google/src is pure (TPO12): no Node built-in',
  severity: 'error',
  from: { path: '^packages/posts-wire-google/src/' },
  to: { dependencyTypes: ['core'] },
});

// The names of views and operations are data for browser and server (design part 60, 4.1): of
// everything outside the workspace only zod, so no React, no contract library, no Node built-in.
// `import type` counts too. What the workspace packages may be stands in `allowed`.
forbidden.push({
  name: 'module-registry-pure',
  comment: 'packages/module-registry/src imports nothing from outside the workspace but zod',
  severity: 'error',
  from: { path: '^packages/module-registry/src/' },
  to: { pathNot: '^(@erp/|packages/|apps/|zod(/|$)|node_modules/(\\.pnpm/)?zod[@/])' },
});

// The posts package runs in the browser too (design part 58, 7.1): no Node built-in.
forbidden.push({
  name: 'posts-core',
  comment: 'packages/posts/src is browser code (design part 58, 7.1): no Node built-in',
  severity: 'error',
  from: { path: '^packages/posts/src/' },
  to: { dependencyTypes: ['core'] },
});

// The marketplace package runs in the browser too (TSHO18S01): no Node built-in.
forbidden.push({
  name: 'market-core',
  comment: 'packages/market/src is browser code: no Node built-in',
  severity: 'error',
  from: { path: '^packages/market/src/' },
  to: { dependencyTypes: ['core'] },
});

// The wire for Facebook and Instagram is as pure as the posts package (TPO10): no Node built-in.
forbidden.push({
  name: 'posts-wire-meta-core',
  comment: 'packages/posts-wire-meta/src is pure (TPO10): no Node built-in',
  severity: 'error',
  from: { path: '^packages/posts-wire-meta/src/' },
  to: { dependencyTypes: ['core'] },
});

// The wire for LinkedIn is as pure as the posts package (TPO11): no Node built-in.
forbidden.push({
  name: 'posts-wire-linkedin-core',
  comment:
    'packages/posts-wire-linkedin/src and packages/linkedin-restli/src are pure (TPO11): no Node built-in',
  severity: 'error',
  from: { path: '^packages/(posts-wire-linkedin|linkedin-restli)/src/' },
  to: { dependencyTypes: ['core'] },
});

// The portal function never loads the member path (design part 20, 4.2): nothing of
// `packages/server/src/portal/` imports `auth/` (the sign-in library), `billing/` (it re-exports
// the Stripe plugin) or `procedures/`; what it shares with the member API lives in `middleware/`.
forbidden.push({
  name: 'portal-no-member-path',
  comment:
    'packages/server/src/portal/ imports nothing of packages/server/src/auth, billing or procedures, so the portal function never loads the sign-in library',
  severity: 'error',
  from: { path: '^packages/server/src/portal/' },
  to: { path: '^packages/server/src/(auth|billing|procedures)/' },
});

// The site app never loads the member path either (docs/design/part-45.md): nothing of
// `packages/server/src/sites/` imports `auth/`, `billing/` or `procedures/`.
forbidden.push({
  name: 'sites-no-member-path',
  comment:
    'packages/server/src/sites/ imports nothing of packages/server/src/auth, billing or procedures, so the site app never loads the sign-in library',
  severity: 'error',
  from: { path: '^packages/server/src/sites/' },
  to: { path: '^packages/server/src/(auth|billing|procedures)/' },
});

// The portal is a third hosting project for people outside the workspace: it reaches no staff
// package and no builder (design part 20, 4.7).
forbidden.push({
  name: 'portal-reaches-staff',
  comment:
    'apps/portal may not import blocks-staff, api-contract-admin, server-admin, apps/admin or packages/builder',
  severity: 'error',
  from: { path: '^apps/portal/' },
  to: { path: `^(${[...staff, 'packages/builder'].map(inFolder).join('|')})` },
});

// The rest of `@erp/config` holds the format's schemas and every feature key with its description,
// which are no business of a portal's visitor (TUI23, QU23.3).
forbidden.push({
  name: 'portal-config-types',
  comment:
    'apps/portal takes values of packages/config only from its design entry; everything else as types (import type)',
  severity: 'error',
  from: { path: '^apps/portal/' },
  to: {
    path: `^${inFolder('packages/config')}`,
    // The entry itself, not `@erp/config/design/schema`, which would bring zod into the page.
    pathNot: `^(@erp/config/design$|${esc('packages/config')}/src/design/index[.]ts$)`,
    dependencyTypesNot: ['type-only'],
  },
});

// The website server answers strangers for every tenant at once: the same holds for it.
forbidden.push({
  name: 'site-reaches-staff',
  comment:
    'apps/site may not import blocks-staff, api-contract-admin, server-admin, apps/admin or packages/builder',
  severity: 'error',
  from: { path: '^apps/site/' },
  to: { path: `^(${[...staff, 'packages/builder'].map(inFolder).join('|')})` },
});

// The staff workspace takes the client app by its entry `@erp/client/app` alone. Two files take what
// no entry of the client exports, by its path: the Vite configuration the client's, for its catalogs
// and constants, and the server entry the two routes of the client's.
const clientFolder = `^${inFolder('apps/client')}`;
for (const [part, from, allowedFile] of [
  [
    'app',
    { path: '^apps/workspace/', pathNot: '^apps/workspace/(server/|vite\\.config\\.ts$)' },
    `^${subpaths('apps/client', ['app'])}`,
  ],
  ['build', { path: '^apps/workspace/vite\\.config\\.ts$' }, '^apps/client/vite\\.config\\.ts$'],
  ['server', { path: '^apps/workspace/server/' }, '^apps/client/server/index\\.ts$'],
]) {
  forbidden.push({
    name: `workspace-client-${part}`,
    comment:
      'apps/workspace reaches apps/client by @erp/client/app; its vite.config.ts by the client one, its server/ by server/index.ts',
    severity: 'error',
    from,
    to: { path: clientFolder, pathNot: allowedFile },
  });
}
forbidden.push({
  name: 'workspace-server-only-in-entry',
  comment: 'apps/workspace imports @erp/server and @erp/db only from its server/ folder',
  severity: 'error',
  from: { path: '^apps/workspace/', pathNot: '^apps/workspace/server/' },
  to: { path: `^(${['packages/server', 'packages/db'].map(inFolder).join('|')})` },
});

// The three files of `apps/workspace/src` (`check:markers` holds them) import no code that stands
// beside them: the app would grow code of its own there, unseen.
forbidden.push({
  name: 'workspace-src-own-folder',
  comment: 'apps/workspace/src imports nothing of apps/workspace outside its own folder',
  severity: 'error',
  from: { path: '^apps/workspace/src/' },
  to: { path: `^${inFolder('apps/workspace')}`, pathNot: '^apps/workspace/src/' },
});

// The staff workspace's blocks import nothing else of `packages/blocks-staff`: the rest is the
// console's, and would reach the workspace app through `@erp/blocks-staff/workspace` unseen.
forbidden.push({
  name: 'workspace-blocks-own-folder',
  comment:
    'packages/blocks-staff/src/workspace imports nothing of blocks-staff outside its own folder',
  severity: 'error',
  from: { path: '^packages/blocks-staff/src/workspace/' },
  to: {
    path: `^${inFolder('packages/blocks-staff')}`,
    pathNot: '^packages/blocks-staff/src/workspace/',
  },
});

// Which version a unit gets is asked through the guard (design part 43, 7.3): only `arm.ts` draws
// and notes a unit, so nobody goes round its limits. Tests and the measurements may too.
forbidden.push({
  name: 'experiment-units-only-guard',
  comment:
    'packages/server/src/experiments/units.ts may be imported only by arm.ts beside it, by tests and by tools/kpi',
  severity: 'error',
  from: {
    pathNot: '^(packages/server/src/experiments/arm\\.ts$|(packages|apps)/[^/]+/test/|tools/kpi/)',
  },
  to: { path: '^packages/server/src/experiments/units\\.ts$' },
});

const ruleSet = {
  forbidden,
  options: {
    doNotFollow: { path: '(^|/)node_modules(/|$)' },
    exclude: { path: '(^|/)(dist|\\.turbo|coverage)(/|$)|^tools/checks/fixtures/' },
    tsPreCompilationDeps: true,
    moduleSystems: ['es6', 'cjs'],
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'require', 'node', 'default'],
    },
  },
};

/** The folder a module belongs to, by the pattern the rules use (`inFolder`), or undefined. */
const folderOf = (module) => folders.find((f) => new RegExp(`^${inFolder(f)}`).test(module));

module.exports = { ...ruleSet };
Object.defineProperty(module.exports, 'folders', { value: folders, enumerable: false });
Object.defineProperty(module.exports, 'folderOf', { value: folderOf, enumerable: false });
