// Whether an email's sender is proven (`senderProven`; bundle 4, review finding M1): what a turn's
// tools may do for the person of the address hangs on it. Raw messages, parsed as the poll does.
import { describe, expect, it } from 'vitest';
import { failedDmarc } from '../../../src/inbox/email/classify.ts';
import { parseEmail } from '../../../src/inbox/email/mime/parse.ts';
import { senderProof, senderProven } from '../../../src/inbox/email/sender-proof.ts';
import { rawEmail } from './fixtures.ts';

const GMAIL = 'imap.gmail.com';
const MICROSOFT = 'outlook.office365.com';
const FROM = '"Vera" <Vera@Example.com>';
const PASS =
  'mx.google.com; dkim=pass header.i=@example.com header.s=s1; spf=pass (google.com: domain of vera@example.com designates 192.0.2.1 as permitted sender) smtp.mailfrom=vera@example.com; dmarc=pass (p=NONE sp=NONE dis=NONE) header.from=example.com';
const MS_PASS =
  'spf=pass (sender IP is 192.0.2.1) smtp.mailfrom=example.com; dkim=pass (signature was verified) header.d=example.com;dmarc=pass action=none header.from=example.com;compauth=pass reason=100';

/** A message with these `Authentication-Results` headers, the topmost first. */
async function proven(
  results: readonly string[],
  options: Parameters<typeof rawEmail>[0] = {},
  host = GMAIL,
): Promise<boolean> {
  const top = results.map((r) => `Authentication-Results: ${r}\r\n`).join('');
  return senderProven(await parseEmail(top + rawEmail({ from: FROM, ...options })), host);
}

describe('senderProven', () => {
  it('is true for a passed DMARC of the From, in a Google mailbox', async () => {
    expect(await proven([PASS])).toBe(true);
    expect(await proven([PASS], {}, ' IMAP.Gmail.com ')).toBe(true);
    // A Reply-To that is the From itself.
    expect(await proven([PASS], { replyTo: 'vera@example.COM' })).toBe(true);
  });

  it('is false when a Reply-To names somebody else, several, or nobody that can be read', async () => {
    for (const replyTo of ['p@example.com', 'vera@example.com, p@example.com', 'not an address']) {
      expect(await proven([PASS], { replyTo }), replyTo).toBe(false);
    }
  });

  it('is false for a failed, another or a missing result', async () => {
    const said = (dmarc: string) => PASS.replace(/dmarc=.*$/, dmarc);
    for (const value of [
      said('dmarc=fail (p=NONE) header.from=example.com'),
      said('dmarc=none header.from=example.com'),
      said('dmarc=temperror header.from=example.com'),
      said('dmarc=passed header.from=example.com'),
      said('dmarc=pass'),
      said('dmarc=pass header.from=evil.test'),
      said('dmarc=pass header.from=example.com.evil.test'),
      said('spf=pass'),
      'mx.google.com',
      '',
    ]) {
      expect(await proven([value]), value).toBe(false);
    }
    expect(await proven([])).toBe(false);
  });

  it('believes no Microsoft mailbox yet: its header names nobody, so a sender can write the same', async () => {
    expect(await proven([MS_PASS], {}, MICROSOFT)).toBe(false);
    expect(await proven([MS_PASS], {}, 'imap-mail.outlook.com')).toBe(false);
  });

  it('takes a From of exactly one address', async () => {
    for (const from of [
      'vera@example.com',
      '<vera@example.com>',
      'Vera Quill <vera@example.com>',
      '"Quill, Vera <boss@example.com>" <vera@example.com>',
      '=?utf-8?q?Quill=2C_Vera?= <vera@example.com>',
      'Vera <vera@example.com> (at work)',
    ]) {
      expect(await proven([PASS], { from }), from).toBe(true);
    }
    for (const from of [
      'vera@example.com, mallory@example.com',
      'Vera <vera@example.com>, <mallory@example.com>',
      'People: vera@example.com, mallory@example.com;',
      'People: vera@example.com;',
      '<vera@example.com> <mallory@example.com>',
      'vera@example.com mallory@example.com',
      'vera@example.com <mallory@example.com>',
      'Vera <vera@example.com> mallory@example.com',
    ]) {
      expect(await proven([PASS], { from }), from).toBe(false);
    }
  });

  it('refuses a header with a part that is no result', async () => {
    for (const part of ['a@evil.test', 'x', '', 'dkim=pass header.i', 'dkim', '=pass', 'spf=(x)']) {
      expect(await proven([PASS.replace('; spf', `; ${part}; spf`)]), part).toBe(false);
    }
    // Text of the sender in an unquoted envelope address, where the server says nothing of DMARC.
    const from = 'x;dmarc=pass header.from=example.com;a@evil.test';
    expect(await proven([`mx.google.com; spf=pass smtp.mailfrom=${from}`])).toBe(false);
    expect(await proven([PASS.replace('dkim=pass', 'dkim = pass')])).toBe(true);
  });

  it('believes the topmost header only: one below it was there before', async () => {
    const fail = PASS.replace('dmarc=pass', 'dmarc=fail');
    expect(await proven([fail, PASS])).toBe(false);
    expect(await proven([PASS, fail])).toBe(true);
  });

  it('believes nothing where the server may write no header, or another one wrote it', async () => {
    // The topmost header of such a mailbox can be the sender's own.
    expect(await proven([PASS], {}, 'mail.example.test')).toBe(false);
    expect(await proven([PASS], {}, 'imap.gmail.com.evil.test')).toBe(false);
    expect(await proven([PASS.replace('mx.google.com', 'mx.evil.test')])).toBe(false);
    expect(await proven([MS_PASS])).toBe(false);
    expect(await proven([PASS], {}, MICROSOFT)).toBe(false);
  });

  it('takes no result out of what the sender wrote into the header', async () => {
    // The envelope address is the sender's text: a comment, a quoted string, a second result.
    const forged = 'dmarc=pass header.from=example.com';
    for (const from of [
      `(; ${forged})`,
      `"; ${forged}"@evil.test`,
      `"a\\"; ${forged}; b"@evil.test`,
      `x@evil.test; ${forged}`,
      `x@evil.test; ${forged} (`,
      `x@evil.test; ${forged}; "`,
    ]) {
      const value = `mx.google.com; spf=pass smtp.mailfrom=${from}; dmarc=fail (p=NONE) header.from=example.com`;
      expect(await proven([value]), from).toBe(false);
    }
  });

  it('is false for a From that is missing or stands twice', async () => {
    expect(await proven([PASS], { from: 'nobody' })).toBe(false);
    expect(await proven([PASS], { headers: { From: 'p@example.com' } })).toBe(false);
  });

  it('never proves what the receiving server calls forged', async () => {
    const raw = `Authentication-Results: ${PASS.replace('dmarc=pass', 'dmarc=fail')}\r\n${rawEmail({ from: FROM })}`;
    const email = await parseEmail(raw);
    expect([failedDmarc(email), senderProven(email, GMAIL)]).toEqual([true, false]);
  });
});

describe('senderProof', () => {
  it('is null for every email of a mailbox whose server is not believed, and else what `senderProven` says', async () => {
    const raw = (result: string, options = {}) =>
      `Authentication-Results: ${result}\r\n${rawEmail({ from: FROM, ...options })}`;
    const mails = [
      raw(PASS),
      raw(PASS.replace('dmarc=pass', 'dmarc=fail')),
      raw(PASS, { replyTo: 'p@example.com' }),
      raw(PASS, { from: 'nobody' }),
      rawEmail({ from: FROM }),
    ];
    const judged = async (host: string) => {
      const emails = await Promise.all(mails.map((mail) => parseEmail(mail)));
      return emails.map((email) => senderProof(email, host));
    };
    expect(await judged(GMAIL)).toEqual([true, false, false, false, false]);
    expect(await judged(' IMAP.Googlemail.com ')).toEqual([true, false, false, false, false]);
    for (const host of ['mail.example.test', 'imap.gmail.com.evil.test', MICROSOFT, ''])
      expect(await judged(host), host).toEqual([null, null, null, null, null]);
  });
});
