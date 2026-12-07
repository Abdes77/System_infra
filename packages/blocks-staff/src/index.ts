// @erp/blocks-staff: block types only the admin app registers, next to the standard ones.
import type { BlockRegistry } from '@erp/blocks';

export { STAFF_ONLY_MARKER } from './marker';

/** Registers the staff-only block types; none exist yet. */
export function registerStaffBlocks(_registry: BlockRegistry): void {}
