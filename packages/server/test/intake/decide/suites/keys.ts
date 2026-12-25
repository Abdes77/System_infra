// The cases of keys.ts against an implementation given as an argument. It is called only inside
// `it`, so that every case fails, and none passes, as long as nothing is built.
import { createHash } from 'node:crypto';
import type { FieldTypeKey } from '@erp/records/model';
import { describe, expect, it } from 'vitest';
import type { MatchType, Stored } from '../../../../src/intake/decide/types.ts';
import { KEY_CASES, MATCH_TYPES } from '../cases/keys.ts';

export interface Keys {
  matchKey(fieldType: FieldTypeKey, value: Stored): string | null;
  isMatchType(fieldType: FieldTypeKey): fieldType is MatchType;
  keyHash(projectId: string, key: string): string;
}

export function keysSuite({ matchKey, isMatchType, keyHash }: Keys): void {
  describe('Q40.605 matchKey', () => {
    for (const { type, name, value, key } of KEY_CASES) {
      it(`${type}: ${name}`, () => {
        expect(matchKey(type, value as Stored)).toBe(key);
      });
    }
  });

  describe('Q40.605 isMatchType', () => {
    for (const [type, expected] of Object.entries(MATCH_TYPES)) {
      it(`${type} ${expected ? 'can' : 'cannot'} be a match field`, () => {
        expect(isMatchType(type as FieldTypeKey)).toBe(expected);
      });
    }
  });

  describe('Q40.605 keyHash', () => {
    it('is 64 hexadecimal characters', () => {
      expect(keyHash('project-1', 'anna@example.com')).toMatch(/^[0-9a-f]{64}$/);
      expect(keyHash('project-1', 'ليلى الحمداني')).toMatch(/^[0-9a-f]{64}$/);
    });
    it('is bound to the project', () => {
      const one = keyHash('project-1', 'anna@example.com');
      expect(keyHash('project-2', 'anna@example.com')).not.toBe(one);
      // Where the project ends and the key begins is part of the hash.
      expect(keyHash('project-', '1anna@example.com')).not.toBe(
        keyHash('project-1', 'anna@example.com'),
      );
    });
    it('is equal for equal keys and another one for any other key', () => {
      const one = keyHash('project-1', 'anna@example.com');
      expect(keyHash('project-1', ['anna', 'example.com'].join('@'))).toBe(one);
      for (const other of ['anne@example.com', 'anna@example.net', 'Anna@example.com', '']) {
        expect(keyHash('project-1', other), other).not.toBe(one);
      }
    });
    it('is the SHA-256 of the project, a line end and the key', () => {
      for (const key of ['anna@example.com', '+12125550123', 'zoë brinkhuis', 'ليلى الحمداني']) {
        const expected = createHash('sha256').update(`project-1\n${key}`, 'utf8').digest('hex');
        expect(keyHash('project-1', key), key).toBe(expected);
      }
    });
  });
}
