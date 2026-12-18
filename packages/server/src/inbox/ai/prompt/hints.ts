// The turn in structured form (TINB3S03, QINB.44). Ported from the owner's Customer-Support
// repository (https://github.com/Abdes77/customer-support, branch claude/autobuild, commit
// 5e75fe36b576617e6b0c1c77781239d5c18196c1, `packages/ai/src/engine/hints.ts`, owner's own code).
// It is never sent to the model: the no-key stand-in and a test's mock model can read it instead
// of parsing the prompt. Changes: reads `TurnInput` and `InboxAiSettings`; the lead-field
// (`LeadFieldSpec`), emergency, routing, photo and follow-up hints are left out, as the parts of
// the situation they came from.
import type { TurnInput } from '../contract.ts';
import type { AfterHoursDirective, TurnPurpose, TurnSituation } from './situation.ts';

export interface ReplyHints {
  readonly purpose: TurnPurpose;
  /** What the customer wrote in the messages this turn answers. */
  readonly customerText: string;
  readonly firstReply: boolean;
  readonly businessName: string;
  readonly botName: string;
  readonly afterHours: AfterHoursDirective;
  readonly maxCharacters: number;
  readonly email: boolean;
}

export function replyHints(
  input: TurnInput,
  situation: TurnSituation,
): { readonly reply: ReplyHints } {
  const { settings } = situation;
  return {
    reply: {
      purpose: situation.purpose,
      customerText: situation.customerText,
      firstReply: situation.firstReply,
      businessName: settings.business.name,
      botName: settings.persona.botName,
      afterHours: situation.afterHours,
      maxCharacters: situation.limits.maxCharacters,
      email: input.channel.capabilities.format === 'email',
    },
  };
}
