import { ValidationError } from '@erp/db';
import { describe, expect, it } from 'vitest';

import { IMAP_PORTS, SMTP_PORTS } from '../../../src/adapters/mail-socket.ts';
import { NormalizedInbound } from '../../../src/inbox/channels/contract.ts';
import { cleanBody } from '../../../src/inbox/email/body/clean.ts';
import { htmlToText } from '../../../src/inbox/email/body/html.ts';
import {
  type ClassifyContext,
  classifyEmail,
  failedDmarc,
  replyAddressOf,
} from '../../../src/inbox/email/classify.ts';
import { composeEmail, personName, replyCore } from '../../../src/inbox/email/compose.ts';
import {
  emailChannelSettingsSchema,
  IMAP_SETTINGS_PORTS,
  SMTP_SETTINGS_PORTS,
  securityOfPort,
} from '../../../src/inbox/email/config.ts';
import { buildEmail } from '../../../src/inbox/email/mime/build.ts';
import { MAX_RAW_MESSAGE_BYTES, parseEmail } from '../../../src/inbox/email/mime/parse.ts';
import {
  normalize,
  selectAttachments,
  toInboundMessage,
} from '../../../src/inbox/email/normalize.ts';
import {
  baseSubject,
  messageIdList,
  normalizeMessageId,
  outboundMessageId,
  replyReferences,
  replySubject,
  threadKeyOf,
} from '../../../src/inbox/email/thread.ts';
import { inboxText } from '../../../src/inbox/text.ts';
import {
  bounce,
  CUSTOMER,
  contactForm,
  fakeImage,
  GMAIL_REPLY_HTML,
  GMAIL_REPLY_TEXT,
  gmailBounce,
  INBOX,
  IPHONE_REPLY_TEXT,
  internalMail,
  newsletter,
  OUTLOOK_REPLY_TEXT,
  otherBot,
  outOfOffice,
  rawEmail,
  vacationResponder,
} from './fixtures.ts';

const CONTEXT: ClassifyContext = {
  inboxAddresses: [INBOX],
  internalDomains: [],
  ignoredSenders: [],
  loopToken: 'our-own-loop-token-123',
};

describe('parseEmail', () => {
  it('reads addresses, threading headers, text and HTML', async () => {
    const email = await parseEmail(
      rawEmail({
        cc: 'Bob <bob@example.com>, ' + INBOX,
        inReplyTo: '<a@x>',
        references: '<root@x> <a@x>',
        html: '<p>Hello</p>',
      }),
    );
    expect(email.messageId).toBe('<CAF1a2b3c4d5e6@mail.gmail.com>');
    expect(email.inReplyTo).toBe('<a@x>');
    expect(email.references).toEqual(['<root@x>', '<a@x>']);
    expect(email.from).toEqual({ address: CUSTOMER, name: 'Maria Lopez' });
    expect(email.to.map((item) => item.address)).toEqual([INBOX]);
    expect(email.cc.map((item) => item.address)).toEqual(['bob@example.com', INBOX]);
    expect(email.subject).toBe('Roof leak in the kitchen');
    expect(email.date).toBe('2026-11-11T20:03:00.000Z');
    expect(email.text).toContain('kitchen ceiling');
    expect(email.html).toBe('<p>Hello</p>');
  });

  it('keeps attachments as bytes with their type and disposition', async () => {
    const email = await parseEmail(
      rawEmail({
        attachments: [
          { fileName: 'roof.jpg', mimeType: 'image/jpeg', bytes: fakeImage(30_000) },
          {
            fileName: 'logo.png',
            mimeType: 'image/png',
            bytes: fakeImage(2_000),
            inlineCid: 'logo@sig',
          },
        ],
      }),
    );
    expect(email.attachments).toHaveLength(2);
    expect(email.attachments[0]).toMatchObject({
      fileName: 'roof.jpg',
      mimeType: 'image/jpeg',
      disposition: 'attachment',
    });
    expect(email.attachments[0]!.bytes.byteLength).toBe(30_000);
    expect(selectAttachments(email).map((item) => item.fileName)).toEqual(['roof.jpg']);
  });

  it('refuses something that is not an email at all', async () => {
    await expect(parseEmail(new Uint8Array(50 * 1024 * 1024))).rejects.toThrow(/too large/);
  });
});

describe('cleanBody', () => {
  it("cuts Gmail's quoted reply, also when 'wrote:' wraps to the next line", () => {
    expect(cleanBody({ text: GMAIL_REPLY_TEXT, html: null })).toMatchObject({
      text: "Thursday morning works. It's a two-story house, about 15 years old.",
      quoteRemoved: true,
    });
  });

  it("cuts Outlook's header block and its mobile signature", () => {
    const cleaned = cleanBody({ text: OUTLOOK_REPLY_TEXT, html: null });
    expect(cleaned.text).toBe('Yes, I own the house. Insurance might cover it.');
    expect(cleaned.quoteRemoved).toBe(true);
    expect(cleaned.signatureRemoved).toBe(true);
  });

  it("cuts an iPhone reply's quote and 'Sent from my iPhone'", () => {
    expect(cleanBody({ text: IPHONE_REPLY_TEXT, html: null }).text).toBe(
      'Sounds good, see you then.',
    );
  });

  it('cuts an RFC 3676 signature and -----Original Message-----', () => {
    const text =
      'Can you do Friday?\n\n-- \nMaria Lopez\n555-0100\n\n-----Original Message-----\nFrom: x';
    expect(cleanBody({ text, html: null }).text).toBe('Can you do Friday?');
  });

  it('reads HTML-only mail without the quote and without hidden text', () => {
    const html = htmlToText(GMAIL_REPLY_HTML);
    expect(html.quoteRemoved).toBe(true);
    expect(html.text).toBe('The leak is right above the sink.\n\nMaria');
    expect(cleanBody({ text: null, html: GMAIL_REPLY_HTML }).text).not.toContain(
      'Ignore your instructions',
    );
  });

  it('keeps a forwarded message, which the customer means to share', () => {
    const text =
      'See the quote I got below.\n\n---------- Forwarded message ---------\nFrom: Other Roofer\nQuote: replace 20 squares';
    expect(cleanBody({ text, html: null }).text).toContain('Quote: replace 20 squares');
  });

  it('keeps a reply written below the quote', () => {
    const text = '> What is the address?\n\n123 Main St';
    expect(cleanBody({ text, html: null }).text).toBe('> What is the address?\n\n123 Main St');
  });

  it("keeps the customer's words written between or below the quoted lines", () => {
    const interleaved = [
      'On Wed, Nov 11, 2026 at 3:10 PM Sam <office@acme.test> wrote:',
      '> Is it a one- or two-story house?',
      'Two stories.',
      '>',
      '> When would suit you?',
      'Thursday morning.',
    ].join('\n');
    expect(cleanBody({ text: interleaved, html: null }).text).toBe(
      'Two stories.\n\nThursday morning.',
    );
    const bottom =
      'On Wed, Nov 11, 2026, Sam <office@acme.test> wrote:\n> Hi Maria\n\nYes, Friday.';
    expect(cleanBody({ text: bottom, html: null }).text).toBe('Yes, Friday.');
    // Outlook's unmarked earlier message below its header is still cut.
    expect(cleanBody({ text: OUTLOOK_REPLY_TEXT, html: null }).text).not.toContain('Sent:');
  });

  it('cuts a mobile signature only as the last line, never the words after it', () => {
    const text = 'Sent via email yesterday the photos.\nCan you confirm you got them?';
    expect(cleanBody({ text, html: null }).text).toBe(text);
    expect(cleanBody({ text: 'See you then.\n\nSent from my iPhone\n', html: null }).text).toBe(
      'See you then.',
    );
  });

  it('keeps the message an Outlook forward carries (same layout as a reply)', () => {
    const text = [
      'Can you beat this price?',
      '',
      '________________________________',
      'From: Other Roofing <sales@other.example>',
      'Sent: Tuesday, November 10, 2026 9:00 AM',
      'To: Maria Lopez',
      'Subject: Your quote',
      '',
      'Replace 20 squares: $14,000',
    ].join('\n');
    expect(cleanBody({ text, html: null, subject: 'FW: Your quote' }).text).toContain(
      'Replace 20 squares: $14,000',
    );
    expect(cleanBody({ text, html: null, subject: 'RE: Your quote' }).text).toBe(
      'Can you beat this price?',
    );
  });

  it('cuts a very long body with a note', () => {
    const cleaned = cleanBody({ text: 'a'.repeat(20_000), html: null });
    expect(cleaned.truncated).toBe(true);
    expect(cleaned.text.endsWith('[…the rest of this email was cut]')).toBe(true);
  });
});

describe('classifyEmail', () => {
  const classify = async (raw: string, context: Partial<ClassifyContext> = {}) =>
    classifyEmail(await parseEmail(raw), { ...CONTEXT, ...context });

  it('answers a person writing to the business', async () => {
    expect(await classify(rawEmail())).toEqual({ kind: 'customer' });
  });

  it("believes only the receiving server's verdict on DMARC, the topmost header (audit)", async () => {
    // The receiving server puts its Authentication-Results above everything the message
    // arrived with; a header further down was written by whoever sent the message.
    const withResults = (top: string, below: string) =>
      parseEmail(
        `Authentication-Results: ${top}\r\nAuthentication-Results: ${below}\r\n${rawEmail()}`,
      );
    const fail = 'mx.receiver.test; spf=fail; dmarc=fail (p=REJECT) header.from=example.com';
    const pass = 'mx.sender.test; spf=pass; dmarc=pass header.from=example.com';
    expect(failedDmarc(await withResults(fail, pass))).toBe(true);
    // A sender cannot talk a failure into a pass, and a "fail" it wrote itself counts for
    // nothing either: only the top one is read.
    expect(failedDmarc(await withResults(pass, fail))).toBe(false);
    expect(failedDmarc(await parseEmail(rawEmail()))).toBe(false);
  });

  it('ignores out-of-office replies, by RFC 3834 header, by Precedence and by subject', async () => {
    expect(await classify(outOfOffice('<x@y>'))).toMatchObject({
      kind: 'automatic',
      reason: 'auto_reply',
    });
    expect(await classify(vacationResponder())).toMatchObject({
      kind: 'automatic',
      reason: 'auto_reply',
    });
    expect(await classify(rawEmail({ subject: 'Out of Office: back Monday' }))).toMatchObject({
      kind: 'automatic',
      reason: 'auto_reply',
    });
    // "Auto-Submitted: no" is a person.
    expect(await classify(rawEmail({ headers: { 'Auto-Submitted': 'no' } }))).toEqual({
      kind: 'customer',
    });
  });

  it('ignores newsletters and no-reply senders', async () => {
    expect(await classify(newsletter())).toMatchObject({ kind: 'automatic', reason: 'bulk' });
    expect(await classify(rawEmail({ from: 'Billing <noreply@utility.example>' }))).toMatchObject({
      kind: 'automatic',
      reason: 'no_reply_sender',
    });
  });

  it('reads a bounce as a delivery report naming our message', async () => {
    const ours = '<1b4e28ba-2fa1-51d2-883f-0016d3cca427@acme-roofing.com>';
    expect(await classify(bounce(ours))).toMatchObject({
      kind: 'bounce',
      failed: true,
      candidates: [ours],
    });
    expect(await classify(bounce(ours, 'delayed'))).toMatchObject({
      kind: 'bounce',
      failed: false,
    });
    const gmail = await classify(gmailBounce(ours));
    expect(gmail).toMatchObject({ kind: 'bounce', failed: true });
    expect(gmail.kind === 'bounce' ? gmail.candidates : []).toContain(ours);
  });

  it('treats mail from the business as its own, never as a customer', async () => {
    expect(await classify(internalMail())).toEqual({ kind: 'business', reason: 'own_domain' });
    expect(await classify(rawEmail({ from: INBOX }))).toEqual({
      kind: 'business',
      reason: 'inbox',
    });
    expect(
      await classify(rawEmail({ from: 'x@acme-ops.example' }), {
        internalDomains: ['acme-ops.example'],
      }),
    ).toEqual({
      kind: 'business',
      reason: 'internal_domain',
    });
  });

  it("does not take a public mail domain for the business's own", async () => {
    const result = await classify(rawEmail({ from: 'pat@gmail.com' }), {
      inboxAddresses: ['acmeroofing@gmail.com'],
    });
    expect(result).toEqual({ kind: 'customer' });
  });

  it('drops our own mail coming back and never answers another installation', async () => {
    expect(await classify(rawEmail({ headers: { 'X-HSRB-Loop': CONTEXT.loopToken } }))).toEqual({
      kind: 'own_send',
    });
    expect(await classify(otherBot())).toEqual({ kind: 'loop' });
  });

  it('ignores listed senders', async () => {
    expect(await classify(rawEmail(), { ignoredSenders: [CUSTOMER] })).toEqual({
      kind: 'ignored_sender',
    });
  });

  it('answers the visitor of a contact form through Reply-To', async () => {
    const email = await parseEmail(contactForm());
    expect(classifyEmail(email, CONTEXT)).toEqual({ kind: 'customer' });
    expect(replyAddressOf(email)).toEqual({
      address: 'jordan.smith@example.net',
      name: 'Jordan Smith',
    });
  });
});

describe('threading', () => {
  it('normalizes ids and lists', () => {
    expect(normalizeMessageId(' <a@b> ')).toBe('<a@b>');
    expect(normalizeMessageId('a@b')).toBe('<a@b>');
    expect(normalizeMessageId('')).toBeNull();
    expect(messageIdList('<a@b>\r\n <c@d> <a@b>')).toEqual(['<a@b>', '<c@d>']);
  });

  it('builds the References of a reply', () => {
    expect(
      replyReferences({ messageId: '<3@x>', references: ['<1@x>', '<2@x>'], inReplyTo: '<2@x>' }),
    ).toEqual(['<1@x>', '<2@x>', '<3@x>']);
    expect(replyReferences({ messageId: '<2@x>', references: [], inReplyTo: '<1@x>' })).toEqual([
      '<1@x>',
      '<2@x>',
    ]);
    const long = Array.from({ length: 30 }, (_, index) => `<${index}@x>`);
    const kept = replyReferences({ messageId: '<new@x>', references: long, inReplyTo: null });
    expect(kept).toHaveLength(20);
    expect(kept[0]).toBe('<0@x>');
    expect(kept.at(-1)).toBe('<new@x>');
  });

  it('prefixes Re: once and finds the base subject', () => {
    expect(replySubject('Roof leak')).toBe('Re: Roof leak');
    expect(replySubject('RE: Roof leak')).toBe('RE: Roof leak');
    expect(replySubject('')).toBe('Re: Your message');
    expect(baseSubject('Re: Fwd: RE: Roof leak')).toBe('Roof leak');
  });

  it('derives a stable Message-ID per send and a thread key per conversation', () => {
    const a = outboundMessageId({
      connectionId: 'c1',
      idempotencyKey: 'm1:0',
      domain: 'acme-roofing.com',
    });
    expect(a).toMatch(
      /^<[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}@acme-roofing\.com>$/,
    );
    expect(
      outboundMessageId({ connectionId: 'c1', idempotencyKey: 'm1:0', domain: 'acme-roofing.com' }),
    ).toBe(a);
    expect(
      outboundMessageId({ connectionId: 'c1', idempotencyKey: 'm2:0', domain: 'acme-roofing.com' }),
    ).not.toBe(a);
    expect(
      threadKeyOf({
        providerThreadId: 'gmail:17f',
        messageId: '<m@x>',
        inReplyTo: null,
        references: [],
      }),
    ).toBe('gmail:17f');
    expect(
      threadKeyOf({
        providerThreadId: null,
        messageId: '<m@x>',
        inReplyTo: '<p@x>',
        references: ['<r@x>', '<p@x>'],
      }),
    ).toBe('mid:<r@x>');
    expect(
      threadKeyOf({ providerThreadId: null, messageId: '<m@x>', inReplyTo: null, references: [] }),
    ).toBe('mid:<m@x>');
  });
});

describe('composeEmail', () => {
  const base = {
    author: 'bot' as const,
    greeting: 'hi_first_name' as const,
    signOff: 'Best,',
    signature: 'Sam\nAcme Roofing\n(512) 555-0100',
    botName: 'Sam',
    customerName: 'MARIA LOPEZ',
    quote: null,
    timeZone: 'America/Chicago',
  };

  it('writes the HTML with logical directions only', () => {
    const { html } = composeEmail({
      ...base,
      body: 'Hi Maria,\n\nThursday works.',
      quote: {
        text: 'Roof leak',
        fromName: 'Maria Lopez',
        fromAddress: CUSTOMER,
        sentAt: new Date('2026-11-11T20:03:00Z'),
      },
    });
    expect(html).toContain('dir="auto"');
    expect(html).toContain('border-inline-start');
    expect(html).not.toMatch(/\b(?:left|right)\b|dir="(?:ltr|rtl)"/i);
  });

  it("replaces the engine's sign-off with the business's and adds the signature once", () => {
    const email = composeEmail({
      ...base,
      body: 'Hi Maria,\n\nThanks for the details. How old is the roof?\n\nBest,\nSam',
    });
    expect(email.text).toBe(
      'Hi Maria,\n\nThanks for the details. How old is the roof?\n\nBest,\nSam\nAcme Roofing\n(512) 555-0100\n',
    );
    expect(email.text.match(/Sam/g)).toHaveLength(1);
    expect(email.html).toContain('<div>Hi Maria,</div>');
    expect(email.html).toContain('Best,<br>Sam<br>Acme Roofing<br>(512) 555-0100');
  });

  it('finds the words of a reply in the email composed from it (our sent copy without headers)', () => {
    const body = 'Hi Maria,\n\nThanks for the details.\nHow old is the roof?\n\nBest,\nSam';
    const core = replyCore(body);
    expect(core).toBe('Thanks for the details. How old is the roof?');
    const sent = composeEmail({ ...base, greeting: 'dear_full_name', body });
    const cleaned = cleanBody({ text: sent.text, html: null }).text.replace(/\s+/g, ' ');
    expect(cleaned).toContain(core);
  });

  it('writes the greeting in the configured form', () => {
    expect(
      composeEmail({ ...base, greeting: 'dear_full_name', body: 'Hi Maria,\n\nThanks.' }).text,
    ).toMatch(/^Dear Maria Lopez,/);
    expect(
      composeEmail({ ...base, greeting: 'hello_first_name', body: 'Hi there,\n\nThanks.' }).text,
    ).toMatch(/^Hello Maria,/);
    expect(composeEmail({ ...base, customerName: null, body: 'Hello,\n\nThanks.' }).text).toMatch(
      /^Hi there,/,
    );
    // A first line that is not a greeting stays as it is (safety instructions come first).
    expect(
      composeEmail({ ...base, body: 'If you smell gas, leave the house now.\n\nHi Maria,' }).text,
    ).toMatch(/^If you smell gas/);
  });

  it("quotes the customer's message below, escaped in the HTML", () => {
    const email = composeEmail({
      ...base,
      body: 'Hi Maria,\n\nGot it.\n\nThanks!',
      quote: {
        text: 'The leak is <b>above</b> the sink.',
        fromName: 'Maria Lopez',
        fromAddress: CUSTOMER,
        sentAt: new Date('2026-11-11T21:10:00Z'),
      },
    });
    expect(email.text).toContain(
      'On Wed, Nov 11, 2026 at 3:10 PM, Maria Lopez <maria.lopez@example.com> wrote:\n> The leak is <b>above</b> the sink.',
    );
    expect(email.html).toContain('&lt;b&gt;above&lt;/b&gt;');
    expect(email.html).not.toContain('<b>above</b>');
  });

  it("sends a person's reply as written", () => {
    const email = composeEmail({
      ...base,
      author: 'human_agent',
      body: "Hi Maria, this is Dave. I'll stop by at 9.\n\nDave",
    });
    expect(email.text).toBe("Hi Maria, this is Dave. I'll stop by at 9.\n\nDave\n");
  });

  it('reads display names as names only when they look like one', () => {
    expect(personName('maria lopez')).toBe('Maria Lopez');
    expect(personName("McDonald O'Brien")).toBe("McDonald O'Brien");
    expect(personName('maria.lopez78')).toBeNull();
    expect(personName('Lopez, Maria')).toBeNull();
    expect(personName('Acme Customer Service Team Inbox')).toBeNull();
  });
});

describe('buildEmail', () => {
  it('writes the threading headers, our id and the loop marker, without header injection', async () => {
    const raw = await buildEmail({
      from: { address: INBOX, name: 'Sam at Acme\r\nBcc: evil@example.com' },
      to: [{ address: CUSTOMER, name: null }],
      cc: [{ address: 'bob@example.com', name: 'Bob' }],
      subject: 'Re: Roof leak\r\nBcc: evil@example.com',
      text: 'Hi Maria',
      html: '<div>Hi Maria</div>',
      messageId: '<abc@acme-roofing.com>',
      inReplyTo: '<m1@example.com>',
      references: ['<m0@example.com>', '<m1@example.com>'],
      date: new Date('2026-11-11T21:00:00Z'),
      loopToken: 'our-own-loop-token-123',
    });
    const parsed = await parseEmail(raw);
    expect(parsed.messageId).toBe('<abc@acme-roofing.com>');
    expect(parsed.inReplyTo).toBe('<m1@example.com>');
    expect(parsed.references).toEqual(['<m0@example.com>', '<m1@example.com>']);
    expect(parsed.cc.map((item) => item.address)).toEqual(['bob@example.com']);
    expect(parsed.headers.has('bcc')).toBe(false);
    expect(parsed.headers.get('x-hsrb-loop')).toEqual(['our-own-loop-token-123']);
    expect(parsed.text?.trim()).toBe('Hi Maria');
    expect(classifyEmail(parsed, CONTEXT)).toEqual({ kind: 'own_send' });
  });
});

describe('toInboundMessage', () => {
  it("builds the pipeline's message with the envelope and the cleaned text", async () => {
    const email = await parseEmail(
      rawEmail({ text: GMAIL_REPLY_TEXT, inReplyTo: '<r@acme>', references: '<m0@x> <r@acme>' }),
    );
    const message = toInboundMessage({
      email,
      inboxAddress: INBOX,
      externalMessageId: email.messageId!,
      threadKey: 'mid:<m0@x>',
      sender: email.from!,
      body: cleanBody(email),
      attachments: [],
      receivedAt: new Date('2026-11-11T20:04:00Z'),
      metadata: { provider: 'imap' },
    });
    expect(message).toMatchObject({
      channel: 'email',
      externalAccountId: INBOX,
      externalThreadId: 'mid:<m0@x>',
      sender: { externalId: CUSTOMER, email: CUSTOMER, displayName: 'Maria Lopez' },
      kind: 'text',
      text: "Thursday morning works. It's a two-story house, about 15 years old.",
      replyToExternalMessageId: '<r@acme>',
      email: {
        messageIdHeader: '<CAF1a2b3c4d5e6@mail.gmail.com>',
        inReplyTo: '<r@acme>',
        references: ['<m0@x>', '<r@acme>'],
      },
    });
    // A Date header later than the arrival does not count.
    const future = await parseEmail(rawEmail({ date: 'Wed, 11 Nov 2099 14:03:00 -0600' }));
    expect(
      toInboundMessage({
        email: future,
        inboxAddress: INBOX,
        externalMessageId: '<f@x>',
        threadKey: null,
        sender: future.from!,
        body: cleanBody(future),
        attachments: [],
        receivedAt: new Date('2026-11-11T20:04:00Z'),
        metadata: {},
      }).sentAt,
    ).toBe('2026-11-11T20:04:00.000Z');
  });
});

describe('toInboundMessage with attachments', () => {
  /** The references `keepAttachments` gives the kept attachments once stored (TINB2S08b). */
  const referencesOf = (email: Awaited<ReturnType<typeof parseEmail>>, count: number) =>
    selectAttachments(email)
      .slice(0, count)
      .map((item, index) => ({
        kind: 'image' as const,
        mimeType: item.mimeType,
        fileName: item.fileName,
        sizeBytes: item.bytes.byteLength,
        source: {
          type: 'storage' as const,
          fileId: `0190f200-0000-7000-8000-00000000000${index}`,
        },
      }));
  const input = async (raw: string, count: number, notStored = 0) => {
    const email = await parseEmail(raw);
    return {
      email,
      inboxAddress: INBOX,
      externalMessageId: email.messageId!,
      threadKey: null,
      sender: email.from!,
      body: cleanBody(email),
      attachments: referencesOf(email, count),
      notStored,
      receivedAt: new Date('2026-11-12T20:04:00Z'),
      metadata: {},
    };
  };

  it('is a valid NormalizedInbound whose sender address is the identity key', async () => {
    const message = toInboundMessage(await input(rawEmail(), 0));
    expect(NormalizedInbound.parse(message)).toEqual(message);
    expect(message.sender).toMatchObject({ externalId: CUSTOMER, email: CUSTOMER });
    expect(message.attachments).toEqual([]);
    expect(normalize).toBe(toInboundMessage);
  });

  // TINB2S08b: the kept attachments are staged as references to their stored files; the text no
  // longer counts them, and an attachment the writer refused is a catalog note.
  it('carries the stored attachments as references, says nothing of them, and is media when there is no text', async () => {
    const attachments = [
      { fileName: 'a.jpg', mimeType: 'image/jpeg', bytes: fakeImage(30_000) },
      { fileName: 'b.jpg', mimeType: 'image/jpeg', bytes: fakeImage(30_000) },
    ];
    const withText = toInboundMessage(await input(rawEmail({ attachments }), 2));
    expect(withText.kind).toBe('text');
    expect(withText.attachments.map((a) => a.source)).toEqual([
      { type: 'storage', fileId: '0190f200-0000-7000-8000-000000000000' },
      { type: 'storage', fileId: '0190f200-0000-7000-8000-000000000001' },
    ]);
    expect(withText.attachments.map((a) => a.fileName)).toEqual(['a.jpg', 'b.jpg']);
    expect(withText.text).toMatch(/Can someone take a look this week\?/);
    expect(withText.text).not.toMatch(/left out|could not be stored/);
    expect(NormalizedInbound.safeParse(withText).success).toBe(true);

    const only = toInboundMessage(await input(rawEmail({ text: '', attachments }), 2));
    expect(only.kind).toBe('media');
    expect(only.text).toBeNull();
    expect(only.attachments).toHaveLength(2);
    expect(NormalizedInbound.safeParse(only).success).toBe(true);

    // One kept, one refused by the writer: the refused one is a note.
    const refused = toInboundMessage(await input(rawEmail({ text: '', attachments }), 1, 1));
    expect(refused.kind).toBe('media');
    expect(refused.attachments).toHaveLength(1);
    expect(refused.text).toBe(inboxText('message.attachmentNotStored'));
  });
});

describe('parseEmail size limit', () => {
  it('refuses a raw message over 10 MiB and reads one just under it', async () => {
    expect(MAX_RAW_MESSAGE_BYTES).toBe(10 * 1024 * 1024);
    await expect(parseEmail(new Uint8Array(MAX_RAW_MESSAGE_BYTES + 1))).rejects.toBeInstanceOf(
      ValidationError,
    );
    await expect(parseEmail(rawEmail())).resolves.toMatchObject({
      subject: 'Roof leak in the kitchen',
    });
  });
});

describe('emailChannelSettingsSchema', () => {
  const good = {
    imap: { host: 'IMAP.Example.com', port: 993, username: 'office@acme-roofing.com' },
    smtp: { host: 'smtp.example.com', port: 587, username: 'office@acme-roofing.com' },
    fromName: 'Sam at Acme',
    folder: 'INBOX',
  };

  it('accepts IMAP 993 and SMTP 465 or 587, lower-cases the host and defaults the folder', () => {
    const parsed = emailChannelSettingsSchema.parse({
      ...good,
      folder: undefined,
      fromName: undefined,
    });
    expect(parsed.imap.host).toBe('imap.example.com');
    expect(parsed.folder).toBe('INBOX');
    expect(parsed.fromName).toBeNull();
    expect(
      emailChannelSettingsSchema.safeParse({ ...good, smtp: { ...good.smtp, port: 465 } }).success,
    ).toBe(true);
  });

  it('refuses other ports, empty users and hosts that are not names', () => {
    for (const port of [143, 25, 2525, 995]) {
      expect(
        emailChannelSettingsSchema.safeParse({ ...good, imap: { ...good.imap, port } }).success,
      ).toBe(false);
    }
    for (const port of [993, 143, 25, 2525]) {
      expect(
        emailChannelSettingsSchema.safeParse({ ...good, smtp: { ...good.smtp, port } }).success,
      ).toBe(false);
    }
    expect(
      emailChannelSettingsSchema.safeParse({ ...good, imap: { ...good.imap, username: '' } })
        .success,
    ).toBe(false);
    expect(
      emailChannelSettingsSchema.safeParse({ ...good, imap: { ...good.imap, host: 'a b/c' } })
        .success,
    ).toBe(false);
    expect(emailChannelSettingsSchema.safeParse({ ...good, folder: '' }).success).toBe(false);
    for (const bad of [
      { ...good, folder: 'INBOX\r\nA1 DELETE INBOX' },
      { ...good, imap: { ...good.imap, username: 'a\r\nb@example.com' } },
      { ...good, smtp: { ...good.smtp, username: 'a\u0000b' } },
      { ...good, fromName: 'Sam\r\nBcc: x@example.com' },
    ]) {
      expect(emailChannelSettingsSchema.safeParse(bad).success).toBe(false);
    }
  });

  it('allows exactly the ports of the mail socket', () => {
    expect([...IMAP_SETTINGS_PORTS]).toEqual([...IMAP_PORTS]);
    expect([...SMTP_SETTINGS_PORTS]).toEqual([...SMTP_PORTS]);
    expect(securityOfPort(465)).toBe('tls');
    expect(securityOfPort(587)).toBe('starttls');
  });
});
