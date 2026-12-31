// configuration.md §10.1 to §10.5, §10.8: `planLayers` of `@erp/config` against the frozen cases.
import { planLayers } from '../../../src/index.ts';
import { describePlan } from './plan-cases.ts';

describePlan(planLayers);
