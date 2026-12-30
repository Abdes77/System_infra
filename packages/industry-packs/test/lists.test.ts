import { describe, expect, it } from 'vitest';
import * as entry from '../src/index.ts';
import {
  CHECK_NAMES,
  FIXED_STATES,
  ICON_NAMES,
  MODULE_KEYS,
  MODULE_RANKS,
  MODULES_BY_CONSENT,
  PACK_FIELD_TYPES,
  PACK_ISSUE_CODES,
  PACK_LIMITS,
  PUBLIC_UNIT_COLUMNS,
  PURPOSES,
  RESERVED_PREFIXES,
  UNIT_FIELDS,
  UNIT_STATES,
} from '../src/index.ts';

const words = (text: string) => text.trim().split(/\s+/);

describe('the closed lists', () => {
  it('lists: the modules stand in the order of their ranks', () => {
    expect(MODULE_KEYS.map((key) => [key, MODULE_RANKS[key]])).toEqual([
      ['unit', 10],
      ['buying', 20],
      ['preparation', 30],
      ['pictures', 35],
      ['listings', 38],
      ['work', 40],
      ['billing', 45],
      ['agreements', 48],
      ['sales', 50],
      ['sale_money', 55],
      ['rental', 60],
      ['storage', 70],
      ['showroom', 80],
      ['campaigns', 85],
      ['market', 87],
      ['figures', 90],
      ['suppliers', 95],
    ]);
    expect(MODULE_KEYS).toHaveLength(Object.keys(MODULE_RANKS).length);
  });

  it('lists: purposes, checks, states, field types, icons, codes and limits are the settled ones', () => {
    expect(PURPOSES).toEqual(
      words('register data risk trade_system technical_data market_value lender cover maker'),
    );
    expect(MODULES_BY_CONSENT).toEqual(['market']);
    expect(CHECK_NAMES).toEqual(['iso3779', 'iso10087']);
    expect(UNIT_STATES).toEqual(
      words('expected received in_preparation ready for_sale reserved sold delivered archived'),
    );
    expect(FIXED_STATES).toEqual(['expected', 'received', 'sold', 'archived']);
    expect(PACK_FIELD_TYPES).toEqual(
      words('text longText number money date boolean choice multiChoice url'),
    );
    expect(ICON_NAMES).toEqual(
      words(`car van motorcycle camper boat sailboat engine trailer machine bicycle box building
        tool key tag circle`),
    );
    expect(PACK_ISSUE_CODES).toEqual(
      words(`not_plain_data too_large unknown_member missing_member format missing_language
        word_too_long placeholder_in_word unknown_word unknown_section unknown_module module_needs_consent
        unknown_icon
        unknown_check key_prefix duplicate not_defined field_type not_public state_not_hideable
        pattern address_not_allowed unknown_role unknown_type not_extensible removed_field
        removed_class removed_identifier removed_equipment removed_option type_changed
        key_changed`),
    );
    expect(PACK_LIMITS).toEqual({
      bytes: 1_048_576,
      nodes: 250_000,
      firstIssues: 100,
      nesting: 64,
      classes: 200,
      fields: 400,
      fieldsPerClass: 60,
      equipment: 2000,
      wordForm: 40,
      pattern: 100,
      about: 600,
      avoid: 20,
      indexedPerType: 10,
      formula: 4000,
      pathName: 64,
      issues: 1000,
    });
  });

  it('lists: the neutral fields of a unit tell no cost and no holder, and the public columns are among them', () => {
    expect(UNIT_FIELDS.map((f) => `${f.key}:${f.type}`)).toEqual(
      words(`title:text class:choice identifier:text branch:orgUnit legal_entity:legalEntity
        maker:text model:text variant:text model_year:number first_use_on:date expected_on:date
        colour:text pictures:attachment asked_price:money asked_price_changed_on:date state:choice
        state_since:dateTime holding:choice acquired_on:date disposed_on:date days_held:number
        in_stock_since:date for_sale_since:date sale_price:money sold_on:date
        sold_internally:boolean received_on:date equipment_count:number usage_amount:number
        usage_at:date usage_measure:choice on_hold:boolean`),
    );
    expect(PUBLIC_UNIT_COLUMNS).toEqual(
      words(`title maker model variant model_year first_use_on colour pictures asked_price
        usage_amount`),
    );
    const keys: string[] = UNIT_FIELDS.map((f) => f.key);
    expect(PUBLIC_UNIT_COLUMNS.filter((c) => !keys.includes(c))).toEqual([]);
    expect(keys.filter((key) => /cost|holder/.test(key))).toEqual([]);
  });

  it('lists: no pack can have the first part of a neutral field, or of a cost, as its prefix', () => {
    expect(RESERVED_PREFIXES).toEqual(
      words('legal model first asked state days in for sale sold usage on cost'),
    );
    const firstParts = UNIT_FIELDS.map((f) => f.key)
      .filter((key) => key.includes('_'))
      .map((key) => key.split('_')[0] as string)
      .filter((part) => part.length >= 2 && part.length <= 5);
    expect(firstParts.length).toBeGreaterThan(10);
    for (const part of [...firstParts, 'cost']) expect(RESERVED_PREFIXES).toContain(part);
  });

  it('lists: every list is frozen to the bottom and has no entry twice', () => {
    const lists = Object.entries(entry).filter(([, value]) => typeof value === 'object');
    expect(lists).toHaveLength(20);
    for (const [name, value] of lists) {
      expect(Object.isFrozen(value), name).toBe(true);
      for (const inner of Object.values(value)) expect(Object.isFrozen(inner), name).toBe(true);
      if (!Array.isArray(value)) continue;
      const keys = value.map((v) => (typeof v === 'string' ? v : v.key));
      expect(new Set(keys).size, name).toBe(keys.length);
    }
  });
});
