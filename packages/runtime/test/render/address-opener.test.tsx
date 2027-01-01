// `useAddressOpener` of `AppRuntime`: a link of a block to an address of the app goes the way of the
// app's own links, on an open page and outside one.
import { type BlockDefinition, type BlockRegistry, useAddressOpener } from '@erp/blocks';
import { afterEach, expect, it } from 'vitest';
import { z } from 'zod';
import {
  button,
  click,
  config,
  type MountedApp,
  mountApp,
  nav,
  node,
  page,
  testRegistry,
} from './helpers.tsx';

let app: MountedApp | undefined;
afterEach(async () => {
  await app?.unmount();
  app = undefined;
});

function Goes() {
  const open = useAddressOpener();
  return (
    <button type="button" onClick={() => open?.('/settings/navigation')}>
      goes
    </button>
  );
}
const settings = z.object({});
const goesBlock: BlockDefinition<z.infer<typeof settings>> = {
  type: 'goes',
  version: 1,
  feature: 'core',
  settings,
  migrate: (s) => settings.parse(s),
  component: async () => ({ default: Goes }),
};
function registry(): BlockRegistry {
  const all = testRegistry();
  all.register(goesBlock);
  return all;
}

it('opens an address with the navigation of the app', async () => {
  const home = page('home', 'Home', node('goes', {}));
  app = await mountApp(config([home], [nav('n', 'Home', 'home')]), '/p/home', {
    registry: registry(),
  });
  await click(button('goes'));
  expect(app.navigate.mock.calls).toEqual([['/settings/navigation']]);
});
