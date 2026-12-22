// What the kind `data_source` (part 9, docs/contracts/configuration.md §2.12, §4.2) is read with:
// JSON pointers and the param placeholders of an operation's input. Pure and browser-safe; the one
// copy, used by the rules of a stack and by the server when it runs a data source.
import type { JsonObject } from './contract.ts';

/**
 * A placeholder `{{param:<name>}}` in a string of `input`; the first group is the name. It takes
 * every text without braces as a name, so a name no param can have is found too and refused as
 * unknown (`param_unknown`), never sent as it stands. Global: use it with `matchAll` or `replace`,
 * which start at the beginning, not with `test` or `exec`, which keep a position.
 */
export const PARAM_PLACEHOLDER = /\{\{param:([^{}]*)\}\}/g;

/** The names of every `{{param:<name>}}` in the string leaves of `input`; members' names are not searched. */
export function paramNames(input: JsonObject): Set<string> {
  const names = new Set<string>();
  // No recursion: `input` may be nested as deep as its size allows.
  const stack: unknown[] = [input];
  while (stack.length > 0) {
    const value = stack.pop();
    if (typeof value === 'string') {
      for (const match of value.matchAll(PARAM_PLACEHOLDER)) names.add(match[1] ?? '');
    } else if (typeof value === 'object' && value !== null) {
      for (const child of Object.values(value)) stack.push(child);
    }
  }
  return names;
}

/** Whether a text is a JSON pointer (RFC 6901): `''`, or `/` first and `~` only as `~0` or `~1`. */
export const isJsonPointer = (text: string): boolean =>
  text === '' || (text.startsWith('/') && !/~(?![01])/.test(text));
