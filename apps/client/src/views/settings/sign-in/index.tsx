// `/settings/sign-in`: how people sign in to the workspace (docs/design/part-05.md 4.6). Who may
// read the rules is the server's answer (`signin.policyGet`): rules that were set earlier are there
// without the feature `signin.policy` too, and are then shown as text that can be loosened.
// NOT FROM BLOCKS: the rules have a table of their own with a version, a dry run and a fresh
// sign-in, which the settings registry cannot hold; part 60 converts settings pages.
import { useTranslation } from '@erp/i18n';
import { inAppHref } from '@erp/ui';
import { type QueryClient, useQuery } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { errorCode, meQuery, queryClient } from '../../../api';
import type { PageMe } from '../../../page-chunk';
import { loadFresh } from '../../../page-data';
import { NotFound } from '../../not-found';
import { PageFrame, type PageState } from '../parts/PageFrame';
import { RulesForm } from './Form';
import { KeptRules } from './Kept';
import { prefetchRules, RULES_KEY, rulesQuery } from './queries';

const NETWORK_PAGE = '/settings/network';

/** The route's data loader (`pageChunk`): the fresh rules, for whoever may manage members. */
export async function loadData(me: PageMe, client: QueryClient): Promise<void> {
  if (me.grants.manageMembers !== true) return;
  await loadFresh(RULES_KEY, () => prefetchRules(client));
}

export function SignInRulesPage() {
  const { t } = useTranslation('signin');
  const me = useQuery(meQuery(), queryClient).data;
  const allowed = me?.grants.manageMembers === true;
  const rules = useQuery({ ...rulesQuery(), enabled: allowed }, queryClient);

  if (!me) return null;
  const code = errorCode(rules.error);
  if (!allowed || code === 'NOT_FOUND' || code === 'FORBIDDEN') return <NotFound />;

  const read = rules.data;
  const state: PageState = read
    ? { kind: 'ready' }
    : rules.isError && !rules.isFetching
      ? { kind: 'error', text: t('loadFailed'), onRetry: () => void rules.refetch() }
      : { kind: 'loading' };
  const mayChange = read?.editable === true && me.stage !== 'restricted';
  return (
    <PageFrame title={t('title')} help={t('help')} state={state}>
      <div className="flex flex-col gap-6">
        {me.shell?.settings.some(({ to }) => to === NETWORK_PAGE) ? <Networks /> : null}
        {!read ? null : mayChange ? (
          <RulesForm me={me} read={read} />
        ) : (
          <KeptRules me={me} read={read} />
        )}
      </div>
    </PageFrame>
  );
}

function Networks() {
  const { t } = useTranslation('signin');
  const router = useRouter();
  return (
    <p className="text-sm">
      <a
        href={NETWORK_PAGE}
        className="underline"
        onClick={(event) => {
          if (inAppHref(event) === null) return;
          event.preventDefault();
          router.history.push(NETWORK_PAGE);
        }}
      >
        {t('networks')}
      </a>
    </p>
  );
}
