// `useSameStaff`: what the forms cannot show, a read of `staff.me` that was under way before the
// other person signed in, and a check without a connection.
import { onlineManager } from '@tanstack/react-query';
import { act } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { useSameStaff } from '../src/views/same-staff';
import { mount, settle } from './staff-page';

const fake = vi.hoisted(() => ({ me: vi.fn() }));
vi.mock('../src/api', () => ({ meQuery: () => ({ queryKey: ['me'], queryFn: fake.me }) }));

let check: () => Promise<void> = async () => {};
function Form() {
  check = useSameStaff(true);
  return null;
}

let page: Awaited<ReturnType<typeof mount>>;
afterEach(async () => {
  onlineManager.setOnline(true);
  await page.unmount();
});
const draw = async () => {
  fake.me.mockReset().mockResolvedValue({ staffId: 's1' });
  page = await mount(<Form />);
  await settle();
};
/** Why nothing may be sent; undefined: it may. */
const refused = async (): Promise<string | undefined> => {
  let reason: string | undefined;
  await act(async () => {
    reason = await check().then(
      () => undefined,
      (error: { data: { reason: string } }) => error.data.reason,
    );
  });
  return reason;
};

it('does not take the answer of a read that was under way before somebody else signed in', async () => {
  await draw();
  expect(await refused()).toBeUndefined();
  let late: (me: { staffId: string }) => void = () => {};
  fake.me.mockReturnValueOnce(
    new Promise((resolve) => {
      late = resolve;
    }),
  );
  const under = page.client.refetchQueries({ queryKey: ['me'] });
  fake.me.mockResolvedValue({ staffId: 's2' });
  setTimeout(() => late({ staffId: 's1' }), 20);
  expect(await refused()).toBe('other_staff');
  await under;
});

it('refuses at once without a connection, and is not kept until there is one again', async () => {
  await draw();
  await act(async () => onlineManager.setOnline(false));
  fake.me.mockRejectedValue(new TypeError('Failed to fetch'));
  expect(await refused()).toBe('who_unread');
});
