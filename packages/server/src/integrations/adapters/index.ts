// The one entry to the adapters (docs/design/part-37.md M2): it imports every vendor file, so
// each registers its adapter, and re-exports the registry's reading side. Production code
// (`integrations/jobs.ts`, `procedures/integrations.ts`) and tests import the adapters from here
// only. TINTS05 to TINTS07 add one import line each.
import './hubspot.ts';
import './gohighlevel.ts';
import './housecall-pro.ts';

export {
  adapterForConnector,
  adapters,
  getAdapter,
} from '../registry.ts';
