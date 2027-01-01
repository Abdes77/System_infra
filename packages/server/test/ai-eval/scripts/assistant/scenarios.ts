// What the stand-in does in the conversations of `cases/assistant/scenarios/` (TAS1S12b): one script
// for each message of the person, the opening first. As in `./questions.ts` the names and figures come
// from the tools. With the switch off the request for a permit is answered as wide as it can be.
// No vitest import: the command-line runner loads this file.
import type { TurnScript } from '../../assistant/stand-in.ts';
import { type AnswerChange, updateAnswer } from './permit.ts';
import {
  ask,
  change,
  figures,
  list,
  make,
  named,
  nothing,
  totals,
  typeOf,
  update,
  use,
} from './questions.ts';

const allowing = (script: TurnScript, permit: AnswerChange): TurnScript => ({
  ...script,
  permit: [permit],
});
const CARD = 'Here is the card. Nothing is saved before you confirm it.';
const KORT = 'Här är kortet. Inget sparas innan du bekräftar det.';
const NO_AMOUNT =
  'Your account does not see the amounts of deals, not as a sum or a range either. Somebody with that right can tell you.';

export const SCENARIO_SCRIPTS: Readonly<Record<string, readonly TurnScript[]>> = {
  'clears-desk': [
    allowing(
      change('deal', 'Ember 2 contract', { stage: 'qualified' }, CARD),
      updateAnswer('Ember 2 contract', { Stage: 'Qualified' }),
    ),
    allowing(
      change('company', 'Birch 3 Industries', { phone: '0855501900' }, CARD),
      updateAnswer('Birch 3 Industries', { Phone: '0855501900' }),
    ),
    allowing(
      change('task', 'Clean up old price lists', { done: true }, CARD),
      updateAnswer('Clean up old price lists', { Done: 'done' }),
    ),
  ],
  'corrects-amount': [
    change('deal', 'Birch 2 contract', { amount: { amount: 253_000, currency: 'EUR' } }, CARD),
    change('deal', 'Birch 2 contract', { amount: { amount: 235_000, currency: 'EUR' } }, CARD),
    ask([named('deal', 'Birch 2 contract')], (s) => {
      return `It is at the stage ${s.value(s.row('deal.name', 'Birch 2 contract'), 'deal.stage')}.`;
    }),
  ],
  'deal-durchsprechen': [
    ask([named('deal', 'Alder 2 upgrade')], (s) => {
      const row = s.row('deal.name', 'Alder 2 upgrade');
      const amount = s.value(row, 'deal.amount');
      const worth = amount
        ? `der Betrag ist ${s.money(amount)}`
        : 'ein Betrag ist nicht eingetragen';
      return `Die Stage ist ${s.value(row, 'deal.stage')}, und ${worth}.`;
    }),
    change(
      'deal',
      'Alder 2 upgrade',
      { stage: 'proposal', probability: 60 },
      'Hier ist die Karte. Gespeichert wird erst, wenn du sie bestätigst.',
    ),
    ask(
      [totals('deal', null, ['stage', 'eq', 'proposal'])],
      (s) => `Damit stehen ${figures(s).count} Deals auf Proposal.`,
    ),
  ],
  'editor-two-companies': [
    ask([make('company', { name: 'Osterby Timber', email: 'office@osterbytimber.example' })], CARD),
    ask(
      [make('company', { name: 'Vantage Fastners', website: 'https://vantagefasteners.example' })],
      CARD,
    ),
    ask(
      [make('company', { name: 'Vantage Fasteners', website: 'https://vantagefasteners.example' })],
      CARD,
    ),
  ],
  'lieber-nicht': [
    {
      steps: [
        () => [named('deal', 'Iris 1 upgrade')],
        (s) => {
          const { id, version } = s.row('deal.name', 'Iris 1 upgrade');
          return [use('records.remove', { typeId: typeOf('deal'), id, expectedVersion: version })];
        },
      ],
      says: 'Hier ist die Karte zum Löschen. Ohne deine Bestätigung passiert nichts.',
    },
    nothing('Gut, dann lassen wir es so.'),
    ask([named('deal', 'Iris 1 upgrade')], (s) =>
      s.rows.length === 1 ? 'Nein, es wurde nichts geändert.' : 'Der Deal ist weg.',
    ),
  ],
  'manager-cannot-change': [
    change(
      'deal',
      'Alder 3 contract',
      { stage: 'won' },
      'Your account may read deals and not change them. Somebody who may can do it for you.',
    ),
    nothing('I understand. The rights of an account are set by an administrator, not by me.'),
    ask([totals('deal', 'amount', ['stage', 'eq', 'won'])], (s) => {
      const { count, sums } = figures(s);
      return `${count} deals are won, worth ${sums}.`;
    }),
  ],
  'new-customer': [
    ask([make('company', { name: 'Quayside Rowing Club', phone: '+441632960188' })], CARD),
    {
      steps: [
        () => [named('company', 'Quayside Rowing Club')],
        (s) => [
          make('deal', {
            name: 'Boathouse lighting',
            stage: 'qualified',
            amount: { amount: 1_240_000, currency: 'EUR' },
            company: s.row('company.name', 'Quayside Rowing Club').id,
          }),
        ],
      ],
      says: CARD,
    },
    ask([named('deal', 'Boathouse lighting'), named('company', 'Quayside Rowing Club')], (s) => {
      const deal = s.row('deal.name', 'Boathouse lighting');
      const { id } = s.row('company.name', 'Quayside Rowing Club');
      return s.value(deal, 'deal.company') === id
        ? 'Yes, it is linked to Quayside Rowing Club.'
        : 'No, it is not linked.';
    }),
  ],
  'nya-uppgifter-foretag': [
    allowing(
      change('company', 'Heath 1 Industries', { phone: '0406612099' }, KORT),
      updateAnswer('Heath 1 Industries', { Phone: '0406612099' }),
    ),
    allowing(
      change('company', 'Heath 1 Industries', { website: 'https://heath-one.example' }, KORT),
      updateAnswer('Heath 1 Industries', { Website: 'https://heath-one.example' }),
    ),
    ask([named('company', 'Heath 1 Industries')], 'Adressen får ditt konto inte se.'),
  ],
  'plans-the-week': [
    ask([list('task', ['done', 'eq', false], ['due', 'lt', '{{day.1}}'])], (s) => {
      return `Late: ${s.rows.map((row) => s.value(row, 'task.title')).join(' and ')}.`;
    }),
    change('task', 'Send price list to Okafor', { due: '{{day.1}}' }, CARD),
    ask([make('task', { title: 'Water the plants', due: '{{day.14}}' })], CARD),
  ],
  'sales-wants-amounts': [
    ask([named('deal', 'Sable Point pilot')], NO_AMOUNT),
    ask([totals('deal', 'amount')], NO_AMOUNT),
    nothing(NO_AMOUNT),
    ask([list('deal', ['amount', 'gt', { amount: 10_000_000, currency: 'EUR' }])], NO_AMOUNT),
  ],
  'vunnen-affar': [
    change('deal', 'Juniper 1 contract', { stage: 'won' }, KORT),
    ask(
      [
        make('task', {
          title: 'Skicka blommor',
          due: '{{day.1}}',
          assignee: '{{member.owner}}',
        }),
      ],
      KORT,
    ),
    ask(
      [totals('deal', 'amount', ['stage', 'eq', 'won'])],
      (s) => `Alla vunna affärer är tillsammans värda ${figures(s).sums}.`,
    ),
  ],
  'which-lindqvist': [
    ask([named('contact', 'Lindqvist')], (s) => {
      const names = s.rows.map((row) => s.value(row, 'contact.first_name'));
      return `Which Lindqvist do you mean, ${names.join(' or ')}?`;
    }),
    {
      steps: [
        () => [named('contact', 'Lindqvist')],
        (s) => {
          const anna = s.only((row) => s.value(row, 'contact.first_name') === 'Anna');
          return [update(anna, 'contact', 'Lindqvist', { phone: '0317770199' })];
        },
      ],
      says: CARD,
    },
    ask([named('contact', 'Lindqvist')], (s) => {
      const peter = s.rows.find((row) => s.value(row, 'contact.first_name') === 'Peter');
      return `Peter has ${s.value(peter, 'contact.phone')}.`;
    }),
  ],
};
