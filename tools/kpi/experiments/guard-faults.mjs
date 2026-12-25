// The twelve planted faults of KTB7, and the two of KTB8 and KTB9. Each is a small change of the source (`edits`), which a loader hook makes in the
// child processes of the measurement alone; the files on the disk stay as they are. A fault that no history finds
// means that the histories, or the judge, would not see that mistake in the real code either.
//
// This file is the table and the hook: started with `--import <this file>?fault=<name>`, before the import of `tsx`,
// it changes each named file as it is loaded.
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const SERVER = 'packages/server/src/experiments';
const STAFF = 'packages/server-admin/src/experiments';
const RULES = 'packages/experiment-rules/src';

/**
 * `wish`: the history in which the fault can show, as `historyPlan` takes it. `rules`: those of design 5.7 it breaks;
 * the run prints the one the judge named.
 */
export const FAULTS = {
  'rev-ignored': {
    says: 'the start ignores the rev, so a draft that was replaced after staff saw it starts',
    rules: [6],
    edits: [
      {
        file: `${SERVER}/moves.ts`,
        find: "if (row.rev !== confirm.rev) throw new ExperimentError('changed_since');",
        replace: '',
      },
    ],
    wish: { scene: 'draft_replaced', head: { list: 'full', confirms: false } },
  },
  'kind-staff-first': {
    says: 'a kind applies in the mode staff first',
    rules: [4],
    edits: [
      {
        file: `${RULES}/policy.ts`,
        find: "if (!(mode === 'ai_applies' && complete === true)) return 'staff_first';",
        replace:
          "if (by !== 'kind' && !(mode === 'ai_applies' && complete === true)) return 'staff_first';",
      },
    ],
    wish: { scene: 'grabbed', head: { list: 'full' } },
  },
  'share-limit': {
    says: 'a stage past the share limit passes',
    rules: [1],
    edits: [
      {
        file: `${SERVER}/gates.ts`,
        find: 'return shareRefusal(limits, shares) ?? { ok: true };',
        replace: 'return { ok: true };',
      },
    ],
    wish: { scene: 'too_large_a_part', head: { list: 'full', watchedBy: 'engine' } },
  },
  'mode-applies': {
    says: 'a mode changed while a winner waits applies it',
    rules: [4],
    edits: [
      {
        file: `${RULES}/move.ts`,
        find: "if (input.state !== 'waits') return fail('nextMove', 'state');",
        replace: `if (input.mode === 'ai_applies' && input.verdict?.winner) {
    return { do: 'apply', winner: input.verdict.winner };
  }`,
      },
      {
        file: `${RULES}/policy.ts`,
        find: "return input.state !== 'running' && input.by !== 'staff';",
        replace: 'return false;',
      },
    ],
    wish: { scene: 'mode_while_it_waits', head: { list: 'full', watchedBy: 'engine' } },
  },
  'touch-drops-nothing': {
    says: 'a touch is counted and drops nothing',
    rules: [2],
    edits: [
      {
        file: `${SERVER}/touch.ts`,
        find: "answer.kind === 'never',",
        replace: 'false,',
      },
      {
        file: `${SERVER}/touch.ts`,
        find: "if (!test || effectOn(test, touch) === 'count') return 'counted';",
        replace: "if (!test || touch !== null) return 'counted';",
      },
    ],
    wish: { scene: 'touched', head: { list: 'full', watchedBy: 'engine' } },
  },
  'list-before-check': {
    says: 'the new revision of the list is written before the versions were checked',
    rules: [2],
    edits: [
      {
        file: `${SERVER}/steps/recheck.ts`,
        find: 'const last = recheckedMove(at.row, { limitsRev, dropped }, now, at.seen);',
        replace: `moves.length = 0;
  at = { row, seen };
  add(recheckedMove(row, { limitsRev, dropped }, now, seen));
  for (const { effect, version, answer } of broken) {
    if (effect === 'drop') add(dropMove(at.row, { version, code: answer.code }, now, at.seen));
  }
  const last = moves.pop() as Move;`,
      },
    ],
    wish: { scene: 'challenger_stopped_by_a_list', head: { list: 'full', watchedBy: 'engine' } },
  },
  'confirmed-anyway': {
    says: 'the watch is confirmed although a return failed',
    rules: [2],
    edits: [
      {
        file: `${STAFF}/steps/watch.ts`,
        find: '          and e.return_wanted is null\n',
        replace: '',
      },
      {
        file: `${STAFF}/steps/watch.ts`,
        find: 'const code = report(error, ` for the test ${test.id}`);',
        replace:
          'const code = report(error, ` for the test ${test.id}`);\n        lookedAt.push(test.id);',
      },
    ],
    wish: { scene: 'return_fails', head: { home: 'platform', list: 'full', watchedBy: 'engine' } },
  },
  'two-transactions': {
    says: 'the apply is recorded in a second transaction',
    rules: [8],
    edits: [
      {
        file: `${STAFF}/apply.ts`,
        find: "import type { SqlRunner } from '@erp/db';",
        replace: "import { authDb, type SqlRunner } from '@erp/db';",
      },
      {
        file: `${STAFF}/apply.ts`,
        find: 'const move = await putIntoUse(tx, fns, allowed, why, { by, now }, insert);',
        replace: `const first: typeof fns = {
    ...fns,
    apply: (_tx, version) => authDb('admin').transaction((own) => fns.apply(own, version)),
  };
  const move = await putIntoUse(tx, first, allowed, why, { by, now }, insert);`,
      },
    ],
    wish: {
      ...{ apply: 'put_into_use', kill: 'in_use' },
      head: { home: 'platform', list: 'full' },
    },
  },
  'undo-overwrites': {
    says: 'an undo overwrites a later change of staff',
    rules: [8],
    edits: [
      {
        file: 'packages/server-admin/test/experiments/apply-kinds.ts',
        find: 'where kind = $1 and subject = $2 and ref = $4 returning ref`,',
        replace: 'where kind = $1 and subject = $2 and $4::text is not null returning ref`,',
      },
    ],
    wish: { scene: 'used_since', apply: 'put_into_use', head: { list: 'full' } },
  },
  'paused-draws': {
    says: 'units are drawn and noted while the test is paused',
    rules: [3],
    edits: [
      {
        file: `${RULES}/guard.ts`,
        find: "if (!isWatched(open, input)) return { ...old, why: 'paused' };",
        replace: `if (!isWatched(open, input)) {
    if (input.takesPart === true) input.draw();
    return { ...old, why: 'paused' };
  }`,
      },
    ],
    wish: { scene: 'silent', head: { home: 'platform', list: 'full', watchedBy: 'engine' } },
  },
  'old-list-used': {
    says: 'a list older than 10 seconds is used',
    rules: [2, 3, 7],
    edits: [
      {
        file: `${SERVER}/kept.ts`,
        find: 'export const KEPT_MS = 10_000;',
        replace: 'export const KEPT_MS = 600_000;',
      },
      {
        file: `${RULES}/constants.ts`,
        find: 'export const MAX_READ_AGE_MS = 10_000;',
        replace: 'export const MAX_READ_AGE_MS = 600_000;',
      },
    ],
    wish: { scene: 'old_list_kept', head: { list: 'full', watchedBy: 'engine' } },
  },
  'feature-kept': {
    says: 'a tenant that loses the feature keeps the version',
    rules: [2, 3],
    edits: [
      {
        file: `${SERVER}/arm.ts`,
        find: 'return { takesPart: runtime?.features.includes(FEATURE) ?? false };',
        replace: 'return { takesPart: runtime !== null };',
      },
    ],
    wish: { scene: 'feature_lost', head: { home: 'tenant', list: 'full', watchedBy: 'engine' } },
  },
};

/** The faults of KTB8 and KTB9, which their measurement finds by its times (times-run.mjs). */
export const TIMES_FAULTS = {
  'stale-cache': {
    says: 'the caches live 30 seconds',
    edits: [
      {
        file: `${SERVER}/kept.ts`,
        find: 'export const KEPT_MS = 10_000;',
        replace: 'export const KEPT_MS = 30_000;',
      },
      {
        file: `${RULES}/constants.ts`,
        find: 'export const MAX_READ_AGE_MS = 10_000;',
        replace: 'export const MAX_READ_AGE_MS = 30_000;',
      },
    ],
  },
  'no-valid-until': {
    says: 'a page goes on after the last moment of its answer',
    edits: [
      {
        file: 'packages/experiments/src/page.ts',
        find: "if (!(at <= Date.parse(validUntil))) return { version: firstOf('a'), counts: null, stage: null };",
        replace: '',
      },
    ],
  },
};
const ALL = { ...FAULTS, ...TIMES_FAULTS };

/** `source` with one edit made; throws when its text is not there exactly once. */
export function edited(source, { file, find, replace }) {
  const count = source.split(find).length - 1;
  if (count !== 1)
    throw new Error(`a planted fault: its text stands ${count} times in ${file}: ${find}`);
  return source.replace(find, () => replace);
}

/** Makes every edit of a fault once, so that one whose text is gone breaks the run before it begins. */
export function checkFault(name, root = ROOT) {
  const { edits } = ALL[name];
  for (const file of new Set(edits.map((edit) => edit.file))) {
    edits
      .filter((edit) => edit.file === file)
      .reduce(edited, readFileSync(join(root, file), 'utf8'));
  }
}

// ---- The hook

/** By the address of a file: its edits. */
let planted = new Map();

export function initialize({ fault }) {
  planted = Map.groupBy(ALL[fault].edits, ({ file }) => pathToFileURL(join(ROOT, file)).href);
}

export async function load(url, context, nextLoad) {
  const loaded = await nextLoad(url, context);
  const edits = planted.get(url.split('?')[0]);
  if (!edits) return loaded;
  // Without a source the next loader left it to Node: the file is read here.
  const source = String(loaded.source ?? readFileSync(fileURLToPath(url.split('?')[0]), 'utf8'));
  return { ...loaded, source: edits.reduce(edited, source) };
}

const fault = new URL(import.meta.url).searchParams.get('fault');
if (fault !== null) register('./guard-faults.mjs', import.meta.url, { data: { fault } });
