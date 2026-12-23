import { EntryFault } from './archive.ts';
import { readCsv } from './csv.ts';
import { detect } from './detect.ts';
import { readJson } from './json.ts';
import { Budget, effectiveLimits, ReadStop } from './limits.ts';
import { nameTables } from './names.ts';
import { Notices } from './notices.ts';
import type { ReadLimits, ReadResult } from './result.ts';
import type { SourceTable } from './table.ts';
import { readVcard } from './vcard.ts';
import { readWorkbook } from './xlsx.ts';

/**
 * Reads a file into tables of text cells. Never throws for bad input: every failure is a
 * `ReadErrorCode`. An archive that is no workbook is recognised but has no reader before TIMPRS06:
 * until then it is `unknown_format`.
 */
export async function readSource(input: {
  bytes: Uint8Array;
  fileName?: string;
  limits?: Partial<ReadLimits>;
}): Promise<ReadResult> {
  try {
    const { bytes, fileName } = input;
    const budget = new Budget(effectiveLimits(input.limits));
    budget.checkFile(bytes.length);
    const found = await detect(bytes, fileName, budget);
    if (typeof found === 'string') return { ok: false, code: found };
    const notices = new Notices();
    let tables: SourceTable[];
    if (found.kind === 'csv') {
      const table = readCsv(found.text, tableName(fileName), budget, notices);
      tables = table ? [table] : [];
    } else if (found.kind === 'vcard') {
      tables = [readVcard(bytes, found.text, budget, notices)];
    } else if (found.kind === 'json') {
      if (!found.json) return { ok: false, code: 'corrupt' };
      tables = readJson(found.json.value, tableName(fileName), found.text, budget, notices);
    } else if (found.kind === 'xlsx') tables = await readWorkbook(found.archive, budget, notices);
    else return { ok: false, code: 'unknown_format' };
    if (!tables.length) return { ok: false, code: 'empty' };
    nameTables(tables);
    return { ok: true, bundle: { kind: found.kind, tables }, notices: notices.list() };
  } catch (error) {
    return failure(error);
  }
}

/** The file name without its folder and last extension; empty when there is none. */
function tableName(fileName = ''): string {
  const name = fileName.slice(Math.max(fileName.lastIndexOf('/'), fileName.lastIndexOf('\\')) + 1);
  const dot = name.lastIndexOf('.');
  return dot < 0 ? name : name.slice(0, dot);
}

/** Whatever else a reader or a package throws means that the file is not what it seemed. */
export function failure(error: unknown): ReadResult & { ok: false } {
  if (error instanceof ReadStop)
    return { ok: false, code: error.code, ...(error.detail && { detail: error.detail }) };
  return { ok: false, code: error instanceof EntryFault ? error.code : 'corrupt' };
}
