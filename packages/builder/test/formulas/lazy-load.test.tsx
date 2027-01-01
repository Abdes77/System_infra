// The formula editor's chunk cannot be loaded (the network): the form around it stays with what was
// typed, the reason is said in words, and a button tries again. Here the first import fails.
import { act, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { click, type Mounted, mount, setValue } from '../forms/helpers.tsx';

const chunk = vi.hoisted(() => ({ asked: 0, failures: 1 }));
vi.mock('@erp/ui/formula-editor', () => ({
  get FormulaEditor() {
    chunk.asked += 1;
    if (chunk.asked <= chunk.failures)
      throw new Error('Failed to fetch dynamically imported module');
    return ({ label, value }: { label: string; value: string }) => (
      <textarea aria-label={label} value={value} readOnly />
    );
  },
}));

type Lazy = typeof import('../../src/formulas/LazyFormulaEditor.tsx');
let LazyFormulaEditor: Lazy['LazyFormulaEditor'];
let view: Mounted | undefined;
beforeEach(async () => {
  // The module keeps an editor once it is loaded: each test starts with none.
  vi.resetModules();
  chunk.asked = 0;
  ({ LazyFormulaEditor } = await import('../../src/formulas/LazyFormulaEditor.tsx'));
});
afterEach(() => {
  view?.unmount();
  view = undefined;
});

function Form() {
  const [name, setName] = useState('');
  return (
    <>
      <input aria-label="name" value={name} onChange={(e) => setName(e.target.value)} />
      <LazyFormulaEditor
        label="Formula"
        value="amount * 2"
        onChange={() => undefined}
        names={[]}
        functions={[]}
      />
    </>
  );
}

const wait = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 20));
  });

describe('LazyFormulaEditor without its chunk', () => {
  it('QU05.30 keeps the form, says so and tries again', async () => {
    view = mount();
    const { host } = view;
    await view.render(<Form />);
    await setValue(host.querySelector('input'), 'typed by the person');
    await vi.waitFor(() => expect(host.querySelector('[role="alert"]')).not.toBeNull());
    expect(host.querySelector('[role="alert"]')?.textContent).toBe(
      'The formula editor could not be loaded.',
    );
    expect(host.querySelector('textarea')).toBeNull();
    expect(host.querySelector('input')?.value).toBe('typed by the person');

    const button = host.querySelector('button');
    expect(button?.textContent).toBe('Try again');
    expect(button?.type).toBe('button');
    await click(button);
    await vi.waitFor(async () => {
      await wait();
      expect(host.querySelector('textarea')?.value).toBe('amount * 2');
    }, 4_000);
    expect(host.querySelector('[role="alert"]')).toBeNull();
    expect(host.querySelector('input')?.value).toBe('typed by the person');
    expect(chunk.asked).toBe(2);
    // The pressed button is gone; the focus is in what came in its place.
    expect(document.activeElement).toBe(host.querySelector('textarea'));
  });

  it('QU05.30 says what to do when trying again does not help', async () => {
    chunk.failures = 3;
    view = mount();
    const { host } = view;
    await view.render(<Form />);
    await setValue(host.querySelector('input'), 'typed by the person');
    await vi.waitFor(() => expect(host.querySelector('[role="alert"]')).not.toBeNull());
    for (let n = 0; n < 2; n++) {
      await click(host.querySelector('button'));
      // Asked again and answered: the text alone is there from the first time.
      await vi.waitFor(async () => {
        await wait();
        expect(chunk.asked).toBe(n + 2);
        expect(host.querySelector('[role="alert"]')?.textContent).toBe(
          'The formula editor still could not be loaded. Copy what you typed in this form, then load the page again.',
        );
      }, 4_000);
      expect(host.querySelector('input')?.value).toBe('typed by the person');
      expect(document.activeElement).toBe(host.querySelector('button'));
    }
    expect(chunk.asked).toBe(3);
  });
});
