// The definition of the block `inboxLeads` (TUI17S06). What it draws is tested over the real data
// layer in `packages/runtime/test/inbox/leads-block.test.tsx`.
import { describe, expect, it } from 'vitest';
import { inboxLeadsBlock } from '../../src/blocks/inboxLeads/definition.ts';

describe('the definition of `inboxLeads`', () => {
  it('belongs to the inbox, fires `open`', () => {
    expect(inboxLeadsBlock).toMatchObject({ feature: 'inbox.core', events: ['open'] });
  });

  it('takes an optional heading and nothing else', () => {
    expect(inboxLeadsBlock.settings.parse({})).toEqual({});
    expect(inboxLeadsBlock.settings.parse({ label: { en: 'Leads' } })).toEqual({
      label: { en: 'Leads' },
    });
    expect(inboxLeadsBlock.settings.safeParse({ typeId: 'lead' }).success).toBe(false);
  });
});
