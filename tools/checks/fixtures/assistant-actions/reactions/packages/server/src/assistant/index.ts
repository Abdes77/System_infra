import '../jobs/good.ts';
import '../jobs/good-unknown.ts';
import '../jobs/late.ts';
import '../jobs/formula-recompute.ts';
import '../jobs/record-jobs.ts';
import '../jobs/second.ts';
import type { Typed } from '../jobs/typed.ts';
import { type Typed as Again } from '../jobs/typed.ts';

export type Kept = Typed | Again;
