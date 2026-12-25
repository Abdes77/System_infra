// "Is the inbox ready" (QU18.1): the inbox works only once it is connected to the record types it
// writes to. Ready, not connected yet, or connected to something that no longer fits, in words;
// both of the last two have one button, `inbox.settings.bind`. What that button cannot solve (a
// type or field that is missing or of the wrong type) is named, and holds the button back.
import { useTranslation } from '@erp/i18n';
import { ownCache } from '@erp/runtime';
import { Badge } from '@erp/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useRef, useState } from 'react';
import { queryClient } from '../../../api';
import type { PageMe } from '../../../page-chunk';
import { issuesOf } from '../connections';
import { ActionButton } from './parts/action-button';
import { bindInbox } from './parts/bind-inbox';
import { FailedCall } from './parts/failed-call';
import { AS_LOADED, type InboxSettings, inboxSettingsQuery, refreshInbox } from './parts/queries';
import { QueryState } from './parts/query-state';
import { isReadOnly, ReadOnlyNote } from './parts/read-only';
import { useFocusAfter } from './parts/use-focus-after';
import { useSend } from './parts/use-send';

export type ReadinessState = 'ready' | 'notConnected' | 'stale';
type BindingIssue = InboxSettings['issues'][number];

const STALE = 'inbox_binding_stale';

export function readinessOf({ bound, bindings, issues }: InboxSettings): ReadinessState {
  if (bound) return 'ready';
  return bindings !== null || issues.some((i) => i.code === STALE) ? 'stale' : 'notConnected';
}

/** Whether connecting cannot succeed while this issue stands: all but a binding grown stale. */
export const blocksBinding = (issue: BindingIssue): boolean => issue.code !== STALE;

/**
 * An issue in words. Its key names a type (`lead`) or a type and a field
 * (`inbox_message.conversation`); a key or code the catalog does not know is shown as it is in a
 * general sentence.
 */
export function useIssueText(): (issue: BindingIssue) => string {
  const { t } = useTranslation('channels');
  const known = (key: string) => (/^[\w.]+$/.test(key) ? t(key, { defaultValue: '' }) : '');
  return ({ code, key }) => {
    const [typeKey = '', fieldKey, ...rest] = key.split('.');
    const type = known(`types.${typeKey}`);
    const field = fieldKey === undefined ? undefined : known(`fields.${typeKey}.${fieldKey}`);
    const general = t('readiness.issue.unknown', { key, code });
    if (type === '' || field === '' || rest.length > 0) return general;
    const text = known(`readiness.issue.${code}.${field === undefined ? 'type' : 'field'}`);
    if (text === '') return general;
    return t(`readiness.issue.${code}.${field === undefined ? 'type' : 'field'}`, { type, field });
  };
}

const BADGE = { ready: 'secondary', notConnected: 'outline', stale: 'destructive' } as const;

export function Readiness({ me }: { me: PageMe }) {
  const { t } = useTranslation('channels');
  const issueText = useIssueText();
  const runtime = useQueryClient();
  const query = useQuery({ ...inboxSettingsQuery(), ...AS_LOADED }, queryClient);
  const base = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const [said, setSaid] = useState<'connected' | 'checked' | null>(null);
  const [checking, setChecking] = useState(false);

  const bind = useSend({
    mutationFn: () => bindInbox(),
    onMutate: () => {
      setSaid(null);
      // An answer that comes after somebody else signed in is not theirs.
      return ownCache(queryClient);
    },
    onSuccess: ({ bindings }, _input, cache) => {
      cache.setQueryData<InboxSettings>(inboxSettingsQuery().queryKey, (read) =>
        read === undefined ? read : { ...read, bound: true, bindings, issues: [] },
      );
      setSaid('connected');
    },
    onSettled: () => refreshInbox(runtime),
  });
  // Once connected the button is gone, although the reading again still runs.
  useFocusAfter((bind.working && query.data?.bound !== true) || checking, heading);

  // A stale binding is judged only by the press: the refusal then says what is missing.
  const refused = issuesOf(bind.error).map(({ code, path }) => ({ code, key: path }));
  const readOnly = isReadOnly(me);

  const check = async () => {
    if (checking) return;
    setChecking(true);
    setSaid(null);
    const answer = await query.refetch({ cancelRefetch: false });
    if (!answer.isError) {
      bind.clear();
      setSaid('checked');
    }
    setChecking(false);
  };

  const panel = (settings: InboxSettings) => {
    const state = readinessOf(settings);
    const issues = refused.length > 0 ? refused : settings.issues;
    const blocked = issues.some(blocksBinding);
    const offBecause = readOnly ? `${base}-read-only` : blocked ? `${base}-blocked` : undefined;
    return (
      <section
        aria-labelledby={`${base}-title`}
        data-slot="readiness"
        data-state={state}
        className="flex flex-col gap-3 rounded-xl border bg-card p-4 text-card-foreground"
      >
        <div className="flex flex-wrap items-center gap-2">
          <h2
            ref={heading}
            id={`${base}-title`}
            tabIndex={-1}
            className="m-0 text-base font-bold outline-none"
          >
            {t('readiness.title')}
          </h2>
          <Badge variant={BADGE[state]} data-slot="readiness-state" className="font-semibold">
            {t(`readiness.${state}.state`)}
          </Badge>
        </div>
        <p className="m-0 text-sm text-muted-foreground">{t(`readiness.${state}.text`)}</p>
        {state !== 'ready' ? (
          <>
            {issues.length > 0 ? (
              <ul data-slot="readiness-issues" className="m-0 flex list-disc flex-col gap-1 ps-5">
                {issues.map((issue) => (
                  <li key={`${issue.code} ${issue.key}`} className="text-sm">
                    {issueText(issue)}
                  </li>
                ))}
              </ul>
            ) : null}
            {blocked ? (
              <p
                id={`${base}-blocked`}
                role={refused.length > 0 ? 'alert' : undefined}
                className="m-0 text-sm font-semibold"
              >
                {t('readiness.blocked')}
              </p>
            ) : null}
            {readOnly ? <ReadOnlyNote id={`${base}-read-only`} /> : null}
            {refused.length === 0 ? <FailedCall error={bind.error} /> : null}
            <div className="flex flex-wrap gap-2">
              <ActionButton
                data-slot="bind"
                working={bind.working}
                workingLabel={t('readiness.connecting')}
                offBecause={offBecause}
                onClick={() => bind.send()}
              >
                {t(`readiness.${state}.action`)}
              </ActionButton>
              {blocked ? (
                <ActionButton
                  variant="outline"
                  data-slot="check-again"
                  working={checking}
                  workingLabel={t('readiness.checking')}
                  onClick={() => void check()}
                >
                  {t('readiness.check')}
                </ActionButton>
              ) : null}
            </div>
          </>
        ) : null}
        <p role="status" data-slot="readiness-said" className="m-0 text-sm empty:absolute">
          {said === null ? '' : t(`readiness.${said}`)}
        </p>
      </section>
    );
  };
  return <QueryState query={query}>{panel}</QueryState>;
}
