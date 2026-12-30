// The handlers of `intake` (packages/api-contract/src/contract/intake), a file for each part.
import { collect } from './collect.ts';
import { documents } from './documents.ts';
import { files } from './files.ts';
import { plan } from './plan.ts';
import { projects, runs } from './projects.ts';
import { tables } from './tables.ts';

export const intake = { projects, runs, files, documents, collect, tables, plan };
