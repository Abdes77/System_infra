// What is wrong with a data source, each at its place. The server names only the source and the
// first of the three rules of `@erp/config` (`invalid_data_source`, the rule in `message`), so the
// editor finds every place itself, with the same rules, and the shape's mistakes beside them.
import {
  DATA_SOURCE_ISSUE_MESSAGES,
  type DataSourceBody,
  type DataSourceIssueMessage,
  dataSourceObjectBodySchema,
  isJsonPointer,
  type LiveObject,
  paramNames,
} from '@erp/config';
import type { DraftIssue } from '../source.ts';

export type MistakeCode =
  | DataSourceIssueMessage
  /** Nothing stands where something must. */
  | 'required'
  /** A name in a language is empty or too long. */
  | 'text'
  /** Not a short key: a letter, then letters, digits and underscores. */
  | 'key'
  | 'duplicate_param'
  | 'too_long'
  /** The inputs together are too large, or no JSON object. */
  | 'input'
  | 'columns_count'
  /** Something this editor has no field for. */
  | 'other';

export interface Mistake {
  /**
   * The place in the body: `name`, `connectionKey`, `operation`, `input`, `input.<name>`,
   * `params.<n>.name`, `rows.pointer`, `columns`, `columns.<n>.<member>` or, for anything else, ''.
   */
  place: string;
  code: MistakeCode;
  /** The unknown parameter names of `param_unknown`. */
  names?: string[];
}

const SEMANTIC: readonly string[] = DATA_SOURCE_ISSUE_MESSAGES;
/** Whether the mistake is one of the three rules the server judges the stored source by. */
export const isRule = (code: string): code is DataSourceIssueMessage => SEMANTIC.includes(code);

/** The indexes whose text stands more than once; an empty one is missing, not repeated. */
function repeated(texts: readonly string[]): number[] {
  return texts.flatMap((text, i) =>
    text !== '' && texts.indexOf(text) !== texts.lastIndexOf(text) ? [i] : [],
  );
}

function shapeMistakes(body: DataSourceBody): Mistake[] {
  const result = dataSourceObjectBodySchema.safeParse(body);
  if (result.success) return [];
  const empty = (path: readonly PropertyKey[]): boolean => {
    let value: unknown = body;
    for (const step of path) value = (value as Record<PropertyKey, unknown> | undefined)?.[step];
    return value === '' || value === undefined;
  };
  return result.error.issues.flatMap((issue): Mistake[] => {
    // A member this editor does not know is kept as it is; whether it may be there says the server.
    if (issue.code === 'unrecognized_keys') return [];
    const [head, index, member] = issue.path;
    switch (head) {
      case 'name':
        return [{ place: 'name', code: 'text' }];
      case 'connectionKey':
      case 'operation':
        return [{ place: head, code: empty([head]) ? 'required' : 'key' }];
      case 'input':
        return [{ place: 'input', code: 'input' }];
      case 'params':
        // Two parameters of one name are told at both (`duplicate_param`).
        if (typeof index !== 'number') return [];
        if (member !== 'name') break;
        return [
          {
            place: `params.${index}.name`,
            code: empty(['params', index, member]) ? 'required' : 'key',
          },
        ];
      case 'rows':
        if (index !== 'pointer') break;
        return [{ place: 'rows.pointer', code: 'too_long' }];
      case 'columns': {
        if (typeof index !== 'number') return [{ place: 'columns', code: 'columns_count' }];
        const place = `columns.${index}.${String(member)}`;
        if (member === 'name') return [{ place, code: 'text' }];
        if (member === 'from') return [{ place, code: 'too_long' }];
        if (member !== 'key') break;
        return [{ place, code: empty(['columns', index, member]) ? 'required' : 'key' }];
      }
    }
    return [{ place: '', code: 'other' }];
  });
}

/** Every mistake of the body, each once at its place. */
export function mistakesOf(body: DataSourceBody): Mistake[] {
  const { input, params, rows, columns } = body;
  const found = shapeMistakes(body);

  const known = new Set(params.map((p) => p.name));
  for (const [name, value] of Object.entries(input)) {
    const names = [...paramNames({ value })].filter((n) => !known.has(n));
    if (names.length > 0) found.push({ place: `input.${name}`, code: 'param_unknown', names });
  }
  for (const i of repeated(params.map((p) => p.name))) {
    found.push({ place: `params.${i}.name`, code: 'duplicate_param' });
  }

  if (rows.format === 'json' && !isJsonPointer(rows.pointer)) {
    found.push({ place: 'rows.pointer', code: 'pointer_invalid' });
  }
  columns.forEach((c, i) => {
    const ok = rows.format === 'json' ? isJsonPointer(c.from) : c.from !== '';
    if (!ok) found.push({ place: `columns.${i}.from`, code: 'pointer_invalid' });
  });
  for (const i of repeated(columns.map((c) => c.key))) {
    found.push({ place: `columns.${i}.key`, code: 'duplicate_column' });
  }
  const seen = new Set<string>();
  return found.filter((m) => {
    const id = `${m.place}:${m.code}`;
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

/** The rule an `invalid_data_source` names: its `message` read as a code, never as a text. */
export function ruleOf(issue: DraftIssue): DataSourceIssueMessage | undefined {
  if (issue.code !== 'invalid_data_source') return undefined;
  return DATA_SOURCE_ISSUE_MESSAGES.find((m) => m === issue.message);
}

/** The data source a draft issue `invalid_data_source` is about, and the catalog key of its text. */
export function sourceIssue(
  issue: DraftIssue,
  objects: readonly LiveObject[],
): { source: Extract<LiveObject, { kind: 'data_source' }> | undefined; textKey: string } | null {
  if (issue.code !== 'invalid_data_source') return null;
  const source = objects.find(
    (o): o is Extract<LiveObject, { kind: 'data_source' }> =>
      o.kind === 'data_source' && issue.path === `objects.${o.id}`,
  );
  return { source, textKey: `datasources:editor.issue.${ruleOf(issue) ?? 'other'}` };
}
