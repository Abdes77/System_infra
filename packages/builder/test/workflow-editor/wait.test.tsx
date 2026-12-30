// The wait itself: it sees what React draws while it waits, also when one answer leads to the next,
// and says what is missing when nothing comes.
import { useEffect, useState } from 'react';
import { afterEach, expect, it } from 'vitest';
import { type Mounted, mount } from '../forms/helpers.tsx';
import { appears } from './wait.ts';

let view: Mounted | undefined;
afterEach(() => view?.unmount());

/** Drawn after `answers` answers, each asked for when the one before is there. */
function Late({ answers }: { answers: number }) {
  const [came, setCame] = useState(0);
  useEffect(() => {
    if (came >= answers) return;
    const timer = setTimeout(() => setCame(came + 1), 60);
    return () => clearTimeout(timer);
  }, [came, answers]);
  return came < answers ? null : <p>here</p>;
}

it.each([1, 3])('sees what is drawn after %i answers', async (answers) => {
  view = mount();
  const { host } = view;
  await view.render(<Late answers={answers} />);
  expect(host.querySelector('p')).toBeNull();
  expect((await appears(() => host.querySelector('p'), 'nothing')).textContent).toBe('here');
});

it('says what never came', async () => {
  await expect(appears(() => null, 'no such thing')).rejects.toThrow('no such thing');
});
