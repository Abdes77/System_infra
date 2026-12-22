// The handlers of `intake` (packages/api-contract/src/contract/intake), a file for each part.
import { collect } from './collect.ts';
import { files } from './files.ts';
import { projects, runs } from './projects.ts';

export const intake = { projects, runs, files, collect };
