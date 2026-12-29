// Tests of the findings tool (tools/checks/findings.mjs) on the sample root in ./samples/valid:
// it passes as it is, and each change below makes the mode that guards it fail.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  BUILD_REPORT,
  checkClosed,
  checkInventory,
  checkReport,
  checkSchema,
  FINDINGS,
  HUMAN_TODO,
  INVENTORY,
  LOCK,
  parseArgs,
  stateOf,
  summaryLine,
  THREAT_MODEL,
  writeReport,
} from '../../findings.mjs';

const valid = join(import.meta.dirname, 'samples', 'valid');
const roots: string[] = [];

/** A copy of the valid sample root, changed by `change`. */
function sample(change: (root: string) => void = () => {}): string {
  const root = mkdtempSync(join(tmpdir(), 'findings-'));
  roots.push(root);
  cpSync(valid, root, { recursive: true });
  change(root);
  return root;
}
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

type Finding = Record<string, string | undefined>;
const editJson = (root: string, rel: string, fn: (items: Finding[]) => unknown) => {
  const file = join(root, rel);
  const next = fn(JSON.parse(readFileSync(file, 'utf8')) as Finding[]);
  writeFileSync(file, JSON.stringify(next, null, 2));
};
/** Changes one field of a finding in both the findings file and the lock. */
const editBoth = (root: string, id: string, key: string, value: string) => {
  for (const rel of [FINDINGS, LOCK]) {
    editJson(root, rel, (items) =>
      items.map((f) =>
        f.id === id && (rel === FINDINGS || key in f) ? { ...f, [key]: value } : f,
      ),
    );
  }
};
const editText = (root: string, rel: string, fn: (text: string) => string) => {
  const file = join(root, rel);
  writeFileSync(file, fn(readFileSync(file, 'utf8')));
};

describe('findings --schema', () => {
  it('passes on the valid sample', () => {
    expect(checkSchema(valid)).toEqual([]);
  });

  it.each([
    ['an id not like F-01', (r: string) => editBoth(r, 'F-02', 'id', 'F2')],
    ['an unknown severity', (r: string) => editBoth(r, 'F-02', 'severity', 'severe')],
    ['an unknown step', (r: string) => editBoth(r, 'F-02', 'step', 'S091')],
    ['a missing title', (r: string) => editBoth(r, 'F-02', 'title', '')],
    [
      'an accepted finding without a reason',
      (r: string) =>
        editJson(r, FINDINGS, (items) =>
          items.map((f) => (f.id === 'F-04' ? { ...f, reason: undefined } : f)),
        ),
    ],
    [
      'an accepted high finding with a reason the rule does not allow',
      (r: string) => editBoth(r, 'F-03', 'reason', 'we decided so'),
    ],
    [
      'a finding appearing twice',
      (r: string) => {
        editJson(r, FINDINGS, (items) => [...items, items[0]]);
      },
    ],
    [
      'an unknown field',
      (r: string) =>
        editJson(r, FINDINGS, (items) => items.map((f) => ({ ...f, owner: 'someone' }))),
    ],
  ])('fails on %s', (_what, change) => {
    expect(checkSchema(sample(change)).length).toBeGreaterThan(0);
  });

  it('accepts a high finding that needs an owner-approved contract change', () => {
    const root = sample((r) =>
      editBoth(r, 'F-03', 'reason', 'needs owner-approved contract change'),
    );
    expect(checkSchema(root)).toEqual([]);
  });

  it('fails when the lock differs from the findings', () => {
    const root = sample((r) =>
      editJson(r, LOCK, (items) =>
        items.map((f) => (f.id === 'F-02' ? { ...f, step: 'S089' } : f)),
      ),
    );
    expect(checkSchema(root)).toEqual([expect.stringContaining('F-02: step')]);
    const missing = sample((r) => editJson(r, LOCK, (items) => items.slice(1)));
    expect(checkSchema(missing)).toEqual([expect.stringContaining('F-01 is not locked')]);
  });

  it('fails on a proof of the threat model that is neither a test that exists nor a finding', () => {
    const noFile = sample((r) =>
      editText(r, THREAT_MODEL, (t) => t.replace('proofs/handoff.txt', 'proofs/gone.txt')),
    );
    expect(checkSchema(noFile)).toEqual([expect.stringContaining('proofs/gone.txt')]);
    const noFinding = sample((r) => editText(r, THREAT_MODEL, (t) => t.replace('F-02', 'F-09')));
    expect(checkSchema(noFinding)).toEqual([expect.stringContaining('F-09 is no finding')]);
    const noTable = sample((r) =>
      editText(r, THREAT_MODEL, (t) => t.replace('| Proof |', '| Test |')),
    );
    expect(checkSchema(noTable)).toEqual([expect.stringContaining('no table')]);
  });

  it('refuses a folder as a proof, even one that holds test files, and a path with a note or a second path after it', () => {
    const tm = readFileSync(join(valid, THREAT_MODEL), 'utf8');
    expect(tm).toContain('proofs/handoff.txt');
    // A folder that holds a test file is no proof: a proof names one test file.
    const folder = sample((r) => {
      mkdirSync(join(r, 'proofs', 'suite'));
      writeFileSync(join(r, 'proofs', 'suite', 'one.test.ts'), '');
      editText(r, THREAT_MODEL, (t) =>
        t.replace('proofs/handoff.txt', 'proofs/handoff.txt`, `proofs/suite'),
      );
    });
    expect(checkSchema(folder)).toEqual([
      expect.stringContaining('proof proofs/suite is no test file that exists'),
    ]);
    // Control: the test file in that folder, named, is a proof.
    const file = sample((r) => {
      mkdirSync(join(r, 'proofs', 'suite'));
      writeFileSync(join(r, 'proofs', 'suite', 'one.test.ts'), '');
      editText(r, THREAT_MODEL, (t) =>
        t.replace('proofs/handoff.txt', 'proofs/handoff.txt`, `proofs/suite/one.test.ts'),
      );
    });
    expect(checkSchema(file)).toEqual([]);
    // A folder without a test file fails as well.
    const empty = sample((r) => {
      mkdirSync(join(r, 'proofs', 'empty'));
      writeFileSync(join(r, 'proofs', 'empty', 'notes.md'), '');
      editText(r, THREAT_MODEL, (t) => t.replace('proofs/handoff.txt', 'proofs/empty'));
    });
    expect(checkSchema(empty)).toEqual([expect.stringContaining('proofs/empty')]);
    // A note after the path, or a second path in the same item, is not read past: the item fails.
    const noted = sample((r) =>
      editText(r, THREAT_MODEL, (t) =>
        t.replace('proofs/handoff.txt', 'proofs/handoff.txt` (cases 1 to 3'),
      ),
    );
    expect(checkSchema(noted)).toEqual([expect.stringContaining('(cases 1 to 3')]);
    const second = sample((r) =>
      editText(r, THREAT_MODEL, (t) =>
        t.replace('proofs/handoff.txt', 'proofs/handoff.txt` `proofs/gone.txt'),
      ),
    );
    expect(checkSchema(second)).toEqual([expect.stringContaining('proofs/gone.txt')]);
  });

  it('fails without the findings file', () => {
    const root = sample((r) => rmSync(join(r, FINDINGS)));
    expect(checkSchema(root)).toContain(`${FINDINGS} is missing`);
  });
});

describe('the proofs a finding names', () => {
  const PROOF = 'proofs/leads.test.ts';
  /** The sample whose F-01 is closed by a test file of this text, `test` naming what is given. */
  const proved = (source: string | null, test: string) =>
    sample((r) => {
      if (source !== null) writeFileSync(join(r, PROOF), source);
      editJson(r, FINDINGS, (items) =>
        items.map((f) => (f.id === 'F-01' ? { ...f, test, closedBy: PROOF } : f)),
      );
    });
  const both = (root: string) => [checkSchema(root), checkReport(root)];
  const bad = (root: string, text: string) => {
    for (const errors of both(root)) expect(errors).toEqual([expect.stringContaining(text)]);
  };
  const GOOD =
    "it('TINB attack 2 (F-01): a hidden lead', () => {});\nit('K1 case 7: a hook', f);\n";

  it('pass when the file and every named case are there', () => {
    const named = [
      'As a member, no answer holds the lead.',
      `${PROOF} (TINB attack 2: no answer holds the lead)`,
      `${PROOF} (K1 case 7)`,
      `${PROOF} (case "a hidden lead")`,
    ];
    for (const test of named) expect(both(proved(GOOD, test))).toEqual([[], []]);
    // The id stands in a comment only, but the case is named and there.
    const byCase = proved("// F-01\nit('TINB attack 2: x', f);\n", `${PROOF} (TINB attack 2)`);
    expect(both(byCase)).toEqual([[], []]);
  });

  it('fail when the test file is gone, of closedBy or of the text', () => {
    bad(proved(null, 'As a member.'), `F-01: the test file ${PROOF} is gone`);
    bad(
      proved(GOOD, 'proofs/other.test.ts too'),
      'F-01: the test file proofs/other.test.ts is gone',
    );
  });

  it.each([
    ['its number is part of another', "it('TINB attack 21 (F-01): x', f);\n", 'TINB attack 2'],
    ['only a comment is left', "it('F-01: x', f);\n  // TINB attack 2 was here\n", 'TINB attack 2'],
    ['it is skipped', "it('F-01: x', f);\nit.skip('TINB attack 2: x', f);\n", 'TINB attack 2'],
    [
      'its group is skipped',
      "it('F-01: x', f);\ndescribe.skip('g', () => {\n  it('TINB attack 2: x', () => { f(')'); });\n});\n",
      'TINB attack 2',
    ],
    ['it is x-ed out', "it('F-01: x', f);\nxit('TINB attack 2: x', f);\n", 'TINB attack 2'],
    [
      'it is skipped with a table',
      "it('F-01: x', f);\nit.skip.each([1])('TINB attack 2: x', f);\n",
      'TINB attack 2',
    ],
    [
      'it is in a comment after code',
      "it('F-01: x', f); // it('TINB attack 2: x', f);\n",
      'TINB attack 2',
    ],
    [
      'it is in a block of comment without stars',
      "it('F-01: x', f);\n/*\nit('TINB attack 2: x', f);\n*/\n",
      'TINB attack 2',
    ],
    ['one of two cases is gone', "it('K1 case 7 (F-01): x', f);\n", 'K1 cases 7 and 8'],
    ['a quoted title has changed', "it('F-01: another title', f);\n", 'case "a hidden lead"'],
  ])('fail when a named case is gone: %s', (_what, source, name) => {
    bad(proved(source, `${PROOF} (${name})`), 'is in none of its test files');
  });

  it('pass when a string before the case looks like a comment, or a skipped case stands before it', () => {
    const source =
      "const glob = 'a/*/b';\nconst url = 'http://x'; it.skip('other', f);\n" +
      "it('TINB attack 2 (F-01): on https://x/*', f);\nconst more = 'c/*/d';\n";
    expect(both(proved(source, `${PROOF} (TINB attack 2)`))).toEqual([[], []]);
  });

  it('fail when the id is left in a comment alone and no case is named', () => {
    bad(proved("// F-01\nit('x', f);\n", 'As a member.'), `no case of ${PROOF} names it`);
  });

  it('are all there in this repository', () => {
    expect(checkSchema()).toEqual([]);
  });
});

describe('findings --closed', () => {
  it('passes when every finding of the step names a test that contains its id', () => {
    expect(checkClosed(valid, 'S089')).toEqual([]);
  });

  it('fails without closedBy, with a missing file, or with a file that does not name the id', () => {
    expect(checkClosed(valid, 'S090')).toEqual(['F-02: no closedBy']);
    const gone = sample((r) =>
      editJson(r, FINDINGS, (items) =>
        items.map((f) => (f.id === 'F-02' ? { ...f, closedBy: 'proofs/gone.txt' } : f)),
      ),
    );
    expect(checkClosed(gone, 'S090')).toEqual([expect.stringContaining('does not exist')]);
    const silent = sample((r) =>
      editJson(r, FINDINGS, (items) =>
        items.map((f) => (f.id === 'F-02' ? { ...f, closedBy: 'proofs/session.txt' } : f)),
      ),
    );
    expect(checkClosed(silent, 'S090')).toEqual([expect.stringContaining('does not name F-02')]);
  });

  it('fails when anything but closedBy differs from the lock', () => {
    const fixChanged = sample((r) =>
      editJson(r, FINDINGS, (items) =>
        items.map((f) => (f.id === 'F-01' ? { ...f, fix: 'something easier' } : f)),
      ),
    );
    expect(checkClosed(fixChanged, 'S089')).toEqual([expect.stringContaining('F-01: fix')]);
    const severityChanged = sample((r) =>
      editJson(r, FINDINGS, (items) =>
        items.map((f) => (f.id === 'F-01' ? { ...f, severity: 'low' } : f)),
      ),
    );
    expect(checkClosed(severityChanged, 'S089')).toEqual([
      expect.stringContaining('F-01: severity'),
    ]);
  });

  it('takes a step id of the MVP or of the chain, refuses the rest', () => {
    for (const step of ['accepted', 'open', 'S091', 'T001S03', 'T01S3', 'p00S10', 'T01AS05A', '']) {
      expect(checkClosed(valid, step), step).toEqual([
        expect.stringContaining('--closed needs S089, S090 or a step id of the chain'),
      ]);
    }
    expect(checkClosed(valid, null as unknown as string)).toHaveLength(1);
    for (const step of [
      'P00S10',
      'T01S03',
      'T02AS03',
      'TS9S03',
      'TF14S01',
      'T01AS05a',
      'T12BS07',
      'TSEC1S04',
      'TFR1S01',
    ]) {
      expect(checkClosed(valid, step), step).toEqual([]);
    }
  });
});

const open =
  (id: string, reason: string | undefined, extra: Finding = {}) =>
  (r: string) => {
    editJson(r, FINDINGS, (items) =>
      items.map((f) => (f.id === id ? { ...f, step: 'open', reason, ...extra } : f)),
    );
    editJson(r, LOCK, (items) => items.map((f) => (f.id === id ? { ...f, step: 'open' } : f)));
  };

describe('an open finding and the step ids of the chain', () => {
  const reason = 'the owner decided to fix it (docs/HUMAN_TODO.md item 1.1)';

  it('is valid with a reason that cites a checklist item, at any severity', () => {
    for (const id of ['F-02', 'F-03', 'F-04']) {
      expect(checkSchema(sample(open(id, reason))), id).toEqual([]);
    }
  });

  it('needs that reason and has no closedBy', () => {
    for (const bad of [undefined, 'we will see', 'docs/HUMAN_TODO.md item one']) {
      expect(checkSchema(sample(open('F-02', bad))), String(bad)).toEqual([
        expect.stringContaining('an open finding needs a reason that contains'),
      ]);
    }
    const closed = sample(open('F-02', reason, { closedBy: 'proofs/session.txt' }));
    expect(checkSchema(closed)).toEqual([
      expect.stringContaining('an open finding has no closedBy'),
    ]);
  });

  it('is valid for step with every form of step id, and needs closedBy then', () => {
    for (const step of [
      'P00S10',
      'TS9S03',
      'TF14S01',
      'T01AS05a',
      'T12BS07',
      'TSEC1S04',
      'TFR1S01',
    ]) {
      const root = sample((r) => editBoth(r, 'F-02', 'step', step));
      expect(
        checkSchema(root).filter((e) => e.includes('step must')),
        step,
      ).toEqual([]);
      expect(checkSchema(root), step).toEqual([
        expect.stringContaining(`a finding of step ${step} needs closedBy`),
      ]);
      const withTest = sample((r) => {
        editBoth(r, 'F-02', 'step', step);
        editJson(r, FINDINGS, (items) =>
          items.map((f) => (f.id === 'F-02' ? { ...f, closedBy: 'proofs/handoff.txt' } : f)),
        );
      });
      expect(checkSchema(withTest), step).toEqual([]);
      expect(checkClosed(withTest, step), step).toEqual([]);
    }
    for (const step of ['T001S03', 'X01S03', 'T01S3', 'S091']) {
      const root = sample((r) => editBoth(r, 'F-02', 'step', step));
      expect(checkSchema(root), step).toEqual([expect.stringContaining('step must be one of')]);
    }
  });

  it('states: closed with closedBy, else accepted, else open', () => {
    expect(stateOf({ step: 'open' })).toBe('open');
    expect(stateOf({ step: 'accepted' })).toBe('accepted');
    expect(stateOf({ step: 'S090' })).toBe('open');
    expect(stateOf({ step: 'T01S03', closedBy: 'x' })).toBe('closed');
    expect(stateOf({ step: 'accepted', closedBy: 'x' })).toBe('closed');
  });

  it('is closed by the one edit: step, no reason, closedBy, the lock', () => {
    const root = sample((r) => {
      open('F-02', reason)(r);
      writeFileSync(join(r, 'proofs', 'F-02.test.txt'), 'F-02 is closed\n');
      editJson(r, FINDINGS, (items) =>
        items.map((f) => {
          if (f.id !== 'F-02') return f;
          const { reason: _gone, ...rest } = f;
          return { ...rest, step: 'T01S03', closedBy: 'proofs/F-02.test.txt' };
        }),
      );
      editJson(r, LOCK, (items) =>
        items.map((f) => (f.id === 'F-02' ? { ...f, step: 'T01S03' } : f)),
      );
    });
    expect(checkClosed(root, 'T01S03')).toEqual([]);
    expect(checkSchema(root)).toEqual([]);
    expect(checkReport(root).length).toBeGreaterThan(0);
    expect(writeReport(root)).toBe(true);
    expect(checkReport(root)).toEqual([]);
    expect(readFileSync(join(root, BUILD_REPORT), 'utf8')).toContain(
      'closed by T01S03 (`proofs/F-02.test.txt`)',
    );
  });
});

describe('findings --report', () => {
  const report = (root: string) => readFileSync(join(root, BUILD_REPORT), 'utf8');
  const regenerate = 'to regenerate: node tools/checks/findings.mjs --report --write';
  const findingsOf = (root: string) =>
    JSON.parse(readFileSync(join(root, FINDINGS), 'utf8')) as Finding[];

  it('passes on the sample and on this repository', () => {
    expect(checkReport(valid)).toEqual([]);
    expect(checkReport()).toEqual([]);
    expect(summaryLine(findingsOf(valid) as never)).toBe(
      '- Security: 4 findings, 1 closed by a test, 2 accepted, 1 open (F-02).',
    );
  });

  it('says "none open" for a list without an open finding', () => {
    expect(summaryLine([{ step: 'accepted' }, { step: 'S089', closedBy: 'x' }] as never)).toBe(
      '- Security: 2 findings, 1 closed by a test, 1 accepted, none open.',
    );
  });

  it('1: fails without the table', () => {
    const root = sample((r) =>
      editText(r, BUILD_REPORT, (t) => t.replace('| State |', '| Status |')),
    );
    expect(checkReport(root)[0]).toBe(
      `${BUILD_REPORT} has no table with the columns finding, severity, title, state`,
    );
    expect(checkReport(root).at(-1)).toBe(regenerate);
  });

  it('2: fails on a missing row, a second row and a row of no finding', () => {
    const missing = sample((r) =>
      editText(r, BUILD_REPORT, (t) => t.replace(/^\| F-04 .*\n/m, '')),
    );
    expect(checkReport(missing)).toEqual(['F-04 has no row in the findings table', regenerate]);
    const twice = sample((r) =>
      editText(r, BUILD_REPORT, (t) => t.replace(/^(\| F-04 .*\n)/m, '$1$1')),
    );
    expect(checkReport(twice)).toEqual(['F-04 has more than one row', regenerate]);
    const unknown = sample((r) =>
      editText(r, BUILD_REPORT, (t) => t.replace(/^\| F-04 /m, '| F-09 ')),
    );
    expect(checkReport(unknown)).toEqual([
      'row F-09 names no finding',
      'F-04 has no row in the findings table',
      regenerate,
    ]);
  });

  it('3: fails on a wrong severity', () => {
    const root = sample((r) =>
      editText(r, BUILD_REPORT, (t) => t.replace(/^\| F-04 \| low/m, '| F-04 | high')),
    );
    expect(checkReport(root)).toEqual([
      'F-04: the report says severity high, the findings file says low',
      regenerate,
    ]);
  });

  it("4: fails on a state that is not the finding's", () => {
    const root = sample((r) =>
      editText(r, BUILD_REPORT, (t) => t.replace('| closed by S089', '| accepted by S089')),
    );
    expect(checkReport(root)).toEqual([
      'F-01: the report says "accepted", the findings file says closed',
      regenerate,
    ]);
  });

  it('5: fails when the summary line is wrong, missing or twice', () => {
    const should =
      'the summary line should read: - Security: 4 findings, 1 closed by a test, 2 accepted, 1 open (F-02).';
    const wrong = sample((r) =>
      editText(r, BUILD_REPORT, (t) => t.replace('2 accepted', '3 accepted')),
    );
    expect(checkReport(wrong)).toEqual([should, regenerate]);
    const gone = sample((r) =>
      editText(r, BUILD_REPORT, (t) => t.replace(/^- Security:.*\n/m, '')),
    );
    expect(checkReport(gone)).toEqual([should, regenerate]);
    const twice = sample((r) =>
      editText(r, BUILD_REPORT, (t) => t.replace(/^(- Security:.*\n)/m, '$1$1')),
    );
    expect(checkReport(twice)).toEqual([should, regenerate]);
  });

  it('6: fails on a line that says none is open while one is', () => {
    const root = sample((r) =>
      editText(r, BUILD_REPORT, (t) => t.replace('One is open, F-02.', 'None is open.')),
    );
    expect(checkReport(root)).toEqual(['line 9 says none is open, but F-02 are open', regenerate]);
    const fine = sample((r) =>
      editText(r, BUILD_REPORT, (t) => `${t}\nNone of these is wrong. Open questions: none.\n`),
    );
    expect(checkReport(fine)).toEqual([]);
  });

  it('7: fails when the checklist item an open finding cites is not an item', () => {
    const cite = open('F-02', 'the owner decided (docs/HUMAN_TODO.md item 2.5)');
    const root = sample((r) => {
      cite(r);
      editText(r, BUILD_REPORT, (t) =>
        t.replace(
          'open: not closed by S090',
          'open: the owner decided (docs/HUMAN_TODO.md item 2.5)',
        ),
      );
    });
    expect(checkReport(root)).toEqual([`F-02: ${HUMAN_TODO} has no item 2.5`, regenerate]);
    editText(root, HUMAN_TODO, (t) => `${t}2.5 **A new item.** Open.\n`);
    expect(checkReport(root)).toEqual([]);
    const noFile = sample((r) => {
      cite(r);
      rmSync(join(r, HUMAN_TODO));
    });
    expect(checkReport(noFile)).toContain(`F-02: ${HUMAN_TODO} is missing`);
  });

  it('reads the findings file as --schema does', () => {
    const root = sample((r) => editBoth(r, 'F-02', 'severity', 'severe'));
    expect(checkReport(root)).toEqual([
      expect.stringContaining('severity must be one of'),
      regenerate,
    ]);
    expect(checkReport(sample((r) => rmSync(join(r, FINDINGS))))).toContain(
      `${FINDINGS} is missing`,
    );
    expect(checkReport(sample((r) => rmSync(join(r, BUILD_REPORT))))).toContain(
      `${BUILD_REPORT} is missing`,
    );
  });

  it('--write repairs a wrong summary, a wrong state cell, a wrong severity and a missing row, and is stable', () => {
    const root = sample((r) =>
      editText(r, BUILD_REPORT, (t) =>
        t
          .replace(/^- Security:.*$/m, '- Security: 4 findings, none open.')
          .replace('| closed by S089 (`proofs/session.txt`) |', '| accepted: by hand |')
          .replace(/^\| F-02 \| medium/m, '| F-02 | low')
          .replace(/^\| F-04 .*\n/m, '')
          .replace('Nothing else here.', 'Nothing else here.\n'),
      ),
    );
    expect(checkReport(root).length).toBeGreaterThan(1);
    expect(writeReport(root)).toBe(true);
    expect(checkReport(root)).toEqual([]);
    const text = report(root);
    expect(text).toContain(
      '| F-01 | high | A session of one host accepted on another | closed by S089 (`proofs/session.txt`) |',
    );
    expect(text).toContain('| F-04 | low | Verbose error text | accepted: low and cosmetic |');
    expect(text).toContain('Nothing else here.');
    expect(writeReport(root)).toBe(false);
    expect(report(root)).toBe(text);
    // the table keeps the ids in file order apart from the added row, which comes last of the table
    expect(text.indexOf('| F-04 ')).toBeGreaterThan(text.indexOf('| F-03 '));
    expect(text.indexOf('| F-04 ')).toBeLessThan(text.indexOf('## Later section'));
  });

  it('--write leaves a correct report alone', () => {
    const root = sample();
    expect(writeReport(root)).toBe(false);
    expect(report(root)).toBe(report(valid));
  });
});

describe('findings --inventory', () => {
  it('passes when every test path exists', () => {
    expect(checkInventory(valid)).toEqual([]);
  });

  it('fails on a test path that does not exist', () => {
    const root = sample((r) =>
      editText(r, INVENTORY, (t) => t.replace('proofs/session.txt', 'proofs/gone.txt')),
    );
    expect(checkInventory(root)).toEqual([
      expect.stringContaining('proofs/gone.txt does not exist'),
    ]);
  });

  it('fails on a row without a test, on a second table and on more than 80 lines', () => {
    const empty = sample((r) => editText(r, INVENTORY, (t) => t.replace('| no test |', '|  |')));
    expect(checkInventory(empty)).toEqual([expect.stringContaining('has no test')]);
    const two = sample((r) =>
      editText(r, INVENTORY, (t) => `${t}\n| a | b |\n| --- | --- |\n| c | d |\n`),
    );
    expect(checkInventory(two)).toContain(`${INVENTORY} must hold one table, it holds 2`);
    const long = sample((r) => editText(r, INVENTORY, (t) => `${t}${'\n'.repeat(80)}`));
    expect(checkInventory(long)).toEqual([expect.stringContaining('at most 80')]);
  });

  it('holds for the inventory of this repository', () => {
    expect(checkInventory()).toEqual([]);
  });
});

describe('the command line', () => {
  it('reads an optional root and one mode', () => {
    expect(parseArgs(['--closed', 'S089'])).toMatchObject({ mode: 'closed', step: 'S089' });
    expect(parseArgs(['/x', '--inventory'])).toMatchObject({ root: '/x', mode: 'inventory' });
    expect(parseArgs(['--report'])).toMatchObject({ mode: 'report', write: false });
    expect(parseArgs(['--report', '--write', '--no-build', '--dist=x'])).toMatchObject({
      mode: 'report',
      write: true,
    });
    expect(parseArgs(['--closed', 'T01S03'])).toMatchObject({ mode: 'closed', step: 'T01S03' });
  });

  it('exits 0 on the valid sample and 1 with its report on a failure', () => {
    const tool = join(import.meta.dirname, '..', '..', 'findings.mjs');
    const ok = spawnSync('node', [tool, valid, '--schema'], { encoding: 'utf8' });
    expect(ok.status, ok.stderr).toBe(0);
    const failed = spawnSync('node', [tool, valid, '--closed', 'S090'], { encoding: 'utf8' });
    expect(failed.status).toBe(1);
    expect(failed.stderr).toContain('findings check failed');
    const usage = spawnSync('node', [tool, valid], { encoding: 'utf8' });
    expect(usage.status).toBe(1);
    const writeOnly = spawnSync('node', [tool, valid, '--schema', '--write'], { encoding: 'utf8' });
    expect(writeOnly.status).toBe(1);
    expect(writeOnly.stderr).toContain('usage');
  });

  it('runs --report and --report --write, which repairs and then passes', () => {
    const tool = join(import.meta.dirname, '..', '..', 'findings.mjs');
    const root = sample((r) =>
      editText(r, BUILD_REPORT, (t) => t.replace('2 accepted', '3 accepted')),
    );
    const failed = spawnSync('node', [tool, root, '--report', '--no-build', '--dist=x'], {
      encoding: 'utf8',
    });
    expect(failed.status).toBe(1);
    expect(failed.stderr).toContain(
      'to regenerate: node tools/checks/findings.mjs --report --write',
    );
    const written = spawnSync('node', [tool, root, '--report', '--write'], { encoding: 'utf8' });
    expect(written.status, written.stderr).toBe(0);
    const again = spawnSync('node', [tool, root, '--report', '--write'], { encoding: 'utf8' });
    expect(again.status, again.stderr).toBe(0);
    expect(again.stdout).not.toContain('rewritten');
  });
});
