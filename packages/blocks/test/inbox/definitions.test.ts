// The definitions of the three blocks of TUI17: feature, slot, events and settings, final from
// version 1. `standard.test.ts` holds them to the pattern of every block.
import { describe, expect, it } from 'vitest';
import { createRegistry, registerStandardBlocks } from '../../src';

const registry = createRegistry();
registerStandardBlocks(registry);
const get = (type: string) => {
  const def = registry.get(type);
  if (!def) throw new Error(`no block ${type}`);
  return def;
};
const ID = '0190a2c4-0000-7000-8000-0000000000a1';

describe('the inbox and meetings blocks', () => {
  it('have their feature, slot and events, and no print', () => {
    const facts = ['inboxLeads', 'inboxConversation', 'meetings'].map((type) => {
      const { version, feature, slots, events, print } = get(type);
      return { type, version, feature, slots, events, print };
    });
    expect(facts).toEqual([
      { type: 'inboxLeads', version: 1, feature: 'inbox.core', events: ['open'] },
      {
        type: 'inboxConversation',
        version: 1,
        feature: 'inbox.core',
        slots: ['subject'],
        events: ['conversation'],
      },
      { type: 'meetings', version: 1, feature: 'schedule.core' },
    ]);
  });

  it.each([
    ['inboxLeads', {}],
    ['inboxLeads', { label: { en: 'Inbox' } }],
    ['inboxConversation', { leadId: { value: ID } }],
    ['inboxConversation', { leadId: { var: 'page.id' } }],
    ['meetings', {}],
    ['meetings', { label: { en: 'Meetings' }, bookingId: { var: 'page.id' } }],
  ])('%s accepts %j', (type, settings) => {
    expect(get(type).migrate(settings, 1)).toEqual(settings);
  });

  it.each([
    ['inboxLeads', { typeId: ID }],
    ['inboxLeads', { label: 'Inbox' }],
    ['inboxConversation', {}],
    ['inboxConversation', { leadId: ID }],
    ['inboxConversation', { leadId: { field: 'id' } }],
    ['meetings', { bookingId: ID }],
    ['meetings', { leadId: { value: ID } }],
  ])('%s refuses %j', (type, settings) => {
    expect(() => get(type).migrate(settings, 1)).toThrow();
  });

  it('declare no data: their reads are not records of the page', () => {
    const scope = { user: { id: null }, now: '2026-12-23T00:00:00.000Z' };
    for (const type of ['inboxLeads', 'inboxConversation', 'meetings']) {
      expect(get(type).data?.({}, scope)).toEqual([]);
    }
  });
});
