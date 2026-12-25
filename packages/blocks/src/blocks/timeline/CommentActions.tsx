// What a person does to a comment of the timeline (QU09.6): "Reply" under a comment of the top
// level, a menu with "Edit" and "Delete" on the own ones, and the editor that answers or changes
// one. One editor is open in the block at most; what was typed into one that another took the
// place of is there again when it is opened again.
import { useTranslation } from '@erp/i18n';
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@erp/ui';
import { useRef, useState } from 'react';
import type { TimelineEntry } from '../../hooks.ts';
import { Composer, type ComposerKept, type ComposerState } from './Composer.tsx';
import type { EntryTools, Names } from './Entry.tsx';
import type { CommentEntry } from './entries.ts';
import { fromBody, toBody } from './mentions.ts';

export interface OpenEditor {
  /** Another for each opening: a late answer for an editor that was closed changes nothing. */
  key: number;
  kind: 'reply' | 'edit';
  /** The comment answered or changed, as it was when the editor opened. */
  comment: CommentEntry;
  state: ComposerState;
}

const sameText = (a: string, b: string) => a.replace(/\r\n?/g, '\n') === b.replace(/\r\n?/g, '\n');

/** Whether the person has typed something that is not sent yet. */
function changed({ kind, comment, state }: OpenEditor): boolean {
  if (kind === 'reply') return state.draft.text.trim() !== '';
  return !sameText(toBody(state.draft), comment.body);
}

const slot = (kind: string, commentId: string) => `${kind}:${commentId}`;

export interface Editors {
  open: OpenEditor | null;
  /** The open editor as it is now, for who asks after waiting. */
  current(): OpenEditor | null;
  /** Opens one; an edit starts from the stored body with the names of `names`. */
  start(kind: OpenEditor['kind'], comment: CommentEntry, names: Names): void;
  /** Closes it and forgets what was typed. */
  close(editor: OpenEditor): void;
  /** The composer state of the editor `key`. */
  kept(key: number): ComposerKept;
}

export function useEditors(): Editors {
  const [open, setOpen] = useState<OpenEditor | null>(null);
  const latest = useRef(open);
  latest.current = open;
  const aside = useRef(new Map<string, ComposerState>());
  const count = useRef(0);
  return {
    open,
    current: () => latest.current,
    start(kind, comment, names) {
      // One that is being sent is not kept: its answer no longer reaches it.
      if (open && changed(open) && !open.state.sending) {
        aside.current.set(slot(open.kind, open.comment.id), open.state);
      }
      const draft = kind === 'edit' ? fromBody(comment.body, names) : { text: '', mentions: [] };
      const state = aside.current.get(slot(kind, comment.id)) ?? {
        draft,
        sending: false,
        refusal: null,
        posted: false,
      };
      count.current += 1;
      setOpen({ key: count.current, kind, comment, state });
    },
    close(editor) {
      aside.current.delete(slot(editor.kind, editor.comment.id));
      setOpen((o) => (o?.key === editor.key ? null : o));
    },
    kept(key) {
      // Only called while `open` is the editor `key`.
      const state = (open as OpenEditor).state;
      return [
        state,
        (next) =>
          setOpen((o) =>
            o?.key === key ? { ...o, state: typeof next === 'function' ? next(o.state) : next } : o,
          ),
      ];
    },
  };
}

/**
 * The loaded timeline with the comment of the open editor in it: when the list no longer has it,
 * it stands at its place as deleted, or, older than all that is loaded, as it was.
 */
export function withTarget(
  loaded: { entries: TimelineEntry[]; hasMore: boolean },
  target: CommentEntry | undefined,
): { entries: TimelineEntry[]; hasMore: boolean } {
  const { entries, hasMore } = loaded;
  if (!target || entries.some((e) => e.id === target.id)) return loaded;
  const found = entries.findIndex((e) => target.at >= e.at);
  const notLoaded = found < 0 && hasMore;
  const at = found < 0 ? entries.length : found;
  const entry = notLoaded ? target : { ...target, body: '', mentions: [], deleted: true };
  return { entries: [...entries.slice(0, at), entry, ...entries.slice(at)], hasMore };
}

export function CommentActions({
  comment,
  author,
  tools,
}: {
  comment: CommentEntry;
  /** The author's name as shown. */
  author: string;
  tools: EntryTools;
}) {
  const { t } = useTranslation('records');
  // A dialog or an editor takes the focus from the menu: it is not given back to its button.
  const chosen = useRef(false);
  if (comment.pending) return null;
  const reply = tools.canReply && comment.parentId === null;
  if (!reply && !comment.mine) return null;
  const choose = (run: (c: CommentEntry) => void) => () => {
    chosen.current = true;
    run(comment);
  };
  return (
    <div data-slot="timeline-actions" className="flex flex-wrap items-center gap-1">
      {reply ? (
        <Button
          type="button"
          variant="ghost"
          data-slot="timeline-reply"
          data-comment={comment.id}
          onClick={() => tools.onReply(comment)}
        >
          {t('timeline.actions.reply')}
        </Button>
      ) : null}
      {comment.mine ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              data-slot="timeline-menu"
              data-comment={comment.id}
              aria-label={t('timeline.actions.menu', { name: author })}
            >
              <span aria-hidden="true">{'\u22EF'}</span>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="start"
            onCloseAutoFocus={(e) => {
              if (chosen.current) e.preventDefault();
              chosen.current = false;
            }}
          >
            <DropdownMenuItem onSelect={choose(tools.onEdit)}>
              {t('timeline.actions.edit')}
            </DropdownMenuItem>
            <DropdownMenuItem variant="destructive" onSelect={choose(tools.onDelete)}>
              {t('timeline.actions.delete')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
    </div>
  );
}

export function CommentEditor({
  editor,
  kept,
  onCancel,
  onReply,
  onEdit,
}: {
  editor: OpenEditor;
  kept: ComposerKept;
  onCancel(): void;
  onReply(body: string): Promise<void>;
  onEdit(body: string): Promise<void>;
}) {
  const { t } = useTranslation('records');
  const edit = editor.kind === 'edit';
  return (
    <div data-slot="timeline-editor" data-kind={editor.kind} className="mt-1">
      <Composer
        autoFocus
        kept={kept}
        label={t(edit ? 'timeline.actions.editLabel' : 'timeline.actions.replyLabel')}
        submitLabel={t(edit ? 'timeline.actions.save' : 'timeline.actions.send')}
        onSubmit={async (body) => {
          // An untouched text is not sent: the server would mark the comment as edited.
          if (!edit) await onReply(body);
          else if (sameText(body, editor.comment.body)) onCancel();
          else await onEdit(body);
        }}
        onCancel={onCancel}
        keepOnEscape={changed(editor)}
      />
    </div>
  );
}
