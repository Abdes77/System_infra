// The scheduled job `domain-notes` (docs/THREAT_MODEL.md, row PD-10): notes every connected name of a
// customer's own and every free address of a website as held (`holdName`, `./domain-proof.ts`), whatever
// the state of its workspace. Names
// are noted when they are activated, looked at hourly or taken away; the hourly look visits active
// workspaces alone, and asks the hosting first. This walk needs neither: it reaches the names connected
// before notes were kept, those of closed workspaces, and all of them again after the key of the notes
// changed.
//
// The work is the deployment's (`perDeployment`): the names of the workspaces its region serves, a page
// of workspaces at a time. The cursor in `platform.job_cursors`, one per region, is the id of the last
// workspace of the last page, or the time a walk ended, and then the next one begins an hour later. A
// name whose note fails keeps no other from its turn: the run fails, and the next walk tries it again. A
// note younger than a day is not written again (`hostname_hold`, migration 2090).
import { appRegion, type PlatformApi, platformApi } from '@erp/db';
import type { CronJob } from './cron.ts';
import { holdName } from './domain-proof.ts';

export const DOMAIN_NOTES_JOB = 'domain-notes';
/** The least time between two runs of one process: the route calls the job once per workspace it visits. */
export const DOMAIN_NOTES_EVERY_MS = 50_000;
/** The time from the end of one walk to the start of the next. */
export const DOMAIN_NOTES_REST_MS = 3_600_000;
/** The workspaces of one page; the cursor moves after each. */
export const DOMAIN_NOTES_PAGE = 50;
/** At most this many pages in one run: the call's time belongs to the workspaces' jobs. */
export const DOMAIN_NOTES_PAGES = 5;

export interface DomainNotesOptions {
  now?: () => Date;
  platform?: Pick<PlatformApi, 'hostnames_connected' | 'job_cursor_get' | 'job_cursor_set'>;
  /** Notes one name; default `holdName`. */
  hold?: (tenantId: string, hostname: string, seen: Date) => Promise<void>;
  /** What the process remembers between runs; default the module's own. */
  memory?: { quietUntil: number | null };
  /** Default `domain-notes:<region>` (tests share one database). */
  cursorName?: string;
  page?: number;
}

const processMemory: { quietUntil: number | null } = { quietUntil: null };
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

export function domainNotesJob(options: DomainNotesOptions = {}): CronJob {
  const memory = options.memory ?? processMemory;
  const hold = options.hold ?? holdName;
  return {
    name: DOMAIN_NOTES_JOB,
    perDeployment: true,
    async run(_tenantId, budget) {
      const now = (options.now ?? (() => new Date()))().getTime();
      if (memory.quietUntil !== null && now < memory.quietUntil) return;
      memory.quietUntil = now + DOMAIN_NOTES_EVERY_MS;
      const api = options.platform ?? platformApi();
      const region = appRegion();
      const cursorName = options.cursorName ?? `${DOMAIN_NOTES_JOB}:${region}`;
      const cursor = (await api.job_cursor_get(cursorName)) ?? '';
      // `abs`: a clock that was set back does not stop the walks until it has caught up.
      if (!UUID.test(cursor) && Math.abs(now - Date.parse(cursor)) < DOMAIN_NOTES_REST_MS) return;
      let after = UUID.test(cursor) ? cursor : null;
      const errors: unknown[] = [];
      for (let page = 0; page < DOMAIN_NOTES_PAGES; page += 1) {
        // Before the names are read: one that changes hands meanwhile keeps its new holder's note.
        const seen = new Date();
        const names = await api.hostnames_connected(
          region,
          after,
          options.page ?? DOMAIN_NOTES_PAGE,
        );
        for (const { tenantId, hostname } of names) {
          try {
            await hold(tenantId, hostname, seen);
          } catch (error) {
            errors.push(error);
          }
        }
        after = names.at(-1)?.tenantId ?? null;
        await api.job_cursor_set(cursorName, after ?? new Date(now).toISOString());
        if (after === null || budget.expired()) break;
      }
      if (errors.length > 0) {
        throw new Error(`domains: ${errors.length} connected name(s) were not noted`, {
          cause: errors[0],
        });
      }
    },
  };
}
