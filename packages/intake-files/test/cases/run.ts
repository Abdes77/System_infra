// The one judge of a case: null when the reader gives exactly what the case expects, else why not.
import { type ReadNotice, readSource, type SourceTable } from '../../src/index.ts';
import type { Case, Expected, Reader } from './case.ts';

/** A value in a reason: short, whatever it holds. */
function show(value: unknown): string {
  if (typeof value === 'string' && value.length > 60)
    return `${JSON.stringify(value.slice(0, 60))}... (${value.length} characters)`;
  const text = typeof value === 'object' && value !== null ? JSON.stringify(value) : String(value);
  if (typeof value === 'string') return JSON.stringify(value);
  return text.length > 120 ? `${text.slice(0, 120)}...` : text;
}

const differs = (what: string, got: unknown, want: unknown): string | null =>
  got === want ? null : `${what}: ${show(got)}, expected ${show(want)}`;

/** The first member that is not one of `allowed`; one that holds `undefined` counts as missing. */
function unknownMember(what: string, value: object, allowed: string[]): string | null {
  const extra = Object.entries(value).find(([k, v]) => v !== undefined && !allowed.includes(k));
  return extra ? `${what}: unknown member ${extra[0]}` : null;
}

/** The first reason `check` gives over two lists that must be as long as each other. */
function eachOf<T>(
  what: string,
  got: unknown,
  want: T[],
  check: (what: string, got: unknown, want: T) => string | null,
): string | null {
  if (!Array.isArray(got)) return `${what}: ${show(got)}, expected a list`;
  for (let i = 0; i < Math.min(got.length, want.length); i++) {
    const why = check(`${what} ${i + 1}`, got[i], want[i] as T);
    if (why) return why;
  }
  return got.length === want.length ? null : `${what}: ${got.length}, expected ${want.length}`;
}

function judgeTable(what: string, got: unknown, want: SourceTable): string | null {
  if (typeof got !== 'object' || got === null) return `${what}: ${show(got)}, expected a table`;
  const { name, columns, rows } = got as SourceTable;
  return (
    differs(`${what} name`, name, want.name) ??
    eachOf(`${what} column`, columns, want.columns, differs) ??
    eachOf(`${what} row`, rows, want.rows, (row, gotRow, wantRow) =>
      eachOf(`${row} cell`, gotRow, wantRow, differs),
    ) ??
    unknownMember(what, got, ['name', 'columns', 'rows'])
  );
}

function judgeNotice(what: string, got: ReadNotice, want: ReadNotice): string | null {
  return (
    differs(`${what} table`, got.table, want.table) ??
    differs(`${what} count`, got.count, want.count) ??
    differs(`${what} detail`, got.detail, want.detail) ??
    unknownMember(what, got, ['table', 'code', 'count', 'detail'])
  );
}

/**
 * Notices of one code are compared in their order: A6 gives the first 100 and then one last
 * notice. No document orders notices of different codes, so that order is not judged.
 */
function judgeNotices(got: unknown, want: ReadNotice[]): string | null {
  if (!Array.isArray(got)) return `notices: ${show(got)}, expected a list`;
  const broken = got.findIndex((n) => typeof n !== 'object' || n === null);
  if (broken >= 0) return `notice ${broken + 1}: ${show(got[broken])}, expected a notice`;
  const all = got as ReadNotice[];
  for (const code of new Set([...want, ...all].map((n) => n.code))) {
    const why = eachOf(
      `notice ${show(code)}`,
      all.filter((n) => n.code === code),
      want.filter((n) => n.code === code),
      (what, a, b) => judgeNotice(what, a as ReadNotice, b),
    );
    if (why) return why;
  }
  return null;
}

/** G5: the detail of an error is one fixed word or the name of a limit. */
const isErrorDetail = (detail: unknown) =>
  detail === undefined || (typeof detail === 'string' && /^[A-Za-z]{1,40}$/.test(detail));

function judge(result: unknown, want: Expected): string | null {
  if (typeof result !== 'object' || result === null) return `the reader gave ${show(result)}`;
  const got = result as Record<string, unknown>;
  if ('code' in want) {
    if (got.ok !== false) return `ok: ${show(got.ok)}, expected the code ${want.code}`;
    return (
      differs('code', got.code, want.code) ??
      (isErrorDetail(got.detail) ? null : `detail: ${show(got.detail)} is not one word`) ??
      unknownMember('result', got, ['ok', 'code', 'detail'])
    );
  }
  if (got.ok !== true) return `${show(got.code)} (${show(got.detail)}), expected a bundle`;
  if (typeof got.bundle !== 'object' || got.bundle === null) return `bundle: ${show(got.bundle)}`;
  const bundle = got.bundle as Record<string, unknown>;
  return (
    differs('kind', bundle.kind, want.bundle.kind) ??
    eachOf('table', bundle.tables, want.bundle.tables, judgeTable) ??
    judgeNotices(got.notices, want.notices) ??
    unknownMember('bundle', bundle, ['kind', 'tables']) ??
    unknownMember('result', got, ['ok', 'bundle', 'notices'])
  );
}

/** Runs one case. Whatever is thrown on the way is a reason, never a crash. */
export async function runCase(c: Case, reader: Reader = readSource): Promise<string | null> {
  try {
    const { fileName, limits } = c;
    const input = { bytes: c.bytes(), ...(fileName !== undefined && { fileName }) };
    return judge(await reader({ ...input, ...(limits && { limits }) }), c.expect);
  } catch (error) {
    return `threw ${show(error instanceof Error ? `${error.name}: ${error.message}` : error)}`;
  }
}
