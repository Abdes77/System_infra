// `/settings/access-explain?member=&type=&record=`: what a person may see and do and through which
// role (QU02.7), and, for a record without a person, who can see it (QU02.8). Only with the feature
// `access.explain` and the grant `manageMembers`; the server judges every answer
// (`access.explain`, `access.viewers`), the page says it in words. What is chosen is in the address,
// so back, reload and a sent link work.
import { text, useTranslation } from '@erp/i18n';
import { Label } from '@erp/ui';
import { SELECT_CLASS } from '@erp/ui/page-parts';
import { type QueryClient, useQuery } from '@tanstack/react-query';
import { Link, useRouter, useRouterState } from '@tanstack/react-router';
import { type ReactNode, useId } from 'react';
import { api, configQuery, errorCode, meQuery, queryClient } from '../api';
import { chunkPending, type PageMe } from '../page-chunk';
import { canOpenBuilder, loadFresh } from '../page-data';
import { ActionTable, Rights } from '../views/access/ActionTable';
import { HiddenList, Refusals, RoleCard } from '../views/access/RoleCard';
import { Viewers, viewersQuery } from '../views/access/Viewers';
import {
  type At,
  addressOf,
  type Explanation,
  explainQuery,
  hrefOf,
  labelsQuery,
  type RecordType,
  useConditionNames,
} from '../views/access/words';
import { NotFound } from '../views/not-found';
import { PageFrame, PageStateView } from '../views/settings/parts/PageFrame';

export const entry = 'members';
export const Pending = chunkPending('access', 'explain.loading');

const allows = (me: PageMe) =>
  me.features.includes('access.explain') && me.grants.manageMembers === true;

const membersQuery = () => ({ queryKey: ['members'], queryFn: () => api.members.list() });

/** Without a type in the address, the first type the reader sees. */
const typeOf = (at: At, types: readonly { id: string }[] | undefined) =>
  at.type || (types?.[0]?.id ?? '');

export async function loadData(me: PageMe, client: QueryClient): Promise<void> {
  if (!allows(me)) return;
  const at = addressOf(window.location.search);
  if (!at.member && at.type && at.record) {
    const list = viewersQuery(at.type, at.record);
    await loadFresh(list.queryKey, () => client.prefetchInfiniteQuery(list));
    return;
  }
  const typeId = typeOf(at, client.getQueryData(configQuery().queryKey)?.config.recordTypes);
  const members = membersQuery();
  // Every visit asks anew: a role changed a moment ago is not answered from what was kept before.
  const answer = { ...explainQuery(at.member, typeId, at.record), staleTime: 0 };
  await Promise.all([
    loadFresh(members.queryKey, () => client.prefetchQuery(members)),
    at.member && typeId
      ? loadFresh(answer.queryKey, () => client.prefetchQuery(answer))
      : undefined,
  ]);
}

export default function AccessExplainPage() {
  const me = useQuery(meQuery(), queryClient);
  if (!me.data) return null;
  if (!allows(me.data)) return <NotFound />;
  return <Page me={me.data} />;
}

function Page({ me }: { me: PageMe }) {
  const { t } = useTranslation(['access', 'common']);
  // The configuration the sign-in check put in the app's client: only what the reader sees.
  const config = useQuery(configQuery(), queryClient);
  const search = useRouterState({ select: (s) => s.location.searchStr });
  const at = addressOf(search);
  const listed = !at.member && at.type !== '' && at.record !== '';
  return (
    <PageFrame
      title={t(listed ? 'viewers.title' : 'explain.title')}
      help={t(listed ? 'viewers.help' : 'explain.help')}
      state={
        config.data
          ? { kind: 'ready' }
          : config.isError
            ? { kind: 'error', onRetry: () => void config.refetch() }
            : { kind: 'loading' }
      }
    >
      {config.data ? (
        listed ? (
          <Viewers
            key={`${at.type}/${at.record}`}
            typeId={at.type}
            recordId={at.record}
            config={config.data.config}
            features={me.features}
            selfId={me.user.id}
          />
        ) : (
          <Person at={at} me={me} types={config.data.config.recordTypes} />
        )
      ) : null}
    </PageFrame>
  );
}

/** One person: chosen first, then everything `access.explain` says of them. */
function Person({ at, me, types }: { at: At; me: PageMe; types: readonly RecordType[] }) {
  const { t, i18n } = useTranslation(['access', 'builder', 'common']);
  const router = useRouter();
  const id = useId();
  const lang = i18n.language;
  const typeId = typeOf(at, types);
  const type = types.find((x) => x.id === typeId);

  // What the route's loader read is drawn as it is, an error included (`loadData`).
  const members = useQuery(
    { ...membersQuery(), refetchOnMount: false, retryOnMount: false, retry: false },
    queryClient,
  );
  const asked = at.member !== '' && typeId !== '';
  const explain = useQuery(
    {
      ...explainQuery(at.member, typeId, at.record),
      enabled: asked,
      retryOnMount: false,
      refetchOnWindowFocus: false,
    },
    queryClient,
  );
  const label = useQuery(
    { ...labelsQuery(typeId, [at.record]), enabled: at.record !== '' && typeId !== '' },
    queryClient,
  );

  const codes = [errorCode(members.error), errorCode(explain.error)];
  if (codes.includes('FORBIDDEN')) return <NotFound />;
  // One sentence for a person, a type and a record: it does not say which of them it is.
  const notHere = errorCode(explain.error) === 'NOT_FOUND';

  const go = (next: Partial<At>) => router.history.push(hrefOf({ ...at, ...next }));
  const people = members.data?.members ?? [];
  const known = people.some((m) => m.userId === at.member);

  let content: ReactNode;
  if (!at.member) {
    content = (
      <PageStateView
        state={
          members.data
            ? { kind: 'ready' }
            : members.isError
              ? { kind: 'error', onRetry: () => void members.refetch() }
              : { kind: 'loading' }
        }
      >
        <p className="text-sm text-muted-foreground">{t('explain.pickFirst')}</p>
      </PageStateView>
    );
  } else if (!typeId) {
    content = <p className="text-sm text-muted-foreground">{t('explain.noTypes')}</p>;
  } else if (notHere) {
    content = <p className="text-sm text-muted-foreground">{t('explain.notHere')}</p>;
  } else {
    content = (
      <PageStateView
        state={
          explain.data
            ? { kind: 'ready' }
            : explain.isError
              ? {
                  kind: 'error',
                  text: t('explain.loadFailed'),
                  onRetry: () => void explain.refetch(),
                }
              : { kind: 'loading' }
        }
      >
        {explain.data ? (
          <Answer
            data={explain.data}
            type={type}
            types={types}
            onRecord={at.record !== ''}
            features={me.features}
            canBuild={me.features.includes('builder') && canOpenBuilder(me.grants)}
          />
        ) : null}
      </PageStateView>
    );
  }

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <div className="flex flex-wrap gap-4">
        <div className="flex w-full min-w-0 flex-col gap-1 sm:max-w-sm">
          <Label htmlFor={`${id}-person`}>{t('explain.person')}</Label>
          <select
            id={`${id}-person`}
            className={SELECT_CLASS}
            value={known ? at.member : ''}
            onChange={(event) => go({ member: event.target.value })}
          >
            <option value="">{t('explain.choosePerson')}</option>
            {people.map((m) => (
              <option key={m.userId} value={m.userId}>
                {m.name ? t('explain.namedPerson', { name: m.name, email: m.email }) : m.email}
              </option>
            ))}
          </select>
        </div>
        <div className="flex w-full min-w-0 flex-col gap-1 sm:max-w-sm">
          <Label htmlFor={`${id}-type`}>{t('explain.type')}</Label>
          <select
            id={`${id}-type`}
            className={SELECT_CLASS}
            value={type?.id ?? ''}
            // Another type has other records: the record is left behind.
            onChange={(event) => go({ type: event.target.value, record: '' })}
          >
            {type ? null : <option value="">{t('explain.chooseType')}</option>}
            {types.map((x) => (
              <option key={x.id} value={x.id}>
                {text(x.pluralName, lang)}
              </option>
            ))}
          </select>
        </div>
      </div>
      {at.record && typeId && !notHere ? (
        <div className="flex flex-col gap-1 text-sm">
          <p data-slot="access-record" className="font-semibold wrap-anywhere">
            {t('explain.record', {
              record: label.data
                ? label.data[at.record] || t('explain.thisRecord')
                : label.isError
                  ? t('explain.thisRecord')
                  : t('common:loading'),
            })}
          </p>
          <p>
            <Link
              to={'/settings/access-explain' as string}
              search={{ type: typeId, record: at.record } as never}
              className="underline"
            >
              {t('viewers.title')}
            </Link>
          </p>
        </div>
      ) : null}
      {/* Without the names nothing says whose answer stands below. */}
      {at.member && members.isError && !members.data ? (
        <PageStateView state={{ kind: 'error', onRetry: () => void members.refetch() }} />
      ) : null}
      {content}
    </div>
  );
}

function Answer({
  data,
  type,
  types,
  onRecord,
  features,
  canBuild,
}: {
  data: Explanation;
  type: RecordType | undefined;
  types: readonly RecordType[];
  onRecord: boolean;
  features: readonly string[];
  canBuild: boolean;
}) {
  const { t, i18n } = useTranslation(['access', 'builder']);
  const id = useId();
  const names = useConditionNames(
    type,
    data.roles.flatMap((r) => r.actions),
    features,
  );
  const { total, roles } = data;
  if (roles.length === 0) return <p className="text-sm">{t('explain.noRole')}</p>;
  const read = total.actions.find((a) => a.action === 'read');
  // What no role is refused alone, the roles together may still be: too many ids in one condition.
  const onlyTogether = total.refusals.filter(
    (refused) =>
      !roles.some((r) =>
        r.refusals.some((x) => x.action === refused.action && x.code === refused.code),
      ),
  );
  const typeName = text(type?.pluralName, i18n.language);
  return (
    <div className="flex min-w-0 flex-col gap-6">
      <section aria-labelledby={`${id}-result`} className="flex min-w-0 flex-col gap-3">
        <h2 id={`${id}-result`} className="text-base font-bold">
          {t('explain.result')}
        </h2>
        {read && !read.allow ? <p className="text-sm">{t('explain.noRead')}</p> : null}
        <ActionTable
          total={total}
          roles={roles}
          onRecord={onRecord}
          caption={t('explain.caption', { type: typeName })}
        />
        <Refusals refusals={onlyTogether} together />
        <p className="text-sm text-muted-foreground">{t('explain.notAll')}</p>
        {/* A role's card says what that role hides; another role may show it. */}
        {roles.length > 1 && total.hidden.length > 0 ? (
          <div className="text-sm">
            <h3 className="font-semibold">{t('explain.hiddenInAll')}</h3>
            <HiddenList hidden={total.hidden} type={type} />
          </div>
        ) : null}
      </section>
      <section aria-labelledby={`${id}-rights`} className="flex min-w-0 flex-col gap-3">
        <h2 id={`${id}-rights`} className="text-base font-bold">
          {t('explain.rights')}
        </h2>
        <Rights total={total} roles={roles} />
      </section>
      {roles.map((role) => (
        <RoleCard
          key={role.roleId}
          role={role}
          type={type}
          types={types}
          names={names}
          onRecord={onRecord}
          canBuild={canBuild}
        />
      ))}
    </div>
  );
}
