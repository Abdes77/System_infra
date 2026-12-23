// Everything of one `askModel` input that reaches the adapter, as one canonical text (step
// TSI1S02): the recorded requests of `knowledge-extract-requests.json` are hashes of it.
// `abortSignal` is left out. A member it does not know is an error, so that a new one is noticed.
import { canonicalJson } from '@erp/workflow';
import { z } from 'zod';
import type { AskModelInput } from '../../src/adapters/model.ts';

const MEMBERS = [
  'system',
  'messages',
  'tools',
  'toolChoice',
  'maxOutputTokens',
  'timeoutMs',
  'maxRetries',
  'route',
  'abortSignal',
];
const TOOL_MEMBERS = ['description', 'inputSchema'];

function known(value: object, members: readonly string[], what: string): void {
  for (const key of Object.keys(value)) {
    if (!members.includes(key)) throw new Error(`requestText: unknown member "${key}" of ${what}`);
  }
}

export function requestText(input: AskModelInput): string {
  known(input, MEMBERS, 'the input');
  const { abortSignal: _, tools, ...rest } = input;
  return canonicalJson({
    ...rest,
    tools: Object.entries(tools).map(([name, spec]) => {
      known(spec, TOOL_MEMBERS, `the tool "${name}"`);
      return {
        name,
        description: spec.description,
        inputSchema: z.toJSONSchema(spec.inputSchema),
      };
    }),
  });
}
