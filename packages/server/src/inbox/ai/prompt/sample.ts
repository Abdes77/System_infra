// The fixed sample request of the prompt fingerprint (TINB3S04, QINB.43). The source kept it in
// `packages/ai/src/prompt/fingerprint.ts` on its test fixtures (owner's Customer-Support
// repository, https://github.com/Abdes77/customer-support, branch claude/autobuild, commit
// 5e75fe36b576617e6b0c1c77781239d5c18196c1); source code cannot import test fixtures here, so the
// sample lives in source and `test/inbox/ai/fixtures.ts` reuses its business.
//
// Never change it without a reason: its rendering is the fingerprint every turn records in
// `inbox_ai_turns.prompt_version`. A change here changes the fingerprint like a change of the
// rendering code does, and `render.test.ts` then asks for a new render version.

import { CHANNEL_CAPABILITIES } from '../../channels/contract.ts';
import type { TurnHistoryItem, TurnInput } from '../contract.ts';
import { parseAiSettings } from '../settings.ts';

/** The test business: the source's roofing business in Denver. */
export const SAMPLE_BUSINESS = {
  name: 'Summit Roofing Co.',
  description: 'Roof repair and replacement on the west side of the Denver metro.',
  timeZone: 'America/Denver',
} as const;

function item(
  author: TurnHistoryItem['author'],
  channel: TurnHistoryItem['channel'],
  at: string,
  text: string,
): TurnHistoryItem {
  return { direction: author === 'customer' ? 'in' : 'out', author, channel, at, text };
}

/**
 * The sample turn: default settings for the roofing business with one listed price, a lead who
 * wrote by email and then on WhatsApp, two answered exchanges and one new WhatsApp message, on
 * Tuesday, November 10, 2026, 10:00 in Denver (office hours).
 */
export function sampleTurnInput(): TurnInput {
  return {
    trigger: 'inbound_message',
    now: '2026-11-10T17:00:00.000Z',
    channel: { kind: 'whatsapp', capabilities: CHANNEL_CAPABILITIES.whatsapp },
    lead: { name: 'Pat', channels: ['email', 'whatsapp'] },
    history: [
      item(
        'customer',
        'email',
        '2026-11-10T16:40:00.000Z',
        'Hi, my roof is leaking over the kitchen.',
      ),
      item(
        'ai',
        'email',
        '2026-11-10T16:40:20.000Z',
        "I'm Alex, the virtual assistant for Summit Roofing Co. Sorry about the leak! Is water coming in right now?",
      ),
      item('customer', 'whatsapp', '2026-11-10T16:50:00.000Z', 'Texting is easier for me.'),
      item(
        'ai',
        'whatsapp',
        '2026-11-10T16:50:20.000Z',
        'Of course, we can carry on here. Is water coming in right now?',
      ),
    ],
    unanswered: [
      item(
        'customer',
        'whatsapp',
        '2026-11-10T16:59:00.000Z',
        'Not right now, only when it rains. ZIP is 80215.',
      ),
    ],
    settings: parseAiSettings({
      enabled: true,
      business: SAMPLE_BUSINESS,
      prices: [{ label: 'Roof inspection', amountMinor: 14_900, currency: 'USD' }],
      playbook: { trade: 'roofing' },
    }),
    firstReply: false,
  };
}
