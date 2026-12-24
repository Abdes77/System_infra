import '../jobs/good.ts';
import '../jobs/good-unknown.ts';
import '../jobs/late.ts';
import type { Typed } from '../jobs/typed.ts';
import { type Typed as Again } from '../jobs/typed.ts';

export type Kept = Typed | Again;
