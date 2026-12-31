// @vitest-environment node
// The requests of the website extraction as they were before the code that builds them was
// changed (step TSI1S02, KSI 9): 200 inputs and, per input, the hash of everything that reaches
// the model adapter. With the version in the code the request stays byte for byte the same.
// Nobody changes this file, `request-text.ts` or the JSON file.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { sha256Hex } from '../../src/hash.ts';
import { type ExtractionInput, extractionInput } from '../../src/knowledge/model.ts';
import { requestText } from './request-text.ts';

interface Recorded {
  system: string;
  tool: { name: string; description: string; inputSchema: unknown };
  rest: {
    toolChoice: { tool: string };
    maxOutputTokens: number;
    timeoutMs: number;
    maxRetries: number;
  };
  cases: { id: string; input: ExtractionInput; sha256: string; user?: string }[];
}

const recorded = JSON.parse(
  readFileSync(new URL('./knowledge-extract-requests.json', import.meta.url), 'utf8'),
) as Recorded;
// One argument, as today's callers call it.
const built = recorded.cases.map((c) => ({ ...c, request: extractionInput(c.input) }));
const parsed = built.map((c) => ({ id: c.id, text: JSON.parse(requestText(c.request)) }));

describe('the recorded requests of knowledge.extract', () => {
  it('are 200 cases with different ids and different inputs', () => {
    expect(recorded.cases).toHaveLength(200);
    expect(new Set(recorded.cases.map((c) => c.id)).size).toBe(200);
    expect(new Set(recorded.cases.map((c) => JSON.stringify(c.input))).size).toBe(200);
  });

  it('have the recorded system prompt, word for word', () => {
    for (const { id, text } of parsed) expect(text.system, id).toBe(recorded.system);
  });

  it('have the recorded tool, word for word', () => {
    for (const { id, text } of parsed) expect(text.tools, id).toEqual([recorded.tool]);
  });

  it('have the recorded tool choice and bounds', () => {
    for (const { id, text } of parsed) {
      const { toolChoice, maxOutputTokens, timeoutMs, maxRetries } = text;
      expect({ toolChoice, maxOutputTokens, timeoutMs, maxRetries }, id).toEqual(recorded.rest);
    }
  });

  it('have the 20 recorded user messages', () => {
    const whole = built.filter((c) => c.user !== undefined);
    expect(whole).toHaveLength(20);
    for (const c of whole) {
      expect(c.request.messages, c.id).toEqual([{ role: 'user', content: c.user }]);
    }
  });

  it('are 200 of 200 equal by hash', () => {
    const differ = built.filter((c) => sha256Hex(requestText(c.request)) !== c.sha256);
    expect(differ.map((c) => c.id)).toEqual([]);
    expect(built.length - differ.length).toBe(200);
  });
});
