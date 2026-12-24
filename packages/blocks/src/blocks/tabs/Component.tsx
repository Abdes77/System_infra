// The tabs block in the page. The active tab is the page variable named in the settings (the first
// tab when it holds nothing valid). Choosing a tab sets the variable and writes it to the address,
// so a reload or a shared link opens the same tab; the address is read once, when the block shows.
// A tab that names a feature the company does not have is not offered.
import { text as pickText, useTranslation } from '@erp/i18n';
import { type KeyboardEvent, useEffect, useRef } from 'react';
import type { BlockProps } from '../../contract.ts';
import { useBlockRuntime, usePageScope } from '../../hooks.ts';
import type { TabsSettings } from './settings.ts';

function writeAddress(name: string, value: string): void {
  const url = new URL(window.location.href);
  url.searchParams.set(name, value);
  window.history.replaceState(window.history.state, '', url);
}

export default function TabsBlock({ id, settings, slots }: BlockProps<TabsSettings>) {
  const { i18n } = useTranslation('records');
  const { scope, setVariable } = usePageScope();
  const { features } = useBlockRuntime();
  const { variable } = settings;
  const tabs = settings.tabs.filter((t) => !t.feature || features.includes(t.feature));
  const ids = tabs.map((t) => t.id);
  const held = scope.vars?.[variable];
  const active = typeof held === 'string' && ids.includes(held) ? held : (ids[0] as string);
  const buttons = useRef<Record<string, HTMLButtonElement | null>>({});

  useEffect(() => {
    const fromAddress = new URL(window.location.href).searchParams.get(variable);
    if (fromAddress && ids.includes(fromAddress)) setVariable(variable, fromAddress);
  }, []);

  // The row scrolls inside itself; only that row is moved, never the page.
  useEffect(() => {
    const button = buttons.current[active];
    const row = button?.parentElement;
    if (!button || !row) return;
    const tab = button.getBoundingClientRect();
    const box = row.getBoundingClientRect();
    if (tab.left < box.left) row.scrollLeft += tab.left - box.left;
    else if (tab.right > box.right) row.scrollLeft += tab.right - box.right;
  }, [active]);

  const choose = (tab: string) => {
    setVariable(variable, tab);
    writeAddress(variable, tab);
  };
  // Arrow keys follow the reading direction: in an RTL page ArrowLeft goes to the next
  // tab. Home and End go to the first and the last tab.
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const rtl = event.currentTarget.closest('[dir]')?.getAttribute('dir') === 'rtl';
    const forward = rtl ? 'ArrowLeft' : 'ArrowRight';
    const back = rtl ? 'ArrowRight' : 'ArrowLeft';
    let target: number;
    if (event.key === forward || event.key === 'ArrowDown') target = index + 1;
    else if (event.key === back || event.key === 'ArrowUp') target = index - 1;
    else if (event.key === 'Home') target = 0;
    else if (event.key === 'End') target = ids.length - 1;
    else return;
    event.preventDefault();
    const next = ids[(target + ids.length) % ids.length] as string;
    choose(next);
    buttons.current[next]?.focus();
  };

  if (tabs.length === 0) return null;

  return (
    <section data-slot="tabs-block" data-block-id={id} className="flex flex-col gap-3">
      <div className="border-b">
        <div role="tablist" className="-mb-px flex gap-1 overflow-x-auto">
          {tabs.map((tab, i) => (
            <button
              key={tab.id}
              ref={(el) => {
                buttons.current[tab.id] = el;
              }}
              type="button"
              role="tab"
              id={`${id}-tab-${tab.id}`}
              aria-selected={tab.id === active}
              aria-controls={`${id}-panel-${tab.id}`}
              tabIndex={tab.id === active ? 0 : -1}
              data-tab-id={tab.id}
              className="shrink-0 border-b-2 border-transparent px-3 py-2 text-sm whitespace-nowrap focus-visible:-outline-offset-2 aria-selected:border-primary aria-selected:font-medium"
              onClick={() => choose(tab.id)}
              onKeyDown={(e) => onKeyDown(e, i)}
            >
              {pickText(tab.label, i18n.language)}
            </button>
          ))}
        </div>
      </div>
      <div
        role="tabpanel"
        id={`${id}-panel-${active}`}
        aria-labelledby={`${id}-tab-${active}`}
        data-tab-panel={active}
      >
        {slots?.[active]}
      </div>
    </section>
  );
}
