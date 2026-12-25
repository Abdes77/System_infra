// The applier of a pack's part `tax` (design part 15, R1; Q15.35): an entity starts with the pack's
// defaults, and a later pack version adds its new codes to a limited list of offered codes. What
// the company chose is never undone: a code it left out is known and stays out. No rate is copied.
import type { OutboxEvent } from '@erp/db';
import {
  packCodeNames,
  packDefaults,
  rowOfPack,
  taxSettingsIn,
  union,
  writeKnownCodes,
  writeTaxSettings,
} from '../finance/tax-settings.ts';
import { definePackApplier } from './apply.ts';

/** The audit row of an apply does not name the settings, so the event carries what joined. */
const changedEvent = (id: string, added: string[] = []): OutboxEvent => ({
  topic: 'finance.tax.changed',
  payload: { kind: 'settings', id, ...(added.length > 0 ? { added } : {}) },
});

definePackApplier({
  part: 'tax',
  areas: ['invoicing', 'purchasing'],
  async apply(tx, ctx, entity, pack) {
    if (ctx.appliedVersion === pack.version || pack.tax === undefined) return;
    const row = rowOfPack(await taxSettingsIn(tx, entity.id), pack);
    if (row === null) {
      await writeTaxSettings(tx, entity.id, packDefaults(pack), ctx.actor.userId);
      return [changedEvent(entity.id)];
    }
    const fresh = packCodeNames(pack).filter((code) => !row.knownCodes.includes(code));
    if (fresh.length === 0) return;
    const knownCodes = union(row.knownCodes, fresh);
    const offered = row.offeredCodes;
    const added = offered === null ? [] : fresh.filter((code) => !offered.includes(code));
    if (offered === null || added.length === 0) {
      await writeKnownCodes(tx, entity.id, knownCodes);
      return;
    }
    const offeredCodes = union(offered, added);
    await writeTaxSettings(tx, entity.id, { ...row, offeredCodes, knownCodes }, ctx.actor.userId);
    return [changedEvent(entity.id, added)];
  },
});
