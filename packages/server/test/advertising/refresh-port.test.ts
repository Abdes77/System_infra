import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  adRefresher,
  type RefreshAd,
  registerAdRefresher,
} from '../../src/advertising/refresh-port.ts';

/** The code block of Q41.1319, shared word for word with TADA's spec (Q41.1426). */
const SPEC = `
export interface AdRefresh { planId: string; campaignKey: string; adGroupKey: string; adKey: string; day: string }
export type RefreshAd = (db: TenantDb, actor: Actor, input: AdRefresh) => Promise<'asked' | 'open_already'>;
export function registerAdRefresher(fn: RefreshAd): void;
export function adRefresher(): RefreshAd | null;
`;

/** The exported declarations without bodies, white space, commas and semicolons. */
const declarations = (text: string) =>
  [...text.matchAll(/^export (interface|type|function) [\s\S]*?(?=^export |^let |(?![\s\S]))/gm)]
    .map(([found, kind]) => (kind === 'function' ? (found.split(/ \{\n|;\n/)[0] as string) : found))
    .map((found) => found.replace(/[\s,;]/g, ''));

const file = (path: string) => readFileSync(join(import.meta.dirname, path), 'utf8');

describe('the port for a fresh text', () => {
  it('holds the declarations of the spec, in order, and no other export', () => {
    const source = file('../../src/advertising/refresh-port.ts');
    expect(declarations(SPEC)).toHaveLength(4);
    expect(declarations(source)).toEqual(declarations(SPEC));
    expect(source.match(/^export\b/gm)).toHaveLength(4);
  });

  it('is the block that stands in the spec of TADA', () => {
    const tada = file('../../../../autobuild/specs/TADA/SPEC.md');
    expect(tada).toContain(SPEC.trim());
  });

  it('has no writer until one is registered, and a second one replaces the first', () => {
    expect(adRefresher()).toBeNull();
    const first: RefreshAd = async () => 'asked';
    const second: RefreshAd = async () => 'open_already';
    registerAdRefresher(first);
    expect(adRefresher()).toBe(first);
    registerAdRefresher(second);
    expect(adRefresher()).toBe(second);
  });
});
