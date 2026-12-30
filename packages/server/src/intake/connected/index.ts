// The collector of connected projects, known to the job `intake.collect` as soon as this module is
// loaded.
import { registerCollector } from '../collect.ts';
import { connectedCollector } from './collector.ts';

export {
  CONNECTED_SLICE_MS,
  type ConnectedCollectorOptions,
  type ConnectedSlice,
  connectedCollector,
  type OnRows,
} from './collector.ts';

registerCollector('connector', connectedCollector());
