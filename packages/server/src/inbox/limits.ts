// The inbox's default limits (autobuild/SPEC.md, "Decisions taken by default").

/** The most channels one workspace can have. */
export const MAX_CHANNELS_PER_TENANT = 20;

/**
 * The part of a workspace's daily AI requests (`limits.aiRequests`) its website chats may use: anyone
 * can open one, without an account, so they never use up what the workspace's own members and the
 * other channels need (TINB2 review repair).
 */
export const WIDGET_AI_SHARE = 0.5;

/** The most messages one channel sends in one day (UTC). */
export const MAX_OUTBOUND_PER_CHANNEL_PER_DAY = 2000;
