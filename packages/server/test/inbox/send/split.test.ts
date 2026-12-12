// `splitText` (step TINBS09; docs/design/part-36.md D11; QINB.11) and the test channel's transport.
// The split cases are the owner's repository's (`packages/pipeline/src/units.test.ts`, group
// "splitText", see THIRD_PARTY.md), unchanged; the transport cases prove what the send job
// (TINBS18) relies on: every part is recorded with its idempotency key, and a repeated key
// records nothing new.
import { describe, expect, it } from 'vitest';
import { MemoryTestTransport } from '../../../src/inbox/channels/test/transport.ts';
import { splitText } from '../../../src/inbox/send/split.ts';

describe('splitText', () => {
  it('keeps a text that fits as one part, trimmed, and drops an empty one', () => {
    expect(splitText('  Hello there.  ', 100)).toEqual(['Hello there.']);
    expect(splitText('   ', 100)).toEqual([]);
  });

  it('prefers paragraphs, then sentences, then words, and keeps every word in order', () => {
    const text =
      'First paragraph is here.\n\nSecond paragraph has two sentences. This is the second one. ' +
      'And a third sentence that is rather long and keeps going for a while.';
    for (const max of [30, 45, 60, 80, 120]) {
      const parts = splitText(text, max);
      expect(parts.every((part) => part.length <= max && part.length > 0)).toBe(true);
      expect(parts.join(' ').split(/\s+/)).toEqual(text.split(/\s+/));
    }
    expect(splitText(text, 60)[0]).toBe('First paragraph is here.');
    expect(splitText('One sentence here. Another one follows here.', 30)).toEqual([
      'One sentence here.',
      'Another one follows here.',
    ]);
  });

  it('cuts a word that is longer than the limit, and never inside an emoji', () => {
    expect(splitText('a'.repeat(25), 10)).toEqual(['a'.repeat(10), 'a'.repeat(10), 'a'.repeat(5)]);
    const emoji = `${'a'.repeat(9)}😀b`;
    const parts = splitText(emoji, 10);
    expect(parts.join('')).toBe(emoji);
    expect(parts[0]).toBe('a'.repeat(9));
  });

  it('refuses a limit below one', () => {
    expect(() => splitText('x', 0)).toThrow(RangeError);
  });
});

describe('MemoryTestTransport', () => {
  const conversationId = '0190f200-0000-7000-8000-00000000c001';
  const channelId = '0190f200-0000-7000-8000-00000000c002';
  const part = (text: string, idempotencyKey: string) => ({
    channelId,
    conversationId,
    recipientExternalId: 'visitor-1',
    message: { kind: 'text' as const, text },
    idempotencyKey,
    sentByHuman: true,
  });

  it('records each part with its idempotency key; a repeated key records nothing new and answers the first id', async () => {
    const at = new Date('2026-12-10T09:00:00.000Z');
    const transport = new MemoryTestTransport(() => at);
    const first = await transport.deliver(part('Part one', 'inbox.send:m1:0'));
    const second = await transport.deliver(part('Part two', 'inbox.send:m1:1'));
    const again = await transport.deliver(part('Part one', 'inbox.send:m1:0'));
    expect(first.ok && second.ok && again.ok).toBe(true);
    if (!first.ok || !again.ok) return;
    expect(again.externalMessageId).toBe(first.externalMessageId);
    expect(first.sentAt).toBe(at.toISOString());
    expect(transport.attempts).toBe(3);
    expect(transport.deliveries.map((d) => d.idempotencyKey)).toEqual([
      'inbox.send:m1:0',
      'inbox.send:m1:1',
    ]);
    expect(transport.textsFor(conversationId)).toEqual(['Part one', 'Part two']);
    expect(transport.textsFor('0190f200-0000-7000-8000-00000000c009')).toEqual([]);
  });

  it('fails the next deliveries when told to, records nothing for them, then delivers again', async () => {
    const transport = new MemoryTestTransport();
    transport.failNext(1);
    transport.failNext(1, { code: 'window', retryable: false, windowClosed: true });
    const busy = await transport.deliver(part('Hi', 'k1'));
    const closed = await transport.deliver(part('Hi', 'k1'));
    const sent = await transport.deliver(part('Hi', 'k1'));
    expect(busy).toEqual({
      ok: false,
      error: {
        code: '503',
        message: 'Test channel unavailable',
        retryable: true,
        retryAfterSeconds: null,
        windowClosed: false,
      },
    });
    expect(closed.ok ? null : closed.error).toMatchObject({
      code: 'window',
      retryable: false,
      windowClosed: true,
    });
    expect(sent.ok).toBe(true);
    expect(transport.deliveries).toHaveLength(1);
    expect(transport.attempts).toBe(3);
  });

  it('keeps signals and serves the media it holds; an unknown media id throws', async () => {
    const transport = new MemoryTestTransport();
    await transport.signal({
      type: 'typing_on',
      conversationId,
      externalMessageId: null,
      at: '2026-12-10T09:00:00.000Z',
    });
    expect(transport.signals).toHaveLength(1);
    transport.media.set('m-1', { bytes: new Uint8Array([1, 2]), mimeType: 'image/png' });
    await expect(transport.fetchMedia('m-1')).resolves.toMatchObject({ mimeType: 'image/png' });
    await expect(transport.fetchMedia('m-2')).rejects.toThrow('Unknown test media');
  });
});
