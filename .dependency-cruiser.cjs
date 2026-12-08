// Import rules of docs/ARCHITECTURE.md section 2, generated from one list of all sixteen
// folders. Used by tools/checks/imports.mjs (`pnpm check:imports`), which also fails when an
// app or package folder is missing from `folders`.

const folders = [
  'apps/client',
  'apps/admin',
  'packages/api-contract',
  'packages/api-contract-admin',
  'packages/blocks',
  'packages/blocks-staff',
  'packages/builder',
  'packages/config',
  'packages/db',
  'packages/egress',
  'packages/i18n',
  'packages/permissions',
  'packages/records',
  'packages/runtime',
  'packages/server',
  'packages/server-admin',
  'packages/ui',
];

const short = (f) => f.split('/')[1];
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Matches a module of folder `f`, whether unresolved (`@erp/db/id`) or resolved to a file.
const inFolder = (f) => `(@erp/${esc(short(f))}(/|$)|${esc(f)}/)`;
// Matches the given subpaths of folder `f`: `@erp/records/expr` or `packages/records/src/expr.ts`.
const subpaths = (f, subs) =>
  `(@erp/${esc(short(f))}/(${subs.join('|')})(/|$)|${esc(f)}/src/(${subs.join('|')})([/.]|$))`;

const p = (n) => `packages/${n}`;
const exprModel = ['expr', 'model'];
const idOnly = ['id'];
// target folder -> { subs: only these subpaths, fromSub: only files under this subpath may import }
const any = {};
const T = (name, opts = any) => [p(name), opts];
const allowed = {
  'packages/db': [],
  'packages/egress': [],
  'packages/i18n': [],
  'packages/ui': [T('i18n')],
  'packages/records': [T('db')],
  'packages/permissions': [T('records', { subs: exprModel }), T('db', { fromSub: 'server' })],
  'packages/config': [
    T('records', { subs: exprModel }),
    T('permissions'),
    T('db', { fromSub: 'server' }),
  ],
  'packages/api-contract': [T('records', { subs: exprModel }), T('permissions'), T('config')],
  'packages/blocks': [
    T('ui'),
    T('i18n'),
    T('records', { subs: exprModel }),
    T('config'),
    T('db', { subs: idOnly }),
  ],
  'packages/runtime': [
    T('blocks'),
    T('ui'),
    T('i18n'),
    T('config'),
    T('api-contract'),
    T('records', { subs: exprModel }),
    T('db', { subs: idOnly }),
  ],
  'packages/builder': [
    T('runtime'),
    T('blocks'),
    T('ui'),
    T('i18n'),
    T('config'),
    T('api-contract'),
    T('records', { subs: exprModel }),
    T('db', { subs: idOnly }),
  ],
  'packages/server': [
    T('db'),
    T('records'),
    T('permissions'),
    T('config'),
    T('api-contract'),
    T('egress'),
  ],
  'packages/api-contract-admin': [T('api-contract'), T('config')],
  'packages/server-admin': [
    T('server'),
    T('db'),
    T('records'),
    T('permissions'),
    T('config'),
    T('api-contract'),
    T('api-contract-admin'),
  ],
  'packages/blocks-staff': [T('blocks')],
  'apps/client': [], // filled below
  'apps/admin': [], // filled below
};
const staff = [
  'packages/blocks-staff',
  'packages/api-contract-admin',
  'packages/server-admin',
  'apps/admin',
];
// Server-only packages no app (browser code) may import.
const serverOnly = ['packages/egress'];
for (const f of folders) {
  if (f === 'apps/client') {
    allowed[f] = folders
      .filter((x) => x !== f && !staff.includes(x) && !serverOnly.includes(x))
      .map((x) => [x, any]);
  } else if (f === 'apps/admin') {
    allowed[f] = folders.filter((x) => x !== f && !serverOnly.includes(x)).map((x) => [x, any]);
  }
}

const fromPattern = (f) => (f.startsWith('apps/') ? `^${esc(f)}/` : `^${esc(f)}/(?!test/)`);

const forbidden = [];
for (const f of folders) {
  const rules = new Map((allowed[f] ?? []).map(([t, o]) => [t, o]));
  for (const t of folders) {
    if (t === f) continue;
    const opts = rules.get(t);
    const to = { path: `^${inFolder(t)}` };
    const from = { path: fromPattern(f) };
    if (opts === undefined) {
      forbidden.push({
        name: `not-allowed:${short(f)}->${short(t)}`,
        comment: `${f} may not import ${t} (ARCHITECTURE section 2)`,
        severity: 'error',
        from,
        to,
      });
    } else if (opts.subs) {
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
for (const f of ['ui', 'i18n', 'blocks', 'blocks-staff', 'runtime', 'builder', 'api-contract']) {
  forbidden.push({
    name: `browser-server-subpath:${f}`,
    comment: `${p(f)} is browser code and may not import a /server subpath`,
    severity: 'error',
    from: { path: fromPattern(p(f)) },
    to: { path: serverSubpath },
  });
}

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

module.exports = { ...ruleSet };
Object.defineProperty(module.exports, 'folders', { value: folders, enumerable: false });
