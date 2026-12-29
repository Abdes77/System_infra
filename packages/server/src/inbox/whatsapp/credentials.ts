// The settings of a WhatsApp channel's connection that the adapter's code reads (docs/design/
// part-36.md D7; TINB2S04). Ported from the owner's repository
// (`packages/channels/whatsapp/src/credentials.ts`, see THIRD_PARTY.md): only the account ids of
// the source's `WhatsAppConfig` and its `GraphId` are kept. The source's `WhatsAppCredentials`
// (the token and the two-step PIN) is not ported: the token is the `whatsapp_cloud` connection's
// sealed secret `accessToken`, opened only by `callConnector` inside the outgoing-call gate, so no
// code of the inbox ever holds it; Embedded Signup (the PIN, the display number and the quality
// rating the source kept beside the ids) is not ported either.
//
// One model for connection and account ids (TINB2S03, TINB2S04, TINB2S05, TINB2S10): the
// connection lives only in `tenant.inbox_channels.connection_id`; the account ids live in the
// connection's settings; the channel's `external_id` equals the connection's `phoneNumberId`, and
// the channel's own settings repeat no account id.
import { z } from 'zod';

/** Graph ids are digits; anything else in a path segment is refused. */
export const GraphId = z.string().regex(/^\d{1,30}$/);
export type GraphId = z.infer<typeof GraphId>;

/** The settings of a `whatsapp_cloud` connection (the connector's own `settings` fields). */
export const WhatsAppConnectionSettings = z.object({
  /** The number's id at Meta: the channel's `external_id` and the account of every send. */
  phoneNumberId: GraphId,
  /** The WhatsApp Business Account the number belongs to: the account of templates and events. */
  businessAccountId: GraphId,
});
export type WhatsAppConnectionSettings = z.infer<typeof WhatsAppConnectionSettings>;
