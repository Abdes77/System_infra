// TOF3S07 (Q42.304): the words of the mail about another price for one company, for each case: from the next
// bill, from a later period, for a company that buys later, and for a price that does not come. The amounts by
// the decimals of their currency, the number of users in each plural form, and the direction right to left.
import { describe, expect, it } from 'vitest';
import {
  emailText,
  type PriceChangeEmailProps,
  priceChangeMessage,
} from '../../src/emails/index.ts';
import en from '../../src/emails/locales/en.json' with { type: 'json' };

const LINK = 'https://acme.erp.test/billing';
const price = (amountMinor: number, more = {}) => ({
  amountMinor,
  currency: 'EUR',
  interval: 'month' as const,
  tax: 'exclusive' as const,
  ...more,
});
const base: PriceChangeEmailProps = {
  kind: 'later',
  workspace: 'Acme & Sons',
  link: LINK,
  now: price(900),
  next: price(1200),
  users: 3,
  from: new Date('2027-01-16T00:00:00Z'),
};
/** The mail; its text in one line. */
async function mail(props: Partial<PriceChangeEmailProps> = {}) {
  const { to, subject, html, text } = await priceChangeMessage('a@example.test', {
    ...base,
    ...props,
  });
  expect(to).toBe('a@example.test');
  const whole = `${subject}\n${text}`;
  // Nothing is left to be filled in.
  expect(whole).not.toMatch(/\{\{|undefined|null|NaN/);
  return { subject, html, text: text.replace(/\s+/g, ' ') };
}
const FROM_NEXT_BILL = 'It is charged from your next bill.';
const LATER = 'the first billing period that begins on or after';
const BUY = 'from the day you buy';

describe('the mail about another price', () => {
  it('a higher one: the price now and the new one per user, in all, and from which period on', async () => {
    const { subject, text, html } = await mail();
    expect(subject).toBe('A new price for Acme & Sons');
    expect(text).toContain('Now: €9.00 per user and month.');
    expect(text).toContain('New: €12.00 per user and month.');
    expect(text).toContain('For your 3 users that is €36.00 per month.');
    expect(text).toContain(`${LATER} 2027-01-16 (UTC)`);
    expect(text).toContain('Every period that begins before that day stays at the price of now.');
    expect(text).not.toContain(FROM_NEXT_BILL);
    expect(text).not.toContain(BUY);
    expect(html).toContain(`href="${LINK}"`);
  });

  it('one that is not higher: from the next bill, nothing for the period that runs', async () => {
    const { text } = await mail({ kind: 'next_bill', next: price(700), from: null });
    expect(text).toContain(FROM_NEXT_BILL);
    expect(text).toContain('Nothing is charged or credited for the period that runs now.');
    expect(text).toContain('New: €7.00 per user and month.');
    expect(text).not.toContain(LATER);
  });

  it('a company without a subscription: nothing is charged now, it counts from the day it buys', async () => {
    const { text } = await mail({ kind: 'buy', users: null, from: null });
    expect(text).toContain(BUY);
    // Also true of a company that still owes an old bill: only this change costs nothing.
    expect(text).toContain('This change charges you nothing.');
    expect(text).not.toContain('You pay nothing now.');
    expect(text).toContain('Now: €9.00 per user and month.');
    for (const not of [FROM_NEXT_BILL, LATER, 'users that is']) expect(text).not.toContain(not);
    // Without a price it held before.
    expect((await mail({ kind: 'buy', now: null, users: null, from: null })).text).not.toContain(
      'Now:',
    );
  });

  it('a price that does not come: when it was written of, and what holds', async () => {
    const { subject, text } = await mail({
      kind: 'back',
      next: null,
      from: null,
      replaces: new Date('2027-01-02T15:00:00Z'),
    });
    expect(subject).toBe('The price for Acme & Sons stays');
    expect(text).toContain('On 2027-01-02 (UTC) we wrote to you about another price.');
    expect(text).toContain('That price does not come.');
    expect(text).toContain('Your price is €9.00 per user and month.');
    expect(text).not.toContain('New:');
    expect(text).not.toContain('This replaces');
    // Where the price that holds cannot be said.
    const unsaid = await mail({ kind: 'back', now: null, next: null, from: null, replaces: null });
    expect(unsaid.text).toContain('The billing page shows your price.');
  });

  it('one that takes the place of another that was told says so', async () => {
    const { text } = await mail({ replaces: new Date('2027-01-02T15:00:00Z') });
    expect(text).toContain('This replaces what we wrote to you on 2027-01-02 (UTC).');
    expect((await mail()).text).not.toContain('This replaces');
  });

  it('tax in the words of the signup, and that it is in the price where it is', async () => {
    const added = 'Tax is added where it applies.';
    const held = 'The price includes tax.';
    for (const [tax, says, not] of [
      ['exclusive', added, held],
      ['inclusive', held, added],
    ] as const) {
      const { text } = await mail({ next: price(1200, { tax }) });
      expect(text).toContain(says);
      expect(text).not.toContain(not);
    }
    // Tax that was in the price and comes on top from now on: both are said.
    const { text } = await mail({
      now: price(900, { tax: 'inclusive' }),
      next: price(900, { tax: 'exclusive' }),
    });
    expect(text).toContain('Now: €9.00 per user and month, tax included.');
    expect(text).toContain(added);
  });

  it('by the year, and each amount by the decimals of its own currency', async () => {
    const yearly = await mail({ next: price(12_000, { interval: 'year' }), users: 2 });
    expect(yearly.text).toContain('New: €120.00 per user and year.');
    expect(yearly.text).toContain('that is €240.00 per year.');
    for (const [currency, amountMinor, said, total] of [
      ['JPY', 1200, '¥1,200', '¥3,600'],
      ['KWD', 1234, 'KWD 1.234', 'KWD 3.702'],
      ['USD', 1205, '$12.05', '$36.15'],
    ] as const) {
      const { text } = await mail({ next: price(amountMinor, { currency }) });
      expect(text.replace(/\u00a0/g, ' ')).toContain(`New: ${said} per user and month.`);
      expect(text.replace(/\u00a0/g, ' ')).toContain(`that is ${total} per month.`);
    }
  });

  it('the number of users in every plural form a language can have', async () => {
    expect((await mail({ users: 1 })).text).toContain('For your 1 user that is €12.00 per month.');
    expect((await mail({ users: 2 })).text).toContain('For your 2 users that is €24.00 per month.');
    for (const form of ['zero', 'one', 'two', 'few', 'many', 'other']) {
      expect(emailText(`priceMail.users_${form}`, 'en', { count: 2, total: 'X' }), form).toMatch(
        /2 users? that is X/,
      );
    }
    // A language whose forms are others has a text for each number all the same.
    for (const users of [0, 1, 2, 3, 11, 100]) {
      await expect(mail({ users, lang: 'ar' })).resolves.toBeDefined();
    }
  });

  it('right to left', async () => {
    expect((await mail()).html).toContain('dir="ltr"');
    const { html } = await mail({ lang: 'ar-XB', dir: 'rtl' });
    expect(html).toContain('<html dir="rtl" lang="ar-XB">');
    // The body and the cell around the text too, which have a direction of their own; no side is fixed.
    expect(html).not.toMatch(/dir="ltr"|lang="en"/);
    expect(html).not.toMatch(/text-align:\s*(left|right)|align="(left|right)"/);
  });

  it('without a link it says where to look; it never names a reason', async () => {
    const { text, html } = await mail({ link: null });
    expect(html).not.toContain('href=');
    expect(text).toContain('Sign in to Acme & Sons and open its billing page.');
    const { link, text: withLink } = { link: LINK, text: (await mail()).text };
    expect(withLink).toContain(link);
    expect(JSON.stringify(en.priceMail)).not.toMatch(/reason|because we/i);
  });
});
