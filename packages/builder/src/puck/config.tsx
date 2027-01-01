// Puck's configuration, made from the block registry: one Puck component per block type that
// draws the real block in preview mode. A block's children and named slots are Puck slot fields
// (`children`, `s_<name>`); its settings and events are custom fields, the first drawn by the
// generated `SettingsForm` (docs/BLOCKS.md), so a new block type needs no editor code.
import {
  type AnyBlockDefinition,
  BlockBoundary,
  type BlockRegistry,
  blockShown,
  settingsJsonSchema,
  useBlockRuntime,
  usePageScope,
} from '@erp/blocks';
import type { Action, BlockNode, JsonObject, PageBody } from '@erp/config';
import { useTranslation } from '@erp/i18n';
import { Button, InlineActions } from '@erp/ui';
import { type Config, createUsePuck } from '@puckeditor/core';
import { type ReactNode, useMemo } from 'react';
import { EventScopeProvider } from '../forms/context.tsx';
import { ActionEditor, emptySettings, FormLookupsProvider, SettingsForm } from '../forms/index.ts';
import { addedAction } from '../page-editor/BlockPanel.tsx';
import { offeredIn } from '../print/registry.ts';
import { eventScopeOf } from '../workflow-editor/block-types.ts';
import { CHILDREN_PROP, SLOT_PREFIX, slotOfProp, slotProp, slotsByType } from './convert.ts';
import { useVisualEnv } from './env.tsx';

type Props = Record<string, unknown> & { id: string };
type SlotRender = (props?: Record<string, unknown>) => ReactNode;

const usePuckSelector = createUsePuck();

/** One string per set of slots a type has in the page: a change of it needs a new Puck config. */
export function slotSignature(page: PageBody, registry: BlockRegistry): string {
  return JSON.stringify(
    [...slotsByType(page, registry)].map(([type, names]) => [type, [...names].sort()]).sort(),
  );
}

/**
 * Stands in for a block that has nothing to show on the canvas, which has no records: there its
 * `BlockBoundary` draws nothing, and the block could be neither seen nor picked. Only for a
 * definition with `shown`, the only one that is asked. A block whose feature is off gets none.
 */
function AbsentBlock({ def, node }: { def: AnyBlockDefinition; node: BlockNode }) {
  const { t } = useTranslation('builder');
  const { features } = useBlockRuntime('AbsentBlock');
  const { recordTypes } = usePageScope();
  const absent = useMemo(
    () => features.includes(def.feature) && !blockShown(def, node, { features, recordTypes }),
    [def, node, features, recordTypes],
  );
  if (!absent) return null;
  return (
    <div
      role="note"
      data-slot="visual-block-absent"
      className="flex flex-col gap-1 rounded-md border border-dashed p-3 text-sm"
    >
      <span className="font-medium">
        {t(`pages.block.${node.type}`, { defaultValue: node.type })}
      </span>
      <span className="text-muted-foreground">{t('pages.visual.shownWhenPresent')}</span>
    </div>
  );
}

function BlockView({ props, type }: { props: Props; type: string }) {
  const { registry } = useVisualEnv();
  const node = useMemo<BlockNode>(
    () => ({
      id: props.id,
      type,
      v: typeof props.v === 'number' ? props.v : 1,
      settings: (props.settings ?? {}) as JsonObject,
    }),
    [props.id, props.v, props.settings, type],
  );
  const def = registry.get(type);
  const slots: Record<string, ReactNode> = {};
  let children: ReactNode;
  for (const [key, value] of Object.entries(props)) {
    if (typeof value !== 'function') continue;
    const Slot = value as SlotRender;
    if (key === CHILDREN_PROP) children = <Slot />;
    else if (key.startsWith(SLOT_PREFIX)) slots[slotOfProp(key) as string] = <Slot />;
  }
  return (
    <div data-slot="visual-block" data-block-type={type} data-block-id={props.id}>
      {def?.shown ? <AbsentBlock def={def} node={node} /> : null}
      <InlineActions>
        <BlockBoundary registry={registry} node={node} slots={slots}>
          {children}
        </BlockBoundary>
      </InlineActions>
    </div>
  );
}

interface CustomRenderProps {
  value: unknown;
  onChange(value: unknown): void;
}

function SettingsField({
  def,
  type,
  value,
  onChange,
}: CustomRenderProps & { def: AnyBlockDefinition | undefined; type: string }) {
  const { t } = useTranslation('builder');
  const { lookups } = useVisualEnv();
  if (!def) {
    return (
      <p role="status" className="text-sm text-muted-foreground">
        {t('pages.unknownBlock', { type })}
      </p>
    );
  }
  return (
    <section data-slot="block-panel" className="flex flex-col gap-3">
      <h3 className="m-0 text-base font-medium">{t('pages.settings')}</h3>
      <SettingsForm
        def={def}
        value={(value ?? {}) as Record<string, unknown>}
        lookups={lookups}
        withinForm
        onChange={(next) => onChange(next)}
      />
    </section>
  );
}

/** What an event of the block chosen in Puck can hand on; another block starts its editors anew. */
function ChosenBlockScope({ event, children }: { event: string; children: ReactNode }) {
  const { page, features = [] } = useVisualEnv();
  const item = usePuckSelector((s) => s.selectedItem);
  const node = (item?.props ?? {}) as Props;
  return (
    <EventScopeProvider key={node.id} value={eventScopeOf(page, node, event, features)}>
      {children}
    </EventScopeProvider>
  );
}

function EventsField({ def, value, onChange }: CustomRenderProps & { def: AnyBlockDefinition }) {
  const { t } = useTranslation('builder');
  const { lookups } = useVisualEnv();
  const on = (value ?? {}) as Record<string, Action>;
  const set = (event: string, action: Action | undefined) => {
    const next = { ...on };
    if (action) next[event] = action;
    else delete next[event];
    onChange(Object.keys(next).length > 0 ? next : undefined);
  };
  return (
    <section data-slot="block-events" className="flex flex-col gap-2">
      <h3 className="m-0 text-base font-medium">{t('pages.events')}</h3>
      <FormLookupsProvider lookups={lookups}>
        {(def.events ?? []).map((event) => {
          const action = on[event];
          return (
            <div key={event} className="flex flex-col gap-2">
              {action ? (
                <>
                  <ChosenBlockScope event={event}>
                    <ActionEditor
                      label={t('pages.event', { name: event })}
                      value={action}
                      onChange={(next) => set(event, next)}
                    />
                  </ChosenBlockScope>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    aria-label={`${t('pages.removeAction')} (${event})`}
                    onClick={() => set(event, undefined)}
                  >
                    {t('pages.removeAction')}
                  </Button>
                </>
              ) : (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => set(event, addedAction(lookups))}
                >
                  {t('pages.addAction')}: {t('pages.event', { name: event })}
                </Button>
              )}
            </div>
          );
        })}
      </FormLookupsProvider>
    </section>
  );
}

export interface ConfigInput {
  registry: BlockRegistry;
  /** The feature keys that are on: only their blocks are offered, the rest still draw. */
  features: readonly string[];
  /** The page being edited: its block types and slots are all in the config. */
  page: PageBody;
  /** Catalog text for the labels of the config. */
  label(type: string): string;
  /** The title of the category that holds the blocks. */
  categoryTitle: string;
}

/** The Puck config for a page: every block type of the registry and of the page. */
export function puckConfig({
  registry,
  features,
  page,
  label,
  categoryTitle,
}: ConfigInput): Config {
  const slotMap = slotsByType(page, registry);
  const types = new Set<string>([...registry.list().map((d) => d.type), ...slotMap.keys()]);
  const components: Record<string, unknown> = {};
  const offered: string[] = [];
  for (const type of [...types].sort()) {
    const def = registry.get(type);
    const fields: Record<string, unknown> = {
      settings: {
        type: 'custom',
        label: label('settings'),
        render: ({ value, onChange }: CustomRenderProps) => (
          <SettingsField def={def} type={type} value={value} onChange={onChange} />
        ),
      },
    };
    if (def && (def.events ?? []).length > 0) {
      fields.on = {
        type: 'custom',
        label: label('events'),
        render: ({ value, onChange }: CustomRenderProps) => (
          <EventsField def={def} value={value} onChange={onChange} />
        ),
      };
    }
    for (const name of slotMap.get(type) ?? []) {
      fields[name === CHILDREN_PROP ? CHILDREN_PROP : slotProp(name)] = { type: 'slot' };
    }
    components[type] = {
      label: label(`block.${type}`),
      fields,
      defaultProps: def
        ? { v: def.version, settings: emptySettings(settingsJsonSchema(def)) as JsonObject }
        : { v: 1, settings: {} },
      render: (props: Props) => <BlockView props={props} type={type} />,
    };
    if (def && features.includes(def.feature) && offeredIn(def, page.root.type)) offered.push(type);
  }
  return {
    // The page's own title, parameters and roles are edited outside the canvas (page settings).
    root: { fields: {} },
    components,
    categories: {
      blocks: { title: categoryTitle, components: offered, defaultExpanded: true },
      other: { visible: false },
    },
  } as unknown as Config;
}
