// Track TADO: who may call the thirteen procedures of Q41.1940, written before the handlers
// (Q41.1950). The answers are those of `src/gate.ts`: without a session or a second factor it
// answers UNAUTHENTICATED before it looks at a permission; then the role must hold exactly the
// permission the procedure names. No permission contains another one: `advertising.manage` alone
// does not read.
import type { PermissionCase } from './types.ts';

type Answers = PermissionCase['answers'];

/** `advertising.read`: `owner` and `support` hold it. */
const READ: Answers = {
  owner: 'passes',
  support: 'passes',
  'only advertising.read': 'passes',
  'only advertising.manage': 'FORBIDDEN',
  'only advertising.money': 'FORBIDDEN',
  'no permission': 'FORBIDDEN',
  'no session': 'UNAUTHENTICATED',
  'no second factor': 'UNAUTHENTICATED',
};

/** `advertising.manage`: `owner` alone; `support` changes nothing. */
const MANAGE: Answers = {
  owner: 'passes',
  support: 'FORBIDDEN',
  'only advertising.read': 'FORBIDDEN',
  'only advertising.manage': 'passes',
  'only advertising.money': 'FORBIDDEN',
  'no permission': 'FORBIDDEN',
  'no session': 'UNAUTHENTICATED',
  'no second factor': 'UNAUTHENTICATED',
};

/** `advertising.money`: `owner` alone; who manages cannot seal, close a breaker or set the ceiling. */
const MONEY: Answers = {
  owner: 'passes',
  support: 'FORBIDDEN',
  'only advertising.read': 'FORBIDDEN',
  'only advertising.manage': 'FORBIDDEN',
  'only advertising.money': 'passes',
  'no permission': 'FORBIDDEN',
  'no session': 'UNAUTHENTICATED',
  'no second factor': 'UNAUTHENTICATED',
};

const reads = (procedure: string): PermissionCase => ({
  procedure,
  permission: 'advertising.read',
  changes: false,
  answers: READ,
});
const manages = (procedure: string): PermissionCase => ({
  procedure,
  permission: 'advertising.manage',
  changes: true,
  answers: MANAGE,
});
const money = (procedure: string): PermissionCase => ({
  procedure,
  permission: 'advertising.money',
  changes: true,
  answers: MONEY,
});

/** By their path in the staff contract, where all of them stand in the router `advertising`. */
export const PERMISSION_CASES: readonly PermissionCase[] = [
  reads('advertising.overview.summary'),
  reads('advertising.overview.tenants'),
  reads('advertising.changes.all'),
  reads('advertising.alarms.list'),
  reads('advertising.platforms.list'),
  manages('advertising.overview.switch'),
  manages('advertising.platforms.stop'),
  manages('advertising.platforms.start'),
  manages('advertising.platforms.setSwitch'),
  manages('advertising.platforms.setFacts'),
  money('advertising.platforms.seal'),
  money('advertising.platforms.closeBreaker'),
  money('advertising.exposure.set'),
];
