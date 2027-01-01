// A refused publish while the question who may see what is still on its way (TUI04S17, review): no
// frame names a record type or a field before the answer is there. `publish-refusal.test.tsx` shows
// what is named after an answer and after none; here the answer is held back and every frame is read.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { click, type Mounted } from '../forms/helpers.tsx';
import {
  button,
  DEAL,
  memorySource,
  ON_DEAL,
  openMenu,
  openWorkflows,
  press,
  STAGE,
  STEP,
  settle,
  TITLE,
} from './helpers.tsx';

let view: Mounted | undefined;
afterEach(async () => {
  view?.unmount();
  view = undefined;
  await settle();
  document.body.innerHTML = '';
});

const MISSING = [
  { kind: 'action', typeId: DEAL, action: 'delete' },
  { kind: 'hidden', typeId: DEAL, fieldId: STAGE },
  { kind: 'readonly', typeId: DEAL, fieldId: TITLE },
  { step: STEP, field: STAGE },
];
const refused = Object.assign(new Error('Validation failed'), {
  code: 'VALIDATION',
  data: {
    issues: [
      { path: `objects.${ON_DEAL}`, code: 'run_as_exceeds', message: JSON.stringify(MISSING) },
    ],
  },
});
const rights = (): string[] =>
  [...document.querySelectorAll('[data-slot="missing-rights"] li')].map(
    (li) => li.textContent ?? '',
  );

describe('a refused publish before it is known what this person may see (TUI04S17)', () => {
  it('names no record type and no field in any frame until the answer is there', async () => {
    let held = false;
    let release = () => {};
    // A member who reads deals and their title, and not their stage.
    const resolved = vi.fn(async () => {
      if (held) {
        await new Promise<void>((answered) => {
          release = answered;
        });
      }
      return {
        version: 1,
        config: {
          recordTypes: [{ id: DEAL, access: { read: { allow: true } }, fields: [{ id: TITLE }] }],
        },
      };
    });
    const frames: string[][] = [];
    const observer = new MutationObserver(() => {
      const drawn = rights();
      if (drawn.length > 0) frames.push(drawn);
    });
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    try {
      const source = memorySource();
      const opened = await openWorkflows({ source, resolved });
      view = opened.view;
      await press((await openMenu(opened.host, 'a_deal'))('Turn off'), 'Enter');
      held = true;
      const asked = resolved.mock.calls.length;
      source.publish = vi.fn(async () => {
        throw refused;
      });
      await click(button('Publish', opened.host));
      await settle(50);

      // Asked, and not answered yet: the four rights are said, without a name.
      expect(resolved.mock.calls.length).toBeGreaterThan(asked);
      expect(rights()).toHaveLength(4);
      expect(frames.length).toBeGreaterThan(0);
      for (const frame of [...frames, rights()]) {
        for (const name of ['Deal', 'Title', 'Stage']) expect(frame.join(' ')).not.toContain(name);
      }

      release();
      await settle(50);
      expect(rights()).toEqual([
        'To delete records of “Deal”',
        'To see something you may not see of “Deal”',
        'To change the field “Title” of “Deal”',
        'To write something you may not see, in the step “Wait”',
      ]);
      // The field hidden from him was in no frame, before or after.
      for (const frame of frames) expect(frame.join(' ')).not.toContain('Stage');
    } finally {
      observer.disconnect();
    }
  });
});
