// One view (QU05.51 to .53, .56, .63, .64): its name, columns, filter and sort, saved with a
// button. A view is never stored with a part of its filter: while a line is unfinished, Save is off.

import { VIEW_COLUMNS_MAX, VIEW_SORT_MAX, type ViewSort } from '@erp/config';
import { text, useTranslation } from '@erp/i18n';
import type { RecordTypeDef } from '@erp/records/model';
import { FIELD_TYPE_KEYS, FIELD_TYPES, SYSTEM_FIELDS } from '@erp/records/model';
import { Button } from '@erp/ui';
import { useEffect, useId, useRef, useState } from 'react';
import type { ConditionChange } from '../condition/types.ts';
import { useBuilder } from '../context.tsx';
import { useLookups } from '../forms/context.tsx';
import { ListEditor } from '../forms/ListEditor.tsx';
import { LocalizedTextEditor } from '../forms/LocalizedTextEditor.tsx';
import { ErrorList, selectClass } from '../forms/parts.tsx';
import { FieldListPicker, FieldPicker } from '../forms/pickers.tsx';
import type { ShownTypes } from '../formulas/shown.ts';
import { GroupingEditor } from './GroupingEditor.tsx';
import { MeasuresEditor, ViewRoles } from './MeasuresEditor.tsx';
import {
  issueWords,
  type KnownIds,
  realChanges,
  removeViewOps,
  sameBody,
  unindexed,
  updateViewOps,
  type ViewChanges,
  type ViewObject,
  type ViewPart,
  type ViewProblem,
  viewIssues,
  viewUses,
  withChanges,
} from './model.ts';
import { ViewFilter } from './ViewFilter.tsx';
import { ViewPreview } from './ViewPreview.tsx';

const SORTABLE = FIELD_TYPE_KEYS.filter((k) => FIELD_TYPES[k].sortable);
const partClass = 'm-0 flex min-w-0 flex-col gap-1.5 border-0 p-0';
// On a narrow screen the buttons of a list's row go under its controls, which would be cut off.
const listClass = `${partClass} max-sm:[&_[data-slot=settings-list-item]]:flex-col max-sm:[&_[data-slot=settings-list-item]]:items-stretch`;

export function ViewEditor({
  view,
  type,
  known,
  shown,
  focusHeading,
  onDirty,
  onRemoved,
}: {
  view: ViewObject;
  /** The view's record type as the draft has it. */
  type: RecordTypeDef | undefined;
  known: KnownIds;
  /** The fields the person may be offered (`useShown` of the view's record type). */
  shown: ShownTypes;
  /** The view was just created: the focus goes to its heading. */
  focusHeading: boolean;
  onDirty(dirty: boolean): void;
  onRemoved(): void;
}) {
  const { t, i18n } = useTranslation('views');
  const { t: tb } = useTranslation('builder');
  const { store } = useBuilder();
  const { recordTypes } = useLookups();
  const base = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  // Only the members the person changed: a save puts them on the body that is stored then.
  const [changes, setChanges] = useState<ViewChanges>({});
  // Whether the filter has an unfinished line, which no stored body holds.
  const [open, setOpen] = useState(false);
  // Cancel mounts the filter anew: lines only begun must not stay.
  const [round, setRound] = useState(0);
  const body = withChanges(view.body, changes);
  const dirty = open || !sameBody(body, view.body);

  useEffect(() => {
    if (focusHeading) heading.current?.focus();
  }, [focusHeading]);
  useEffect(() => {
    onDirty(dirty);
  }, [dirty, onDirty]);
  useEffect(() => () => onDirty(false), [onDirty]);

  const picker = recordTypes.find((r) => r.id === body.typeId);
  const name = text(view.body.name, i18n.language) || view.key;
  const problems = viewIssues(body, type, known);
  const wordsOf = (p: ViewProblem) =>
    t(
      `issue.${p.part === 'roles' && p.code === 'missing_ref' ? 'missing_role' : issueWords(p.code)}`,
    );
  const words = (part: ViewPart) => [
    ...new Set(problems.filter((p) => p.part === part).map(wordsOf)),
  ];
  // What the server says about the stored view, unless a line here says the same already.
  const said = new Set(problems.flatMap((p) => [wordsOf(p), t(`issue.${issueWords(p.code)}`)]));
  // The server does not say what a stored view names that is gone.
  const roleGone = view.body.roles?.some((id) => !known.roles.has(id));
  const reported = [
    ...new Set(
      (store.state?.issues ?? [])
        .filter((i) => i.path === `objects.${view.id}` || i.path.startsWith(`objects.${view.id}.`))
        .map((i) =>
          i.code === 'missing_ref' && roleGone
            ? t('issue.missing_role')
            : t(`issue.${issueWords(i.code, i.message)}`),
        )
        .filter((line) => !said.has(line)),
    ),
  ];
  const plain = type ? unindexed(body, type) : [];
  // While a save is on its way the stored body is about to be another: nothing is dropped then.
  const set = (patch: ViewChanges) =>
    setChanges((now) => {
      const next = { ...now, ...patch };
      return store.saving ? next : realChanges(view.body, next);
    });

  // Another filter, other fields or page parameters from outside (a discarded draft, another
  // window's change) start the filter's editor again, without the line only begun: nothing is
  // unfinished then.
  const filterKey = JSON.stringify(body.filter);
  const offered = JSON.stringify([
    picker?.fields.map((f) => [f.id, f.type, f.mode, f.options]),
    store.pages.map((p) => p.body.params.map((param) => param.name)),
  ]);
  const seen = useRef({ filterKey, offered });
  useEffect(() => {
    const before = seen.current;
    seen.current = { filterKey, offered };
    if (before.filterKey === filterKey && before.offered === offered) return;
    setOpen(false);
    setRound((n) => n + 1);
  }, [filterKey, offered]);

  function filterChanged(change: ConditionChange) {
    if (change.status === 'complete') seen.current.filterKey = JSON.stringify(change.value);
    if (change.status === 'empty') seen.current.filterKey = JSON.stringify(undefined);
    setOpen(change.status === 'incomplete');
    if (change.status === 'complete') set({ filter: change.value });
    if (change.status === 'empty') set({ filter: undefined });
  }

  async function save() {
    const sent = body;
    if (await store.applyOps(updateViewOps(view.id, sent))) {
      setChanges((now) => realChanges(sent, now));
    }
  }

  async function remove() {
    const uses = viewUses(store.pages, view.id);
    const question =
      uses.length === 0
        ? t('confirmRemove', { name })
        : t('confirmRemoveUsed', {
            name,
            count: uses.length,
            pages: uses.map((u) => text(u.title, i18n.language) || u.id).join(', '),
          });
    if (!window.confirm(question)) return;
    if (await store.applyOps(removeViewOps(view.id))) onRemoved();
  }

  const sort = body.sort ?? [];
  const sortBy = sort.map((s) => s.field);
  /** A field a new sort key starts with: the first one that can be sorted and is not used. */
  const nextSort = (): ViewSort | undefined => {
    const own = picker?.fields.find(
      (f) => !f.hidden && f.mode !== 'read' && SORTABLE.includes(f.type) && !sortBy.includes(f.id),
    )?.id;
    const system = Object.entries(SYSTEM_FIELDS).find(
      ([id, f]) => SORTABLE.includes(f.type) && !sortBy.includes(id),
    )?.[0];
    const field = own ?? system;
    return field === undefined ? undefined : { field, dir: 'asc' };
  };

  return (
    <section
      data-slot="view-work"
      data-view-key={view.key}
      aria-labelledby={`${base}-heading`}
      className="flex min-w-0 flex-col gap-4"
    >
      <div className="flex flex-wrap items-center gap-2">
        <h3
          id={`${base}-heading`}
          ref={heading}
          tabIndex={-1}
          className="m-0 me-auto min-w-0 text-lg font-semibold break-words"
        >
          {name}
        </h3>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={store.saving}
          onClick={() => void remove()}
        >
          {t('remove')}
        </Button>
      </div>
      <ErrorList errors={reported} />

      <LocalizedTextEditor
        label={t('name')}
        value={body.name}
        errors={words('name')}
        onChange={(next) => set({ name: next })}
      />
      <div className="flex flex-col gap-1">
        <p className="m-0 text-sm">
          {t('type')}:{' '}
          <span data-slot="view-type">
            {(picker && text(picker.name, i18n.language)) || body.typeId}
          </span>
        </p>
        <p className="m-0 text-xs text-muted-foreground">{t('typeFixed')}</p>
      </div>

      <fieldset
        data-part="columns"
        className={listClass}
        aria-describedby={`${base}-columns-hint ${base}-columns-error`}
      >
        <FieldListPicker
          label={t('columns')}
          typeId={body.typeId}
          system
          max={VIEW_COLUMNS_MAX}
          value={body.columns}
          onChange={(next) => set({ columns: next.length === 0 ? undefined : next })}
        />
        <p id={`${base}-columns-hint`} className="m-0 text-xs text-muted-foreground">
          {t('columnsHint')}
        </p>
        <ErrorList id={`${base}-columns-error`} errors={words('columns')} />
      </fieldset>

      <div data-part="filter" className="flex min-w-0 flex-col gap-1.5">
        <ViewFilter
          key={round}
          shown={shown}
          typeId={body.typeId}
          value={body.filter}
          onChange={filterChanged}
          errors={words('filter')}
        />
      </div>

      <fieldset data-part="sort" className={listClass} aria-describedby={`${base}-sort-error`}>
        <ListEditor<ViewSort>
          label={t('sort')}
          items={sort}
          max={VIEW_SORT_MAX}
          onChange={(next) => set({ sort: next.length === 0 ? undefined : next })}
          makeItem={nextSort}
          renderItem={(item, _i, onItem) => (
            <div className="flex flex-wrap gap-2">
              <div className="min-w-0 flex-1 basis-32">
                <FieldPicker
                  label={t('sortField')}
                  typeId={body.typeId}
                  system
                  queryable
                  types={SORTABLE}
                  exclude={sortBy}
                  value={item.field}
                  onChange={(field) => onItem({ ...item, field: field ?? '' })}
                />
              </div>
              <div className="min-w-0 flex-1 basis-32">
                <select
                  aria-label={t('sortDir')}
                  className={selectClass}
                  value={item.dir}
                  onChange={(e) => onItem({ ...item, dir: e.target.value as ViewSort['dir'] })}
                >
                  <option value="asc">{tb('forms.option.asc')}</option>
                  <option value="desc">{tb('forms.option.desc')}</option>
                </select>
              </div>
            </div>
          )}
        />
        <ErrorList id={`${base}-sort-error`} errors={words('sort')} />
      </fieldset>

      {plain.length > 0 ? (
        <p data-slot="view-index-note" className="m-0 text-sm text-muted-foreground">
          {t('notIndexed', {
            fields: plain
              .map((id) => {
                const field = picker?.fields.find((f) => f.id === id);
                return (field && text(field.name, i18n.language)) || id;
              })
              .join(', '),
          })}
        </p>
      ) : null}

      <GroupingEditor body={body} errors={words('groupBy')} onChange={set} />
      <MeasuresEditor
        body={body}
        errors={words('measures')}
        onChange={(measures) => set({ measures })}
      />
      <ViewRoles value={body.roles} errors={words('roles')} onChange={(roles) => set({ roles })} />

      <div className="flex flex-wrap items-center gap-2">
        <p
          role="status"
          data-slot="view-status"
          className="m-0 me-auto text-sm text-muted-foreground"
        >
          {dirty ? t('unsaved') : t('saved')}
        </p>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={!dirty}
          onClick={() => {
            setChanges({});
            setOpen(false);
            setRound((n) => n + 1);
          }}
        >
          {t('cancel')}
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={!dirty || open || problems.length > 0 || store.saving}
          onClick={() => void save()}
        >
          {t('save')}
        </Button>
      </div>

      <ViewPreview view={view} body={body} ready={!open && problems.length === 0} />
    </section>
  );
}
