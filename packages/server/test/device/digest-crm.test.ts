// The CRM template on an offline device is what it was before erasures came (T12IS02,
// docs/design/part-12-t12i.md, section 1, row 9): what an erasure proposes is a rule over the field
// types, and no field of the template got the tag `personal`, which would take names and addresses
// off every device (`offDeviceFields`). A change of a type's fields on purpose changes its line.
import { join } from 'node:path';
import { type ConfigDoc, effectiveConfig, parseConfigDoc, toSchemaView } from '@erp/config';
import type { RecordTypeDef } from '@erp/records';
import { systemPolicy } from '@erp/records/system';
import { expect, it } from 'vitest';
import { readTemplate, templatesDir } from '../../../../tools/seed/templates.mjs';
import { offDeviceFields, typeDigest } from '../../src/device/digest.ts';

const crm = readTemplate(join(templatesDir, 'crm')) as { id: string; doc: ConfigDoc };
const doc = parseConfigDoc(crm.doc);
const schema = toSchemaView(
  effectiveConfig({
    layers: [{ templateId: crm.id, version: 1, doc }],
    doc: { schemaVersion: doc.schemaVersion, objects: [] },
  }),
);
const policy = systemPolicy().all;

/** By type: its digest under the rule that allows everything, and the fields kept off devices. */
const WAS: Record<string, [digest: string, offDevice: string[]]> = {
  company: ['728aa920fdc0c7f5', []],
  contact: ['0aeb52ac8b1b52fe', []],
  deal: ['4c366911f206b307', []],
  inbox_conversation: ['9bc8bffd248e61da', []],
  inbox_message: ['8078af86805fc539', []],
  interaction: ['a43503b325552fc0', []],
  invoice: [
    '9fa1fdc4f5270baa',
    [
      'net_total',
      'tax_total',
      'total',
      'net_total_base',
      'tax_total_base',
      'total_base',
      'paid_amount',
      'credited_amount',
      'open_amount',
    ],
  ],
  invoice_line: ['f6348cf66a8b78f4', ['unit_price', 'net_amount', 'net_base']],
  invoice_tax: ['9b4561d82554c3f2', ['taxable', 'tax', 'taxable_base', 'tax_base']],
  lead: ['09c592380ed75205', []],
  note: ['c2dfa6f79e94e0d0', []],
  product: ['06f5860e83e53ae5', ['unit_price']],
  quote: ['7188aa7505a977df', []],
  quote_line: ['5ed986b6315fc302', []],
  schedule_booking: ['aa0bef7702cca303', []],
  task: ['caca8c2fda9f8504', []],
};

it('every type of the template has the digest and the fields kept off a device it had', () => {
  if (policy === undefined) throw new Error('systemPolicy() has no rule for all types');
  const keysOff = (type: RecordTypeDef) =>
    offDeviceFields(type).map((id) => type.fields.find((f) => f.id === id)?.key);
  const now = Object.fromEntries(
    schema.types.map((type) => [type.key, [typeDigest(type, policy), keysOff(type)]]),
  );
  expect(now).toEqual(WAS);
});
