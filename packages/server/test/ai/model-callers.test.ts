// Who may call a model, and who asks the tenant's AI allowance first (keeper's repairs 6). Read from
// the sources: a file that names one of the adapter's three ways to a model and is not listed here
// turns this red, so a new caller is a decision, not an oversight. `job` files (or the file that
// starts the call for them) ask `refuseAiCall`; a `request` is asked by `authorizeProcedure`, which
// `QUOTA_SITES` and the check `quota-sites` hold; the `platform` pays where no tenant does. `nobody`
// starts the call yet: no other source names the function that makes it, and the step that adds the
// first one turns this red until it says here who asks.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { QUOTA_SITES } from '@erp/api-contract';
import { describe, expect, it } from 'vitest';

const root = fileURLToPath(new URL('../../../../', import.meta.url));

type Asked =
  | { by: 'request'; procedures: string[] }
  | { by: 'job'; in: string }
  | { by: 'platform' }
  | { by: 'nobody'; starts: RegExp };
const CALLERS: Record<string, Asked> = {
  'packages/server/src/ai/loop.ts': { by: 'request', procedures: ['ai.ask', 'ai.converse'] },
  'packages/server/src/procedures/ai.ts': { by: 'request', procedures: ['ai.ask', 'ai.converse'] },
  'packages/server/src/ai/builder-help.ts': { by: 'request', procedures: ['aiBuilder.propose'] },
  'packages/server/src/assistant/turns/call.ts': {
    by: 'request',
    procedures: ['assistant.send', 'assistant.continue'],
  },
  // The tools that save without asking (`turns/autosave.ts`), inside the two requests above.
  'packages/server/src/assistant/turns/permit.ts': {
    by: 'request',
    starts: /\bpermitOf\(/,
    procedures: ['assistant.send', 'assistant.continue'],
  },
  'packages/server/src/workflows/ai-step.ts': {
    by: 'job',
    in: 'packages/server/src/workflows/steps/ai.ts',
  },
  'packages/server/src/inbox/ai/model.ts': {
    by: 'job',
    in: 'packages/server/src/inbox/ai/model.ts',
  },
  'packages/server/src/knowledge/model.ts': {
    by: 'job',
    in: 'packages/server/src/knowledge/extract.ts',
  },
  'packages/server/src/knowledge/extract.ts': {
    by: 'job',
    in: 'packages/server/src/knowledge/extract.ts',
  },
  'packages/server/src/ai/ads-text/index.ts': {
    by: 'job',
    in: 'packages/server/src/ai/ads-text/index.ts',
  },
  // Asks the quota itself, each question inside its own time limit (`admit`).
  'packages/server/src/intake/ai-map.ts': {
    by: 'job',
    in: 'packages/server/src/intake/ai-map.ts',
  },
  // Asks the quota once a run, before the first turn, and the day's requests once a page.
  'packages/server/src/intake/documents/extract.ts': {
    by: 'job',
    in: 'packages/server/src/intake/documents/extract.ts',
  },
  'packages/server-admin/src/playbooks/generate.ts': { by: 'platform' },
  // Evaluations, started by hand; the file only names the function in a text.
  'packages/ai-evals/src/run/runner.ts': { by: 'platform' },
};

/** The code of a file, without its comments. */
const codeOf = (path: string) =>
  readFileSync(join(root, path), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');

function sources(): string[] {
  const out: string[] = [];
  for (const group of ['packages', 'apps']) {
    for (const name of readdirSync(join(root, group))) {
      const src = join(root, group, name, 'src');
      let files: string[] = [];
      try {
        files = readdirSync(src, { recursive: true, encoding: 'utf8' });
      } catch {
        // A folder without `src`.
      }
      for (const file of files) {
        if (/\.tsx?$/.test(file)) out.push(relative(root, join(src, file)).replaceAll('\\', '/'));
      }
    }
  }
  return out;
}

describe('the callers of the model adapter', () => {
  it('are the ones listed, and each is asked for the allowance of the month', () => {
    const adapter = /^packages\/server\/src\/adapters\//;
    const all = sources();
    const found = all.filter(
      (path) => !adapter.test(path) && /\b(askModel|askText|runModelSteps)\b/.test(codeOf(path)),
    );
    expect(found.sort()).toEqual(Object.keys(CALLERS).sort());
    for (const [path, asked] of Object.entries(CALLERS)) {
      if (asked.by === 'request') {
        for (const name of asked.procedures) {
          expect(QUOTA_SITES['ai.tokens_month'], path).toContain(name);
        }
      } else if (asked.by === 'job') {
        expect(codeOf(asked.in), path).toMatch(
          /refuseAiCall\(|intakeAiHooks\.quota\(|quotaRefusal\([^;]*'ai\.tokens_month'\)/,
        );
      } else if (asked.by === 'nobody') {
        const starts = all.filter((other) => other !== path && asked.starts.test(codeOf(other)));
        expect(starts, path).toEqual([]);
      }
    }
  });
});
