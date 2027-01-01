// The undo of a tenant's newest upgrade: what the page says when the server refuses it. The app's real
// API client is used; only oRPC's link, the part that sends, is a fake under it.
import { afterEach, expect, it, vi } from 'vitest';
import { RollbackUpgrade } from '../src/routes/upgrades/rollback';
import { button, click, dialog, dialogs, endCase, mount, refusal, tx } from './staff-page';

const link = vi.hoisted(() => ({ answer: null as (() => Promise<unknown>) | null }));
vi.mock('@orpc/client/fetch', () => ({
  RPCLink: class {
    call(path: readonly string[]): Promise<unknown> {
      const name = path.join('.');
      if (name !== 'upgrades.rollback' || !link.answer) throw new Error(`no answer for ${name}`);
      return link.answer();
    }
  },
}));
afterEach(endCase);

/** What the page says after the undo was confirmed and `answer` came. */
async function undone(answer: () => Promise<unknown>) {
  link.answer = answer;
  const { host, unmount } = await mount(<RollbackUpgrade tenantId="t1" canEdit={false} />);
  await click(button(host, tx('rollback.open')));
  await click(button(dialog(), tx('rollback.confirm')));
  const notice = host.querySelector('[data-slot="rollback-notice"]');
  const said = { role: notice?.getAttribute('role'), text: notice?.textContent, open: dialogs() };
  await unmount();
  return said;
}
const issue = (message?: string) => ({
  ...{ path: 'pins.orders', code: 'layer_has_data' },
  ...(message === undefined ? {} : { message }),
});
const alert = (text: string) => ({ role: 'alert', text, open: 0 });

it('sentence: shown by the staff undo page', async () => {
  const sentence =
    'You cannot go back to this version. It has no place for 12 entries of Orders. Choose a later version.';
  const refused = async () => {
    throw refusal('VALIDATION', { issues: [issue(sentence)] });
  };
  expect(await undone(refused)).toEqual(alert(sentence));
});

it('shows every sentence, and the general text for any other refusal', async () => {
  const refusedWith = (code: string, data?: unknown) =>
    undone(async () => {
      throw refusal(code, data);
    });
  expect(await refusedWith('VALIDATION', { issues: [issue('First.'), issue('Second.')] })).toEqual(
    alert('First. Second.'),
  );
  const failed = alert(tx('rollback.failed'));
  expect(await refusedWith('VALIDATION', { issues: [issue()] })).toEqual(failed);
  // What the workflows refuse has a list of its own: rollback-refusal.test.tsx.
  const other = { path: 'note', code: 'too_long', message: 'a detail' };
  expect(await refusedWith('VALIDATION', { issues: [other] })).toEqual(failed);
  expect(await refusedWith('CONFLICT', { reason: 'not_upgraded' })).toEqual(
    alert(tx('rollback.nothing')),
  );
  expect(await undone(async () => ({ tenantId: 't1', version: 3, pins: [] }))).toEqual({
    ...{ role: 'status', text: tx('rollback.done', { version: 3 }), open: 0 },
  });
});
