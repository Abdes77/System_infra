// Templates and author texts (step T08BS04, docs/design/part-08.md 2.20, 4.2a): `parseTemplate`'s
// parts and positions, literals, each `invalid_template` cause with its positions, the placeholder
// limit, and the text checks of `treeIssues` at exact paths and positions.
import { describe, expect, it } from 'vitest';
import { parseTemplate, treeIssues } from '../src/index.ts';

const id = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const bad = (from: number, to: number) => ({ path: '', code: 'invalid_template', from, to });
const ph = (formula: string, from: number, to: number) => ({ formula, from, to });

describe('parseTemplate', () => {
  it('splits text and placeholders with UTF-16 positions of the trimmed formula', () => {
    expect(parseTemplate('Hi {{ name }}!')).toEqual({
      ok: true,
      parts: ['Hi ', ph('name', 6, 10), '!'],
    });
    expect(parseTemplate('{{a}}{{ b + 1 }}')).toEqual({
      ok: true,
      parts: [ph('a', 2, 3), ph('b + 1', 8, 13)],
    });
    // An emoji is two UTF-16 code units.
    expect(parseTemplate('😀{{x}}')).toEqual({ ok: true, parts: ['😀', ph('x', 4, 5)] });
    expect(parseTemplate('{{\n  total\t}}')).toEqual({ ok: true, parts: [ph('total', 5, 10)] });
    expect(parseTemplate('Plain text')).toEqual({ ok: true, parts: ['Plain text'] });
    expect(parseTemplate('')).toEqual({ ok: true, parts: [] });
  });

  it('reads `{{"{{"}}` as the literal text `{{`, merged and not counted', () => {
    expect(parseTemplate('{{"{{"}}')).toEqual({ ok: true, parts: ['{{'] });
    expect(parseTemplate('a {{ "{{" }} b {{x}}')).toEqual({
      ok: true,
      parts: ['a {{ b ', ph('x', 17, 18)],
    });
    const twenty = '{{a}}'.repeat(20);
    expect(parseTemplate(`${twenty}{{"{{"}}`).ok).toBe(true);
  });

  it('skips `}}` inside a text literal, where `""` is a quote', () => {
    expect(parseTemplate('{{ "a}}b" }}')).toEqual({ ok: true, parts: [ph('"a}}b"', 3, 9)] });
    expect(parseTemplate('x{{"say ""}}"" now"}}y')).toEqual({
      ok: true,
      parts: ['x', ph('"say ""}}"" now"', 3, 19), 'y'],
    });
    expect(parseTemplate('{{ "" }}')).toEqual({ ok: true, parts: [ph('""', 3, 5)] });
  });

  it('keeps a `}}` outside a placeholder as text', () => {
    expect(parseTemplate('a }} b')).toEqual({ ok: true, parts: ['a }} b'] });
    expect(parseTemplate('{{x}} }}')).toEqual({ ok: true, parts: [ph('x', 2, 3), ' }}'] });
  });

  it('refuses a `{{` never closed, from it to the end of the text', () => {
    expect(parseTemplate('ab {{ x')).toEqual({ ok: false, issues: [bad(3, 7)] });
    expect(parseTemplate('{{ "x }}')).toEqual({ ok: false, issues: [bad(0, 8)] });
    expect(parseTemplate('{{a}} {{')).toEqual({ ok: false, issues: [bad(6, 8)] });
  });

  it('refuses an empty placeholder, from its `{{` to one past its `}}`', () => {
    expect(parseTemplate('a{{  }}b')).toEqual({ ok: false, issues: [bad(1, 7)] });
    expect(parseTemplate('{{}}')).toEqual({ ok: false, issues: [bad(0, 4)] });
  });

  it('refuses a formula over 4,000 characters at the formula', () => {
    expect(parseTemplate(`{{ ${'x'.repeat(4000)} }}`).ok).toBe(true);
    expect(parseTemplate(`{{ ${'x'.repeat(4001)} }}`)).toEqual({
      ok: false,
      issues: [bad(3, 4004)],
    });
  });

  it('passes 20 placeholders and refuses 21 with one issue at the 21st formula', () => {
    expect(parseTemplate('{{a}}'.repeat(20)).ok).toBe(true);
    expect(parseTemplate('{{a}}'.repeat(21))).toEqual({ ok: false, issues: [bad(102, 103)] });
    expect(parseTemplate('{{a}}'.repeat(25))).toEqual({ ok: false, issues: [bad(102, 103)] });
  });

  it('returns every issue of a text', () => {
    const long = 'y'.repeat(4001);
    expect(parseTemplate(`{{}} {{ ${long} }} {{`)).toEqual({
      ok: false,
      issues: [bad(0, 4), bad(8, 4009), bad(4013, 4015)],
    });
  });
});

describe('texts through treeIssues', () => {
  const S = { a: id(1), b: id(2), c: id(3), d: id(4) };
  const issue = (path: string, code: string, from: number, to: number) => ({
    path,
    code,
    from,
    to,
  });
  const body = (steps: unknown[]) => ({
    name: { en: 'Texts' },
    enabled: true,
    trigger: { kind: 'record', typeId: id(20), on: ['created'] },
    runAs: { kind: 'trigger' },
    start: S.a,
    steps,
  });

  it('gives the issues of each language of an email template at its path', () => {
    const steps = [
      {
        id: S.a,
        type: 'email',
        to: [],
        subject: { en: 'New {{ title }}', de: 'Neu {{}}' },
        body: { en: 'Open {{ link', fr: '{{a}}'.repeat(21) },
        next: S.b,
      },
      {
        id: S.b,
        type: 'callConnector',
        connectionId: id(30),
        operation: 'post',
        input: { text: { en: 'Deal {{ ' } },
      },
    ];
    expect(treeIssues(body(steps))).toEqual([
      issue(`steps.${S.a}.body.en`, 'invalid_template', 5, 12),
      issue(`steps.${S.a}.body.fr`, 'invalid_template', 102, 103),
      issue(`steps.${S.a}.subject.de`, 'invalid_template', 4, 8),
      issue(`steps.${S.b}.input.text.en`, 'invalid_template', 5, 8),
    ]);
  });

  it('refuses formulas and unknown `{word}`s in notification and approval author texts', () => {
    const steps = [
      {
        id: S.a,
        type: 'notify',
        to: {},
        title: { en: 'Hi {{ name }} and {other}', de: '{{record}}' },
        body: { en: '{record} by {actor}, {count} times; { record } {1x} {other}}' },
        next: S.b,
      },
      {
        id: S.b,
        type: 'approval',
        approvers: {},
        mode: 'any',
        title: { en: 'Approve {{x}} {thing}', fr: '{{{{' },
      },
    ];
    expect(treeIssues(body(steps))).toEqual([
      issue(`steps.${S.a}.title.de`, 'author_text_formula', 0, 2),
      issue(`steps.${S.a}.title.en`, 'author_text_formula', 3, 5),
      issue(`steps.${S.a}.title.en`, 'invalid_template', 18, 25),
      issue(`steps.${S.b}.title.en`, 'author_text_formula', 8, 10),
      issue(`steps.${S.b}.title.en`, 'invalid_template', 14, 21),
      issue(`steps.${S.b}.title.fr`, 'author_text_formula', 0, 2),
      issue(`steps.${S.b}.title.fr`, 'author_text_formula', 2, 4),
    ]);
  });
});
