// @vitest-environment node
// The package's shape at the edges (T15XS10, T15XS10a): the exact export list, no star export, every exported array frozen, and no
// module that does work at load beyond defining constants (no clock, no random number, no `node:`
// module), so `"sideEffects": false` holds.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import * as index from '../src/index.ts';
import * as participant from '../src/participant.ts';
import * as rules from '../src/rules.ts';
import * as ubl from '../src/ubl.ts';

const src = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
const files = readdirSync(src).filter((f) => f.endsWith('.ts'));

describe('public surface of @erp/einvoice', () => {
  it('exports exactly the agreed values from src/index.ts', () => {
    expect(Object.keys(index).sort()).toEqual([
      'EINVOICE_FORMATS',
      'RULE_IDS',
      'checkInvoice',
      'escapeXml',
      'ocrOk',
      'parseParticipantId',
      'participantOf',
      'swedishOcr',
      'toUbl',
    ]);
  });

  it('has no star export', () => {
    for (const f of files) {
      expect(readFileSync(join(src, f), 'utf8'), f).not.toMatch(/export\s*\*/);
    }
  });

  it('freezes every exported array and every entry of an exported list', () => {
    let arrays = 0;
    for (const mod of [index, participant, rules, ubl]) {
      for (const [name, value] of Object.entries(mod)) {
        if (!Array.isArray(value)) continue;
        arrays += 1;
        expect(Object.isFrozen(value), name).toBe(true);
        for (const entry of value) {
          if (entry !== null && typeof entry === 'object')
            expect(Object.isFrozen(entry)).toBe(true);
        }
      }
    }
    expect(arrays).toBeGreaterThanOrEqual(3);
  });

  it('reads no clock, no random number and no node module', () => {
    for (const f of files) {
      const text = readFileSync(join(src, f), 'utf8');
      expect(text, f).not.toMatch(
        /Date\.now|Math\.random|crypto\.getRandom|from ['"]node:|import\(['"]node:|require\(/,
      );
    }
  });
});
