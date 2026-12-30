// The tab "Views" of the builder (QU05.50, .51): the views of the draft, the form of a new one and
// the editor of the chosen one. Loaded when the tab is first opened (`../sections.ts`).
import { toSchemaView } from '@erp/config';
import { newId } from '@erp/db/id';
import { text, useTranslation } from '@erp/i18n';
import type { RecordTypeDef } from '@erp/records/model';
import { Button } from '@erp/ui';
import { type ComponentProps, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useBuilder, useKeyPrefix } from '../context.tsx';
import { FormLookupsProvider, useLookups } from '../forms/context.tsx';
import { useShown } from '../formulas/shown.ts';
import { draftModes, lookupsOf, useSame } from '../page-editor/lookups.ts';
import { addViewOps, type KnownIds, viewsOf } from './model.ts';
import { ViewEditor } from './ViewEditor.tsx';
import { type NewView, ViewForm } from './ViewForm.tsx';

/**
 * The editor of a view with what its lists may offer: the draft holds the fields hidden from the
 * person too. A field not known to be shown keeps its name where the view has it stored, and is
 * offered in no list (TUI05-F4).
 */
function OfferedView(props: Omit<ComponentProps<typeof ViewEditor>, 'shown'>) {
  const lookups = useLookups();
  const { typeId } = props.view.body;
  const shown = useShown(typeId, false);
  const offered = useMemo(() => {
    const fields = shown.types?.find((x) => x.id === typeId)?.fields;
    const ids = new Set(fields?.map((f) => f.id));
    return {
      ...lookups,
      recordTypes: lookups.recordTypes.map((r) =>
        r.id === typeId
          ? { ...r, fields: r.fields.map((f) => (ids.has(f.id) ? f : { ...f, hidden: true })) }
          : r,
      ),
    };
  }, [lookups, shown.types, typeId]);
  return (
    <FormLookupsProvider lookups={offered}>
      <ViewEditor {...props} shown={shown} />
    </FormLookupsProvider>
  );
}

export function ViewsSection() {
  const { t, i18n } = useTranslation('views');
  const { store, viewsNote } = useBuilder();
  const prefix = useKeyPrefix();
  const [selected, setSelected] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState<string | null>(null);
  const [removed, setRemoved] = useState(0);
  const unsaved = useRef(false);
  const newButton = useRef<HTMLButtonElement>(null);

  const views = useMemo(() => viewsOf(store.objects), [store.objects]);
  const view = views.find((v) => v.id === selected);
  const lookups = useSame(lookupsOf(store.objects, { modes: draftModes(store.state) }));
  const types = useMemo((): readonly RecordTypeDef[] => {
    try {
      return toSchemaView({ objects: store.objects }).types;
    } catch {
      return [];
    }
  }, [store.objects]);
  const known = useMemo((): KnownIds => {
    const ids = (kind: string) =>
      new Set(store.objects.flatMap((o) => (o.kind === kind ? [o.id] : [])));
    return { fields: ids('field'), roles: ids('role') };
  }, [store.objects]);
  const taken = useMemo(() => new Set(views.map((v) => v.key)), [views]);
  const onDirty = useCallback((dirty: boolean) => {
    unsaved.current = dirty;
  }, []);

  // After a removal the editor is gone; the focus goes to "New view".
  useEffect(() => {
    if (removed > 0) newButton.current?.focus();
  }, [removed]);

  /** Whether what is edited may be left: asked only when something is not saved. */
  const leave = () => !unsaved.current || window.confirm(t('confirmLeave'));

  async function create(input: NewView) {
    const id = newId();
    if (await store.applyOps(addViewOps({ id, ...input }, prefix))) {
      setCreating(false);
      setSelected(id);
      setCreated(id);
    }
  }

  return (
    <FormLookupsProvider lookups={lookups}>
      <div data-slot="views-editor" className="flex min-w-0 flex-col gap-3">
        <div className="flex flex-col gap-1">
          <h2 className="m-0 text-base font-medium">{t('title')}</h2>
          {viewsNote ? (
            <p data-slot="views-note" className="m-0 text-sm text-muted-foreground">
              {viewsNote}
            </p>
          ) : null}
          <p className="m-0 text-sm text-muted-foreground">{t('intro')}</p>
        </div>
        <div className="grid gap-4 md:grid-cols-[14rem_1fr]">
          <nav
            aria-label={t('title')}
            data-slot="view-list"
            className="flex min-w-0 flex-col gap-1"
          >
            {views.length > 0 ? (
              <ul className="m-0 flex list-none flex-col gap-1 p-0">
                {views.map((v) => (
                  <li key={v.id}>
                    <Button
                      type="button"
                      size="sm"
                      variant={v.id === selected && !creating ? 'secondary' : 'ghost'}
                      className="h-auto min-h-8 w-full justify-start text-start break-words whitespace-normal"
                      aria-current={v.id === selected && !creating ? 'page' : undefined}
                      data-view-key={v.key}
                      onClick={() => {
                        if (v.id === selected && !creating) return;
                        if (!leave()) return;
                        setSelected(v.id);
                        setCreated(null);
                        setCreating(false);
                      }}
                    >
                      {text(v.body.name, i18n.language) || v.key}
                    </Button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="m-0 text-sm text-muted-foreground">{t('none')}</p>
            )}
            <Button
              ref={newButton}
              type="button"
              size="sm"
              variant="outline"
              aria-expanded={creating}
              onClick={() => {
                if (creating || !leave()) return;
                // The heading of the view made before takes no focus when this form is cancelled.
                setCreated(null);
                setCreating(true);
              }}
            >
              {t('new')}
            </Button>
          </nav>
          <div className="flex min-w-0 flex-col gap-4">
            {creating ? (
              <ViewForm
                taken={taken}
                busy={store.saving}
                onSubmit={(input) => void create(input)}
                onCancel={() => {
                  setCreating(false);
                  newButton.current?.focus();
                }}
              />
            ) : view ? (
              <OfferedView
                key={view.id}
                view={view}
                type={types.find((x) => x.id === view.body.typeId)}
                known={known}
                focusHeading={created === view.id}
                onDirty={onDirty}
                onRemoved={() => {
                  setSelected(null);
                  setRemoved((n) => n + 1);
                }}
              />
            ) : (
              <p className="m-0 text-sm text-muted-foreground">{t('choose')}</p>
            )}
          </div>
        </div>
      </div>
    </FormLookupsProvider>
  );
}
