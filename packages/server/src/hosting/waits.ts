// The one question a job asks before it closes what it could not do (TS6DS14a, point 3): does this
// error pass by itself? The database had no place free for the tenant (`TenantBusyError`), or refuses
// it because it is being moved or restored (`hostingRefusal`). The runner (`waitOf` of @erp/jobs) then
// queues the job again and counts no attempt, also after the last one, but only when the handler
// throws the error on. So it is asked before anything is marked failed, given up or left out: the
// window may be over by then, and the mark would be written for work that only had to wait. The
// answer is the runner's own: whatever is thrown on here must be waited for there.
import { TenantBusyError } from '@erp/db';
import { hostingRefusal } from '../middleware/hosting.ts';

/** Whether `error` says no more than "later": it is thrown on at once, on the last attempt too. */
export const waitsForDatabase = (error: unknown): boolean =>
  error instanceof TenantBusyError || hostingRefusal(error) !== null;
