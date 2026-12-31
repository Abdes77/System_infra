// Q41.1502 and Q41.1599: what the live check has to confirm, and that nothing says it has.
import { WIRE_NOTES, wire } from '@erp/ads-wire-linkedin';
import { expect, it } from 'vitest';
import live from '../../../../src/advertising/platforms/linkedin/live.json' with { type: 'json' };

const MONEY = ['draft_holds', 'pause_group', 'budget_unit', 'run_whole', 'figures_unit'];
const NAMED = [...MONEY, 'pause_draft', 'ad_in_draft', 'image_state', 'bid_fields', 'delete_draft'];
NAMED.push('tie', 'group_total', 'page_names', 'member_row', 'lead_right');

const unconfirmed = Object.entries(WIRE_NOTES)
  .filter(([, { confirmed }]) => !confirmed)
  .map(([operation]) => `wire_${operation}`);

it('has exactly the points of the list, and all are open', () => {
  expect(NAMED).toHaveLength(15);
  expect(unconfirmed).toHaveLength(11);
  expect(unconfirmed).toEqual(
    expect.arrayContaining(['wire_manager.createAccount', 'wire_manager.identityState']),
  );
  const wanted = [...NAMED, 'result_repeat', ...unconfirmed];
  expect(Object.keys(live.points).sort()).toEqual(wanted.sort());
  expect(new Set(Object.values(live.points))).toEqual(new Set(['open']));
});

it('names the five money points, each of them a point', () => {
  expect(live.money).toEqual(MONEY);
  for (const id of live.money) expect(Object.keys(live.points)).toContain(id);
});

it('was never checked, and is for the version of the wire', () => {
  expect(Object.keys(live)).toEqual(['apiVersion', 'checkedOn', 'everPassed', 'points', 'money']);
  expect(live.apiVersion).toBe(wire.apiVersion);
  expect(live.checkedOn).toBeNull();
  expect(live.everPassed).toBe(false);
});
