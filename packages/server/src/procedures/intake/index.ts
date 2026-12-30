// The handlers of `intake` (packages/api-contract/src/contract/intake), a file for each part.
import { collect } from './collect.ts';
import { files } from './files.ts';
import { plan } from './plan.ts';
import { preview } from './preview.ts';
import { projects, runs } from './projects.ts';
import { tables } from './tables.ts';

export const intake = { projects, runs, files, collect, tables, plan, preview };
