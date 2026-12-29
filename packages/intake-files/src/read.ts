import { EntryFault } from './archive.ts';
import { detect } from './detect.ts';
import { Budget, effectiveLimits, ReadStop } from './limits.ts';
import { nameTables } from './names.ts';
import { Notices } from './notices.ts';
import { readFound } from './readers.ts';
import type { ReadLimits, ReadResult } from './result.ts';
import { readZip } from './zip.ts';

/**
 * Reads a file into tables of text cells. Never throws for bad input: every failure is a
 * `ReadErrorCode`.
 */
export async function readSource(input: {
  bytes: Uint8Array;
  fileName?: string;
  limits?: Partial<ReadLimits>;
}): Promise<ReadResult> {
  try {
    const { bytes } = input;
    // The name is a hint and a label, so one that is no text is none.
    const fileName = typeof input.fileName === 'string' ? input.fileName : undefined;
    const budget = new Budget(effectiveLimits(input.limits));
    budget.checkFile(bytes.length);
    const found = await detect(bytes, fileName, budget);
    if (typeof found === 'string') return { ok: false, code: found };
    const notices = new Notices();
    const name = tableName(fileName);
    const tables =
      found.kind === 'zip'
        ? await readZip(found.archive, budget, notices)
        : await readFound(found, bytes, { name, prefix: '' }, budget, notices);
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
