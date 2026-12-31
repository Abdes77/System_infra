// The scope matrix (design part 12, 5.3; KPI K2) on `table` storage; `scopes.test.ts` runs it on
// `json` storage and holds the cases about the whole matrix. The shared body is `scopes-cases.ts`.
import { scopeMatrix } from './scopes-cases.ts';

scopeMatrix('table');
