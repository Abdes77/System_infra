// Where the AI replies: the main switch, which is part of the page's "Save", and the mode of each
// channel, which is saved at once on its own row at the channel's own version. Before the first
// choice, always in view, stands for whom the AI acts: the server decides that for each message and
// no answer of the API tells it, so the page explains the rule and claims nothing about a mailbox,
// a lead or a sender.
import { useTranslation } from '@erp/i18n';
import { cn } from '@erp/ui';
import { useQuery } from '@tanstack/react-query';
import { useId, useRef } from 'react';
import { queryClient } from '../../../../api';
import { channelsQuery, useChannelActions } from '../channel-actions';
import { CHANNEL_KINDS, type Channel, isInPlan, kindWord } from '../kinds';
import { ActionButton } from '../parts/action-button';
import { AS_LOADED } from '../parts/queries';
import { QueryState } from '../parts/query-state';
import { SwitchField, type TabProps } from './fields';

const MODES = ['off', 'draft', 'auto'] as const satisfies readonly Channel['aiMode'][];

function ChannelMode({
  channel,
  of: { me, readOnlyId },
  actions,
}: {
  channel: Channel;
  of: TabProps;
  actions: ReturnType<typeof useChannelActions>;
}) {
  const { t } = useTranslation('channels');
  const Icon = CHANNEL_KINDS[channel.kind].icon;
  const busy = actions.busy[channel.id] !== undefined;
  const note = actions.notes[channel.id];
  const said = busy ? t('saving') : (note?.text ?? '');
  return (
    <li
      data-channel={channel.id}
      className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b px-4 py-3 last:border-b-0"
    >
      <div className="flex min-w-0 flex-col gap-0.5">
        <span
          tabIndex={-1}
          data-channel-name={channel.id}
          className="text-sm font-bold break-words outline-none focus-visible:underline"
        >
          {channel.name}
        </span>
        <span className="inline-flex items-center gap-2 text-[13px] text-muted-foreground">
          <Icon className="size-4 shrink-0" />
          {t(kindWord(channel.kind))}
        </span>
      </div>
      {isInPlan(channel.kind, me.features) ? (
        <fieldset className="m-0 flex min-w-0 flex-wrap gap-2 border-0 p-0">
          <legend className="sr-only">{t('ai.channels.modeOf', { name: channel.name })}</legend>
          {MODES.map((mode) => (
            <ActionButton
              key={mode}
              variant={channel.aiMode === mode ? 'default' : 'outline'}
              size="sm"
              data-mode={mode}
              aria-pressed={channel.aiMode === mode}
              working={busy}
              offBecause={readOnlyId}
              onClick={() => {
                // While it is not known what is stored, the mode shown may not be the stored one.
                if (channel.aiMode !== mode || note?.unsure) void actions.setAiMode(channel, mode);
              }}
            >
              {t(`list.aiMode.${mode}`)}
            </ActionButton>
          ))}
        </fieldset>
      ) : (
        <p data-slot="not-in-plan" className="m-0 text-[13px] text-muted-foreground">
          {t('list.notInPlan')}
        </p>
      )}
      <p
        role="status"
        data-slot="mode-said"
        data-failed={note?.failed || undefined}
        // As wide as the page once it is out of the flow, so its width comes with its words.
        className={cn(
          'm-0 text-[13px] break-words empty:absolute',
          said !== '' && 'w-full',
          note?.failed && 'text-destructive',
        )}
      >
        {said}
      </p>
    </li>
  );
}

function ForWhom({ channels, meetings }: { channels: readonly Channel[]; meetings: boolean }) {
  const { t } = useTranslation('channels');
  const id = useId();
  const has = (kind: Channel['kind']) => channels.some((channel) => channel.kind === kind);
  const points = [
    'forged',
    ...(meetings ? ['certain'] : []),
    ...(meetings && has('email') ? ['email'] : []),
    ...(meetings && has('widget') ? ['visitor'] : []),
  ];
  return (
    <section aria-labelledby={id} data-slot="for-whom" className="flex max-w-2xl flex-col gap-2">
      <h3 id={id} className="m-0 text-sm font-bold">
        {t('ai.forWhom.title')}
      </h3>
      <ul className="m-0 flex list-disc flex-col gap-2 ps-5 text-sm">
        {points.map((point) => (
          <li key={point} data-point={point}>
            {t(`ai.forWhom.${point}`)}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function OnOffTab(props: TabProps) {
  const { t } = useTranslation('channels');
  const id = useId();
  const title = useRef<HTMLHeadingElement>(null);
  const channels = useQuery({ ...channelsQuery(), ...AS_LOADED }, queryClient);
  const actions = useChannelActions(title);
  const meetings = props.me.features.includes('schedule.core');
  return (
    <div className="flex flex-col gap-6">
      <SwitchField
        of={props}
        name="enabled"
        label={t('ai.enabled.label')}
        help={
          <>
            <span>{t('ai.enabled.help')}</span>
            <span data-slot="main-switch-rule">{t('ai.enabled.rule')}</span>
          </>
        }
      />
      <section aria-labelledby={id} className="flex flex-col gap-3">
        <h2 ref={title} id={id} tabIndex={-1} className="m-0 text-base font-bold outline-none">
          {t('ai.channels.title')}
        </h2>
        <p className="m-0 text-sm text-muted-foreground">{t('ai.channels.help')}</p>
        <dl data-slot="modes" className="m-0 flex max-w-2xl flex-col gap-2 text-sm">
          {MODES.map((mode) => (
            <div key={mode} data-mode-help={mode}>
              <dt className="font-semibold">{t(`list.aiMode.${mode}`)}</dt>
              <dd className="m-0 text-muted-foreground">
                {t(`ai.modes.${mode}`)}
                {meetings && mode !== 'off' ? ` ${t(`ai.modes.${mode}Meetings`)}` : ''}
              </dd>
            </div>
          ))}
        </dl>
        <ForWhom channels={channels.data?.items ?? []} meetings={meetings} />
        <p role="status" data-slot="list-said" className="m-0 text-sm empty:absolute">
          {actions.said}
        </p>
        <QueryState query={channels}>
          {({ items }) =>
            items.length === 0 ? (
              <p data-slot="no-channels" className="m-0 text-sm text-muted-foreground">
                {t('list.empty')}
              </p>
            ) : (
              <ul
                aria-labelledby={id}
                className="m-0 flex list-none flex-col rounded-xl border bg-card p-0 text-card-foreground"
              >
                {items.map((channel) => (
                  <ChannelMode key={channel.id} channel={channel} of={props} actions={actions} />
                ))}
              </ul>
            )
          }
        </QueryState>
      </section>
    </div>
  );
}
