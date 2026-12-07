// The staff block registry: the standard blocks and the staff-only ones. Later steps (templates,
// tenant configuration) give it to the page runtime and the builder.
import { createRegistry, registerStandardBlocks } from '@erp/blocks';
import { registerStaffBlocks } from '@erp/blocks-staff';

export const registry = createRegistry();
registerStandardBlocks(registry);
registerStaffBlocks(registry);
