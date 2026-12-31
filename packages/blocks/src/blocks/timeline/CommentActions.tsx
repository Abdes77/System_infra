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
  DropdownMenuPortal,
  DropdownMenuTrigger,
} from '@erp/ui';
import { useId, useRef, useState } from 'react';
import type { TimelineEntry } from '../../hooks.ts';
import { Composer, type ComposerKept, type ComposerState } from './Composer.tsx';
import type { EntryTools, Names } from './Entry.tsx';
import type { CommentEntry } from './entries.ts';
import { EMPTY_DRAFT, fromBody, toBody } from './mentions.ts';

export interface OpenEditor {
  /** Which text it is: a late answer goes to the text that was sent, on the screen or set aside. */
  key: number;
  /** Another for each time it comes on the screen, so that it takes the focus again. */
  shown: number;
  kind: 'reply' | 'edit';
  /** The comment answered or changed, as it was when the editor opened. */
  comment: CommentEntry;
  state: ComposerState;
}

const sameText = (a: string, b: string) => a.replace(/\r\n?/g, '\n') === b.replace(/\r\n?/g, '\n');

/** Whether the person has typed something that is not sent yet. */
export function changed({ kind, comment, state }: OpenEditor): boolean {
  if (kind === 'reply') return state.draft.text.trim() !== '';
  return !sameText(toBody(state.draft), comment.body);
}

/** The names of `names`, and for a member the lookup has not named (yet) the comment's own. */
function namesIn(comment: CommentEntry, names: Names): Names {
  const given = comment.mentions.filter((m) => m.name !== '');
  return { ...Object.fromEntries(given.map((m) => [m.id.toLowerCase(), m.name])), ...names };
}

const slot = (kind: string, commentId: string) => `${kind}:${commentId}`;

export interface Editors {
  open: OpenEditor | null;
  /** The open editor as it is now, for who asks after waiting. */
  current(): OpenEditor | null;
  /** Opens one; an edit starts from the stored body with the names of `names`. */
  start(kind: OpenEditor['kind'], comment: CommentEntry, names: Names): void;
  /** Closes the editor `key`, open or set aside, and forgets what was typed. */
  close(key: number): void;
  /** The composer state of the editor `key`. */
  kept(key: number): ComposerKept;
}

export function useEditors(): Editors {
  const [open, setOpen] = useState<OpenEditor | null>(null);
  const latest = useRef(open);
  latest.current = open;
  const aside = useRef(new Map<string, OpenEditor>());
  const count = useRef(0);
  return {
    open,
    current: () => latest.current,
    start(kind, comment, names) {
      // One that is being sent is kept too: the server may refuse it.
      if (open && changed(open)) aside.current.set(slot(open.kind, open.comment.id), open);
      const again = aside.current.get(slot(kind, comment.id));
      aside.current.delete(slot(kind, comment.id));
      count.current += 1;
      const shown = count.current;
      if (again) {
        setOpen({ ...again, comment, shown });
        return;
      }
      const draft = kind === 'edit' ? fromBody(comment.body, namesIn(comment, names)) : EMPTY_DRAFT;
      const state = { draft, sending: false, refusal: null, posted: false };
      setOpen({ key: shown, shown, kind, comment, state });
    },
    close(key) {
      for (const [at, e] of aside.current) if (e.key === key) aside.current.delete(at);
      setOpen((o) => (o?.key === key ? null : o));
    },
    kept(key) {
      // Only called while `open` is the editor `key`.
      const state = (open as OpenEditor).state;
      return [
        state,
        (next) => {
          const change = (e: OpenEditor): OpenEditor =>
            e.key === key ? { ...e, state: typeof next === 'function' ? next(e.state) : next } : e;
          for (const [at, e] of aside.current) aside.current.set(at, change(e));
          setOpen((o) => o && change(o));
        },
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
  authorId,
  timeId,
  tools,
}: {
  comment: CommentEntry;
  /** The author's name as shown. */
  author: string;
  /** The ids of the elements that show the author and the time. */
  authorId: string;
  timeId: string;
  tools: EntryTools;
}) {
  const { t } = useTranslation('records');
  // A dialog or an editor takes the focus from the menu: it is not given back to its button.
  const chosen = useRef(false);
  const button = useRef<HTMLButtonElement>(null);
  // Each button is named with its comment's author and time: a list of buttons, or a voice command,
  // tells the comments apart.
  const own = useId();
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
          id={`${own}-reply`}
          data-slot="timeline-reply"
          data-comment={comment.id}
          aria-labelledby={`${own}-reply ${authorId} ${timeId}`}
          onClick={() => tools.onReply(comment)}
        >
          {t('timeline.actions.reply')}
        </Button>
      ) : null}
      {comment.mine ? (
        // Not modal, as the menus of the shell: a modal one hides the page from screen readers while
        // its buttons still take the focus (axe `aria-hidden-focus`). A layer over the page takes the
        // press outside instead, so that it presses nothing underneath, nor closes a drawer.
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <Button
              ref={button}
              type="button"
              variant="ghost"
              size="icon"
              id={`${own}-menu`}
              data-slot="timeline-menu"
              data-comment={comment.id}
              aria-label={t('timeline.actions.menu', { name: author })}
              aria-labelledby={`${own}-menu ${timeId}`}
            >
              <span aria-hidden="true">{'\u22EF'}</span>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuPortal>
            <div
              data-slot="timeline-menu-shield"
              aria-hidden="true"
              className="pointer-events-auto fixed inset-0 z-50 touch-none"
            />
          </DropdownMenuPortal>
          <DropdownMenuContent
            align="start"
            // The button has an id of its own, so the menu names it here: Radix points at the id it
            // would have given.
            aria-labelledby={`${own}-menu ${timeId}`}
            onCloseAutoFocus={(e) => {
              e.preventDefault();
              if (!chosen.current) button.current?.focus();
              chosen.current = false;
            }}
          >
            <DropdownMenuItem className="min-h-9" onSelect={choose(tools.onEdit)}>
              {t('timeline.actions.edit')}
            </DropdownMenuItem>
            <DropdownMenuItem
              variant="destructive"
              className="min-h-9"
              onSelect={choose(tools.onDelete)}
            >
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
