// WhatsApp's account-level webhooks as channel signals (docs/design/part-36.md D7; QINB.24;
// TINB2S04). Ported from the owner's repository (`packages/channels/whatsapp/src/server/
// events.ts` lines 1-60: `REVOKING_EVENTS`, `revokesAccess`; and the account cases of
// `webhook.ts`: template status, account update, quality update; see THIRD_PARTY.md). Only the
// mapping is here: what the inbox does with the signals (the connections of the business account,
// the template rows) is the work of TINB2S06 and TINB2S07; the source's event handler, which wrote
// to its own connection store, is not ported.
//
// These events name the WhatsApp Business Account (the entry's id), not a number, so every signal
// here carries that account id. A `provider_event` holds ids and classifications only, never a
// customer's content or a credential.
import { z } from 'zod';
import type { ChannelSignal } from '../channels/contract.ts';

/**
 * Account events that mean the business took our access away or the account is gone (the
 * `account_update` reference, read 2026-11-12 by the source). DISABLED_UPDATE counts only when
 * its `ban_info.waba_ban_state` is DISABLE: the same event also announces SCHEDULE_FOR_DISABLE
 * and REINSTATE.
 */
const REVOKING_EVENTS: ReadonlySet<string> = new Set([
  'PARTNER_REMOVED',
  'ACCOUNT_DELETED',
  'PARTNER_APP_UNINSTALLED',
]);

/** Whether an `account_update` event (with its ban state, if any) ends our access. */
export function revokesAccess(event: string, banState: string | null): boolean {
  if (REVOKING_EVENTS.has(event)) return true;
  return event === 'DISABLED_UPDATE' && banState === 'DISABLE';
}

/** Template languages arrive as "en-US" in webhooks and "en_US" in the API. */
export function normalizeLanguage(code: string): string {
  return code.replace('-', '_');
}

const OptStr = z.string().optional();

const TemplateStatusValue = z
  .object({
    event: z.string(),
    message_template_id: z.union([z.number(), z.string()]),
    message_template_name: z.string(),
    message_template_language: z.string(),
    message_template_category: OptStr,
    reason: z.string().nullable().optional(),
  })
  .passthrough();

const AccountUpdateValue = z
  .object({
    event: z.string(),
    phone_number: OptStr,
    // DISABLED_UPDATE: DISABLE, SCHEDULE_FOR_DISABLE or REINSTATE.
    ban_info: z.object({ waba_ban_state: OptStr }).passthrough().optional(),
  })
  .passthrough();

const QualityValue = z
  .object({ event: z.string(), display_phone_number: OptStr, current_limit: OptStr })
  .passthrough();

/** The fields of a change this module reads. */
export const ACCOUNT_EVENT_FIELDS = [
  'message_template_status_update',
  'account_update',
  'phone_number_quality_update',
] as const;

/** `record` without its undefined values. */
export function compact(record: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(record).filter(([, value]) => value !== undefined));
}

/** The longest event name of a `provider_event` (the contract's bound). */
const MAX_EVENT = 100;

/**
 * The signals of one account-level change of the business account `businessAccountId`: a
 * `provider_event` (`template_status`, `account_update`, `phone_quality`) as the source passed it
 * on, and for an `account_update` that ends our access also `connection_revoked` (reason the
 * event's name). An unknown field or a value that cannot be read gives none.
 */
export function accountEventSignals(
  field: string,
  value: unknown,
  businessAccountId: string,
  occurredAt: string,
): ChannelSignal[] {
  switch (field) {
    case 'message_template_status_update': {
      const parsed = TemplateStatusValue.safeParse(value);
      if (!parsed.success) return [];
      const v = parsed.data;
      return [
        {
          type: 'provider_event',
          channel: 'whatsapp',
          externalAccountId: businessAccountId,
          event: 'template_status',
          data: compact({
            templateId: String(v.message_template_id),
            name: v.message_template_name,
            language: normalizeLanguage(v.message_template_language),
            status: v.event,
            reason: v.reason ?? undefined,
            category: v.message_template_category,
          }),
          occurredAt,
        },
      ];
    }
    case 'account_update': {
      const parsed = AccountUpdateValue.safeParse(value);
      if (!parsed.success) return [];
      const v = parsed.data;
      const banState = v.ban_info?.waba_ban_state;
      const signals: ChannelSignal[] = [
        {
          type: 'provider_event',
          channel: 'whatsapp',
          externalAccountId: businessAccountId,
          event: 'account_update',
          data: compact({ event: v.event, phoneNumber: v.phone_number, banState }),
          occurredAt,
        },
      ];
      if (revokesAccess(v.event, banState ?? null)) {
        signals.push({
          type: 'connection_revoked',
          channel: 'whatsapp',
          externalAccountId: businessAccountId,
          reason: v.event.slice(0, MAX_EVENT),
          occurredAt,
        });
      }
      return signals;
    }
    case 'phone_number_quality_update': {
      const parsed = QualityValue.safeParse(value);
      if (!parsed.success) return [];
      const v = parsed.data;
      return [
        {
          type: 'provider_event',
          channel: 'whatsapp',
          externalAccountId: businessAccountId,
          event: 'phone_quality',
          data: compact({
            event: v.event,
            displayPhoneNumber: v.display_phone_number,
            currentLimit: v.current_limit,
          }),
          occurredAt,
        },
      ];
    }
    default:
      return [];
  }
}
