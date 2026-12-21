// @vitest-environment node
// The quantity and cost tests in node (design part 14, D10). `numbers.test.ts` runs the same tests
// under happy-dom.
import { registerNumberTests } from './numbers-run.ts';

registerNumberTests('undefined');
