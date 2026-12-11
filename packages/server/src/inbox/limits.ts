// The inbox's default limits (autobuild/SPEC.md, "Decisions taken by default").

/** The most channels one workspace can have. */
export const MAX_CHANNELS_PER_TENANT = 20;

/** The most messages one channel sends in one day (UTC). */
export const MAX_OUTBOUND_PER_CHANNEL_PER_DAY = 2000;
