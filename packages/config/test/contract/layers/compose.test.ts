// configuration.md §3.7: `composeLayers` of `@erp/config` against the frozen cases.
import { composeLayers } from '../../../src/index.ts';
import { describeCompose } from './compose-cases.ts';

describeCompose((raw) => composeLayers(raw));
