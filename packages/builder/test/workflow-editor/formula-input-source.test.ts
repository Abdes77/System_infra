// The seam to TUI05's formula editor (autobuild/SPEC.md section 5): once their editor is in the
// tree, `FormulaInput` draws it and no text area of its own. Whoever merges second changes that
// one file.
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const src = 'packages/builder/src';
const input = readFileSync(`${src}/workflow-editor/inputs/FormulaInput.tsx`, 'utf8');

describe('how a formula is drawn', () => {
  it("is TUI05's editor as soon as it is there, else the text area", () => {
    if (existsSync(`${src}/formulas/LazyFormulaEditor.tsx`)) {
      expect(input).toContain('LazyFormulaEditor');
      expect(input).not.toContain('Textarea');
    } else {
      expect(input).toContain('<Textarea');
    }
  });
});
