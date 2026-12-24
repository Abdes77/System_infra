// What the tenant has changed since the page was approved: the value of the loader
// `profile.current`. It is foreign, so it is read with a schema; what does not fit counts as nothing
// newer, and the document stands.
import { z } from 'zod';
import { emailField, phoneField, plainField } from '../fields.ts';
import { type Days, daysField } from './hours/days.ts';

export type ProfileCurrent = {
  hours?: Days | undefined;
  phone?: string | undefined;
  email?: string | undefined;
  address?: string | undefined;
};

/** Members it does not know are left out: the server may one day send more. */
export const profileCurrentSchema: z.ZodType<ProfileCurrent> = z.object({
  hours: daysField().optional(),
  phone: phoneField().optional(),
  email: emailField().optional(),
  address: plainField(300).optional(),
});

/** The newer values in the `data` of a section; empty when there are none or they do not fit. */
export function currentProfile(data: Readonly<Record<string, unknown>>): ProfileCurrent {
  const read = profileCurrentSchema.safeParse(data['profile.current']);
  return read.success ? read.data : {};
}
