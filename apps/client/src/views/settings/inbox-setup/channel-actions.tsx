// What an administrator does with a channel: pause, resume, switch off, test and remove. Every
// change names the version of the row it was pressed on and never sends `settings`, which would
// replace them. The answer of an action stands at its row; what took the row away stands above the
// list. One action of a channel at a time.
import { useTranslation } from '@erp/i18n';
import { type OwnCache, ownCache } from '@erp/runtime';
import {
  cn,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@erp/ui';
import { useQueryClient } from '@tanstack/react-query';
import { type RefObject, useEffect, useRef, useState } from 'react';
import { api, errorCode, queryClient } from '../../../api';
import type { Channel } from './kinds';
import { ActionButton } from './parts/action-button';
import { refusalsOf, useErrorText } from './parts/error-text';
import { INBOX_KEY, refreshInbox } from './parts/queries';

export const channelsQuery = () => ({
  queryKey: [...INBOX_KEY, 'channels'],
  queryFn: () => api.inbox.channels.list(),
});

type ChannelList = Awaited<ReturnType<typeof api.inbox.channels.list>>;
type SetStatus = 'active' | 'paused' | 'disabled';
export type Action = 'pause' | 'resume' | 'off' | 'test' | 'remove' | 'aiMode';

export interface Note {
  text: string;
  failed: boolean;
}

const STATUS_OF = { pause: 'paused', resume: 'active', off: 'disabled' } as const;

/**
 * Which status actions a channel takes, the first in the place of pause and resume so that the
 * focus stays on it when one turns into the other. An unverified mailbox takes none.
 */
export function statusActions(status: Channel['status']): ('pause' | 'resume' | 'off')[] {
  switch (status) {
    case 'active':
      return ['pause', 'off'];
    case 'paused':
      return ['resume', 'off'];
    case 'error':
      return ['pause', 'resume', 'off'];
    case 'disabled':
      return ['resume'];
    default:
      return [];
  }
}

const without = <T,>(all: Record<string, T>, id: string): Record<string, T> => {
  const { [id]: _, ...rest } = all;
  return rest;
};

/** The element of a channel's name, or the list's title when the channel is gone. */
const placeOf = (id: string, title: HTMLElement | null) =>
  document.querySelector<HTMLElement>(`[data-channel-name="${CSS.escape(id)}"]`) ?? title;

export function useChannelActions(title: RefObject<HTMLElement | null>) {
  const { t } = useTranslation('channels');
  const errorText = useErrorText();
  const runtime = useQueryClient();
  const [busy, setBusy] = useState<Record<string, Action>>({});
  const [notes, setNotes] = useState<Record<string, Note>>({});
  const [said, setSaid] = useState('');
  const [removing, setRemoving] = useState<Channel | null>(null);
  const flying = useRef(new Set<string>());
  // The button last pressed: should it vanish with the focus on it, the focus goes to its row.
  const pressed = useRef<{ id: string; from: Element } | null>(null);
  // Where the focus goes when the removal's dialog closes.
  const after = useRef<{ id: string; removed: boolean; opener: Element | null } | null>(null);

  useEffect(() => {
    const last = pressed.current;
    if (last === null || last.from.isConnected) return;
    pressed.current = null;
    const held = document.activeElement;
    if (held === null || held === document.body || held === last.from) {
      placeOf(last.id, title.current)?.focus();
    }
  });

  const current = () => queryClient.getQueryData<ChannelList>(channelsQuery().queryKey);
  const put = (cache: OwnCache, change: (items: ChannelList['items']) => ChannelList['items']) =>
    cache.setQueryData<ChannelList>(channelsQuery().queryKey, (list) =>
      list === undefined ? list : { items: change(list.items) },
    );
  const note = (id: string, text: string, failed: boolean) =>
    setNotes((all) => ({ ...all, [id]: { text, failed } }));

  /** The words of a refused action. */
  const refusedText = (error: unknown): string =>
    refusalsOf(error)
      .map(({ code, path }) => {
        // At `aiMode` the plan lacks the AI's replies, not this kind of channel.
        const own =
          code === undefined || path === 'aiMode'
            ? ''
            : t(`list.refused.${code}`, { defaultValue: '' });
        return own === '' ? errorText(code, path) : own;
      })
      .join(' ');

  /** Says why an action failed; what may have changed underneath is read again first. */
  const refused = async (channel: Channel, error: unknown) => {
    const code = errorCode(error);
    const codes = refusalsOf(error).map((r) => r.code);
    const stale = code === 'CONFLICT' || code === 'NOT_FOUND' || codes.includes('feature_off');
    let read = true;
    if (stale) {
      try {
        await queryClient.refetchQueries(
          { queryKey: channelsQuery().queryKey },
          { throwOnError: true },
        );
      } catch {
        read = false;
      }
    }
    const text = code === 'CONFLICT' && read ? t('list.conflictRead') : refusedText(error);
    const there = current()?.items.some((c) => c.id === channel.id) ?? false;
    if (there) note(channel.id, text, true);
    else setSaid(`${channel.name}: ${text}`);
  };

  const run = async (
    channel: Channel,
    action: Action,
    work: (cache: OwnCache) => Promise<void>,
  ) => {
    if (flying.current.has(channel.id)) return;
    // An answer that comes after somebody else signed in is not theirs.
    const cache = ownCache(queryClient);
    flying.current.add(channel.id);
    setBusy((all) => ({ ...all, [channel.id]: action }));
    setNotes((all) => without(all, channel.id));
    setSaid('');
    try {
      await work(cache);
    } catch (error) {
      await refused(channel, error);
    } finally {
      flying.current.delete(channel.id);
      setBusy((all) => without(all, channel.id));
    }
  };

  const press = (channel: Channel) => {
    const from = document.activeElement;
    pressed.current = from === null ? null : { id: channel.id, from };
  };

  return {
    busy,
    notes,
    said,
    removing,

    /** A note at the channel's row, for what was done in a drawer. */
    say(channel: Channel, text: string) {
      note(channel.id, text, false);
    },

    setStatus(channel: Channel, action: 'pause' | 'resume' | 'off') {
      press(channel);
      const status: SetStatus = STATUS_OF[action];
      return run(channel, action, async (cache) => {
        const changed = await api.inbox.channels.update({
          id: channel.id,
          expectedVersion: channel.version,
          status,
        });
        put(cache, (items) => items.map((c) => (c.id === changed.id ? changed : c)));
        note(channel.id, t(`list.done.${action}`), false);
        await refreshInbox(runtime);
      });
    },

    /**
     * What the AI does on the channel, chosen on the AI replies page. Only the channels change: the
     * AI settings, whose form may hold unsaved changes there, are not read again.
     */
    setAiMode(channel: Channel, aiMode: Channel['aiMode']) {
      press(channel);
      return run(channel, 'aiMode', async (cache) => {
        const changed = await api.inbox.channels.update({
          id: channel.id,
          expectedVersion: channel.version,
          aiMode,
        });
        put(cache, (items) => items.map((c) => (c.id === changed.id ? changed : c)));
        note(channel.id, t('ai.channels.saved'), false);
        if (runtime !== queryClient) await runtime.invalidateQueries({ queryKey: INBOX_KEY });
      });
    },

    test(channel: Channel) {
      press(channel);
      return run(channel, 'test', async () => {
        const { ok, code } = await api.inbox.channels.test({ id: channel.id });
        if (ok) {
          note(channel.id, t('list.testPassed'), false);
          return;
        }
        const general = t('list.testFailed', { code: code ?? '' });
        note(channel.id, code ? t(`list.test.${code}`, { defaultValue: general }) : general, true);
      });
    },

    askRemove(channel: Channel) {
      // One action of a channel at a time: the question waits for the one on its way.
      if (flying.current.has(channel.id)) return;
      press(channel);
      after.current = { id: channel.id, removed: false, opener: document.activeElement };
      setRemoving(channel);
    },
    keep() {
      if (removing !== null && !flying.current.has(removing.id)) setRemoving(null);
    },
    remove() {
      if (removing === null) return;
      // The version the question was asked about: what someone else changed while it stood open
      // is a `CONFLICT`, never removed unseen.
      const channel = removing;
      return run(channel, 'remove', async (cache) => {
        try {
          await api.inbox.channels.remove({ id: channel.id, expectedVersion: channel.version });
          if (after.current) after.current.removed = true;
          put(cache, (items) => items.filter((c) => c.id !== channel.id));
          setSaid(t('list.removed', { name: channel.name }));
        } finally {
          setRemoving(null);
        }
        await refreshInbox(runtime);
      });
    },
    /** The focus after the question: the list's title once the row is gone, else the opener. */
    restoreFocus() {
      const to = after.current;
      if (to === null) return;
      const opener = to.opener instanceof HTMLElement && to.opener.isConnected ? to.opener : null;
      (to.removed ? title.current : (opener ?? placeOf(to.id, title.current)))?.focus();
    },
  };
}

export type ChannelActionsState = ReturnType<typeof useChannelActions>;

/** The buttons of one channel and, under them, the answer of the last one. */
export function ChannelActions({
  channel,
  actions,
  readOnlyId,
  onEdit,
  onConsole,
  onToken,
  onTemplates,
}: {
  channel: Channel;
  actions: ChannelActionsState;
  readOnlyId: string | undefined;
  /** Opens the channel's form; absent for a kind that has none. */
  onEdit?: (() => void) | undefined;
  /** Opens the console of a test channel; absent for every other kind. */
  onConsole?: (() => void) | undefined;
  /** Opens "New token" of a Meta channel's connection. */
  onToken?: (() => void) | undefined;
  /** Opens the templates of a WhatsApp channel. */
  onTemplates?: (() => void) | undefined;
}) {
  const { t } = useTranslation('channels');
  const busy = actions.busy[channel.id];
  const note = actions.notes[channel.id];
  const named = (action: string) => t('list.actionNamed', { action, name: channel.name });
  const button = (key: string, action: Action, onClick: () => void) => (
    <ActionButton
      key={key}
      variant="outline"
      size="sm"
      data-action={action}
      aria-label={named(t(`list.actions.${action}`))}
      // One action at a time: while one is on its way the others are off too, not silently deaf.
      working={busy !== undefined}
      workingLabel={busy === action ? t(`list.working.${action}`) : undefined}
      offBecause={readOnlyId}
      onClick={onClick}
    >
      {t(`list.actions.${action}`)}
    </ActionButton>
  );
  return (
    <div data-slot="channel-actions" className="flex min-w-0 flex-col gap-1">
      <div className="flex flex-wrap gap-2">
        {onConsole ? (
          <ActionButton
            variant="outline"
            size="sm"
            data-action="console"
            aria-label={named(t('list.actions.console'))}
            onClick={onConsole}
          >
            {t('list.actions.console')}
          </ActionButton>
        ) : null}
        {onEdit ? (
          <ActionButton
            variant="outline"
            size="sm"
            data-action="edit"
            aria-label={named(t('list.actions.edit'))}
            // A form opened now would hold the version from before that action.
            working={busy !== undefined}
            onClick={onEdit}
          >
            {t('list.actions.edit')}
          </ActionButton>
        ) : null}
        {onTemplates ? (
          <ActionButton
            variant="outline"
            size="sm"
            data-action="templates"
            aria-label={named(t('list.actions.templates'))}
            onClick={onTemplates}
          >
            {t('list.actions.templates')}
          </ActionButton>
        ) : null}
        {onToken ? (
          <ActionButton
            variant="outline"
            size="sm"
            data-action="token"
            aria-label={named(t('list.actions.token'))}
            offBecause={readOnlyId}
            onClick={onToken}
          >
            {t('list.actions.token')}
          </ActionButton>
        ) : null}
        {statusActions(channel.status).map((action, at) =>
          button(
            at === 0 ? 'toggle' : action,
            action,
            () => void actions.setStatus(channel, action),
          ),
        )}
        {button('test', 'test', () => void actions.test(channel))}
        {button('remove', 'remove', () => actions.askRemove(channel))}
      </div>
      <p
        role="status"
        data-slot="channel-said"
        data-failed={note?.failed || undefined}
        className={cn(
          'm-0 text-[13px] break-words whitespace-normal empty:absolute',
          note?.failed && 'text-destructive',
        )}
      >
        {note?.text ?? ''}
      </p>
    </div>
  );
}

/** Asks before a channel is removed, naming it and what is lost. */
export function RemoveChannelDialog({ actions }: { actions: ChannelActionsState }) {
  const { t } = useTranslation('channels');
  const channel = actions.removing;
  // The dialog still fades out once the question is answered: it keeps the words it had.
  const asked = useRef<Channel | null>(null);
  if (channel !== null) asked.current = channel;
  const shown = channel ?? asked.current;
  const working = channel !== null && actions.busy[channel.id] === 'remove';
  return (
    <Dialog open={channel !== null} onOpenChange={(open) => (open ? null : actions.keep())}>
      <DialogContent
        closeLabel={t('common:close')}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          actions.restoreFocus();
        }}
      >
        <DialogHeader>
          <DialogTitle>{t('list.removeTitle', { name: shown?.name ?? '' })}</DialogTitle>
          <DialogDescription>
            {t('list.removeText')}
            {shown?.kind === 'widget' ? ` ${t('list.removeWidget')}` : ''}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <ActionButton variant="outline" working={working} onClick={actions.keep}>
            {t('common:cancel')}
          </ActionButton>
          <ActionButton
            variant="destructive"
            data-action="confirm-remove"
            working={working}
            workingLabel={t('list.working.remove')}
            onClick={() => void actions.remove()}
          >
            {t('list.actions.remove')}
          </ActionButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
