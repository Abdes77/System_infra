import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  HOOKED,
  LEAD_RULES,
  leadRule,
  submissionKey,
} from '../../../src/advertising/leads/rules.ts';

// The table of Q41.1601, written down from the requirement: meta, google, linkedin, tiktok. The last
// row is the click ids of Q41.1605.
const TABLE = [
  ['scope', 'page', 'account', 'account', 'account'],
  ['readBy', 'form', 'account', 'account', 'form'],
  ['keyWithAt', false, false, true, false],
  ['fromIs', 'instant', 'day', 'submission', 'filter'],
  ['overlapMinutes', 60, 1440, 60, 60],
  ['keptDays', 90, 60, 90, 90],
  ['keptConfirmed', false, true, false, false],
  ['sameCursor', 'error', null, null, 'wait'],
  ['afterError', 'resume', 'resume', 'resume', 'restart'],
  ['pollMinutes', 5, 5, 10, 10],
  ['bell', 'page', 'form', null, null],
  ['bellIdsEqual', true, false, null, null],
  ['pageToken', true, false, false, false],
  ['formsBy', 'api', 'api_without_message', 'api', 'hand'],
  ['clickIdName', 'fbclid', 'gclid', 'li_fat_id', 'ttclid'],
] as const;
const PLATFORMS = ['meta', 'google', 'linkedin', 'tiktok'] as const;

describe('LEAD_RULES (Q41.1601)', () => {
  it.each(TABLE)('row %s', (member, ...values) => {
    expect(PLATFORMS.map((platform) => LEAD_RULES[platform][member])).toEqual(values);
  });

  it('holds these rows and platforms and no others', () => {
    expect(Object.keys(LEAD_RULES)).toEqual([...PLATFORMS]);
    for (const platform of PLATFORMS) {
      expect(Object.keys(LEAD_RULES[platform]).sort()).toEqual(TABLE.map(([m]) => m).sort());
    }
  });

  it('is frozen', () => {
    for (const data of [LEAD_RULES, HOOKED, ...Object.values(LEAD_RULES)]) {
      expect(Object.isFrozen(data)).toBe(true);
    }
  });

  it('receives bells of meta and google', () => {
    expect(HOOKED).toEqual(['meta', 'google']);
  });

  it('answers null for a platform without lead forms', () => {
    for (const platform of ['microsoft', 'amazon', '', 'constructor', '__proto__']) {
      expect(leadRule(platform), platform).toBeNull();
    }
    expect(leadRule('meta')).toBe(LEAD_RULES.meta);
  });

  it('keys a LinkedIn lead with its time in milliseconds, the others without', () => {
    expect(submissionKey('linkedin', '2026-03-10T09:00:00.000Z')).toBe('1773133200000');
    expect(submissionKey('linkedin', '2026-03-10T09:00:00.001Z')).toBe('1773133200001');
    for (const platform of ['meta', 'google', 'tiktok', 'amazon']) {
      expect(submissionKey(platform, '2026-03-10T09:00:00.000Z'), platform).toBe('');
    }
    expect(() => submissionKey('linkedin', 'yesterday')).toThrow('lead_time_unreadable');
  });
});

const NAME = `['"\`](?:meta|google|linkedin|tiktok|microsoft|amazon)['"\`]`;
const NAMED = new RegExp(`${NAME}|\\b(?:meta|google|linkedin|tiktok|microsoft|amazon)\\s*:`);
/** A comment may name a platform; code may not, in a condition, a list or a table. */
const namesAPlatform = (text: string) =>
  NAMED.test(text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(?:^|\s)\/\/.*$/gm, ''));

describe('no other file names a platform', () => {
  const root = fileURLToPath(new URL('../../../src/advertising/leads/', import.meta.url));

  it('finds a planted name', () => {
    for (const planted of [
      "if (platform === 'meta') return;",
      'if (platform !== "google") return;',
      "const x = 'tiktok' == platform;",
      "switch (platform) { case 'linkedin': break; }",
      'if (p === `amazon`) return;',
      "if ('microsoft' != p) return;",
      "const hooked = ['meta', 'google'];",
      "const names = new Map([['linkedin', 'li_fat_id']]);",
      "const names = { tiktok: 'ttclid' };",
    ]) {
      expect(namesAPlatform(planted), planted).toBe(true);
    }
    expect(namesAPlatform("// 'meta' keeps it\n/* google: a day */ const x = 1;")).toBe(false);
  });

  it('finds none below advertising/leads but in rules.ts', () => {
    const files = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter((file) =>
      file.endsWith('.ts'),
    );
    expect(files).toContain('map-fields.ts');
    const named = files.filter(
      (file) =>
        relative(root, join(root, file)) !== 'rules.ts' &&
        namesAPlatform(readFileSync(join(root, file), 'utf8')),
    );
    expect(named).toEqual([]);
  });
});
