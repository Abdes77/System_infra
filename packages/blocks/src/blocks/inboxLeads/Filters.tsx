// The filters of the block `inboxLeads`, as chips: the channel, the lead's assignee (a person is
// found by name) and unread only. A filter on a field the member may not see is not offered.
import { useTranslation } from '@erp/i18n';
import { Button, cn, Input } from '@erp/ui';
import { type ReactNode, type Ref, useEffect, useId, useRef, useState } from 'react';
import { hasPeople, usePageScope, usePeople, usePeopleNames } from '../../hooks.ts';
import { channelName } from '../../inbox/channels.tsx';
import type { InboxLeadFilter } from '../../inbox.ts';

function Chip({
  pressed,
  onPress,
  children,
  expanded,
  ref,
}: {
  pressed: boolean;
  onPress(): void;
  children: ReactNode;
  expanded?: boolean;
  ref?: Ref<HTMLButtonElement>;
}) {
  return (
    <Button
      ref={ref}
      type="button"
      variant="outline"
      aria-pressed={pressed}
      aria-expanded={expanded}
      className={cn(
        'h-8 rounded-full bg-card px-3.5 font-semibold max-md:h-11',
        pressed &&
          'border-foreground bg-foreground text-background hover:bg-foreground hover:text-background dark:border-foreground dark:bg-foreground dark:hover:bg-foreground',
      )}
      onClick={onPress}
    >
      {children}
    </Button>
  );
}

function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <fieldset className="flex shrink-0 gap-2 md:shrink md:flex-wrap">
      <legend className="sr-only">{label}</legend>
      {children}
    </fieldset>
  );
}

function PersonSearch({ onPick, onClose }: { onPick(id: string): void; onClose(): void }) {
  const { t } = useTranslation('inbox');
  const { t: tr } = useTranslation('records');
  const [search, setSearch] = useState('');
  const term = search.trim();
  const found = usePeople(term);
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);
  const note =
    term === ''
      ? ''
      : found.status === 'pending'
        ? tr('user.loading')
        : found.status === 'error'
          ? t('loadFailed')
          : found.people.length === 0
            ? tr('user.noMatches')
            : '';
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: Escape from its input or results.
    <div
      className="flex max-w-sm flex-col gap-1 rounded-md border border-border bg-card p-2"
      onKeyDown={(e) => {
        if (e.key === 'Escape') onClose();
      }}
    >
      <label htmlFor={id} className="sr-only">
        {t('list.filter.search')}
      </label>
      <Input
        ref={input}
        id={id}
        type="search"
        autoComplete="off"
        className="max-md:h-11"
        placeholder={t('list.filter.search')}
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
      <div role="status" className="text-muted-foreground text-sm">
        {note}
      </div>
      {term !== '' &&
        found.people.map((person) => (
          <Button
            key={person.id}
            type="button"
            variant="ghost"
            className="justify-start max-md:h-11"
            onClick={() => onPick(person.id)}
          >
            <span dir="auto" className="truncate">
              {person.name || tr('user.unnamed')}
            </span>
          </Button>
        ))}
    </div>
  );
}

export function Filters({
  filter,
  onChange,
  channelKinds,
  byAssignee,
}: {
  filter: InboxLeadFilter;
  onChange(filter: InboxLeadFilter): void;
  /** The channels to choose from; none: no channel filter. */
  channelKinds: readonly string[];
  byAssignee: boolean;
}) {
  const { t } = useTranslation('inbox');
  const me = usePageScope().scope.user.id;
  const { channel, assignee, unreadOnly } = filter;
  const person = typeof assignee === 'string' && assignee !== me ? assignee : null;
  const names = usePeopleNames(person ? [person] : []);
  const [searching, setSearching] = useState(false);
  const personChip = useRef<HTMLButtonElement>(null);

  /** The filter with one part replaced; undefined leaves it out. */
  const set = (part: {
    channel?: string | undefined;
    assignee?: string | null | undefined;
    unreadOnly?: boolean;
  }) => {
    const next = { channel, assignee, unreadOnly, ...part };
    onChange({
      ...(next.channel === undefined ? {} : { channel: next.channel }),
      ...(next.assignee === undefined ? {} : { assignee: next.assignee }),
      ...(next.unreadOnly ? { unreadOnly: true } : {}),
    });
  };
  const assignTo = (value: string | null | undefined) => {
    setSearching(false);
    set({ assignee: value });
  };
  const closeSearch = () => {
    setSearching(false);
    personChip.current?.focus();
  };

  return (
    <div className="flex min-w-0 flex-col gap-2">
      {/* `relative`: the hidden legends scroll with the chips and do not widen the page. */}
      <fieldset className="relative -m-1 flex min-w-0 gap-2 overflow-x-auto p-1 md:flex-wrap">
        <legend className="sr-only">{t('list.filter.label')}</legend>
        {channelKinds.length > 0 && (
          <Group label={t('list.filter.channel')}>
            <Chip pressed={channel === undefined} onPress={() => set({ channel: undefined })}>
              {t('list.filter.allChannels')}
            </Chip>
            {channelKinds.map((kind) => (
              <Chip key={kind} pressed={channel === kind} onPress={() => set({ channel: kind })}>
                {channelName(t, kind)}
              </Chip>
            ))}
          </Group>
        )}
        {byAssignee && (
          <Group label={t('list.filter.assignedTo')}>
            <Chip pressed={assignee === undefined} onPress={() => assignTo(undefined)}>
              {t('list.filter.all')}
            </Chip>
            {me !== null && (
              <Chip pressed={assignee === me} onPress={() => assignTo(me)}>
                {t('list.filter.me')}
              </Chip>
            )}
            <Chip pressed={assignee === null} onPress={() => assignTo(null)}>
              {t('list.filter.nobody')}
            </Chip>
            {hasPeople() && (
              <Chip
                ref={personChip}
                pressed={person !== null}
                expanded={searching}
                onPress={() => setSearching((open) => !open)}
              >
                <span dir="auto" className="max-w-40 truncate">
                  {(person && names[person]) || t('list.filter.person')}
                </span>
              </Chip>
            )}
          </Group>
        )}
        <Chip pressed={unreadOnly === true} onPress={() => set({ unreadOnly: !unreadOnly })}>
          {t('list.filter.unreadOnly')}
        </Chip>
      </fieldset>
      {searching && byAssignee && (
        <PersonSearch
          onClose={closeSearch}
          onPick={(id) => {
            assignTo(id);
            personChip.current?.focus();
          }}
        />
      )}
    </div>
  );
}
