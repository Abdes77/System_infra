import { EntryFault } from './archive.ts';
import { readCsv } from './csv.ts';
import { detect } from './detect.ts';
import { Budget, effectiveLimits, ReadStop } from './limits.ts';
import { nameTables } from './names.ts';
import { Notices } from './notices.ts';
import type { ReadLimits, ReadResult } from './result.ts';

/**
 * Reads a file into tables of text cells. Never throws for bad input: every failure is a
 * `ReadErrorCode`. A workbook, a vCard, a JSON file and an archive are recognised but have no
 * reader before TIMPRS04 to TIMPRS06: until then they are `unknown_format`.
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
    if (found.kind !== 'csv') return { ok: false, code: 'unknown_format' };
    const notices = new Notices();
    const table = readCsv(found.text, tableName(fileName), budget, notices);
    if (!table) return { ok: false, code: 'empty' };
    const tables = [table];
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
