// @vitest-environment node
// Holds `checkContent` against `contents.json`.
import { describe, expect, it } from 'vitest';
import { checkContent } from '../../src/index.ts';
import { load } from './load.ts';

const { cases } = load('contents.json');

describe('checkContent against the cases', () => {
  it('has cases', () => expect(cases.length).toBeGreaterThan(0));

  for (const c of cases) {
    it(`${c.id} · ${c.clause} · ${c.say}`, () => {
      expect(checkContent(c.in.definition, c.in.content)).toEqual(
        c.out === 'ok' ? { ok: true, content: c.in.content } : { ok: false, problems: c.out },
      );
    });
  }
});
