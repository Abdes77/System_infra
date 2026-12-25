// The channels of the workspace (QU18.2): name, kind, state in words, the last good contact, the
// last error in words, the AI mode, and the actions. A table from 768 px, cards below it. A
// channel whose kind the plan no longer has is listed without actions.
import { TABLE_HEAD_CLASS } from '@erp/blocks';
import { useTranslation } from '@erp/i18n';
import {
  Badge,
  cn,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  useIsMobile,
} from '@erp/ui';
import { useQuery } from '@tanstack/react-query';
import { useId, useRef, useState } from 'react';
import { queryClient } from '../../../api';
import type { PageMe } from '../../../page-chunk';
import { formatWhen } from '../connections';
import { AddChannel } from './add-channel';
import {
  ChannelActions,
  type ChannelActionsState,
  channelsQuery,
  RemoveChannelDialog,
  useChannelActions,
} from './channel-actions';
import { CHANNEL_KINDS, type Channel, form, isInPlan, kindWord } from './kinds';
import { VerifyState } from './mailbox/VerifyState';
import { NewToken } from './meta/NewToken';
import { AS_LOADED, inboxSettingsQuery } from './parts/queries';
import { QueryState } from './parts/query-state';
import { isReadOnly, ReadOnlyNote } from './parts/read-only';
import { Templates } from './templates/Templates';
import { TestConsole } from './test-channel/TestConsole';

const BADGE = {
  active: 'secondary',
  paused: 'outline',
  error: 'destructive',
  disabled: 'outline',
  unverified: 'outline',
} as const;

/**
 * A channel's `lastErrorCode` in words. A mail server's codes are `imap_<code>`, `smtp_<code>` and
 * `mail_host_<code>` (the gate's refusal of the host); a code without words gets the general
 * sentence, which names it.
 */
export function useLastErrorText(): (code: string) => string {
  const { t } = useTranslation('channels');
  const known = (key: string) =>
    /^\w+$/.test(key) ? t(`list.lastError.${key}`, { defaultValue: '' }) : '';
  return (code) => {
    const general = t('list.lastError.unknown', { code });
    const own = known(code);
    if (own !== '') return own;
    const [, side, rest] = /^(imap|smtp|mail_host)_(\w+)$/.exec(code) ?? [];
    if (side === undefined || rest === undefined) return general;
    if (side === 'mail_host') {
      const problem = known(`host_${rest}`);
      return problem !== '' ? problem : t('list.lastError.mail_host', { code });
    }
    const problem = known(rest);
    return problem === '' ? general : t(`list.lastError.${side}`, { problem });
  };
}

interface RowProps {
  channel: Channel;
  me: PageMe;
  actions: ChannelActionsState;
  readOnlyId: string | undefined;
  onEdit: (channel: Channel) => void;
  onConsole: (channel: Channel) => void;
  onToken: (channel: Channel) => void;
  onTemplates: (channel: Channel) => void;
}

function useRow({ channel, me, readOnlyId, onEdit, onConsole, onToken, onTemplates }: RowProps) {
  const { t, i18n } = useTranslation('channels');
  const lastErrorText = useLastErrorText();
  const Icon = CHANNEL_KINDS[channel.kind].icon;
  // The server keeps the last error when a channel is paused, resumed or switched off: there it is
  // past, and must not read as what is wrong now.
  const past = channel.status !== 'error' && channel.status !== 'unverified';
  const inPlan = isInPlan(channel.kind, me.features);
  return {
    inPlan,
    // A mailbox says whether it is proven to be the workspace's (TUI18S04).
    proof:
      channel.kind === 'email' && inPlan ? (
        <VerifyState channel={channel} offBecause={readOnlyId} named />
      ) : null,
    ai: me.features.includes('inbox.ai.reply') ? t(`list.aiMode.${channel.aiMode}`) : null,
    kind: (
      <span data-slot="channel-kind" className="inline-flex items-center gap-2">
        <Icon className="size-4 shrink-0" />
        {t(kindWord(channel.kind))}
      </span>
    ),
    state: (
      <Badge variant={BADGE[channel.status]} data-slot="channel-state" className="font-semibold">
        {t(`list.state.${channel.status}`)}
      </Badge>
    ),
    lastOk: channel.lastOkAt ? formatWhen(channel.lastOkAt, i18n.language) : t('list.never'),
    edit: form(channel.kind) ? () => onEdit(channel) : undefined,
    console: channel.kind === 'test' ? () => onConsole(channel) : undefined,
    token:
      channel.connectionId !== null && me.features.includes('connectors.core')
        ? () => onToken(channel)
        : undefined,
    templates: channel.kind === 'whatsapp' ? () => onTemplates(channel) : undefined,
    lastError:
      channel.lastErrorCode === null ? null : (
        <p
          data-slot="channel-error"
          className={cn(
            'm-0 text-[13px] break-words whitespace-normal',
            past ? 'text-muted-foreground' : 'text-destructive',
          )}
        >
          {past
            ? t('list.pastError', { problem: lastErrorText(channel.lastErrorCode) })
            : lastErrorText(channel.lastErrorCode)}
        </p>
      ),
  };
}

function NotInPlan() {
  const { t } = useTranslation('channels');
  return (
    <p data-slot="not-in-plan" className="m-0 text-[13px] text-muted-foreground">
      {t('list.notInPlan')}
    </p>
  );
}

function ChannelRow(props: RowProps) {
  const row = useRow(props);
  const { channel, actions, readOnlyId } = props;
  return (
    <TableRow data-channel={channel.id}>
      <th scope="row" className="px-3 py-2 text-start align-middle text-sm font-bold">
        <span
          tabIndex={-1}
          data-channel-name={channel.id}
          className="break-words outline-none focus-visible:underline"
        >
          {channel.name}
        </span>
      </th>
      <TableCell className="px-3 text-muted-foreground">{row.kind}</TableCell>
      <TableCell className="min-w-40 px-3 whitespace-normal">
        {row.state}
        {row.lastError}
        {row.proof}
      </TableCell>
      <TableCell className="px-3 text-muted-foreground">{row.lastOk}</TableCell>
      {row.ai === null ? null : (
        <TableCell data-slot="channel-ai" className="px-3 text-muted-foreground">
          {row.ai}
        </TableCell>
      )}
      <TableCell className="px-3 whitespace-normal">
        {row.inPlan ? (
          <ChannelActions
            channel={channel}
            actions={actions}
            readOnlyId={readOnlyId}
            onEdit={row.edit}
            onConsole={row.console}
            onToken={row.token}
            onTemplates={row.templates}
          />
        ) : (
          <NotInPlan />
        )}
      </TableCell>
    </TableRow>
  );
}

function ChannelCard(props: RowProps) {
  const row = useRow(props);
  const { t } = useTranslation('channels');
  const { channel, actions, readOnlyId } = props;
  return (
    <li
      data-channel={channel.id}
      className="flex min-w-0 flex-col gap-1.5 rounded-xl border bg-card px-4 py-3.5 text-card-foreground"
    >
      <div className="flex items-start justify-between gap-2.5">
        <h3
          tabIndex={-1}
          data-channel-name={channel.id}
          className="m-0 min-w-0 text-base font-bold break-words outline-none"
        >
          {channel.name}
        </h3>
        {row.state}
      </div>
      <p className="m-0 text-[13px] text-muted-foreground">{row.kind}</p>
      <p className="m-0 text-[13px] text-muted-foreground">
        {t('list.lastOk')}: {row.lastOk}
      </p>
      {row.ai === null ? null : (
        <p data-slot="channel-ai" className="m-0 text-[13px] text-muted-foreground">
          {t('list.ai')}: {row.ai}
        </p>
      )}
      {row.lastError}
      {row.proof}
      {row.inPlan ? (
        <ChannelActions
          channel={channel}
          actions={actions}
          readOnlyId={readOnlyId}
          onEdit={row.edit}
          onConsole={row.console}
          onToken={row.token}
          onTemplates={row.templates}
        />
      ) : (
        <NotInPlan />
      )}
    </li>
  );
}

export function ChannelList({ me }: { me: PageMe }) {
  const { t } = useTranslation('channels');
  const base = useId();
  const title = useRef<HTMLHeadingElement>(null);
  const phone = useIsMobile();
  const query = useQuery({ ...channelsQuery(), ...AS_LOADED }, queryClient);
  const settings = useQuery({ ...inboxSettingsQuery(), ...AS_LOADED }, queryClient);
  const actions = useChannelActions(title);
  const readOnlyId = isReadOnly(me) ? `${base}-read-only` : undefined;
  // The channel whose form is open, as last seen: the drawer stays when its row is redrawn or gone.
  const [editing, setEditing] = useState<Channel | null>(null);
  const editOpener = useRef<HTMLElement | null>(null);
  const edit = (channel: Channel) => {
    editOpener.current = document.activeElement as HTMLElement | null;
    setEditing(channel);
  };
  const EditForm = editing === null ? undefined : form(editing.kind);
  // The test channel whose console is open, kept like the form's.
  const [testing, setTesting] = useState<Channel | null>(null);
  const consoleOpener = useRef<HTMLElement | null>(null);
  const openConsole = (channel: Channel) => {
    consoleOpener.current = document.activeElement as HTMLElement | null;
    setTesting(channel);
  };

  // "New token" and "Templates", kept like the console.
  const [renewing, setRenewing] = useState<Channel | null>(null);
  const tokenOpener = useRef<HTMLElement | null>(null);
  const openToken = (channel: Channel) => {
    tokenOpener.current = document.activeElement as HTMLElement | null;
    setRenewing(channel);
  };
  const [reading, setReading] = useState<Channel | null>(null);
  const templatesOpener = useRef<HTMLElement | null>(null);
  const openTemplates = (channel: Channel) => {
    templatesOpener.current = document.activeElement as HTMLElement | null;
    setReading(channel);
  };

  const list = (items: Channel[]) => {
    const rows = items.map((channel) => {
      const Row = phone ? ChannelCard : ChannelRow;
      return (
        <Row
          key={channel.id}
          channel={channel}
          me={me}
          actions={actions}
          readOnlyId={readOnlyId}
          onEdit={edit}
          onConsole={openConsole}
          onToken={openToken}
          onTemplates={openTemplates}
        />
      );
    });
    if (items.length === 0) {
      return (
        <p data-slot="no-channels" className="m-0 text-sm text-muted-foreground">
          {t('list.empty')}
        </p>
      );
    }
    if (phone) {
      return (
        <ul aria-labelledby={`${base}-title`} className="m-0 flex list-none flex-col gap-2.5 p-0">
          {rows}
        </ul>
      );
    }
    return (
      <div className="overflow-hidden rounded-xl border bg-card text-card-foreground">
        <Table aria-labelledby={`${base}-title`} className="min-w-180">
          <TableHeader>
            <TableRow>
              <TableHead className={TABLE_HEAD_CLASS}>{t('list.name')}</TableHead>
              <TableHead className={TABLE_HEAD_CLASS}>{t('list.kind')}</TableHead>
              <TableHead className={TABLE_HEAD_CLASS}>{t('list.stateHead')}</TableHead>
              <TableHead className={TABLE_HEAD_CLASS}>{t('list.lastOk')}</TableHead>
              {me.features.includes('inbox.ai.reply') ? (
                <TableHead className={TABLE_HEAD_CLASS}>{t('list.ai')}</TableHead>
              ) : null}
              <TableHead className={TABLE_HEAD_CLASS}>{t('list.actionsHead')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>{rows}</TableBody>
        </Table>
      </div>
    );
  };

  return (
    <section aria-labelledby={`${base}-title`} className="flex flex-col gap-3">
      <h2
        ref={title}
        id={`${base}-title`}
        tabIndex={-1}
        className="m-0 text-base font-bold outline-none"
      >
        {t('list.title')}
      </h2>
      {readOnlyId ? <ReadOnlyNote id={readOnlyId} /> : null}
      <p role="status" data-slot="list-said" className="m-0 text-sm empty:absolute">
        {actions.said}
      </p>
      <QueryState query={query}>
        {({ items }) => (
          <>
            {settings.data === undefined ? null : (
              <AddChannel
                me={me}
                bound={settings.data.bound}
                count={items.length}
                readOnlyId={readOnlyId}
              />
            )}
            {list(items)}
          </>
        )}
      </QueryState>
      <RemoveChannelDialog actions={actions} />
      {editing !== null && EditForm ? (
        <EditForm
          kind={editing.kind}
          channel={editing}
          me={me}
          returnFocus={editOpener}
          onClose={() => setEditing(null)}
        />
      ) : null}
      {testing !== null ? (
        <TestConsole
          channel={testing}
          me={me}
          returnFocus={consoleOpener}
          onClose={() => setTesting(null)}
        />
      ) : null}
      {renewing !== null ? (
        <NewToken
          channel={renewing}
          me={me}
          returnFocus={tokenOpener}
          onSaved={() => actions.say(renewing, t('meta.token.saved'))}
          onClose={() => setRenewing(null)}
        />
      ) : null}
      {reading !== null ? (
        <Templates
          channel={reading}
          me={me}
          returnFocus={templatesOpener}
          onClose={() => setReading(null)}
        />
      ) : null}
    </section>
  );
}
