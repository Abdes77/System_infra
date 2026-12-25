// The settings of the block with a record's panels: the place, the record, and what the page's
// maker changed of the order and of what is shown.
import { z } from 'zod';
import { PANEL_PLACES } from '../../panels.ts';
import { labelOf, recordOperandSchema, UUID } from '../form/settings.ts';

const label = labelOf('module_panels');

/** Panel keys. One that no module has today is kept: the module may come back. */
const panelKeys = () =>
  z.array(
    z
      .string()
      .min(1)
      .max(64)
      .meta(label('panel', 'Panel', { 'x-widget': 'recordPanel' })),
  );

export const modulePanelsSettings = z.object({
  on: z.enum(PANEL_PLACES).meta(label('on', 'Place')),
  typeId: z
    .string()
    .regex(UUID)
    .meta(label('typeId', 'Record type', { 'x-widget': 'recordType' })),
  recordId: recordOperandSchema(label).meta(
    label('recordId', 'Record id', { 'x-widget': 'operand' }),
  ),
  order: panelKeys().max(60).optional().meta(label('order', 'Order of the panels')),
  hidden: panelKeys().max(60).optional().meta(label('hidden', 'Hidden panels')),
});

export type ModulePanelsSettings = z.infer<typeof modulePanelsSettings>;
