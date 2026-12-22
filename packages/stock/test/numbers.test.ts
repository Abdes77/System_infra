// The quantity and cost tests in the `browser` project of vitest.config.ts (happy-dom), where a
// package's tests land by default (design part 14, D10). `numbers.node.test.ts` runs the same
// tests in node.
import { registerNumberTests } from './numbers-run.ts';

registerNumberTests('object');
