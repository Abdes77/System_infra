// @vitest-environment node
// The cursor tests under node; `cursor.test.ts` runs the same tests under happy-dom.
import { registerCursorTests } from './cursor-run.ts';

registerCursorTests('undefined');
