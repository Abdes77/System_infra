// The worker of the second way of reading: its listener and nothing else. It is an entry of its
// own, which the bundler keeps whole; `tools/bundle/test/ui-side-effects.test.ts` names this file.
import { createWork } from './work.ts';

self.addEventListener(
  'message',
  createWork((answer) => self.postMessage(answer)),
);
