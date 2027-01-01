// The settings of the selected block (the generated form) and its event bindings.
import type { AnyBlockDefinition } from '@erp/blocks';
import type { Action, BlockNode, PageBody } from '@erp/config';
import { useTranslation } from '@erp/i18n';
import { Button } from '@erp/ui';
import { useBuilder } from '../context.tsx';
import { EventScopeProvider } from '../forms/context.tsx';
import {
  ActionEditor,
  type FormLookups,
  FormLookupsProvider,
  newAction,
  type RolePickerRole,
  SettingsForm,
} from '../forms/index.ts';
import { eventScopeOf } from '../workflow-editor/block-types.ts';
import { BlockRoles } from './BlockRoles.tsx';

/** What "Add action" starts with: a draft takes no action without its page. */
export function addedAction(lookups: FormLookups): Action {
  return { ...newAction('openPage'), pageId: lookups.pages[0]?.id ?? '' } as Action;
}

export interface BlockPanelProps {
  node: BlockNode;
  def: AnyBlockDefinition | undefined;
  lookups: FormLookups;
  /** The page the block is on: what its events can hand on to a workflow. */
  page?: PageBody | undefined;
  onSettings(settings: Record<string, unknown>, valid: boolean): void;
  onAction(event: string, action: Action | undefined): void;
  /** The roles the page editor offers, and how many a block may be limited to. */
  roles: readonly RolePickerRole[];
  maxRoles: number;
  onRoles(roles: string[]): void;
  /** What the portal does with this block ('' for nothing); undefined without portal roles. */
  portalNote?: string | undefined;
}

export function BlockPanel({
  node,
  def,
  lookups,
  page,
  onSettings,
  onAction,
  roles,
  maxRoles,
  onRoles,
  portalNote,
}: BlockPanelProps) {
  const { t } = useTranslation('builder');
  const { features } = useBuilder();
  if (!def) {
    return (
      <p role="status" className="text-sm text-muted-foreground">
        {t('pages.unknownBlock', { type: node.type })}
      </p>
    );
  }
  return (
    <section data-slot="block-panel" className="flex flex-col gap-3">
      <h3 className="m-0 text-base font-medium">{t('pages.settings')}</h3>
      <SettingsForm
        key={node.id}
        def={def}
        value={node.settings}
        lookups={lookups}
        onChange={(value, { valid }) => onSettings(value, valid)}
      />
      <BlockRoles
        key={`roles-${node.id}`}
        value={node.roles}
        roles={roles}
        max={maxRoles}
        onChange={onRoles}
        portalNote={portalNote}
      />
      {(def.events ?? []).length > 0 ? (
        <section key={`events-${node.id}`} data-slot="block-events" className="flex flex-col gap-2">
          <h3 className="m-0 text-base font-medium">{t('pages.events')}</h3>
          <FormLookupsProvider lookups={lookups}>
            {(def.events ?? []).map((event) => {
              const action = node.on?.[event];
              return (
                <div key={event} className="flex flex-col gap-2">
                  {action ? (
                    <>
                      <EventScopeProvider value={eventScopeOf(page, node, event, features)}>
                        <ActionEditor
                          label={t('pages.event', { name: event })}
                          value={action}
                          onChange={(next) => onAction(event, next)}
                        />
                      </EventScopeProvider>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        aria-label={`${t('pages.removeAction')} (${event})`}
                        onClick={() => onAction(event, undefined)}
                      >
                        {t('pages.removeAction')}
                      </Button>
                    </>
                  ) : (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => onAction(event, addedAction(lookups))}
                    >
                      {t('pages.addAction')}: {t('pages.event', { name: event })}
                    </Button>
                  )}
                </div>
              );
            })}
          </FormLookupsProvider>
        </section>
      ) : null}
    </section>
  );
}
