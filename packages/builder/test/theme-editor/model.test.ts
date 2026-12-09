// The theme editor's decisions apart from the screen: the limits of each member, the contrast of
// a colour with the text the app draws on it, the checks of an image, and the operations.
import type { LiveObject, ThemeBody } from '@erp/config';
import { themeVariables } from '@erp/ui';
import { describe, expect, it } from 'vitest';
import {
  colorCheck,
  colorProblem,
  contrastRatio,
  iconProblem,
  logoProblem,
  setColor,
  setIcons,
  setLogo,
  setText,
  textProblem,
  themeColorsOf,
  themeKey,
  themeOf,
  themeOps,
  toBase64,
} from '../../src/theme-editor/model.ts';

const ID = '0190f400-0000-7000-8000-000000000001';
const FILE = '0190f400-0000-7000-8000-0000000000f1';
const theme = (id: string, key: string, body: ThemeBody): LiveObject =>
  ({ id, kind: 'theme', key, rev: 1, body }) as LiveObject;

describe('texts', () => {
  it('limits the name to 60 and the short name to 12 characters; empty is none', () => {
    expect(textProblem('appName', '')).toBeNull();
    expect(textProblem('appName', 'a'.repeat(60))).toBeNull();
    expect(textProblem('appName', 'a'.repeat(61))).toBe('tooLong');
    expect(textProblem('shortName', 'a'.repeat(12))).toBeNull();
    expect(textProblem('shortName', 'a'.repeat(13))).toBe('tooLong');
    expect(textProblem('shortName', '   ')).toBe('blank');
  });

  it('an empty text removes the member: absent, never empty', () => {
    const body = setText({ appName: 'Acme', shortName: 'AC' }, 'appName', '');
    expect(body).toEqual({ shortName: 'AC' });
    expect('appName' in body).toBe(false);
    expect(setText({}, 'shortName', 'Hi')).toEqual({ shortName: 'Hi' });
  });
});

describe('colours', () => {
  it('accepts #rrggbb only and keeps it in lower case', () => {
    expect(colorProblem('#2563EB')).toBeNull();
    expect(colorProblem('')).toBeNull();
    for (const bad of ['2563eb', '#fff', '#2563eg', '#2563eb0', 'red']) {
      expect(colorProblem(bad), bad).toBe('format');
    }
    expect(setColor({}, 'primary', '#2563EB')).toEqual({ colors: { primary: '#2563eb' } });
  });

  it('removing the last colour removes `colors`; the other colour stays', () => {
    const both = setColor(setColor({}, 'primary', '#111111'), 'accent', '#eeeeee');
    expect(setColor(both, 'primary', '')).toEqual({ colors: { accent: '#eeeeee' } });
    const none = setColor(setColor({ appName: 'A' }, 'primary', '#111111'), 'primary', '');
    expect(none).toEqual({ appName: 'A' });
    expect('colors' in none).toBe(false);
  });

  it('the contrast of black and white is 21 to 1', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrastRatio('#ffffff', '#000000')).toBeCloseTo(21, 5);
    expect(contrastRatio('#777777', '#777777')).toBeCloseTo(1, 5);
  });

  it('a light colour gets black text, a dark one white, with the ratio of the pair', () => {
    const light = colorCheck('#ffffff');
    expect(light).toMatchObject({ text: '#000000', low: false });
    expect(light?.ratio).toBeCloseTo(21, 5);
    const dark = colorCheck('#0f172a');
    expect(dark?.text).toBe('#ffffff');
    expect(dark?.ratio).toBeCloseTo(17.85, 1);
    expect(dark?.low).toBe(false);
  });

  it('warns under 4.5 to 1', () => {
    const mid = colorCheck('#808080');
    expect(mid?.text).toBe('#ffffff');
    expect(mid?.ratio).toBeCloseTo(3.95, 1);
    expect(mid?.low).toBe(true);
    // 4.5 itself is enough: #767676 on white is 4.54.
    expect(colorCheck('#767676')?.low).toBe(false);
    expect(colorCheck('#777777')?.low).toBe(true);
  });

  it('uses the text colour the app draws (themeVariables)', () => {
    for (const color of ['#ffffff', '#0f172a', '#808080', '#2563eb', '#f59e0b', '#990000']) {
      expect(colorCheck(color)?.text, color).toBe(
        themeVariables({ primary: color })['--primary-foreground'],
      );
    }
  });

  it('gives nothing for text that is no colour', () => {
    expect(colorCheck('#fff')).toBeUndefined();
    expect(colorCheck('blue')).toBeUndefined();
  });
});

describe('images', () => {
  it('a logo is a PNG, JPEG or WebP of at most 512 kB', () => {
    expect(logoProblem({ type: 'image/png', size: 512 * 1024 })).toBeNull();
    expect(logoProblem({ type: 'image/webp', size: 10 })).toBeNull();
    expect(logoProblem({ type: 'image/jpeg', size: 512 * 1024 + 1 })).toBe('size');
    expect(logoProblem({ type: 'image/gif', size: 10 })).toBe('type');
    expect(logoProblem({ type: '', size: 10 })).toBe('type');
  });

  it('an icon source is square and at least 512 by 512', () => {
    expect(iconProblem({ width: 512, height: 512 })).toBeNull();
    expect(iconProblem({ width: 1024, height: 1024 })).toBeNull();
    expect(iconProblem({ width: 600, height: 512 })).toBe('notSquare');
    expect(iconProblem({ width: 256, height: 512 })).toBe('notSquare');
    expect(iconProblem({ width: 511, height: 511 })).toBe('tooSmall');
    expect(iconProblem({ width: 192, height: 192 })).toBe('tooSmall');
  });

  it('sets and removes the logo and the icons as absent members', () => {
    const icons = { s192: FILE, s512: FILE, maskable512: FILE };
    const body = setIcons(setLogo({ appName: 'A' }, FILE), icons);
    expect(body).toEqual({ appName: 'A', logoFileId: FILE, icons });
    expect(setLogo(body, undefined)).toEqual({ appName: 'A', icons });
    const bare = setIcons(setLogo(body, undefined), undefined);
    expect(bare).toEqual({ appName: 'A' });
    expect('icons' in bare && 'logoFileId' in bare).toBe(false);
  });

  it('encodes bytes as base64', () => {
    expect(toBase64(new Uint8Array([104, 105]))).toBe('aGk=');
    const long = new Uint8Array(100_000).fill(65);
    expect(Buffer.from(toBase64(long), 'base64').equals(Buffer.from(long))).toBe(true);
  });
});

describe('the one theme of a stack', () => {
  it('finds the theme and its colours', () => {
    const objects = [theme(ID, 'x_theme', { colors: { primary: '#111111' } })];
    expect(themeOf(objects)?.id).toBe(ID);
    expect(themeColorsOf(objects)).toEqual({ primary: '#111111' });
    expect(themeOf([])).toBeUndefined();
    expect(themeColorsOf([])).toEqual({});
  });

  it('adds a theme when the stack has none, else updates the one it has', () => {
    const body = { appName: 'Acme' };
    expect(themeOps(undefined, { id: ID, key: 'x_theme' }, body)).toEqual([
      { op: 'add', object: { id: ID, kind: 'theme', key: 'x_theme', body } },
    ]);
    const theirs = '0190f400-0000-7000-8000-000000000002';
    expect(themeOps({ id: theirs }, { id: ID, key: 'x_theme' }, body)).toEqual([
      { op: 'update', id: theirs, body },
    ]);
  });

  it('makes the key from the source prefix', () => {
    expect(themeKey(ID, new Set())).toBe('x_theme');
    expect(themeKey(ID, new Set(), '')).toBe('theme');
    expect(themeKey(ID, new Set(['x_theme']))).toBe('x_theme_00001');
  });
});
