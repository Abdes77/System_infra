// @vitest-environment node
// Whether the two bodies of an e-mail say the same (design 10.1, `bodies_differ`): what is only
// layout, and what is a word, a number or a name in one of them alone.
import { describe, expect, it } from 'vitest';
import { lookAtBodies } from '../src/email-bodies.ts';
import { DOC_LIMITS } from '../src/limits.ts';

async function differ(plain: string, html: string): Promise<boolean | undefined> {
  return (await lookAtBodies([{ plain: [plain], html: [html] }], DOC_LIMITS))?.differ;
}

const ORDER =
  '<p>Hi Ann,</p><p>Your order <b>1042</b> is ready.</p><table><tr><th>Item<th>Price' +
  '<tr><td>Hose<td>€40.00<tr><td>Rake<td>€7.50</table><p>Pay to Garden Ltd before 1&nbsp;May.</p>';
const LINES = 'Hi Ann,\n\nYour order *1042* is ready.\n\n';
const PAY = 'Pay to Garden Ltd before 1 May.\n';
const PRICES = 'Item  Price\nHose  €40.00\nRake  €7.50\n';
const LINK = '<p>Hi Ann, <a href="https://click.shop.example/x?u=1">see your order</a> today.</p>';

/** Written by the same hand for both kinds of readers. */
const SAME: Record<string, [string, string]> = {
  'the same words': [LINES + PRICES + PAY, ORDER],
  'lines broken elsewhere, in quotes': [
    `> Hi Ann,\n> Your order 1042\n> is ready.\n${PRICES}Pay to Garden\nLtd before\n1 May.`,
    ORDER,
  ],
  'a table drawn with signs': [
    `${LINES}+------+-------+\n| Item | Price |\n+======+=======+\n| Hose | 40.00 EUR |\n| Rake | 7.50 EUR |\n${PAY}`,
    ORDER.replaceAll(/€([\d.]+)/g, '$1 €'),
  ],
  'a table as a list with the names of its columns': [
    `${LINES}Item: Hose\nPrice: €40.00\n\nItem: Rake\nPrice: €7.50\n${PAY}`,
    ORDER,
  ],
  'capitals and other quotation marks': [
    '"DON\'T WAIT" \u2013 SPRING IS HERE\n==============',
    '<h1>\u201cDon\u2019t wait\u201d - Spring is here</h1>',
  ],
  'the signs of lists': [
    '* Hose\n* Rake\n\n1. Dig\n2. Water\n3) Wait',
    '<ul><li>Hose<li>Rake</ul><ol><li>Dig<li>Water<li>Wait</ol>',
  ],
  'a link in brackets': ['Hi Ann, see your order (https://www.shop.example/o/1042) today.', LINK],
  'a link in its own line': ['Hi Ann, see your order\n<https://shop.example/o>\ntoday.', LINK],
  'links by number': [
    'Hi Ann, see your order [1] today.\n\n[1] https://click.shop.example/x?u=1',
    LINK,
  ],
  'an address behind a name': [
    'Write to Ann <ann@shop.example> now.',
    '<p>Write to <a href="mailto:ann@shop.example">Ann</a> now.</p>',
  ],
  'the text of a picture': [
    '[Garden Ltd]\nHi Ann\n[cid:logo.png@01]\n[image: A red hose]',
    '<img alt="Garden Ltd" src="cid:a"><p>Hi Ann</p><img src="cid:b"><img src="cid:c" alt="A red hose">',
  ],
  'a foot in one of them': [
    'Hi Ann',
    '<p><a href="https://shop.example/v">View this e-mail in your browser</a></p><p>Hi Ann</p>' +
      '<p>Unsubscribe from this list</p>',
  ],
  'a foot of the plain one': [
    'If you cannot read this message,\nopen it in your browser: https://shop.example/v\n\nHej Ann\n\nAvregistrera dig här: https://shop.example/u',
    '<p>Hej Ann</p><a href="https://shop.example/v"><img alt=""></a>',
  ],
  'columns beside each other': [
    'Order\n1042\nDate\n1 May',
    '<table role="presentation"><tr><td><div>Order</div><div>1042</div></td><td><div>Date</div><div>1 May</div></td></tr></table>',
  ],
  'Japanese, broken elsewhere': ['請求書を送り\nます', '<p>請求書を送ります</p>'],
  'text that is perhaps hidden, in one': [
    'Hi Ann',
    '<style>.a:nth-child(2){display:none}</style><p>Hi Ann</p><p class="a">Bye</p>',
  ],
};

/** Something of weight stands in one of them alone. */
const OTHER: Record<string, [string, string]> = {
  'an amount': [LINES + PRICES.replace('40.00', '400.00') + PAY, ORDER],
  'two amounts in each other’s place': [
    `${LINES}Item  Price\nHose  €7.50\nRake  €40.00\n${PAY}`,
    ORDER,
  ],
  'two amounts in each other’s place, each in its line': [
    'Hose\n40\nRake\n7',
    '<p>Hose<p>7<p>Rake<p>40',
  ],
  'a sign before an amount': ['Balance: -40 EUR', '<p>Balance: 40 EUR</p>'],
  'a name': [LINES + PRICES + PAY.replace('Garden', 'Gardin'), ORDER],
  'a sentence more in the HTML': [LINES + PRICES + PAY, `${ORDER}<p>The price is final.</p>`],
  'a sentence more in the plain one': [`${LINES}${PRICES}${PAY}Use the new account.`, ORDER],
  'a word that turns it round': ['Do not pay this bill', '<p>Do pay this bill</p>'],
  'the same words in another order': ['Ann pays Bob, not Eve', '<p>Eve pays Bob, not Ann</p>'],
  'a sentence hidden in the HTML': [
    'Hi Ann\nPay 40',
    '<p>Hi Ann</p><p class="a b">Pay 40</p><style>p.a.b{display:none}</style>',
  ],
  'a link to another site': [
    'See your order: https://evil.example.org/x',
    '<p>See your order: <a href="https://shop.example">here</a>',
  ],
  'a number like that of a list': ['Rooms\n7. Hose', '<p>Rooms<p>Hose'],
  'a number near the word browser': ['Hi Ann', '<p>Hi Ann<p>Pay 40 in your browser'],
  'nothing but a hint': ['Your program shows no HTML.', ORDER],
};

describe('the two bodies of an e-mail', () => {
  it.each(Object.entries(SAME))('say the same: %s', async (_, [plain, html]) => {
    expect(await differ(plain, html)).toBe(false);
  });

  it.each(Object.entries(OTHER))('do not say the same: %s', async (_, [plain, html]) => {
    expect(await differ(plain, html)).toBe(true);
  });

  it('are compared place by place, under one limit of elements', async () => {
    const same = { plain: ['Hi'], html: ['<p>Hi'] };
    const look = (...bodies: Parameters<typeof lookAtBodies>[0][number][]) =>
      lookAtBodies(bodies, { ...DOC_LIMITS, maxElements: 10 });
    expect(await look(same, { plain: [], html: ['<p>Bye'] })).toMatchObject({ differ: false });
    expect(await look(same, { plain: ['Bye'], html: ['<p>Hi'] })).toMatchObject({ differ: true });
    const many = { plain: [], html: ['<p>a'.repeat(6)] };
    expect(await look(many)).not.toBeNull();
    expect(await look(many, many)).toBeNull();
  });

  it('are compared word by word when they are long', async () => {
    const words = Array.from({ length: 50_001 }, (_, i) => `w${i % 500}`).join(' ');
    expect(await differ(words, `<p>${words}</p>`)).toBe(false);
    expect(await differ(words, `<p>w7 ${words}</p>`)).toBe(false);
    expect(await differ(words, `<p>${words} more</p>`)).toBe(true);
  });
});
