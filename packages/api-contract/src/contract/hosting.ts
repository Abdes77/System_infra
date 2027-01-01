// `hosting`: the announced move of the workspace's data (docs/design/part-30.md 2.22, 4.4).
import { z } from 'zod';
import { procedure } from '../meta.ts';

export const hostingNoticeSchema = z.object({
  /** When the read-only window starts, ISO 8601 in UTC. */
  windowAt: z.string(),
  /** About how long the workspace will be read-only; `null` when nobody measured it. */
  expectedMinutes: z.number().nullable(),
  state: z.enum(['scheduled', 'copying', 'ready', 'read_only', 'verifying', 'switching']),
});

export const hosting = {
  /**
   * The move of the caller's workspace, from 24 hours before its window until the switch; `null`
   * when there is none to show. Every member may ask, also while the workspace is read-only.
   */
  notice: procedure({ feature: 'core', scope: 'tenant', effect: 'read' }).output(
    hostingNoticeSchema.nullable(),
  ),
};
