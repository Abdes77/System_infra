// `advertising.details` (Q41.1265, Q41.1215): an admin of the workspace sees what we know about the
// business, with its source, and completes it once. The request path has checked the feature
// `advertising.managed` and the grant `config.edit.workflows` before a handler runs; `set` also asks
// whether the caller is an admin now (`tenantAdmins`), which nobody is by the grant alone. An answer
// is put together member by member, so that nothing of a request, a task or a trade that is not
// named here can reach a customer.
import type { AdvertisingNeed } from '@erp/api-contract';
import { type AdsTask, ValidationError } from '@erp/db';
import {
  type Details,
  followDetails,
  hasAccount,
  missingNow,
  readDetails,
  saveDetails,
} from '../../advertising/managed/details.ts';
import { platformLink } from '../../advertising/managed/links.ts';
import { DETAIL_MEMBERS, type DetailMember } from '../../advertising/managed/members.ts';
import { type RequestRow, readRequests } from '../../advertising/managed/request.ts';
import type { ManagedPlatform } from '../../advertising/managed/rules.ts';
import { taskText, tenantTasks } from '../../advertising/managed/tasks.ts';
import { managedText } from '../../advertising/managed/text.ts';
import { trades } from '../../advertising/managed/trades.ts';
import { tenantContext } from '../../middleware/context.ts';
import { tenantAdmins } from '../../tenant-admins.ts';
import { impl } from '../base.ts';

const platformName = (platform: ManagedPlatform) => managedText(`platform.${platform}`);

/**
 * What a platform never lets anybody change after the account is made:
 * https://developers.google.com/google-ads/api/docs/account-management/create-account
 */
const FIXED_FOREVER = [
  { member: 'time_zone', platforms: ['google'] },
  { member: 'currency', platforms: ['google'] },
] as const;

type NeedCode = AdvertisingNeed['code'];
type Since = (request: RequestRow) => string | null;
const waitsFor =
  (reason: 'details' | 'identity'): Since =>
  (request) =>
    request.reason === reason ? request.reasonSince : null;

/**
 * Since when the tenant is waited for, from the columns of its request: the list of its tasks
 * (`ads_tasks_of`) does not say when one was opened. Null where the request does not tell.
 */
const SINCE: Readonly<Record<NeedCode, Since>> = {
  advertiser_data: waitsFor('details'),
  page_choose: (request) =>
    waitsFor('identity')(request) ?? request.identityMissingAt ?? request.identityChangedAt,
  // `none` with a Page: its owner took back what we had.
  page_access: (request) =>
    request.identityState === 'none' ? request.identityNoneAt : request.identityAskedAt,
  tiktok_link: (request) => request.madeAt,
  verification: (request) => request.madeAt,
  not_possible: (request) => request.barredAt,
  platform_not_possible: () => null,
};
const isNeed = (code: string): code is NeedCode => Object.hasOwn(SINCE, code);

/** The name of the Page we asked to use, where the row still has it. */
function pageNameOf(code: NeedCode, request: RequestRow | undefined): string | null {
  if (code !== 'page_access' && code !== 'tiktok_link') return null;
  const named = request?.identityWanted;
  if (!named || named.id !== request?.identityId) return null;
  return typeof named.name === 'string' ? named.name : null;
}

function needOf(
  { code, platform }: AdsTask,
  requests: readonly RequestRow[],
  missing: DetailMember[],
): AdvertisingNeed[] {
  // What is missing is read now and not from the task: it may have come from another source since.
  if (!isNeed(code) || (code === 'advertiser_data' && missing.length === 0)) return [];
  const own = requests.filter((request) => platform === null || request.platform === platform);
  const request = platform === null ? undefined : own[0];
  const since = own.map(SINCE[code]).filter((at) => at !== null);
  return [
    {
      code,
      text: taskText(code),
      platform,
      platformName: platform && platformName(platform),
      accountId: request?.accountId ?? null,
      missing: code === 'advertiser_data' ? missing : [],
      link: platformLink(code, platform)?.url ?? null,
      pageName: pageNameOf(code, request),
      since: since.sort()[0] ?? null,
      // Written when the customer can ask for a look (TADMS16e).
      lookedAt: null,
      nextLookAt: null,
    },
  ];
}

const membersOf = ({ members }: Details) =>
  Object.fromEntries(
    DETAIL_MEMBERS.map((member) => {
      const { value, source } = members[member];
      const sourceText = source && managedText(`source.${source}`);
      return [member, { label: managedText(`member.${member}`), value, source, sourceText }];
    }),
  ) as Record<
    DetailMember,
    Details['members'][DetailMember] & { label: string; sourceText: string | null }
  >;

export const advertisingManaged = {
  details: {
    get: impl.advertising.details.get.handler(async ({ context }) => {
      const t = tenantContext(context);
      const [details, requests, tasks, admins] = await Promise.all([
        readDetails(t.db),
        readRequests(t.db),
        tenantTasks(t.tenant.id),
        tenantAdmins(t.tenant.id),
      ]);
      const missing = missingNow(details, requests);
      const mayChange = admins.some(({ userId }) => userId === t.user.id);
      return {
        members: membersOf(details),
        trades: trades().map(({ key, label }) => ({ key, label: { ...label } })),
        missing,
        needs: tasks.flatMap((task) => needOf(task, requests, missing)),
        mayChange,
        // Never an email address in place of a name: only `manageMembers` shows those.
        admins: mayChange ? [] : admins.map(({ name }) => name.trim()),
        laterOnly: requests.some(hasAccount),
        fixedForever: FIXED_FOREVER.map(({ member, platforms }) => ({
          member,
          platforms: platforms.map((platform) => ({ platform, name: platformName(platform) })),
        })),
      };
    }),

    set: impl.advertising.details.set.handler(async ({ context, input, errors }) => {
      const now = new Date().toISOString();
      const t = tenantContext(context);
      const admins = await tenantAdmins(t.tenant.id);
      if (!admins.some(({ userId }) => userId === t.user.id)) throw errors.FORBIDDEN();
      const { changed } = await saveDetails(t.db, t.actor, {
        values: input.values,
        // Our staff signed in as this admin (`support.start`): the customer did not say it.
        source: t.actor.staffId === null ? 'tenant' : 'staff',
        now,
      }).catch((error: unknown) => {
        // Names of members and a code; no value.
        if (!(error instanceof ValidationError)) throw error;
        throw errors.VALIDATION({ data: { issues: error.issues } });
      });
      const { missing, laterOnly } = await followDetails(t.db, { changed, now });
      return laterOnly ? { ok: true as const, laterOnly } : { ok: true as const, missing };
    }),
  },
};
