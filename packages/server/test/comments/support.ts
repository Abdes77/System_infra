// Helpers of the comment and timeline suites: a tenant with `records.comments` given by an
// override, and changes that run a function inside one `commitChange`. They reuse the helpers of
// the notification suites.
import { type NotificationTenant, notificationTenant } from '../notifications/support.ts';

export { changeOf, inChange, rowsOf } from '../notifications/support.ts';

/** A tenant on the plan `standard` with `records.comments` switched on. */
export const commentsTenant = (
  features: readonly string[] = ['records.comments'],
): Promise<NotificationTenant> => notificationTenant(features);
