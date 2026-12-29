// The settings of a Messenger or Instagram channel's connection that the adapter's code reads
// (docs/design/part-36.md D7; TINB2S05). Ported from the owner's repository
// (`packages/channels/messenger-instagram/src/credentials.ts`, see THIRD_PARTY.md): the account
// ids of the source's `MetaPageConfig`, `PAGE_INBOX_APP_IDS` and the send marker are kept. The
// source's `MetaPageCredentials` (the Page access token) is not ported: the token is the
// `meta_messaging` connection's sealed secret `pageAccessToken`, opened only by `callConnector`
// inside the outgoing-call gate, so no code of the inbox ever holds it. The Page and Instagram
// display names the source kept beside the ids are not ported either (TINB2S10 shows them from
// the connector's `account_check`).
//
// One model for connection and account ids (TINB2S03, TINB2S04, TINB2S05, TINB2S10): the
// connection lives only in `tenant.inbox_channels.connection_id`; `pageId` and
// `instagramAccountId` live in the connection's settings; the channel's `external_id` is the Page
// id (Messenger) or the Instagram account id (Instagram); the channel's own settings repeat no
// account id. Both kinds send through the Page (`/{pageId}/messages`, the connector reads
// `pageId` from the connection's settings).
import { z } from 'zod';
import { GraphId } from '../whatsapp/credentials.ts';

export { GraphId };

/** The settings of a `meta_messaging` connection (the connector's own `settings` fields). */
export const MetaMessagingConnectionSettings = z.object({
  /** The Facebook Page: the Messenger channel's `external_id` and the account of every send. */
  pageId: GraphId,
  /** The Instagram professional account linked to the Page: the Instagram channel's `external_id`. */
  instagramAccountId: GraphId.nullable().optional(),
});
export type MetaMessagingConnectionSettings = z.infer<typeof MetaMessagingConnectionSettings>;

/**
 * The app id the Page inbox (Meta Business Suite, the Pages app) sends with, according to the
 * message_echoes reference ("Starting Graph API v12.0+ ... Facebook Page inbox app id"). The
 * reference prints 26390203743090; the id Meta has long used is 263902037430900. Both are taken
 * as a person replying from Meta's inbox.
 */
export const PAGE_INBOX_APP_IDS: ReadonlySet<string> = new Set([
  '263902037430900',
  '26390203743090',
]);

/**
 * The start of the `metadata` every message we send carries (echoes bring it back): the part's
 * idempotency key, `inbox.send:<message id>:<part>`, is the metadata itself.
 */
export const SEND_METADATA_PREFIX = 'inbox.send:';

/** The platform's Meta app id (`META_APP_ID`); null when it is not set. */
export function metaAppIdFromEnv(
  env: Readonly<Record<string, string | undefined>> = process.env,
): string | null {
  const value = env['META_APP_ID']?.trim() ?? '';
  return value.length > 0 ? value : null;
}
