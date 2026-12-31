// The steps of track TBLK4 that come into the plan late (autobuild/plan.json, notes FABLE and TRIES):
//   node autobuild/steps/tblk4-late.mjs read [opus]     after S12: the review on Fable
//   node autobuild/steps/tblk4-late.mjs repair [opus]   after its verdict "fail": the repair and its second reading
// opus: the account's Fable usage is above 70 %; the reading is then owed in autobuild/FABLE_OWED.md.
// Then: node autobuild/ab.mjs replan
import { readFileSync, writeFileSync } from 'node:fs';
const LATE = {
  "read": [
    {
      "id": "TBLK4S12b",
      "title": "The review of who reads and who writes a setting",
      "milestone": "M4",
      "kind": "harden",
      "model": "fable",
      "effort": "high",
      "why": "Required on Fable (section 13, point 1): one independent reading, on the code as it will be merged, of everything here that decides or carries who may read or write a setting and who sees which page; it changes nothing, so nobody judges its own repair.",
      "depends_on": [
        "TBLK4S12"
      ],
      "covers": [
        "Q60.60",
        "Q60.61",
        "Q60.65",
        "Q60.66",
        "Q60.68"
      ],
      "checks": [
        {
          "cmd": "bash autobuild/steps/tblk4.sh green TBLK4S12",
          "timeout_s": 120
        },
        {
          "cmd": "for w in 'Verdict: pass' 'Reviewed: [0-9a-f]\\{40\\}'; do grep -q \"^$w\" autobuild/reports/TBLK4S12b.md || { echo \"the report lacks the line $w\"; exit 1; }; done",
          "timeout_s": 30
        },
        {
          "cmd": "bash autobuild/steps/tblk4.sh judged",
          "timeout_s": 60
        },
        {
          "cmd": "f=$(git diff --name-only \"$(git merge-base origin/main HEAD)\" -- docs/contracts 'packages/*/test/contract'); test -z \"$f\" || { echo \"this track changes no frozen file: $f\"; exit 1; }",
          "timeout_s": 60
        },
        {
          "cmd": "test -z \"$(git status --porcelain -- packages apps tools e2e templates docs package.json pnpm-lock.yaml)\" || { git status --short; exit 1; }",
          "timeout_s": 30
        }
      ],
      "review": null,
      "skip_verify": true,
      "protect": [
        "autobuild/steps/tblk4.sh",
        "autobuild/steps/tblk4-main-shell",
        "autobuild/steps/tblk4-late.mjs",
        "docs/contracts",
        "packages/blocks/test/contract",
        "packages/config/test/contract",
        "packages/server/test/contract",
        "packages/permissions/test/contract",
        "packages/db/test/contract",
        "packages/records/test/contract",
        "packages/server-admin/test/contract",
        "packages",
        "apps",
        "tools",
        "e2e",
        "templates"
      ]
    }
  ],
  "repair": [
    {
      "id": "TBLK4S12c",
      "title": "The repair of what the review found",
      "milestone": "M4",
      "kind": "build",
      "model": "opus",
      "effort": "high",
      "why": "Repairs at the cause in whatever package a finding names, each with a red test first; reviewed by an agent that saw neither, and read again on Fable.",
      "depends_on": [
        "TBLK4S12"
      ],
      "covers": [
        "Q60.60",
        "Q60.61",
        "Q60.65",
        "Q60.66",
        "Q60.68"
      ],
      "checks": [
        {
          "cmd": "bash autobuild/steps/tblk4.sh whole TBLK4S12c",
          "timeout_s": 120
        },
        {
          "cmd": "for w in 'Findings:'; do grep -q \"^$w\" autobuild/reports/TBLK4S12c.md || { echo \"the report lacks the line $w\"; exit 1; }; done",
          "timeout_s": 30
        },
        {
          "cmd": "f=$(git diff --name-only \"$(git merge-base origin/main HEAD)\" -- docs/contracts 'packages/*/test/contract'); test -z \"$f\" || { echo \"this track changes no frozen file: $f\"; exit 1; }",
          "timeout_s": 60
        },
        {
          "cmd": "bash autobuild/steps/tblk4.sh static",
          "timeout_s": 2400
        },
        {
          "cmd": "bash autobuild/steps/tblk4.sh shell",
          "timeout_s": 300
        },
        {
          "cmd": "pnpm test:e2e e2e/blocks-settings.spec.ts e2e/plan-and-settings.spec.ts",
          "timeout_s": 900
        }
      ],
      "review": {
        "model": "opus",
        "effort": "high"
      },
      "skip_verify": true,
      "protect": [
        "autobuild/steps/tblk4.sh",
        "autobuild/steps/tblk4-main-shell",
        "autobuild/steps/tblk4-late.mjs",
        "docs/contracts",
        "packages/blocks/test/contract",
        "packages/config/test/contract",
        "packages/server/test/contract",
        "packages/permissions/test/contract",
        "packages/db/test/contract",
        "packages/records/test/contract",
        "packages/server-admin/test/contract",
        "e2e/plan-and-settings.spec.ts",
        "e2e/plan-pages.ts"
      ]
    },
    {
      "id": "TBLK4S12d",
      "title": "The second reading, of the repair alone",
      "milestone": "M4",
      "kind": "harden",
      "model": "fable",
      "effort": "high",
      "why": "Required on Fable (section 13, point 1): a repair of a permissions rule is itself such a change; it reads the repair and nothing else.",
      "depends_on": [
        "TBLK4S12c"
      ],
      "covers": [
        "Q60.60",
        "Q60.61",
        "Q60.65",
        "Q60.66",
        "Q60.68"
      ],
      "checks": [
        {
          "cmd": "bash autobuild/steps/tblk4.sh green TBLK4S12c",
          "timeout_s": 120
        },
        {
          "cmd": "for w in 'Verdict: pass' 'Reviewed: [0-9a-f]\\{40\\}'; do grep -q \"^$w\" autobuild/reports/TBLK4S12d.md || { echo \"the report lacks the line $w\"; exit 1; }; done",
          "timeout_s": 30
        },
        {
          "cmd": "bash autobuild/steps/tblk4.sh judged",
          "timeout_s": 60
        },
        {
          "cmd": "f=$(git diff --name-only \"$(git merge-base origin/main HEAD)\" -- docs/contracts 'packages/*/test/contract'); test -z \"$f\" || { echo \"this track changes no frozen file: $f\"; exit 1; }",
          "timeout_s": 60
        },
        {
          "cmd": "test -z \"$(git status --porcelain -- packages apps tools e2e templates docs package.json pnpm-lock.yaml)\" || { git status --short; exit 1; }",
          "timeout_s": 30
        }
      ],
      "review": null,
      "skip_verify": true,
      "protect": [
        "autobuild/steps/tblk4.sh",
        "autobuild/steps/tblk4-main-shell",
        "autobuild/steps/tblk4-late.mjs",
        "docs/contracts",
        "packages/blocks/test/contract",
        "packages/config/test/contract",
        "packages/server/test/contract",
        "packages/permissions/test/contract",
        "packages/db/test/contract",
        "packages/records/test/contract",
        "packages/server-admin/test/contract",
        "packages",
        "apps",
        "tools",
        "e2e",
        "templates"
      ]
    }
  ]
};
const [what, model = 'fable'] = process.argv.slice(2);
if (!Object.hasOwn(LATE, what ?? '') || !['fable', 'opus'].includes(model)) throw new Error('read or repair, then nothing or opus');
const file = new URL('../plan.json', import.meta.url);
const plan = JSON.parse(readFileSync(file, 'utf8'));
const add = LATE[what].map((s) => (s.model === 'fable' ? { ...s, model } : s));
plan.steps = plan.steps.filter((s) => !/^TBLK4S12[b-d]$/.test(s.id));
plan.steps.splice(plan.steps.findIndex((s) => s.id === 'TBLK4S12') + 1, 0, ...add);
plan.steps.find((s) => s.id === 'TBLK4S13').depends_on = [add.at(-1).id];
if (model === 'fable' && !plan.models.includes('fable')) plan.models.push('fable');
writeFileSync(file, `${JSON.stringify(plan, null, 2)}\n`);
console.log(`${add.map((s) => `${s.id} on ${s.model}`).join(', ')}; now: node autobuild/ab.mjs replan`);
