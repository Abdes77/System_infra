// The object `wire`: the parts that exist, checked by a type and not by stand-ins. An operation
// is added here when it is built.
import { accountOf } from './account-of.ts';
import { constants } from './constants.ts';
import type { AdsWire, WireManager, WireOperations } from './wire.ts';

type Unfinished = Partial<Omit<AdsWire, 'operations' | 'manager'>> & {
  operations: Partial<WireOperations>;
  manager: Partial<WireManager> | null;
};

export const wire = {
  ...constants,
  operations: {},
  manager: null,
  leadHook: null,
  accountOf,
} satisfies Unfinished;
