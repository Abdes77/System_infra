// The panels of a record as tabs. The state holds the panel that is wanted (from the address, or
// the one a person opened); the open tab is worked out from it at each render, so a panel that is
// given later, or taken away, never leaves the block on a tab that is not there. Only the open
// panel is mounted, and its code is loaded when its tab is first opened.
//
// The strip is built from the tabs of `@erp/ui`, beside the one of the `tabs` block, until both
// are made one (docs/BLOCKS.md, "Panels of a record").
import { useTranslation } from '@erp/i18n';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@erp/ui';
import { type ReactNode, useContext, useEffect, useRef, useState } from 'react';
import type { BlockProps } from '../../contract.ts';
import { useBlockRuntime, usePageScope } from '../../hooks.ts';
import {
  classMet,
  type PanelClass,
  type PanelClassReader,
  type PanelPlace,
  type PanelRecord,
  panelClassReader,
  panelsFor,
  type RecordPanel,
} from '../../panels.ts';
import { ShowOnlyContext } from '../../show-only.ts';
import { resolveRecordId } from '../form/model.ts';
import { arrange, needsClass } from './arrange.ts';
import { PanelBody, PanelLoading } from './PanelBody.tsx';
import type { ModulePanelsSettings } from './settings.ts';

/** How long the panel the address names is waited for before another one opens. */
export const CLASS_WAIT_MS = 3_000;

/** One name per place, so a drawer over a page does not share the page's tab. */
const parameterOf = (on: PanelPlace) => `panel.${on}`;

function readAddress(on: PanelPlace): string | null {
  return new URL(window.location.href).searchParams.get(parameterOf(on));
}

function writeAddress(on: PanelPlace, key: string): void {
  const url = new URL(window.location.href);
  url.searchParams.set(parameterOf(on), key);
  window.history.replaceState(window.history.state, '', url);
}

/** What is known of the unit's class, and whether an answer is still waited for. */
interface ClassState {
  known: PanelClass | null | undefined;
  waiting: boolean;
}
/** Nobody can answer, or no panel asks. */
const NO_CLASS: ClassState = { known: undefined, waiting: false };

/**
 * Asks the reader, a hook, for one record. It is mounted only when a reader is set and a panel
 * needs it, and its key is the record, so the wait starts anew for each one.
 */
function WithClass({
  reader: useClass,
  record,
  children,
}: {
  reader: PanelClassReader;
  record: PanelRecord;
  children: (state: ClassState) => ReactNode;
}) {
  const known = useClass(record);
  const [late, setLate] = useState(false);
  const unknown = known === undefined;
  useEffect(() => {
    if (!unknown) return;
    const timer = setTimeout(() => setLate(true), CLASS_WAIT_MS);
    return () => clearTimeout(timer);
  }, [unknown]);
  return children({ known, waiting: unknown && !late });
}

/** Moves the row, and nothing else, until the tab stands inside it. */
function bringIntoView(row: HTMLElement, tab: HTMLElement): void {
  const outer = row.getBoundingClientRect();
  const inner = tab.getBoundingClientRect();
  // Distances on the screen, so the same in both reading directions.
  if (inner.left < outer.left) row.scrollLeft += inner.left - outer.left;
  else if (inner.right > outer.right) row.scrollLeft += inner.right - outer.right;
}

interface PanelTabsProps {
  id: string;
  /** Everything this person may be given, the class not judged yet. */
  panels: readonly RecordPanel[];
  record: PanelRecord;
  classState: ClassState;
  wanted: string | null;
  /** Keeps the panel that was opened by itself. */
  onOpened: (key: string) => void;
  /** A person chose a tab. */
  onChoose: (key: string) => void;
}

function PanelTabs({
  id,
  panels,
  record,
  classState: { known, waiting },
  wanted,
  onOpened,
  onChoose,
}: PanelTabsProps) {
  const { t } = useTranslation('records');
  const row = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);

  const shown = panels.filter((panel) => classMet(panel.needs, known));
  const named = panels.find((panel) => panel.key === wanted);
  let active: RecordPanel | undefined = shown[0];
  if (named && shown.includes(named)) active = named;
  else if (named && needsClass(named) && waiting) active = undefined;
  const activeKey = active?.key;

  useEffect(() => {
    if (activeKey !== undefined && activeKey !== wanted) onOpened(activeKey);
  });

  // A tab focused while none was open is the tab stop of the strip, and would open by itself at
  // the next Tab into it. So the first tab to open becomes the tab stop.
  const [listNumber, setListNumber] = useState(0);
  const hadOpen = useRef(activeKey !== undefined);
  useEffect(() => {
    const opened = activeKey !== undefined && !hadOpen.current;
    hadOpen.current = activeKey !== undefined;
    if (!opened || !row.current) return;
    if (row.current.contains(row.current.ownerDocument.activeElement)) {
      const tab = row.current.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
      tab?.focus({ preventScroll: true });
    } else {
      // A new list has no tab stop yet: the next Tab into it goes to the open tab.
      setListNumber((n) => n + 1);
    }
  }, [activeKey]);

  const strip = shown.map((panel) => panel.key).join(' ');
  // Also when a tab is added or taken away: that moves the open one.
  useEffect(() => {
    const tab = row.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
    if (row.current && tab) bringIntoView(row.current, tab);
  }, [activeKey, strip]);

  // Also while the address names a panel that may still come: a block without a tab is no block.
  if (shown.length === 0) return null;
  return (
    <section
      data-slot="module-panels-block"
      data-block-id={id}
      // A slot leaves no space between its blocks.
      className="min-w-0 not-first:mt-4"
    >
      {/* Without an open tab the first one takes the focus, and must not open by that. */}
      <Tabs
        value={activeKey ?? ''}
        onValueChange={onChoose}
        activationMode={active ? 'automatic' : 'manual'}
        className="min-w-0 gap-3"
      >
        <div
          ref={row}
          data-slot="module-panels-row"
          className="overflow-x-auto overflow-y-hidden border-b"
        >
          <TabsList
            key={listNumber}
            variant="line"
            aria-label={t('module_panels.label')}
            className="w-max justify-start"
          >
            {shown.map((panel) => (
              <TabsTrigger
                key={panel.key}
                value={panel.key}
                data-tab-id={panel.key}
                className="px-3 group-data-[orientation=horizontal]/tabs:after:bottom-[-3px]"
              >
                {t(panel.labelKey)}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>
        {active ? (
          <TabsContent
            key={active.key}
            ref={content}
            value={active.key}
            data-panel={active.key}
            className="min-w-0 rounded-md focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            <PanelBody
              key={`${active.key}:${record.typeId}:${record.recordId}`}
              panel={active}
              record={record}
              // The button that was pressed is about to go.
              onRetry={() => content.current?.focus()}
            />
          </TabsContent>
        ) : (
          <PanelLoading />
        )}
      </Tabs>
    </section>
  );
}

/** Another place is another block: its own tab from the address, and its own panels. */
export default function ModulePanelsBlock(props: BlockProps<ModulePanelsSettings>) {
  return <PanelsOfPlace key={props.settings.on} {...props} />;
}

function PanelsOfPlace({ id, settings }: BlockProps<ModulePanelsSettings>) {
  const { on, typeId } = settings;
  const showOnly = useContext(ShowOnlyContext);
  const { features } = useBlockRuntime('module_panels');
  const { scope, recordTypes } = usePageScope();
  const [wanted, setWanted] = useState(() => (showOnly ? null : readAddress(on)));

  const recordId = resolveRecordId(settings.recordId, scope);
  if (recordId === null) return null;
  const record = { typeId, recordId };
  const panels = arrange(panelsFor(on, typeId, { features, recordTypes }), settings);
  const tabs = (classState: ClassState) => (
    <PanelTabs
      id={id}
      panels={panels}
      record={record}
      classState={classState}
      wanted={wanted}
      onOpened={setWanted}
      onChoose={(key) => {
        setWanted(key);
        if (!showOnly) writeAddress(on, key);
      }}
    />
  );
  const reader = panelClassReader();
  if (reader === null || on !== 'unit' || !panels.some(needsClass)) return tabs(NO_CLASS);
  return (
    <WithClass key={`${typeId}:${recordId}`} reader={reader} record={record}>
      {tabs}
    </WithClass>
  );
}
