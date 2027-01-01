// The staff task `isolation.run` (track T12H): the isolation check staff ask for, in the process of a
// runner. The probe sets no tenant and reads no tenant's rows, so the task is about no tenant and no log
// has a row of it. A host takes it when it reaches one of the databases: the answer names all of them, one
// it does not reach with the error `unreached`; the stored row, by which alerts open and close, holds
// those that were looked at (`../../fleet/isolation.ts`).
import {
  type IsolationCheck,
  IsolationRunningError,
  isOff,
  openedDatabaseIds,
  runIsolationCheck,
} from '../../fleet/isolation.ts';
import { conflict } from '../access-log.ts';
import { registerStaffTaskKind, STAFF_TASK_TAKES_MAX_MS } from '../kinds.ts';

registerStaffTaskKind<null, IsolationCheck>({
  name: 'isolation.run',
  permission: 'alerts.manage',
  access: null,
  mode: 'write',
  takesMs: STAFF_TASK_TAKES_MAX_MS,
  tenantOf: () => null,
  databasesOf: openedDatabaseIds,
  anyDatabase: true,
  async run() {
    try {
      const check = await runIsolationCheck({ now: new Date() });
      // Why this one host does not reach a database is no matter of the person who asks.
      const databases = check.databases.map((d) => (isOff(d) ? { ...d, error: 'unreached' } : d));
      const output = { ...check, databases };
      return { output, audit: { target: `isolation_check:${output.id}` } };
    } catch (error) {
      if (error instanceof IsolationRunningError) throw conflict('isolation_running');
      throw error;
    }
  },
});
