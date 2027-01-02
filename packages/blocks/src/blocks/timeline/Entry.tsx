// One entry of the timeline: a comment with its replies, an event, or a change of the record. The
// texts people wrote are drawn as text nodes, never as HTML.
import { text as pickText, useTranslation } from '@erp/i18n';
import type { FieldValue as StoredValue } from '@erp/records/model';
import { Button } from '@erp/ui';
import { type ReactNode, useId } from 'react';
import {
  filesKey,
  filesText,
  formatDate,
  formatDateTime,
  type WidgetField,
} from '../../fields/format.ts';
import { FieldValue } from '../../fields/index.ts';
import { useLabels } from '../../hooks.ts';
import { parseBody } from './body.ts';
import { CommentActions } from './CommentActions.tsx';
import type { CommentEntry, Entry, FieldChange, Thread } from './entries.ts';

/** The names of the shown people by id, as `usePeopleNames` gave them. */
export type Names = Readonly<Record<string, string>>;

/**
 * The name of a person: the lookup's, else the one the entry came with. A member without a name
 * is said to have none, never shown by the id; who is no member any more is a former member.
 */
export function useNameOf(names: Names): (id: string | null, given?: string) => string {
  const { t } = useTranslation('records');
  return (id, given) => {
    if (id && Object.hasOwn(names, id)) return names[id] || given || t('user.unnamed');
    return given || t('user.unknown');
  };
}

function When({ at, edited, timeId }: { at: string; edited?: boolean; timeId?: string }) {
  const { t, i18n } = useTranslation('records');
  return (
    <p className="flex flex-wrap gap-x-2 text-xs text-muted-foreground">
      <time id={timeId} dateTime={at}>
        {formatDateTime(at, i18n.language)}
      </time>
      {edited ? <span data-slot="timeline-edited">{t('timeline.edited')}</span> : null}
    </p>
  );
}

function Body({ comment, names }: { comment: CommentEntry; names: Names }) {
  const nameOf = useNameOf(names);
  const given = (id: string) => comment.mentions.find((m) => m.id === id)?.name;
  return (
    // As wide as its text: a body in the other direction stays under its author.
    <div data-slot="timeline-body" dir="auto" className="max-w-full self-start whitespace-pre-wrap">
      {parseBody(comment.body).map((part, i) => {
        if (part.t === 'text') return <span key={i}>{part.text}</span>;
        if (part.t === 'mention') {
          return (
            <strong key={i} data-slot="timeline-mention">
              {'@'}
              <bdi>{nameOf(part.id, given(part.id))}</bdi>
            </strong>
          );
        }
        return (
          <a
            key={i}
            href={part.href}
            // Read from left to right whatever stands before it, so it shows where it leads.
            dir="ltr"
            target="_blank"
            rel="noopener noreferrer nofollow"
            className="underline"
          >
            {part.href}
          </a>
        );
      })}
    </div>
  );
}

/** What a person can do to the shown comments. */
export interface EntryTools {
  /** The editor that is open in the block, if one is. */
  editor: { kind: 'reply' | 'edit'; commentId: string; node: ReactNode } | null;
  /** Whether comments may be answered here. */
  canReply: boolean;
  onReply(comment: CommentEntry): void;
  onEdit(comment: CommentEntry): void;
  onDelete(comment: CommentEntry): void;
  /** A related record was chosen; absent when the page leads to none (`BlockProps.leads`). */
  onOpenRelated: ((recordId: string, typeId: string) => void) | undefined;
}

function Comment({
  comment,
  names,
  alone,
  tools,
}: {
  comment: CommentEntry;
  names: Names;
  /** A reply whose comment does not show above it. */
  alone?: boolean;
  tools: EntryTools;
}) {
  const { t } = useTranslation('records');
  const nameOf = useNameOf(names);
  const authorId = useId();
  const timeId = useId();
  const editing =
    tools.editor?.kind === 'edit' && tools.editor.commentId === comment.id
      ? tools.editor.node
      : null;
  if (comment.deleted) {
    return (
      <>
        <p className="text-muted-foreground">{t('timeline.deleted')}</p>
        <When at={comment.at} />
        {editing}
      </>
    );
  }
  return (
    <>
      <p className="flex flex-wrap items-baseline gap-x-2">
        <bdi id={authorId} className="font-semibold">
          {nameOf(comment.author.id, comment.author.name)}
        </bdi>
        {alone ? (
          <span data-slot="timeline-in-reply" className="text-xs text-muted-foreground">
            {t('timeline.inReply')}
          </span>
        ) : null}
      </p>
      {editing ?? <Body comment={comment} names={names} />}
      <When at={comment.at} edited={comment.editedAt !== null} timeId={timeId} />
      {editing ? null : (
        <CommentActions
          comment={comment}
          author={nameOf(comment.author.id, comment.author.name)}
          authorId={authorId}
          timeId={timeId}
          tools={tools}
        />
      )}
    </>
  );
}

/** A value whose field type `FieldValue` does not draw, as the text it holds. */
function plainText(value: StoredValue): string {
  if (Array.isArray(value)) return value.join(', ');
  return typeof value === 'object' ? JSON.stringify(value) : String(value);
}

/**
 * An old or new value, or the title of a related record. A type nobody here knows yet shows as plain
 * text. An amount stands as it was stored: today's exchange rate says nothing of what it was then.
 */
function Value({ field, value }: { field: WidgetField; value: StoredValue | null }) {
  const { t, i18n } = useTranslation('records');
  const empty = value === null || value === undefined || (Array.isArray(value) && !value.length);
  if (empty) return <FieldValue field={field} value={null} />;
  switch (field.type) {
    case 'text':
    case 'longText':
    case 'email':
    case 'phone':
    case 'url':
    case 'number':
    case 'money':
    case 'date':
    case 'dateTime':
    case 'boolean':
    case 'choice':
    case 'multiChoice':
    case 'reference':
    case 'user':
    case 'orgUnit':
    case 'legalEntity':
      return <FieldValue field={field} value={value} converted={false} />;
    case 'multiReference':
      return (
        <span
          data-slot="field-value"
          data-type={field.type}
          className="inline-flex flex-wrap gap-x-2"
        >
          {(Array.isArray(value) ? value : []).map((id) => (
            <FieldValue key={id} field={{ ...field, type: 'reference' }} value={id} />
          ))}
        </span>
      );
    case 'attachment': {
      const count = Array.isArray(value) ? value.length : 1;
      return (
        <span data-slot="field-value" data-type={field.type}>
          {filesText(t(filesKey(count)), count, i18n.language)}
        </span>
      );
    }
    default:
      return (
        <span data-slot="field-value" data-type={(field as WidgetField).type}>
          {plainText(value)}
        </span>
      );
  }
}

function useFieldName(): (change: FieldChange) => string {
  const { i18n } = useTranslation('records');
  return ({ field }) => pickText(field.name, i18n.language) || field.key;
}

/**
 * The old and the new value of one field, or that they were erased; its name before them when the
 * entry has several.
 */
function ChangedValue({ change, named }: { change: FieldChange; named: boolean }) {
  const { t } = useTranslation('records');
  const nameOf = useFieldName();
  const name = named ? <span className="font-medium">{nameOf(change)}</span> : null;
  if (change.erased) {
    return (
      <li data-field={change.field.id} className="flex flex-wrap items-baseline gap-x-2">
        {name}
        <span data-slot="timeline-erased" className="min-w-0 text-muted-foreground">
          {t('timeline.erased')}
        </span>
      </li>
    );
  }
  return (
    <li data-field={change.field.id} className="flex flex-wrap items-baseline gap-x-2">
      {name}
      <span className="sr-only">{t('timeline.before')}</span>
      <span data-slot="timeline-old" className="min-w-0 text-muted-foreground">
        <Value field={change.field} value={change.old} />
      </span>
      <span aria-hidden="true" className="inline-block rtl:-scale-x-100">
        {'\u2192'}
      </span>
      <span className="sr-only">{t('timeline.after')}</span>
      <span data-slot="timeline-new" className="min-w-0">
        <Value field={change.field} value={change.now} />
      </span>
    </li>
  );
}

/** "A, B and C" in the user's language. */
function listOf(names: string[], lang: string): string {
  try {
    return new Intl.ListFormat(lang, { type: 'conjunction' }).format(names);
  } catch {
    return names.join(', ');
  }
}

function Change({ entry, names }: { entry: Extract<Entry, { kind: 'change' }>; names: Names }) {
  const { t, i18n } = useTranslation('records');
  const nameOf = useNameOf(names);
  const fieldName = useFieldName();
  const { actor, action, fields } = entry;
  const name = actor.staff
    ? t('timeline.actor.staff')
    : actor.system
      ? t('timeline.actor.system')
      : nameOf(actor.userId);
  // The first values of a new record are its details: they are not listed again.
  const changed = action === 'update' ? fields : [];
  // A long text is not drawn, but that it was erased is said.
  const values = changed.filter((c) => c.erased || c.field.type !== 'longText');
  return (
    <>
      <p>
        {changed.length > 0
          ? t('timeline.changed', { name, fields: listOf(changed.map(fieldName), i18n.language) })
          : t(`timeline.record.${action}`, { name })}
      </p>
      {values.length > 0 ? (
        <ul className="flex flex-col gap-0.5">
          {values.map((c) => (
            <ChangedValue key={c.field.id} change={c} named={changed.length > 1} />
          ))}
        </ul>
      ) : null}
      <When at={entry.at} />
    </>
  );
}

/**
 * A related record: its title (else its type's name), its label, and its date. The label is a button
 * where the page opens the record, else plain text.
 */
function Related({
  entry,
  tools,
}: {
  entry: Extract<Entry, { kind: 'related' }>;
  tools: EntryTools;
}) {
  const { t, i18n } = useTranslation('records');
  const { labels } = useLabels(entry.typeId, [entry.recordId]);
  const { date } = entry;
  // The labels of a record made a moment ago may have been asked for before the server had it: until
  // they are asked again the loaded record names itself.
  const name = labels[entry.recordId] || entry.name;
  const { onOpenRelated } = tools;
  return (
    <>
      <p data-slot="timeline-title" className="font-medium">
        {entry.title ? (
          <Value field={entry.title.field} value={entry.title.value} />
        ) : (
          pickText(entry.typeName, i18n.language)
        )}
      </p>
      {onOpenRelated ? (
        <Button
          type="button"
          variant="link"
          data-slot="timeline-open"
          className="h-auto min-h-9 max-w-full justify-start self-start p-0 text-start whitespace-normal"
          onClick={() => onOpenRelated(entry.recordId, entry.typeId)}
        >
          <bdi>{name || t('timeline.open')}</bdi>
        </Button>
      ) : name ? (
        <p data-slot="timeline-label">
          <bdi>{name}</bdi>
        </p>
      ) : null}
      {date.type === 'dateTime' ? (
        <When at={date.value} />
      ) : (
        <p className="text-xs text-muted-foreground">
          <time dateTime={date.value}>{formatDate(date.value, i18n.language)}</time>
        </p>
      )}
    </>
  );
}

function content(entry: Entry, names: Names, alone: boolean, tools: EntryTools): ReactNode {
  switch (entry.kind) {
    case 'comment':
      return <Comment comment={entry.comment} names={names} alone={alone} tools={tools} />;
    case 'event':
      return (
        <>
          <p>{entry.event.text}</p>
          <When at={entry.at} />
        </>
      );
    case 'change':
      return <Change entry={entry} names={names} />;
    case 'related':
      return <Related entry={entry} tools={tools} />;
  }
}

/** A list item: the dot, the entry, and the replies under a comment. */
export function EntryItem({
  thread,
  names,
  tools,
  reply = false,
}: {
  thread: Thread;
  names: Names;
  tools: EntryTools;
  /** The item is a reply under its comment. */
  reply?: boolean;
}) {
  const { entry, replies } = thread;
  const alone = !reply && entry.kind === 'comment' && entry.comment.parentId !== null;
  return (
    <li
      data-slot="timeline-entry"
      data-kind={entry.kind}
      data-entry-id={entry.id}
      // The focus is put here when the comment before this one is deleted.
      tabIndex={-1}
      className="relative flex gap-2.5 rounded-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
    >
      <span aria-hidden="true" className="mt-1.5 size-2 shrink-0 rounded-full bg-chart-1" />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5 text-sm [overflow-wrap:anywhere]">
        {content(entry, names, alone, tools)}
        {replies.length > 0 ? (
          <ul data-slot="timeline-replies" className="mt-2 flex flex-col gap-3">
            {replies.map((r) => (
              <EntryItem
                key={r.id}
                thread={{ entry: r, replies: [] }}
                names={names}
                tools={tools}
                reply
              />
            ))}
          </ul>
        ) : null}
        {/* Under the replies: the new one will stand there. */}
        {tools.editor?.kind === 'reply' && tools.editor.commentId === entry.id
          ? tools.editor.node
          : null}
      </div>
    </li>
  );
}
