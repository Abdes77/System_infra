// The test channel's transport (docs/design/part-36.md D11; autobuild/SPEC.md QINB.11). Ported
// from the owner's repository (`packages/channels/test/src/transport.ts`, see THIRD_PARTY.md).
// There is no provider behind the test channel, so its "delivery" is a call to a transport: the
// send job's tests (TINBS18) inject `MemoryTestTransport` to see the parts sent with their
// idempotency keys (`inbox.send:<message_id>:<part>`) and to make sends fail.
import { newId } from '@erp/db/id';
import type { IsoDateTime, OutboundMessage, SendFailure, SendResult, Uuid } from '../contract.ts';

/** One part the test channel "delivered". */
export interface TestDelivery {
  readonly externalMessageId: string;
  /** The channel (`tenant.inbox_channels.id`) it went out on. */
  readonly channelId: Uuid;
  readonly conversationId: Uuid;
  readonly recipientExternalId: string;
  readonly message: OutboundMessage;
  readonly idempotencyKey: string;
  readonly sentByHuman: boolean;
  readonly deliveredAt: IsoDateTime;
}

/** A typing indicator or read receipt the test channel was asked to show. */
export interface TestSignal {
  readonly type: 'typing_on' | 'typing_off' | 'read';
  readonly conversationId: Uuid;
  readonly externalMessageId: string | null;
  readonly at: IsoDateTime;
}

export interface TestChannelTransport {
  deliver(delivery: Omit<TestDelivery, 'externalMessageId' | 'deliveredAt'>): Promise<SendResult>;
  signal(signal: TestSignal): Promise<void>;
  /** Bytes of a media item the "provider" holds, for `fetchAttachment`. */
  fetchMedia(mediaId: string): Promise<{ readonly bytes: Uint8Array; readonly mimeType: string }>;
}

/** The most deliveries and signals kept; older ones are dropped first. */
const MAX_KEPT = 1000;

/**
 * In-memory transport. Idempotent like a provider that accepts idempotency keys: a second
 * delivery with the same key returns the first one's id and is not recorded again.
 */
export class MemoryTestTransport implements TestChannelTransport {
  readonly deliveries: TestDelivery[] = [];
  readonly signals: TestSignal[] = [];
  readonly media = new Map<string, { bytes: Uint8Array; mimeType: string }>();
  /** Every call to `deliver`, including duplicates and failures. */
  attempts = 0;
  private readonly byKey = new Map<string, string>();
  private readonly failures: SendFailure[] = [];

  constructor(private readonly now: () => Date = () => new Date()) {}

  /** The next `count` deliveries fail with `failure` (default: a retryable 503). */
  failNext(count: number, failure: Partial<SendFailure> = {}): void {
    for (let index = 0; index < count; index += 1) {
      this.failures.push({
        code: '503',
        message: 'Test channel unavailable',
        retryable: true,
        retryAfterSeconds: null,
        windowClosed: false,
        ...failure,
      });
    }
  }

  async deliver(
    delivery: Omit<TestDelivery, 'externalMessageId' | 'deliveredAt'>,
  ): Promise<SendResult> {
    this.attempts += 1;
    const failure = this.failures.shift();
    if (failure !== undefined) return { ok: false, error: failure };
    const deliveredAt = this.now().toISOString();
    const known = this.byKey.get(delivery.idempotencyKey);
    if (known !== undefined) return { ok: true, externalMessageId: known, sentAt: deliveredAt };
    const externalMessageId = `test-out-${newId()}`;
    this.byKey.set(delivery.idempotencyKey, externalMessageId);
    this.deliveries.push({ ...delivery, externalMessageId, deliveredAt });
    if (this.deliveries.length > MAX_KEPT) {
      this.deliveries.splice(0, this.deliveries.length - MAX_KEPT);
    }
    return { ok: true, externalMessageId, sentAt: deliveredAt };
  }

  async signal(signal: TestSignal): Promise<void> {
    this.signals.push(signal);
    if (this.signals.length > MAX_KEPT) this.signals.splice(0, this.signals.length - MAX_KEPT);
  }

  async fetchMedia(mediaId: string): Promise<{ bytes: Uint8Array; mimeType: string }> {
    const item = this.media.get(mediaId);
    // The id is the test's own; no customer data is named.
    if (item === undefined) throw new Error(`Unknown test media: ${mediaId}`);
    return item;
  }

  /** Texts delivered to one conversation, in delivery order. */
  textsFor(conversationId: string): string[] {
    return this.deliveries
      .filter((delivery) => delivery.conversationId === conversationId)
      .map((delivery) =>
        delivery.message.kind === 'text' || delivery.message.kind === 'email'
          ? delivery.message.text
          : `[${delivery.message.kind}]`,
      );
  }
}
