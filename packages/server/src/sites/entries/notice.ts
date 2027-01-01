// What of the waiting entries an administrator reads in the open notification (track TWS8,
// autobuild/SPEC.md Q45.806). Until there is a screen for them this is where they are seen, and only
// there: it is made for the reader at that moment, with the rights and the entries of that moment,
// and nothing of it is stored or sent. What is quoted are words of strangers, so they are shown as one
// line of plain text each, without what would hide or turn them, and cut.
import type { TenantReadTx } from '@erp/db';
import { formatDateTime } from '@erp/print/format';
import { cutText } from '../../ai/clip.ts';
import type { NotificationReader } from '../../notifications/kinds.ts';
import { notificationText } from '../../notifications/text.ts';
import { readEntryBinding } from './binding.ts';
import { closedTo, openPerson, READ_COLUMNS, type ReadEntry } from './read.ts';
import { ask } from './store.ts';

/**
 * An entry (alias `e`, the workspace `$1`) that waits for a person: a doubtful form, or one with the
 * code of what is missing. One without either is being worked on, and an emptied one has nobody to
 * decide for.
 */
export const WAITS = `e.tenant_id = $1::uuid and e.state = 'received' and e.answers is not null
  and (e.suspect or e.error_code is not null)`;

const SHOWN = 3;
const MESSAGE_MAX = 300;
const LINE_MAX = 200;
const WORDS_MAX = 1_500;

/** What draws nothing or turns the direction of writing; not the joiners, which are letters. */
const UNSEEN =
  /(?!\u200c|\u200d|[\ufe00-\ufe0f])[\p{Cc}\p{Cf}\p{Cs}\p{Default_Ignorable_Code_Point}]/gu;

/** The words of a stranger as one line of at most `max` characters. */
export const plainLine = (text: string, max: number): string =>
  cutText(
    text
      .replace(/[\s\u0085]+/gu, ' ')
      .replace(UNSEEN, '')
      .trim(),
    max,
    '…',
  );

const REASONS: ReadonlySet<string> = new Set(['no_binding', 'lead_refused', 'lead_search']);

async function waitingNow(tx: TenantReadTx): Promise<{ newest: ReadEntry[]; all: number }> {
  const newest = await ask<ReadEntry>(
    tx,
    `select ${READ_COLUMNS} from tenant.site_entries e where ${WAITS}
      order by e.created_at desc, e.id desc limit ${SHOWN}`,
    [tx.tenantId],
  );
  const [counted] = await ask<{ n: number }>(
    tx,
    `select count(*)::int as n from tenant.site_entries e where ${WAITS}`,
    [tx.tenantId],
  );
  return { newest, all: counted?.n ?? 0 };
}

async function make(reader: NotificationReader): Promise<string | null> {
  const { db, grants, features, locale, schema, policy } = reader;
  if (!grants.customize || !features.includes('sites.forms')) return null;
  const { newest, all } = await db.read(waitingNow);
  if (newest.length === 0) return null;
  const text = (key: string, count?: number) =>
    notificationText(`sites.entries_waiting.${key}`, locale, count === undefined ? {} : { count });
  const binding = await readEntryBinding(db, schema);

  const quoted = newest.map((entry) => {
    const why = entry.suspect
      ? 'suspect'
      : REASONS.has(entry.errorCode ?? '')
        ? entry.errorCode
        : 'other';
    const head = [
      `${formatDateTime(entry.at, locale, 'UTC')} UTC`,
      plainLine(entry.page, LINE_MAX),
      text(`why.${why}`),
    ].join(' · ');
    const closed = closedTo({ schema, policy }, binding, entry.typeId);
    // One with a lead is shown by that lead's rules, and here nobody asks them.
    if (closed === 'all' || entry.recordId !== null || entry.answers === null) {
      return [head, text('closed')].join('\n');
    }
    const { name, email, phone } = openPerson(entry.answers.person, closed);
    const person = [name, email, phone].filter((part) => typeof part === 'string' && part !== '');
    const message = entry.answers.items.find(({ kind }) => kind === 'message')?.value;
    return [
      head,
      plainLine(person.join(', '), LINE_MAX),
      typeof message === 'string' ? plainLine(message, MESSAGE_MAX) : '',
    ]
      .filter((line) => line !== '')
      .join('\n');
  });
  const more = all - newest.length;
  return [
    cutText(quoted.join('\n\n'), WORDS_MAX, '…'),
    ...(more > 0 ? [text('more', more)] : []),
    text('how'),
  ].join('\n\n');
}

/** What was made for a reader: several such notifications of one page ask once. */
const made = new WeakMap<NotificationReader, Promise<string | null>>();

/** The newest entries that wait now, or null: none waits, or the reader may not decide about one. */
export function waitingDetail(reader: NotificationReader): Promise<string | null> {
  const known = made.get(reader);
  if (known !== undefined) return known;
  const detail = make(reader);
  made.set(reader, detail);
  return detail;
}
