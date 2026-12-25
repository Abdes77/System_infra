// The function the owner tests of track TIMPCO are about (docs/design/part-40-settings.md P13 and
// 4.2), and the words they say its answer in. The rights of `setRecordOwner` were fixed as tests
// (TIMPCOS02) before the function existed (TIMPCOS03), so it is taken from the package through a
// cast: the files typecheck and are collected without it, and each test that calls it then fails
// with the message below. Used by `rights.test.ts` beside this file, by
// `packages/permissions/test/matrix/part-40-settings.test.ts` and by
// `packages/server/test/isolation/record-owner.test.ts`.
import * as records from '@erp/records';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  type RecordRow,
  type RecordStoreDeps,
  ValidationError,
} from '@erp/records';

export interface SetOwnerInput {
  expectedVersion: number;
  ownerId: string;
  commandId?: string;
}
export type SetRecordOwner = (
  deps: RecordStoreDeps,
  typeId: string,
  id: string,
  input: SetOwnerInput,
) => Promise<RecordRow>;

/** `setRecordOwner` of `@erp/records`; an error of its own while the package does not export it. */
export const setRecordOwner: SetRecordOwner = async (deps, typeId, id, input) => {
  const { setRecordOwner: real } = records as unknown as { setRecordOwner?: SetRecordOwner };
  if (typeof real !== 'function') {
    throw new Error('setRecordOwner is not exported by @erp/records yet');
  }
  return real(deps, typeId, id, input);
};

/** The refusals of the record store, in the order in which it decides them (records.md §6.11). */
export type Refusal = 'not_found' | 'forbidden' | 'validation' | 'conflict';

/** The word for a refusal of the store. Any other error is thrown on: it is no refusal. */
export function refusalOf(error: unknown): Refusal {
  if (error instanceof NotFoundError) return 'not_found';
  if (error instanceof ForbiddenError) return 'forbidden';
  if (error instanceof ValidationError) return 'validation';
  if (error instanceof ConflictError) return 'conflict';
  throw error;
}

/** What a write of the store answered: `done` with the row, or the refusal with its error. */
export type Answered<T = RecordRow> =
  | { outcome: 'done'; value: T }
  | { outcome: Refusal; error: Error };

/** Runs `write` and answers what came of it; an error that is no refusal is thrown on. */
export async function answerOf<T>(write: () => Promise<T>): Promise<Answered<T>> {
  let value: T;
  try {
    value = await write();
  } catch (error) {
    return { outcome: refusalOf(error), error: error as Error };
  }
  return { outcome: 'done', value };
}
