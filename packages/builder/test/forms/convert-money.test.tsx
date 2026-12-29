// The setting `convertMoney` of the four total blocks is a switch of the generated settings form,
// with no editor code of its own.
import { type AnyBlockDefinition, createRegistry, registerStandardBlocks } from '@erp/blocks';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { SettingsForm } from '../../src';
import { byLabel, click, lookups, type Mounted, mount } from './helpers.tsx';

const registry = createRegistry();
registerStandardBlocks(registry);

let view: Mounted | undefined;
afterEach(async () => {
  await view?.unmount();
  view = undefined;
});

describe.each(['figure', 'chart', 'board', 'list'])('the %s settings form', (type) => {
  it('shows the switch, off, and turns it on', async () => {
    const def = registry.get(type) as AnyBlockDefinition;
    let latest: Record<string, unknown> = {};
    function Form() {
      const [value, setValue] = useState<Record<string, unknown>>({});
      return (
        <SettingsForm
          def={def}
          value={value}
          lookups={lookups}
          onChange={(v) => {
            latest = v;
            setValue(v);
          }}
        />
      );
    }
    view = mount();
    await view.render(<Form />);
    const toggle = byLabel(view.host, 'Convert amounts to the base currency') as HTMLElement;
    expect(toggle.getAttribute('role')).toBe('switch');
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    await click(toggle);
    expect(latest.convertMoney).toBe(true);
  });
});
