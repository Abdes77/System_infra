// The tenant's link to its Google or Microsoft calendar, as `schedule.calendars.*` reads and
// changes it (TSCH2S06; autobuild/SPEC.md Q37.54 and Q37.55): one row of
// `tenant.schedule_calendars`, naming an integration connection of the tenant and the calendar
// chosen in it. The connection is made and removed by `connections.*`; its sign-in is
// `startOAuthFlow` and its tokens stay in its own box. Nothing here opens, returns, audits or logs
// a token, a verifier or a state; audit rows and events hold ids and codes, and never a calendar's
// id, which at Google is often a person's address.
//
// Every change to the link and to the chosen calendar emits `schedule.calendars.changed`, on which
// the job `schedule.calendars.sync` (sync.ts) runs at once. Signing in again with the connection
// that is linked already changes nothing: the chosen calendar and its busy time count on, whether
// or not the sign-in is finished.
//
// Lock order of `chooseCalendar`: the tenant's `tenant.schedule_settings` row (the booking lock of
// `writeHold`), the calendar's row, then the holds. sync.ts takes the calendar's row before a hold.
import {
  type Actor,
  commitChange,
  type TenantDb,
  type TenantWriteTx,
  ValidationError,
} from '@erp/db';
import { isValidTimeZone } from '@erp/scheduling';
import {
  ConnectionNotFoundError,
  OAUTH_FEATURE,
  readConnection,
  readOAuthStatus,
  startOAuthFlow,
} from '../../connectors/index.ts';
import { lockConnection } from '../../connectors/store.ts';
import {
  CalendarCallError,
  type CalendarInfo,
  type CalendarProviderKey,
  calendarCall,
  calendarProvider,
} from './provider.ts';
import { SCHEDULE_CALENDARS_CHANGED } from './sync.ts';

/** The vendor refused or failed when it was asked for the calendars. */
export const CALENDAR_CALL_FAILED = 'schedule_calendar_call_failed';

/** The link as it is answered: no token, no busy time. */
export interface CalendarLink {
  connected: boolean;
  provider: CalendarProviderKey | null;
  connectionId: string | null;
  calendarId: string | null;
  timeZone: string | null;
  syncedAt: string | null;
  errorCode: string | null;
  signedIn: boolean;
}

/** The link and the calendars of its account; null when they were not or could not be read. */
export interface CalendarLinkList extends CalendarLink {
  calendars: Pick<CalendarInfo, 'id' | 'name' | 'primary' | 'canWrite'>[] | null;
}

interface LinkRow extends Record<string, unknown> {
  connectionId: string;
  provider: CalendarProviderKey;
  calendarId: string | null;
  timeZone: string | null;
  syncedAt: Date | null;
  errorCode: string | null;
}

async function readRow(db: TenantDb): Promise<LinkRow | null> {
  const [row] = await db.read((tx) =>
    tx.query<LinkRow>(
      `select connection_id as "connectionId", provider, calendar_id as "calendarId",
              time_zone as "timeZone", synced_at as "syncedAt", error_code as "errorCode"
         from tenant.schedule_calendars where tenant_id = $1::uuid`,
      [tx.tenantId],
    ),
  );
  return row ?? null;
}

/** The tenant's calendar link; `connected: false` and nulls without one. */
export async function readCalendarLink(db: TenantDb): Promise<CalendarLink> {
  const row = await readRow(db);
  return {
    connected: row !== null,
    provider: row?.provider ?? null,
    connectionId: row?.connectionId ?? null,
    calendarId: row?.calendarId ?? null,
    timeZone: row?.timeZone ?? null,
    syncedAt: row?.syncedAt?.toISOString() ?? null,
    errorCode: row?.errorCode ?? null,
    signedIn: row !== null && (await readOAuthStatus(db, row.connectionId))?.connected === true,
  };
}

/** The calendars the vendor lists for the connection now; throws `CalendarCallError`. */
async function calendarsOf(
  db: TenantDb,
  actor: Actor,
  link: Pick<LinkRow, 'connectionId' | 'provider'>,
  features: readonly string[],
): Promise<CalendarInfo[]> {
  const provider = calendarProvider(link.provider);
  if (!provider) throw new CalendarCallError('connector_off', false);
  return provider.listCalendars(
    calendarCall(db, actor, { connectionId: link.connectionId, features }),
  );
}

/**
 * The link with the calendars of its account. `mayCall: false` (a read-only workspace) asks the
 * vendor nothing: a call writes its record, and may store a refreshed token.
 */
export async function listCalendarLink(
  db: TenantDb,
  actor: Actor,
  options: { features: readonly string[]; mayCall: boolean },
): Promise<CalendarLinkList> {
  const link = await readCalendarLink(db);
  const { connectionId, provider } = link;
  if (!link.signedIn || !options.mayCall || connectionId === null || provider === null) {
    return { ...link, calendars: null };
  }
  try {
    const found = await calendarsOf(db, actor, { connectionId, provider }, options.features);
    return {
      ...link,
      calendars: found.map(({ id, name, primary, canWrite }) => ({ id, name, primary, canWrite })),
    };
  } catch (error) {
    if (!(error instanceof CalendarCallError)) throw error;
    return { ...link, errorCode: CALENDAR_CALL_FAILED, calendars: null };
  }
}

/**
 * One change of the link; the audit row and the event hold the connection and the vendor only.
 * `apply` answers whether the job has something to do now (`schedule.calendars.changed`).
 */
function changeLink(
  db: TenantDb,
  actor: Actor,
  action: 'connect' | 'choose' | 'disconnect',
  link: { connectionId: string; provider: string },
  apply: (tx: TenantWriteTx) => Promise<boolean>,
): Promise<boolean> {
  const { connectionId, provider } = link;
  const name = `schedule.calendars.${action}`;
  return commitChange(db, {
    actor,
    action: name,
    object: { kind: 'schedule_calendar', id: connectionId },
    authorize: async () => {},
    validate: async () => {},
    apply,
    audit: () => ({ connectionId, provider }),
    events: (sync) => [
      { topic: sync ? SCHEDULE_CALENDARS_CHANGED : name, payload: { connectionId } },
    ],
  });
}

/** What the last calendar left in the row: nothing of it counts for another one. */
const CLEARED = `busy_cache = '[]', busy_from = null, busy_until = null, synced_at = null,
  error_code = null, version = schedule_calendars.version + 1, updated_at = now()`;

export interface ConnectCalendarInput {
  connectionId: string;
  /** Who signs in: the finish of the sign-in must come from their session. */
  userId: string;
  /** The tenant host the request came on. */
  host: string;
  features: readonly string[];
}

/**
 * Links a `google_calendar` or `microsoft_calendar` connection of the tenant, in place of any
 * other, and answers the vendor's sign-in URL. The connection that is linked already is only
 * signed in again: its row stays as it is, because the person may leave the vendor's page and the
 * busy time must count meanwhile. If another account signs in, the vendor refuses the kept
 * calendar: the job stores the code and keeps the old busy time until one is chosen.
 *
 * The caller has checked who may. Refusals: `ConnectionNotFoundError`; `ValidationError` at
 * `connectionId` with `oauth_off` (the workspace has no `connectors.oauth`) or
 * `schedule_calendar_connector`; those of `startOAuthFlow`. Nothing is linked then.
 */
export async function connectCalendar(
  db: TenantDb,
  actor: Actor,
  input: ConnectCalendarInput,
): Promise<{ url: string }> {
  const refuse = (code: string) => new ValidationError([{ path: 'connectionId', code }]);
  if (!input.features.includes(OAUTH_FEATURE)) throw refuse('oauth_off');
  const connection = await readConnection(db, input.connectionId);
  if (connection === null) throw new ConnectionNotFoundError();
  const { id: connectionId, connector: provider } = connection;
  if (!calendarProvider(provider)) throw refuse('schedule_calendar_connector');
  const { url } = await startOAuthFlow(db, actor, { ...input, connectionId });
  await changeLink(db, actor, 'connect', { connectionId, provider }, async (tx) => {
    // The connection may have been removed meanwhile.
    if ((await lockConnection(tx, connectionId, 'key share')) === null) {
      throw new ConnectionNotFoundError();
    }
    const linked = await tx.query(
      `insert into tenant.schedule_calendars (tenant_id, connection_id, provider)
       values ($1::uuid, $2::uuid, $3)
       on conflict (tenant_id) do update
         set connection_id = excluded.connection_id, provider = excluded.provider,
             calendar_id = null, time_zone = null, ${CLEARED}
         where (schedule_calendars.connection_id, schedule_calendars.provider)
               is distinct from (excluded.connection_id, excluded.provider)
       returning connection_id`,
      [tx.tenantId, connectionId, provider],
    );
    return linked.length > 0;
  });
  return { url };
}

/**
 * Chooses the calendar whose busy time counts and which gets the events of the bookings: one the
 * vendor lists now and the account may write to. In the same change the coming bookings forget the
 * event they had, because a hold does not say in which calendar it is; the job then writes each
 * into the chosen calendar. Events already in another calendar stay there. Refusals
 * (`ValidationError`): `schedule_calendar_not_connected` and `schedule_calendar_call_failed` (the
 * call's code in `message`) at `calendar`, `schedule_calendar_unknown` at `calendarId`.
 */
export async function chooseCalendar(
  db: TenantDb,
  actor: Actor,
  input: { calendarId: string; features: readonly string[]; now: Date },
): Promise<CalendarLink> {
  const notConnected = () =>
    new ValidationError([{ path: 'calendar', code: 'schedule_calendar_not_connected' }]);
  const row = await readRow(db);
  if (row === null) throw notConnected();
  let calendars: CalendarInfo[];
  try {
    calendars = await calendarsOf(db, actor, row, input.features);
  } catch (error) {
    if (!(error instanceof CalendarCallError)) throw error;
    throw new ValidationError([
      { path: 'calendar', code: CALENDAR_CALL_FAILED, message: error.code },
    ]);
  }
  const chosen = calendars.find((c) => c.id === input.calendarId && c.canWrite);
  if (!chosen) {
    throw new ValidationError([{ path: 'calendarId', code: 'schedule_calendar_unknown' }]);
  }
  const { id, timeZone } = chosen;
  await changeLink(db, actor, 'choose', row, async (tx) => {
    await tx.query('select 1 from tenant.schedule_settings where tenant_id = $1::uuid for update', [
      tx.tenantId,
    ]);
    // Only the connection the calendar was found in: another may have been linked meanwhile.
    const linked = await tx.query(
      `update tenant.schedule_calendars set calendar_id = $3, time_zone = $4, ${CLEARED}
        where tenant_id = $1::uuid and connection_id = $2::uuid
        returning connection_id`,
      [
        tx.tenantId,
        row.connectionId,
        id,
        timeZone !== null && isValidTimeZone(timeZone) ? timeZone : null,
      ],
    );
    if (linked.length === 0) throw notConnected();
    await tx.query(
      `update tenant.schedule_holds set calendar_event_id = null, calendar_error_code = null
        where tenant_id = $1::uuid and state = 'confirmed' and source in ('manual', 'ai')
          and ends_at > $2::timestamptz`,
      [tx.tenantId, input.now.toISOString()],
    );
    return true;
  });
  return readCalendarLink(db);
}

/**
 * Removes the link; the connection, its sign-in and the events in the calendar stay. A tenant
 * without a link changes nothing.
 */
export async function disconnectCalendar(db: TenantDb, actor: Actor): Promise<CalendarLink> {
  const row = await readRow(db);
  if (row !== null) {
    await changeLink(db, actor, 'disconnect', row, async (tx) => {
      // Only the link that was read: one made meanwhile stays.
      await tx.query(
        `delete from tenant.schedule_calendars
          where tenant_id = $1::uuid and connection_id = $2::uuid`,
        [tx.tenantId, row.connectionId],
      );
      return false;
    });
  }
  return readCalendarLink(db);
}
