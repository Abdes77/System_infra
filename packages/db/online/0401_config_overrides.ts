// Turns every tenant's whole-body overrides into patch entries (docs/design/part-04.md 3.5): for
// a tenant in storage 2, each override of an object live below becomes the changes against that
// object as it is now; an override equal to it is removed; orphans and tombstones stay. Per
// tenant one transaction that locks the state row, proves that the live objects and the issues
// of the stack stay the same, and only then writes one new version (source `upgrade`) and moves
// the open draft onto it. A tenant whose proof fails is left as it is, recorded in the step's
// state and does not stop the others; a tenant in storage 1 is reported as skipped. The work is
// in tools/config/online.ts. Repeating the step, or continuing it after a stop, changes nothing:
// the tenant cursor of `forEachTenant` resumes after the last finished tenant and a converted
// tenant has nothing left to convert. The way back: `rollback` to the version before, or
// `tsx tools/config/storage.ts --to-documents`.

import { convertOverrides } from '../../../tools/config/online.ts';
import type { OnlineStep, OnlineStepContext } from '../src/contract.ts';

export const id = '0401_config_overrides';

export async function run(ctx: OnlineStepContext): Promise<void> {
  await convertOverrides(ctx);
}

export const step: OnlineStep = { id, run };
