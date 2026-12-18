// The channel adapters by kind. The built-in adapters are registered once, at the end of this
// module; the ingest and send code look an adapter up by the channel's kind.

import { emailAdapter } from '../email/adapter.ts';
import { instagramAdapter, messengerAdapter } from '../messenger/adapter.ts';
import { inboxText } from '../text.ts';
import { whatsappAdapter } from '../whatsapp/adapter.ts';
import { widgetAdapter } from '../widget/adapter.ts';
import type { ChannelAdapter, ChannelKind } from './contract.ts';
import { testChannelAdapter } from './test/adapter.ts';

const adapters = new Map<ChannelKind, ChannelAdapter>();

/** Registers `adapter` under its kind. A second registration of a kind throws. */
export function registerChannel(adapter: ChannelAdapter): void {
  if (adapters.has(adapter.kind)) {
    throw new Error(inboxText('error.inbox_channel_registered', { kind: adapter.kind }));
  }
  adapters.set(adapter.kind, adapter);
}

/** The adapter of `kind`; throws when none is registered. */
export function channelAdapter(kind: ChannelKind): ChannelAdapter {
  const adapter = adapters.get(kind);
  if (adapter === undefined) {
    throw new Error(inboxText('error.inbox_channel_unknown', { kind }));
  }
  return adapter;
}

/** Test seam: forgets every registered adapter. */
export function resetChannelRegistryForTests(): void {
  adapters.clear();
}

// The built-in adapters.
registerChannel(emailAdapter);
registerChannel(testChannelAdapter);
registerChannel(whatsappAdapter);
registerChannel(messengerAdapter);
registerChannel(instagramAdapter);
registerChannel(widgetAdapter);
