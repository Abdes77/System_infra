// `node test/damage/write-heavy.ts`: writes the inputs of the group `heavy` one after another into
// `.tmp/timpr-heavy`. A process of its own, so that no measured one holds what making them took.
import { mkdirSync } from 'node:fs';
import { hostile } from '../cases/heavy.ts';
import { HEAVY } from './inputs.ts';

mkdirSync(HEAVY, { recursive: true });
for (const { id, write } of hostile) write(`${HEAVY}${id}.bin`);
