// `node tools/kpi/ads-funds.mjs --only KAD16 [--gate] [--sample] [--seed n] [--tenants n]`: the ledger
// of advertising money against Stripe's stand-in after generated histories (track TADY,
// autobuild/SPEC.md "KPIs of this track"). The command, the database, the lanes and the processes are in
// ads-funds.mjs; this file has the histories, one lane, and the comparison.
//
//  1. `ledgerHistoryOf` makes the history of a tenant from the seed and its number alone: `CYCLES`
//     times it begins, uses money, is renewed, stops and is paid back, each time with another plot of
//     `PLOTS` (a refund that waits, a dispute, the key taken away ...) and with what happens besides.
//  2. `runLedgerLane` plays the tenants of a lane day by day with the product, one stand-in and one
//     clock. The stand-in sends its events here; each is delivered at once, late and in reverse
//     order, twice, or never. After each step it reads `GET /mock/ledger` and keeps what changed.
//  3. `judgeLedger` compares what the ledger still has of each invoice (`received`, `refunded` and
//     `disputed` rows) with what the stand-in still has of it: the lower of what was paid and what was
//     refunded and disputed is gone (a customer can dispute what was refunded already).
//
// Media, fee and tax apart, to the unit and without a tolerance. The stand-in tells only the sum of
// what is gone, so the parts of a loss need a rule:
// - Three of four tenants have amounts whose parts are whole at every step, so what is left of an
//   invoice is the same share of each part, whatever happened in which order.
// - The amounts of the others are rounded. For them the losses are taken off one after the other as they
//   happened, by contract sections 11 and 12 (autobuild/archive/TADY/steps/TADY-contract.md), written here anew
//   (`partsLeft`); nothing of the product is imported.
//
// Also compared: the customer's balance at Stripe, what was used, and that `left` never was below 0 and
// that no refund of ours took what was used.
import { DEFAULT_WEBHOOK_SECRET, MOCK_TAX_RATE, signature } from '../stripe-mock/server.mjs';
import {
  billed,
  DAY_MS,
  dayOf,
  each,
  FEE_BP,
  FIRST_MONTH,
  isCovered,
  isShort,
  monthOf,
  PARALLEL,
  rngOf,
  senderAddress,
  startOf,
  sum,
} from './ads-funds-base.mjs';

export const LEDGER_TENANTS = 1_000;
export const LEDGER_SAMPLE = 80;
/** So many tenants must have had each kind of history. */
export const LEDGER_KIND_MIN = 50;
const CYCLES = 2;

/** What each time of a tenant is about; besides that its history is drawn. */
export const PLOTS = [
  'plain',
  'waits',
  'fails',
  'refused',
  'dashboard while pending',
  'dispute while pending',
  'answer lost',
  'dispute',
  'part back',
  'void paid',
  'credit',
  'next month',
  'key away',
  'lead finding',
  'late spending',
  'one line',
];

/** The order in which they are given out: those that seldom come to what they are about, twice. */
const DEALT = [...PLOTS, 'void paid', 'dashboard while pending', 'credit', 'dispute while pending'];

/** The kinds of history that are counted, by what happened and not by what was planned. */
export const LEDGER_KINDS = [
  'first charge',
  'raise',
  'lowering',
  'renewal',
  'declined card',
  'stop',
  'refund that waited',
  'refund that failed',
  'refund refused',
  'refund tried again',
  'dashboard refund',
  'dashboard credit note on one line',
  'dispute',
  'dispute won',
  'dispute lost with a part back',
  'dispute while our refund was pending',
  'dispute of what was refunded',
  'refund whose answer was lost',
  'dashboard refund while ours was pending',
  'void charge paid, then disputed',
  'paid by credit without money',
  'paid by credit in full',
  'budget raised for next month',
  'key away for over 7 days, collection ended',
  'lead finding used money before the refund',
  'late spending',
  'spending after the refund',
  'lost events',
  'rounded amounts',
];

// ---------------------------------------------------------------------------------------------
// The histories.

const FIRST_DAY = startOf(FIRST_MONTH);
/** Noon of the day with this number, counted from the first of `FIRST_MONTH`. */
const noonOf = (day) => FIRST_DAY + day * DAY_MS + DAY_MS / 2;
/** The number of the day on which the renewal for the month after the one of `day` is made. */
const renewalDay = (day) => (startOf(monthOf(noonOf(day)), 1) - FIRST_DAY) / DAY_MS - 5;

/**
 * Whole amounts: the smallest budget whose share of any number of days of 28, 30 or 31 is a multiple
 * of `WHOLE_MEDIA`, of which 15% fee and the stand-in's 25% tax are whole. Of a paid invoice every
 * `WHOLE_TOTAL` is then one `WHOLE_MEDIA` with its fee and tax.
 */
const WHOLE_MEDIA = 80;
const WHOLE_TOTAL = 115;
const BUDGET_UNIT = 28 * 15 * 31 * WHOLE_MEDIA;
/** A credit note on the advertising line alone takes multiples of this: whole with its tax too. */
const WHOLE_LINE = 1_840;

/**
 * The history of tenant `i`: `steps`, each `{ day, do, ... }` with the number of its day, in the order
 * of time. `isWhole`: its amounts are whole. `plots`: what its cycles are about, else by its number.
 */
export function ledgerHistoryOf(seed, i, plots) {
  const rng = rngOf(seed, 32_452_843, i);
  const chance = (p) => rng() < p;
  const between = (from, to) => from + Math.floor(rng() * (to - from + 1));
  const pick = (list) => list[between(0, list.length - 1)];
  const isWhole = Math.floor(i / DEALT.length) % 4 !== 3;
  const mine = plots ?? Array.from({ length: CYCLES }, (_, n) => DEALT[(i + 5 * n) % DEALT.length]);

  const steps = [];
  let day = between(0, 12);
  /** One more thing, `after` so many days. */
  const then = (after, what, more = {}) => {
    day += after;
    steps.push({ day, do: what, ...more });
  };
  /** The last budget asked for, in units. */
  let units = 0;
  const budgetOf = (n) => n * BUDGET_UNIT + (isWhole ? 0 : between(1, 99_999));
  const ask = (after, next, more = {}) => {
    const budgets = next.map(budgetOf);
    units = next.at(-1);
    then(after, 'ask', { budgets, hold: null, trouble: null, isDeclined: false, ...more });
  };
  const decline = (p) => ({ isDeclined: chance(p) });
  const change = (after) => {
    if (units > 1 && chance(0.4)) ask(after, [units - 1]);
    else ask(after, [units + between(1, 2)], decline(0.3));
  };
  const use = (after, from, to) => then(after, 'use', { share: from + rng() * (to - from) });
  const some = () => pick([0.25, 0.4, 0.6, 1]);
  const which = () => rng();
  const decide = (after) => {
    const act = chance(0.5) ? 'win' : 'lose';
    then(after, 'decide', { act });
    if (act === 'lose' && chance(0.3)) then(between(0, 3), 'return', { part: some() });
  };
  const dispute = (after, of, part = some()) => {
    const isInquiry = chance(0.2);
    then(after, 'dispute', { which: of, part, isInquiry });
    if (chance(0.7)) then(1, 'job');
    if (!isInquiry) return;
    if (chance(0.5)) then(2, 'decide', { act: 'escalate' });
    else then(2, 'decide', { act: 'close' });
  };

  function begin(plot) {
    if (plot === 'credit' && chance(0.6)) {
      // Credit for all but a few cents: Stripe marks it paid, and collection ends with it.
      const trouble = { kind: 'credit', shortMinor: between(1, 49) };
      ask(0, [between(2, 3)], { trouble });
      then(1, 'job');
      ask(between(1, 4), [units + 1]);
    } else if (plot === 'credit') {
      const next = between(2, 3);
      then(0, 'credit', { minor: (next + between(1, 3)) * BUDGET_UNIT * (23 / 16) });
      ask(0, [next]);
    } else if (plot === 'void paid' && chance(0.5)) {
      ask(0, [2, between(3, 4)], { hold: 'paid' });
    } else {
      ask(0, [between(2, 3)], decline(0.15));
      if (plot === 'void paid') ask(between(1, 3), [units + 1, units + 2], { hold: 'paid' });
    }
    then(1, 'job');
  }

  /** What happens to the money before the stop. */
  function meddle(plot) {
    if (plot === 'dispute') {
      dispute(between(1, 3), which());
      decide(between(1, 6));
      if (chance(0.4)) ask(between(1, 3), [between(1, 3)]);
    } else if (plot === 'part back') {
      then(1, 'dashboard', { which: 0.99, part: pick([0.25, 0.4]) });
      then(between(1, 3), 'dispute', { which: 0.99, part: 1, isInquiry: false });
      then(between(1, 5), 'decide', { act: 'lose' });
      then(between(0, 3), 'return', { part: some() * 0.9 });
    } else if (plot === 'void paid') {
      dispute(1, 'void');
      decide(between(1, 5));
    } else if (plot === 'lead finding') {
      then(1, 'share', { share: 0.2 + rng() * 0.6, isOpen: chance(0.7) });
    } else if (plot === 'one line') {
      then(1, 'note', { which: which(), part: some() });
    } else if (plot === 'next month' || chance(0.25)) {
      then(1, 'dashboard', { which: which(), part: some() });
    }
    if (chance(0.5)) then(1, 'job');
  }

  /** Ends collection and waits for the day on which the rest goes back. */
  function end(plot) {
    const isPending = ['waits', 'fails', 'dashboard while pending', 'dispute while pending'];
    if (isPending.includes(plot)) then(0, 'wish');
    if (plot === 'refused') then(0, 'refuse');
    if (plot === 'answer lost') then(0, 'lose', { when: chance(0.7) ? 'after' : 'before' });
    if (plot === 'key away') {
      then(1, 'key', { isOn: false });
      then(0, 'closeout');
      then(between(8, 10), 'closeout');
      use(3, 0, 0.3);
      then(28, 'closeout');
      then(1, 'closeout');
      return;
    }
    const refundNow = chance(0.8);
    then(1, 'stop', { refundNow });
    if (plot === 'late spending') use(3, 0.1, 0.5);
    else use(3, 0, chance(0.3) ? 0.3 : 0);
    // The last day of an account is booked again with another total.
    if (plot === 'late spending' && chance(0.5)) then(0, 'use', { share: 0.1 });
    then(refundNow ? 5 : 28, 'job');
    then(1, 'job');
  }

  /** What becomes of the refund. */
  function follow(plot) {
    const again = (p) => chance(p) && then(between(1, 3), 'refund');
    if (plot === 'waits') then(between(1, 4), 'settle', { act: 'succeed' });
    else if (plot === 'fails') {
      then(between(1, 4), 'settle', { act: chance(0.8) ? 'fail' : 'cancel' });
      again(0.8);
    } else if (plot === 'refused' || plot === 'one line') again(0.8);
    else if (plot === 'dashboard while pending') {
      then(between(1, 2), 'dashboard', { which: 'pending', part: pick([0.4, 1]) });
      then(between(1, 3), 'settle', { act: chance(0.5) ? 'succeed' : 'fail' });
      again(0.5);
    } else if (plot === 'dispute while pending') {
      dispute(between(1, 2), 'pending', pick([0.4, 1, 1]));
      then(between(1, 3), 'settle', { act: 'fail', reason: 'charge_for_pending_refund_disputed' });
      decide(between(1, 4));
      again(0.5);
    } else if (plot === 'late spending') {
      const plusMinor = between(10, 900) * (isWhole ? WHOLE_MEDIA : 77);
      then(between(1, 5), 'use', { share: 0, plusMinor });
    } else if (plot === 'key away') then(1, 'key', { isOn: true });
    if (chance(0.25)) {
      dispute(between(1, 8), which(), pick([0.4, 1]));
      decide(between(1, 4));
      if (chance(0.5)) then(31, 'job');
    }
    then(1, 'job');
  }

  for (const plot of mine) {
    begin(plot);
    use(between(2, 5), 0.05, 0.3);
    if (chance(0.4)) change(1);
    // The turn of the month: the renewal, its later tries, and what the owner changes then.
    day = Math.max(day, renewalDay(day));
    if (chance(0.2)) then(0, 'decline');
    then(0, 'job');
    if (plot === 'next month') ask(1, [units + between(1, 2)]);
    else if (chance(0.3)) change(1);
    then(1, 'job');
    use(between(3, 8), 0.1, 0.5);
    meddle(plot);
    end(plot);
    follow(plot);
    day += between(2, 9);
  }
  return { seed, tenant: i, plots: mine, isWhole, steps };
}

/** A history in one line, for a tenant with a fault. */
export function ledgerHistoryText({ seed, tenant, plots, isWhole, steps }) {
  const texts = steps.map(({ day, do: what, ...more }) => {
    const said = Object.entries(more).filter(([, value]) => value !== null && value !== false);
    const values = said.map(([key, value]) => `${key} ${JSON.stringify(value)}`);
    return [dayOf(noonOf(day)), what, ...values].join(' ');
  });
  const amounts = isWhole ? 'whole' : 'rounded';
  return `seed ${seed}, tenant ${tenant} (${plots.join(', ')}; ${amounts} amounts): ${texts.join('; ')}`;
}

// ---------------------------------------------------------------------------------------------
// What is left of the parts of an invoice (pure), from contract sections 11 and 12.

const PARTS = ['mediaMinor', 'feeMinor', 'taxMinor'];
const partsOf = (of) => Object.fromEntries(PARTS.map((part) => [part, of(part)]));
const NONE = partsOf(() => 0);
const textOf = (parts) => PARTS.map((part) => parts[part]).join('/');
const plus = (a, b, times = 1) => partsOf((part) => a[part] + times * b[part]);
const halfUp = (n) => Math.floor(n + 0.5);
/** The parts of a loss: media in proportion and rounded up, then the fee, the tax is what remains. */
function lossOf(rest, lossMinor) {
  const whole = billed(rest);
  const loss = Math.min(Math.max(0, lossMinor), whole);
  if (loss === 0) return NONE;
  const mediaMinor = Math.ceil((rest.mediaMinor * loss) / whole);
  const feeMinor = Math.min(Math.ceil((rest.feeMinor * loss) / whole), loss - mediaMinor);
  return { mediaMinor, feeMinor, taxMinor: loss - mediaMinor - feeMinor };
}
const shareOf = (minor, part, whole) => (part === whole ? minor : halfUp((minor * part) / whole));

/** The credit notes over `totalMinor` that we can have made of this: nearly always one. */
function notesOf(rest, totalMinor, noted) {
  const found = [];
  const whole = billed(rest);
  if (whole === 0) return found;
  const about = Math.round((rest.mediaMinor * totalMinor) / whole);
  for (let mediaMinor = Math.max(1, about - 4); mediaMinor <= about + 4; mediaMinor += 1) {
    if (mediaMinor > rest.mediaMinor) break;
    const feeMinor = shareOf(rest.feeMinor, mediaMinor, rest.mediaMinor);
    // The stand-in's tax: that of all notes together less what the earlier ones gave back.
    const taxMinor =
      halfUp((noted.subtotal + mediaMinor + feeMinor) * MOCK_TAX_RATE) - noted.taxMinor;
    const parts = { mediaMinor, feeMinor, taxMinor };
    if (taxMinor <= rest.taxMinor && billed(parts) === totalMinor) found.push(parts);
  }
  return found;
}

/** The shares of a refund that failed which come to `totalMinor` together. */
function sharesOf(failed, totalMinor) {
  const about = Math.round((failed.mediaMinor * totalMinor) / billed(failed));
  return [-3, -2, -1, 0, 1, 2, 3]
    .map((more) => about + more)
    .filter((mediaMinor) => mediaMinor > 0 && mediaMinor <= failed.mediaMinor)
    .map((mediaMinor) =>
      partsOf((part) =>
        part === 'mediaMinor' ? mediaMinor : shareOf(failed[part], mediaMinor, failed.mediaMinor),
      ),
    )
    .filter((parts) => billed(parts) === totalMinor);
}

/** What outside took comes off after ours; what came back of it makes room first. */
function fill(state, outside) {
  const taken = new Map(state.taken);
  let { rest } = state;
  const missing = ({ id, targetMinor }) => targetMinor - billed(taken.get(id) ?? NONE);
  for (const loss of outside) {
    if (missing(loss) >= 0) continue;
    const back = lossOf(taken.get(loss.id), -missing(loss));
    rest = plus(rest, back);
    taken.set(loss.id, plus(taken.get(loss.id), back, -1));
  }
  for (const loss of outside) {
    if (missing(loss) <= 0) continue;
    const gone = lossOf(rest, missing(loss));
    rest = plus(rest, gone, -1);
    taken.set(loss.id, plus(taken.get(loss.id) ?? NONE, gone));
  }
  return { ...state, rest, taken };
}

/** The states in which `changeMinor` more, or less, of our own refunds can leave the invoice. */
function oursOf(state, changeMinor, noted) {
  const { rest, ours, failed } = state;
  if (changeMinor === 0) return [state];
  if (changeMinor < 0) {
    return ours.map((row, i) => {
      const back = lossOf(row, -changeMinor);
      const others = ours.with(i, plus(row, back, -1));
      return { ...state, rest: plus(rest, back), ours: others, failed: plus(failed, back) };
    });
  }
  const taking = (row, again, credited) => ({
    ...state,
    rest: plus(rest, row, -1),
    ours: [...ours, row],
    failed: plus(failed, again, -1),
    noted: plus(state.noted, credited),
  });
  const creditable = plus(rest, failed, -1);
  const sofar = {
    subtotal: noted.subtotal + state.noted.mediaMinor + state.noted.feeMinor,
    taxMinor: noted.taxMinor + state.noted.taxMinor,
  };
  const found = notesOf(creditable, changeMinor, sofar).map((one) => taking(one, NONE, one));
  // What failed goes out again by a refund, or a share of it, and what is above it by a credit note.
  const owed = billed(failed);
  if (owed === 0) return found;
  for (const again of sharesOf(failed, changeMinor)) found.push(taking(again, again, NONE));
  if (changeMinor > owed) {
    for (const one of notesOf(creditable, changeMinor - owed, sofar)) {
      found.push(taking(plus(one, failed), failed, one));
    }
  }
  return found;
}

/** The same states once. */
const once = (states) => [
  ...new Map(
    states.map((state) => [JSON.stringify({ ...state, taken: [...state.taken] }), state]),
  ).values(),
];

/**
 * What can be left of the parts of an invoice after `moves`, the readings of the stand-in in the order
 * of time: `{ oursMinor, outside }`, what our refunds have taken and, for each loss from outside,
 * `{ id, targetMinor, note }` (`note`: what a credit note made in the dashboard had).
 *
 * `inOrder`: when the ledger learned of every move before the next one came. `parts`: also when it
 * learned of some only together with a later one, for events get lost and a paid invoice is read once a
 * day. Each is the exact result of the contract's rules for one such course, not a range.
 */
export function partsLeft(invoice, moves) {
  const start = {
    rest: partsOf((part) => invoice[part]),
    taken: new Map(),
    ours: [],
    failed: NONE,
    noted: NONE,
  };
  /** From the states after a move that left `oursMinor` with us to those after this one. */
  const step = (states, oursMinor, move) => {
    const notes = move.outside.flatMap(({ note }) => note ?? []);
    const noted = {
      subtotal: sum(notes, (note) => note.subtotal),
      taxMinor: sum(notes, (note) => note.taxMinor),
    };
    return states
      .flatMap((state) => oursOf(state, move.oursMinor - oursMinor, noted))
      .map((state) => fill(state, move.outside));
  };
  let inOrder = [start];
  /** After each move, as far as the ledger was there then. */
  const known = [{ states: [start], oursMinor: 0 }];
  for (const move of moves) {
    inOrder = once(step(inOrder, known.at(-1).oursMinor, move));
    const states = known.flatMap((one) => step(one.states, one.oursMinor, move));
    known.push({ states: once(states), oursMinor: move.oursMinor });
  }
  const restsOf = (states) => [...new Map(states.map(({ rest }) => [textOf(rest), rest])).values()];
  return { inOrder: restsOf(inOrder), parts: restsOf(known.at(-1).states) };
}

// ---------------------------------------------------------------------------------------------
// The verdict (pure).

const distance = (a, b) => sum(PARTS, (part) => Math.abs(a[part] - b[part]));

/**
 * What the stand-in still has of an invoice, by its ledger: `{ minor, parts, inOrder }`, `parts`
 * everything the parts can be (`partsLeft`). Nothing or all gone, or whole amounts: there is one
 * answer, whatever happened.
 */
function expectedOf(invoice, { isWhole, moves }) {
  if (!isCovered(invoice)) return { minor: 0, parts: [NONE] };
  const all = billed(invoice);
  const gone = Math.min(all, invoice.refundedMinor + invoice.disputedMinor);
  const minor = all - gone;
  if (gone === 0 || minor === 0 || isWhole) {
    return { minor, parts: [partsOf((part) => (invoice[part] * minor) / all)] };
  }
  return { minor, ...partsLeft(invoice, moves.get(invoice.id) ?? []) };
}

const CHARGED = ['received', 'refunded', 'disputed'];
const USED = ['spent', 'corrected'];
/** Our own refunds have the id of their row in their key, those from outside Stripe's and a number. */
const isOwnRefund = ({ kind, key }) => kind === 'refunded' && /^refund:[0-9a-f-]{36}$/.test(key);

/**
 * The faults of one tenant, each `{ kind, minor, text }`, with `kinds` (`LEDGER_KINDS`), `partial`, how
 * many invoices had a loss of a part, and `learnedLater`, how many of those have the parts of a course
 * in which the ledger learned of something only together with what came after it.
 * - `invoices`: `GET /mock/ledger`; `moves`: per invoice what `partsLeft` takes;
 * - `rows`: the ledger, `{ kind, key, chargeId, mediaMinor, feeMinor, taxMinor }`, oldest first;
 *   `charges`: `{ id, purpose, state, throughMonth, createdAt }`; `refunds`: `{ id, state, noteId, refundId }`;
 * - `balanceMinor`: the customer's credit at Stripe now; `givenMinor`: what the history gave;
 * - `usedMinor`, `sharedMinor`: what the measure booked as spending and lead finding as its use;
 * - `did`: the kinds the lane saw happen.
 */
export function judgeLedger(facts) {
  const { invoices, rows, isWhole, did, balanceMinor, givenMinor, usedMinor, sharedMinor } = facts;
  const faults = [];
  const fault = (kind, minor, text) => {
    if (minor !== 0) faults.push({ kind, month: null, minor: Math.abs(minor), text });
  };

  const chargeIds = new Set([
    ...invoices.map(({ chargeId }) => chargeId),
    ...rows.filter(({ kind }) => CHARGED.includes(kind)).map(({ chargeId }) => chargeId),
  ]);
  let partial = 0;
  let learnedLater = 0;
  for (const chargeId of chargeIds) {
    const mine = rows.filter((row) => row.chargeId === chargeId && CHARGED.includes(row.kind));
    const ledger = partsOf((part) => sum(mine, (row) => row[part]));
    const covered = invoices.filter((one) => one.chargeId === chargeId && isCovered(one));
    // A draft made anew leaves none behind, so a charge never has two that were paid.
    if (covered.length > 1) fault('two invoices', billed(covered[1]), `${chargeId}: two were paid`);
    const { minor, parts, inOrder } = covered[0]
      ? expectedOf(covered[0], facts)
      : { minor: 0, parts: [NONE] };
    if (covered[0] && minor > 0 && minor < billed(covered[0])) partial += 1;
    const known = parts.map((one) => distance(one, ledger));
    const nearest = known.length > 0 ? Math.min(...known) : 0;
    if (nearest === 0 && inOrder && !inOrder.some((one) => distance(one, ledger) === 0)) {
      learnedLater += 1;
    }
    const off = Math.max(Math.abs(billed(ledger) - minor), nearest);
    const name = covered[0]?.id ?? `charge ${chargeId}`;
    const wanted = parts.map(textOf).join(' or ');
    fault('ledger', off, `${name}: ledger ${textOf(ledger)}, Stripe ${minor} (${wanted})`);
    if (known.length === 0) {
      fault('unknown', 1, `${name}: no order of what happened gives ${textOf(ledger)} of ${minor}`);
    }
  }

  // Credit stays used only as far as an invoice it paid still stands.
  const kept = sum(invoices.filter(isCovered), (one) => {
    const back = Math.max(0, one.refundedMinor - one.paidMinor);
    return one.creditUsedMinor - Math.min(one.creditUsedMinor, back);
  });
  const wanted = givenMinor - kept;
  fault(
    'balance',
    balanceMinor - wanted,
    `the customer has ${balanceMinor} of credit, not ${wanted}`,
  );

  const spent = -sum(
    rows.filter(({ kind }) => USED.includes(kind)),
    (row) => row.mediaMinor,
  );
  fault('used', spent - usedMinor, `${spent} spent in the ledger, ${usedMinor} booked`);
  const shared = -sum(
    rows.filter(({ kind }) => kind === 'shared'),
    (row) => row.mediaMinor,
  );
  fault('shared', shared - sharedMinor, `${shared} shared in the ledger, ${sharedMinor} booked`);

  let left = 0;
  for (const [i, row] of rows.entries()) {
    left += row.mediaMinor;
    // A loss and the row that carries what was missing are one change.
    if (rows[i + 1]?.key === `absorbed:${row.key}`) {
      if (isOwnRefund(row)) fault('used money refunded', rows[i + 1].mediaMinor, row.key);
    } else if (left < 0) fault('left below 0', left, `${left} after ${row.key}`);
  }
  return { faults, partial, learnedLater, kinds: ledgerKindsOf(facts, { did, isWhole }) };
}

/** Which of `LEDGER_KINDS` a tenant had. */
function ledgerKindsOf({ invoices, rows, charges, refunds }, { did, isWhole }) {
  const kinds = new Set(did);
  const has = (kind, isThere) => isThere && kinds.add(kind);
  const covered = invoices.filter(isCovered);
  const paid = charges.filter(({ id }) => covered.some(({ chargeId }) => chargeId === id));
  const isPaid = (purpose) => paid.some((charge) => charge.purpose === purpose);
  has('first charge', isPaid('first'));
  has('raise', isPaid('raise'));
  has('renewal', isPaid('renewal'));
  has(
    'budget raised for next month',
    paid.some((one) => one.purpose === 'raise' && one.throughMonth > monthOf(one.createdAt)),
  );
  has(
    'void charge paid, then disputed',
    paid.some(
      ({ id, state }) =>
        state === 'void' && rows.some((row) => row.kind === 'disputed' && row.chargeId === id),
    ),
  );
  has('paid by credit without money', invoices.some(isShort));
  has(
    'paid by credit in full',
    covered.some(({ paidMinor, creditUsedMinor }) => paidMinor === 0 && creditUsedMinor > 0),
  );
  has(
    'refund refused',
    refunds.some(({ state, noteId, refundId }) => state === 'failed' && !noteId && !refundId),
  );
  const at = rows.findIndex(({ kind, mediaMinor }) => kind === 'shared' && mediaMinor < 0);
  has('lead finding used money before the refund', at >= 0 && rows.slice(at).some(isOwnRefund));
  has('rounded amounts', !isWhole);
  return kinds;
}

/** What the lanes found, as `kad16Reading` takes it. */
export function summedLedger(results, size) {
  const verdicts = results.flatMap((result) => result.verdicts);
  const countOf = (kind) => verdicts.filter((verdict) => verdict.kinds.has(kind)).length;
  const events = {};
  for (const [name, n] of results.flatMap((result) => Object.entries(result.events))) {
    events[name] = (events[name] ?? 0) + n;
  }
  return {
    ...size,
    // Those that were judged, whatever was asked for.
    tenants: verdicts.length,
    kinds: Object.fromEntries(LEDGER_KINDS.map((kind) => [kind, countOf(kind)])),
    events,
    kills: [],
    invoices: sum(verdicts, ({ facts }) => facts.invoices.length),
    partial: sum(verdicts, (verdict) => verdict.partial),
    learnedLater: sum(verdicts, (verdict) => verdict.learnedLater),
    faults: verdicts.flatMap(({ member, facts, faults }) =>
      faults.map((fault) => ({ ...fault, tenant: member.history.tenant, member, facts })),
    ),
  };
}

/** KAD16, of what `summedLedger` answers. Throws when the run says nothing. */
export function kad16Reading({
  tenants,
  seed,
  kinds,
  events,
  invoices,
  partial,
  learnedLater,
  faults,
  extra = '',
}) {
  if (!(tenants >= LEDGER_TENANTS)) {
    throw new Error(`${tenants} tenants, fewer than ${LEDGER_TENANTS}`);
  }
  const rare = LEDGER_KINDS.filter((kind) => !(kinds[kind] >= LEDGER_KIND_MIN));
  if (rare.length > 0) {
    const counts = rare.map((kind) => `${kind} ${kinds[kind] ?? 0}`).join(', ');
    throw new Error(`fewer than ${LEDGER_KIND_MIN} tenants with: ${counts}`);
  }
  const value = sum(faults, ({ minor }) => minor);
  const off = new Set(faults.map(({ tenant }) => tenant)).size;
  const listed = (counts) =>
    Object.entries(counts)
      .map(([name, n]) => `${name} ${n}`)
      .join(', ');
  const detail =
    `${value} minor units of difference in ${off} of ${tenants} tenants (seed ${seed}), ` +
    `${invoices} invoices, ${partial} of them lost in part (${learnedLater} rounded in the order in which the ledger learned of it); events: ${listed(events)}; ` +
    `tenants by history: ${listed(kinds)}${extra}`;
  return { value, pass: value === 0, detail };
}

// ---------------------------------------------------------------------------------------------
// One lane.

const isPending = ({ status }) => status === 'pending';
/**
 * The job makes up for an event that never comes as long as it reads the invoice: for 150 days
 * (`PAID` of packages/server/src/advertising/funds/job.ts). It comes every day in the product and at
 * most 45 days after the last one here, so what happens to an older invoice than this is never lost.
 */
const LOSABLE_DAYS = 100;

/**
 * Plays the histories and answers `{ members, events }`.
 * - `standIn`: `{ url, onEvent }` as in `runLane` of ads-funds.mjs;
 * - `worker`: `{ call(command), stop() }`, ads-funds-worker.ts with `--lead-finding`.
 */
export async function runLedgerLane({ histories, standIn, worker, log = () => {} }) {
  const memberOf = new Map();
  /** By payment intent: `{ member, invoiceId }`. */
  const paidWith = new Map();
  /** Events that belong to nobody: with one of them the lane says nothing. */
  const unknown = [];
  const events = { made: 0, delivered: 0, repeated: 0, late: 0, lost: 0 };
  let clock = FIRST_DAY;
  let nextId = 1;

  async function stripe(path, body) {
    const isControl = path.startsWith('/mock/');
    const type = isControl ? 'application/json' : 'application/x-www-form-urlencoded';
    const res = await fetch(`${standIn.url}${path}`, {
      headers: { authorization: 'Bearer sk_test_kpi_ads_funds', 'content-type': type },
      ...(body && {
        method: 'POST',
        body: isControl ? JSON.stringify(body) : new URLSearchParams(body).toString(),
      }),
    });
    if (res.ok) return res.json();
    throw new Error(`stand-in: ${path} answered ${res.status}: ${await res.text()}`);
  }
  async function call(op, member, more = {}) {
    const { tenantId, userId, customer, history } = member;
    const id = nextId;
    nextId += 1;
    try {
      return await worker.call({ id, op, now: clock, tenantId, userId, customer, ...more });
    } catch (error) {
      throw new Error(`${op} of ${ledgerHistoryText(history)}: ${error.message}`);
    }
  }

  // ---- The events ----

  /** Keeps what the steps need to know of the refunds that Stripe made. */
  function note(member, type, object) {
    if (type === 'credit_note.created') {
      for (const { refund } of object.refunds) {
        member.refunds.set(refund, {
          id: refund,
          invoiceId: object.invoice,
          isOurs: isOurs(object),
        });
      }
    }
    if (!type.startsWith('refund.')) return;
    const known = member.refunds.get(object.id) ?? { id: object.id, isOurs: isOurs(object) };
    const { invoiceId } = paidWith.get(object.payment_intent);
    member.refunds.set(object.id, { ...known, invoiceId, status: object.status });
    if (known.isOurs && isPending(object)) member.did.add('refund that waited');
    if (known.isOurs && ['failed', 'canceled'].includes(object.status)) {
      member.did.add('refund that failed');
    }
  }
  const isOurs = ({ metadata }) => Boolean(metadata?.refundId);

  standIn.onEvent((payload) => {
    const { type, data } = JSON.parse(payload);
    const { customer, payment_intent: intent } = data.object;
    // A refund and a dispute name only the payment, and that is known by then (`watch`).
    const member = memberOf.get(customer) ?? paidWith.get(intent)?.member;
    if (!member && intent) unknown.push(`${type} of ${intent}`);
    if (!member) return;
    events.made += 1;
    member.made += 1;
    if (type === 'invoice.payment_failed') member.did.add('declined card');
    note(member, type, data.object);
    const draw = rngOf(member.history.seed, 86_028_121, member.history.tenant, member.made)();
    if (draw < 0.15 && !member.isOldInvoice) {
      events.lost += 1;
      member.did.add('lost events');
    } else if (draw < 0.4) member.late.push(payload);
    else {
      const sending = deliver(member, payload, draw < 0.6 ? 2 : 1)
        .catch((error) => {
          member.failure ??= error;
        })
        .finally(() => member.sending.delete(sending));
      member.sending.add(sending);
    }
  });
  async function deliver(member, payload, times = 1) {
    for (let sent = 0; sent < times; sent += 1) {
      const { status } = await call('event', member, {
        payload,
        headers: {
          'content-type': 'application/json',
          'x-forwarded-for': senderAddress(),
          'stripe-signature': signature(payload, DEFAULT_WEBHOOK_SECRET),
        },
      });
      if (status !== 200) throw new Error(`an event was answered ${status}`);
      events.delivered += 1;
      if (sent > 0) events.repeated += 1;
    }
  }
  /**
   * Waits until nothing is on its way any more; what is delivered can make further events. Throws
   * when one could not be delivered: the webhook may refuse none.
   */
  async function settled(member) {
    while (member.sending.size > 0) await Promise.all(member.sending);
    if (member.failure) throw member.failure;
  }
  async function flush(member) {
    const waiting = member.late.splice(0).reverse();
    events.late += waiting.length;
    for (const payload of waiting) await deliver(member, payload);
    await settled(member);
  }

  // ---- What the stand-in has ----

  const invoicesOf = async ({ customer }) =>
    (await stripe(`/mock/ledger?customer=${customer}`)).invoices;
  const outsideOf = (member, invoiceId) => member.outside.filter((l) => l.invoiceId === invoiceId);

  /** Something happens at Stripe to this invoice now. */
  const touch = (member, invoiceId) => {
    const seenAt = member.seenAt.get(invoiceId) ?? clock;
    member.isOldInvoice = clock - seenAt > LOSABLE_DAYS * DAY_MS;
  };

  /** Keeps, for each invoice whose losses changed, what ours and those from outside have taken. */
  async function watch(member) {
    member.isOldInvoice = false;
    for (const { id, paidMinor, refundedMinor, disputedMinor } of await invoicesOf(member)) {
      if (!member.seenAt.has(id)) member.seenAt.set(id, clock);
      if (paidMinor > 0 && !member.known.has(id)) {
        const { data } = await stripe(`/v1/invoice_payments?invoice=${id}`);
        for (const { payment } of data) {
          if (payment.payment_intent)
            paidWith.set(payment.payment_intent, { member, invoiceId: id });
        }
        member.known.add(id);
      }
      const mine = outsideOf(member, id);
      const taken = (isDispute) =>
        sum(
          mine.filter((loss) => Boolean(loss.isDispute) === isDispute),
          (loss) => loss.targetMinor,
        );
      if (taken(true) !== disputedMinor) throw new Error(`${id}: ${disputedMinor} are disputed`);
      const oursMinor = refundedMinor - taken(false);
      const outside = mine.map(({ id: loss, targetMinor, note }) => ({
        id: loss,
        targetMinor,
        note,
      }));
      const move = { oursMinor, outside };
      const moves = member.moves.get(id) ?? [];
      const before = moves.at(-1) ?? { oursMinor: 0, outside: [] };
      if (JSON.stringify(before) !== JSON.stringify(move)) member.moves.set(id, [...moves, move]);
    }
  }

  // ---- The steps ----

  const pendingOf = ({ refunds }) => [...refunds.values()].filter(isPending);
  const openDispute = (member) => member.outside.findLast((loss) => loss.isOpen);
  /** An amount of so much of this, in whole units for whole amounts; 0 when there is less. */
  const amountOf = ({ history: { isWhole } }, minor, part, unit = WHOLE_TOTAL) => {
    const step = isWhole ? unit : 1;
    return Math.floor((minor * part) / step) * step;
  };
  /** The paid invoice a step means: the one of a pending refund, of a void charge, or by a number. */
  async function invoiceFor(member, which, isFit) {
    let paid = (await invoicesOf(member)).filter((one) => isCovered(one) && isFit(one));
    if (which === 'pending') {
      const ids = pendingOf(member)
        .filter((refund) => refund.isOurs)
        .map(({ invoiceId }) => invoiceId);
      paid = paid.filter(({ id }) => ids.includes(id));
    } else if (which === 'void') {
      const ids = await call('paidVoids', member);
      paid = paid.filter(({ id }) => ids.includes(id));
    }
    return paid[typeof which === 'number' ? Math.floor(which * paid.length) : paid.length - 1];
  }
  const unrefunded = ({ paidMinor, refundedMinor }) => Math.max(0, paidMinor - refundedMinor);

  const steps = {
    async ask(member, { budgets, hold, trouble, isDeclined }) {
      if (isDeclined) await steps.decline(member);
      if (budgets.at(-1) < member.asked) member.did.add('lowering');
      member.asked = budgets.at(-1);
      const before = trouble && (await balanceOf(member));
      await call('ask', member, { budgets, hold, trouble, beside: null });
      if (!trouble) return;
      // The credit was set while the draft was made: what the invoice has started with.
      const short = (await invoicesOf(member)).findLast(isShort);
      if (short) member.givenMinor += short.creditUsedMinor - before;
    },
    decline: (member) =>
      stripe(`/mock/customers/${member.customer}/next-payment`, { fail: 'card_declined' }),
    async credit(member, { minor }) {
      member.givenMinor += minor;
      const wish = { amount: String(-minor), currency: 'eur' };
      await stripe(`/v1/customers/${member.customer}/balance_transactions`, wish);
    },
    job: (member) => call('job', member),
    async use(member, { share, plusMinor = 0 }) {
      const day = dayOf(clock - DAY_MS);
      const unit = member.history.isWhole ? WHOLE_MEDIA : 1;
      const { usedMinor } = await call('use', member, { day, share, unit, plusMinor });
      member.usedMinor += usedMinor;
      if (plusMinor > 0) member.did.add('spending after the refund');
      else if (usedMinor > 0 && member.isStopped) member.did.add('late spending');
    },
    share: (member, { share, isOpen }) =>
      call('share', member, {
        day: dayOf(clock - DAY_MS),
        share,
        unit: member.history.isWhole ? WHOLE_MEDIA : 1,
        isOpen,
      }),
    async stop(member, { refundNow }) {
      await call('stop', member, { refundNow });
      member.isStopped = true;
      member.did.add('stop');
    },
    key: (member, { isOn }) => call('key', member, { isOn }),
    async closeout(member) {
      const { hasEnded } = await call('closeout', member);
      if (hasEnded) member.did.add('key away for over 7 days, collection ended');
    },
    lose: (member, { when }) => call('lose', member, { when }),
    wish: ({ customer }) =>
      stripe(`/mock/customers/${customer}/next-refund`, { pending: 'insufficient_funds' }),
    async refuse(member) {
      member.isRefused = true;
      await stripe(`/mock/customers/${member.customer}/next-credit-note`, { refuse: 400 });
    },
    async refund(member) {
      const hadFailed = member.did.has('refund that failed') || member.isRefused;
      const { refundMinor } = await call('refund', member);
      if (hadFailed && refundMinor > 0) member.did.add('refund tried again');
    },
    async settle(member, { act, reason }) {
      const refund = pendingOf(member)[0];
      if (!refund) return;
      const isDisputed = member.outside.some(
        (loss) => loss.isDispute && loss.invoiceId === refund.invoiceId && loss.targetMinor > 0,
      );
      // Only a refund of a payment that is not charged back can still arrive.
      const how = act === 'succeed' && isDisputed ? 'fail' : act;
      const why = isDisputed ? 'charge_for_pending_refund_disputed' : 'insufficient_funds';
      const body = how === 'succeed' ? {} : { reason: reason && isDisputed ? reason : why };
      touch(member, refund.invoiceId);
      await stripe(`/mock/refunds/${refund.id}/${how}`, body);
      const own = member.outside.find((loss) => loss.id === refund.id);
      if (own && how !== 'succeed') own.targetMinor = 0;
    },
    async dashboard(member, { which, part }) {
      const invoice = await invoiceFor(
        member,
        which,
        (one) => !one.disputedMinor && unrefunded(one),
      );
      const amount = invoice ? amountOf(member, unrefunded(invoice), part) : 0;
      if (amount === 0) return;
      touch(member, invoice.id);
      const { id } = await stripe(`/mock/invoices/${invoice.id}/refund`, { amount });
      member.outside.push({ id, invoiceId: invoice.id, targetMinor: amount });
      member.did.add('dashboard refund');
      if (which === 'pending') member.did.add('dashboard refund while ours was pending');
    },
    async note(member, { which, part }) {
      const invoice = await invoiceFor(
        member,
        which,
        (one) => !one.disputedMinor && unrefunded(one),
      );
      if (!invoice) return;
      const most = Math.min(invoice.mediaMinor, unrefunded(invoice) / (1 + MOCK_TAX_RATE));
      const amount = amountOf(member, most, part, WHOLE_LINE);
      if (amount === 0) return;
      const { lines } = await stripe(`/v1/invoices/${invoice.id}`);
      const line = lines.data.find(({ metadata }) => metadata.part === 'advertising');
      touch(member, invoice.id);
      const made = await stripe(`/mock/invoices/${invoice.id}/credit-note`, {
        lines: [{ type: 'invoice_line_item', invoice_line_item: line.id, amount }],
      }).catch((error) => {
        // Of this line less is left to credit after an earlier note: the dashboard refuses it too.
        if (!error.message.includes('is not within what is left to credit')) throw error;
      });
      if (!made) return;
      member.outside.push({
        id: made.id,
        invoiceId: invoice.id,
        targetMinor: made.total,
        note: { subtotal: made.subtotal, taxMinor: made.total - made.subtotal },
      });
      member.did.add('dashboard credit note on one line');
    },
    async dispute(member, { which, part, isInquiry }) {
      if (openDispute(member)) return;
      const invoice = await invoiceFor(member, which, (one) => one.paidMinor > one.disputedMinor);
      const amount = invoice
        ? amountOf(member, invoice.paidMinor - invoice.disputedMinor, part)
        : 0;
      if (amount === 0) return;
      const wish = { amount, inquiry: isInquiry };
      touch(member, invoice.id);
      const { id } = await stripe(`/mock/invoices/${invoice.id}/dispute`, wish);
      const loss = { id, invoiceId: invoice.id, targetMinor: 0, isDispute: true, amount };
      member.outside.push({ ...loss, isOpen: true, isInquiry });
      if (!isInquiry) withdraw(member, member.outside.at(-1), invoice, which);
    },
    async decide(member, { act }) {
      const loss = openDispute(member);
      // An inquiry that was closed, or whose payment had gone back, never becomes a dispute.
      if (!loss || loss.isInquiry !== ['escalate', 'close'].includes(act)) return;
      touch(member, loss.invoiceId);
      if (act === 'escalate') {
        const invoice = (await invoicesOf(member)).find(({ id }) => id === loss.invoiceId);
        if (unrefunded(invoice) === 0) return;
        await stripe(`/mock/disputes/${loss.id}/escalate`, {});
        loss.isInquiry = false;
        withdraw(member, loss, invoice);
        return;
      }
      await stripe(`/mock/disputes/${loss.id}/${act}`, {});
      loss.isOpen = false;
      loss.isLost = act === 'lose';
      if (act !== 'win') return;
      loss.targetMinor = 0;
      member.did.add('dispute won');
    },
    async return(member, { part }) {
      const loss = member.outside.findLast(({ isLost, targetMinor }) => isLost && targetMinor > 0);
      const amount = loss ? amountOf(member, loss.targetMinor, part) : 0;
      if (amount === 0 || amount >= loss.targetMinor) return;
      touch(member, loss.invoiceId);
      await stripe(`/mock/disputes/${loss.id}/return`, { amount });
      loss.targetMinor -= amount;
      member.did.add('dispute lost with a part back');
    },
  };
  function withdraw(member, loss, invoice, which) {
    loss.targetMinor = loss.amount;
    member.did.add('dispute');
    if (which === 'pending') member.did.add('dispute while our refund was pending');
    if (loss.amount > unrefunded(invoice)) member.did.add('dispute of what was refunded');
  }
  const balanceOf = async ({ customer }) =>
    -(await stripe(`/v1/customers/${customer}`)).balance || 0;

  // ---- The days ----

  async function setClock(at) {
    clock = at;
    await stripe('/mock/clock', { now: at / 1000 });
  }

  const members = [];
  await setClock(clock);
  await each(histories, PARALLEL, async (history) => {
    const made = await worker.call({ id: nextId++, op: 'setUp', now: clock, feeBp: FEE_BP });
    const member = {
      ...made,
      history,
      asked: 0,
      isStopped: false,
      isRefused: false,
      givenMinor: 0,
      usedMinor: 0,
      /** What the stand-in made events of for this tenant, those that wait, those on their way. */
      made: 0,
      late: [],
      sending: new Set(),
      /** Why the first one of them could not be delivered. */
      failure: null,
      refunds: new Map(),
      /** The invoices whose payments are in `paidWith`. */
      known: new Set(),
      /** What was taken outside: `{ id, invoiceId, targetMinor, isDispute, ... }`, oldest first. */
      outside: [],
      moves: new Map(),
      /** When an invoice was there first, and whether one of old is being changed now. */
      seenAt: new Map(),
      isOldInvoice: false,
      did: new Set(),
    };
    members.push(member);
    memberOf.set(member.customer, member);
  });
  members.sort((a, b) => a.history.tenant - b.history.tenant);

  const days = [...new Set(histories.flatMap(({ steps: all }) => all.map(({ day }) => day)))];
  for (const day of days.sort((a, b) => a - b)) {
    await setClock(noonOf(day));
    const acting = members.filter(({ history }) => history.steps.some((step) => step.day === day));
    await each(acting, PARALLEL, async (member) => {
      await flush(member);
      await watch(member);
      for (const { do: what, ...more } of member.history.steps.filter((step) => step.day === day)) {
        if (what === 'ask') member.isStopped = false;
        await steps[what](member, more);
        await settled(member);
        await watch(member);
      }
    });
    if (day % 30 === 0) log(`day ${day} done`);
  }

  // What is still on its way arrives, and both jobs come by on three more days.
  for (const after of [1, 2, 3]) {
    await setClock(noonOf(Math.max(...days) + after));
    await each(members, PARALLEL, async (member) => {
      await flush(member);
      await call('job', member);
      await call('closeout', member);
      await settled(member);
      await watch(member);
    });
  }
  await each(members, PARALLEL, async (member) => {
    const { sharedMinor, lostAnswers } = await call('told', member);
    member.sharedMinor = sharedMinor;
    if (lostAnswers > 0) member.did.add('refund whose answer was lost');
    member.balanceMinor = await balanceOf(member);
  });
  await worker.stop();
  if (unknown.length > 0) throw new Error(`events of nobody: ${unknown.slice(0, 5).join(', ')}`);
  return { members, events };
}

// ---------------------------------------------------------------------------------------------
// What is there at the end.

/** The rows of these tenants (ids as SQL literals), one JSON row per tenant. */
export const ledgerRowsQuery = (ids) => `select json_build_object('tenantId', t.id,
    'charges', coalesce((select json_agg(json_build_object('id', c.id, 'purpose', c.purpose,
        'state', c.state, 'throughMonth', c.through_month,
        'createdAt', (extract(epoch from c.created_at) * 1000)::bigint) order by c.id)
      from tenant.ads_charges c where c.tenant_id = t.id), '[]'),
    'refunds', coalesce((select json_agg(json_build_object('id', r.id, 'state', r.state,
        'noteId', r.stripe_credit_note_id, 'refundId', r.stripe_refund_id) order by r.id)
      from tenant.ads_refunds r where r.tenant_id = t.id), '[]'),
    'rows', coalesce((select json_agg(json_build_object('kind', f.kind, 'key', f.source_key,
        'chargeId', f.charge_id, 'mediaMinor', f.media_minor, 'feeMinor', f.fee_minor,
        'taxMinor', f.tax_minor) order by f.id)
      from tenant.ads_funds f where f.tenant_id = t.id), '[]')) as "row"
  from unnest(array[${ids.join(', ')}]::uuid[]) as t(id)`;

/** Judges every member of a lane; `readRows(ids)` answers the objects of `ledgerRowsQuery`. */
export async function judgeLedgerLane({ members }, { url, readRows }) {
  const verdicts = [];
  for (let i = 0; i < members.length; i += 40) {
    const some = members.slice(i, i + 40);
    const found = await readRows(some.map(({ tenantId }) => tenantId));
    for (const member of some) {
      const { tenantId, ...rows } = found.find((one) => one.tenantId === member.tenantId);
      const answer = await fetch(`${url}/mock/ledger?customer=${member.customer}`);
      if (!answer.ok) throw new Error(`stand-in: the ledger answered ${answer.status}`);
      const { invoices } = await answer.json();
      const { moves, did, balanceMinor, givenMinor, usedMinor, sharedMinor, history } = member;
      const money = { balanceMinor, givenMinor, usedMinor, sharedMinor };
      const facts = { ...rows, ...money, invoices, moves, did, isWhole: history.isWhole };
      verdicts.push({ member, facts, ...judgeLedger(facts) });
    }
  }
  return verdicts;
}
