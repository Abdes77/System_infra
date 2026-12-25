// The query keys of the meetings (`schedule.*`): `['meetings', tenantId, ...]`, in the form and for
// the reasons of the inbox's (`../inbox/keys.ts`).

export const meetingsPrefix = (tenantId: string) => ['meetings', tenantId] as const;

/** The coming meetings, as this member may see them. */
export const meetingsUpcomingKey = (tenantId: string, userId: string) =>
  [...meetingsPrefix(tenantId), 'upcoming', userId] as const;

/** The spans of free times that are loaded. */
export const meetingsFreeKey = (tenantId: string, userId: string) =>
  [...meetingsPrefix(tenantId), 'free', userId] as const;

/** Every booking read by itself; the booking's id follows. */
export const meetingsBookingKey = (tenantId: string, userId: string) =>
  [...meetingsPrefix(tenantId), 'booking', userId] as const;
