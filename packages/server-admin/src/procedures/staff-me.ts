// `staff.me`: who the staff session is and what its role may do.
import { impl } from './base.ts';

export const staffMe = impl.staff.me.handler(({ context }) => ({
  staffId: context.staff.staffId,
  roleKey: context.staff.roleKey,
  permissions: [...context.permissions],
}));
