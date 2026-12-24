// `/settings/organisation`: the tree of branches, departments and teams of the workspace. The
// admin adds a unit, renames it, chooses its kind and code, moves it under another unit with the
// "Parent" select and archives it. Loaded on demand by `org-pages.tsx` and only for a workspace
// with the feature `org.units` and a user who holds `manageMembers`. Data comes only from
// `api.org.*`; every change is refetched.
import { type LocalizedText, text, useTranslation } from '@erp/i18n';
import {
  Alert,
  AlertDescription,
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@erp/ui';
import { useState } from 'react';
import type { OrgUnit, OrgUnitInput, OrgUnitsProps } from './org-pages';

type Unit = OrgUnit;
type Row = { unit: Unit; depth: number };

/**
 * The kinds of `ORG_UNIT_KINDS` of `@erp/api-contract`. A runtime import of the contract would
 * pull it into the shell's shared chunks (+2 kB gzip, K6), so only its type is taken: the
 * compiler refuses this list as soon as the contract's list differs.
 */
const ORG_UNIT_KINDS: typeof import('@erp/api-contract').ORG_UNIT_KINDS = [
  'branch',
  'department',
  'team',
  'warehouse',
  'other',
];

/** The value of the "No parent" choice. */
const TOP = '__top__';

/** The look of a select, as the other plain selects of the app (`FieldInput`). */
const SELECT =
  'h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50';

const REFUSALS = new Set([
  'cycle',
  'too_deep',
  'code_taken',
  'unknown_org_unit',
  'archived_org_unit',
  'out_of_range',
  'invalid_code',
  'invalid_name',
  'warehouse_in_use',
]);

/** The key (under `shell:organisation.errors`, or `reloaded`) for what the API refused with. */
function problemOf(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code;
  if (code === 'CONFLICT') return 'reloaded';
  if (code === 'FORBIDDEN') return 'errors.forbidden';
  if (code === 'VALIDATION') {
    const issues = ((error as { data?: unknown } | null)?.data as { issues?: { code?: string }[] })
      ?.issues;
    const issue = issues?.find((i) => REFUSALS.has(i.code ?? ''))?.code;
    if (issue) return `errors.${issue}`;
  }
  return 'errors.generic';
}

/** The units as rows: parents before their children, siblings by name, each with its depth. */
function rowsOf(units: Unit[], lang: string): Row[] {
  const ids = new Set(units.map((u) => u.id));
  const byParent = new Map<string | null, Unit[]>();
  for (const unit of units) {
    const parent = unit.parentId !== null && ids.has(unit.parentId) ? unit.parentId : null;
    byParent.set(parent, [...(byParent.get(parent) ?? []), unit]);
  }
  const rows: Row[] = [];
  const seen = new Set<string>();
  const walk = (parent: string | null, depth: number) => {
    const children = [...(byParent.get(parent) ?? [])].sort((a, b) =>
      text(a.name, lang).localeCompare(text(b.name, lang), lang),
    );
    for (const unit of children) {
      if (seen.has(unit.id)) continue;
      seen.add(unit.id);
      rows.push({ unit, depth });
      walk(unit.id, depth + 1);
    }
  };
  walk(null, 0);
  return rows;
}

/** The id of `rootId` and of every unit below it. */
function subtreeOf(units: Unit[], rootId: string): Set<string> {
  const out = new Set([rootId]);
  for (let grown = true; grown; ) {
    grown = false;
    for (const unit of units) {
      if (unit.parentId !== null && out.has(unit.parentId) && !out.has(unit.id)) {
        out.add(unit.id);
        grown = true;
      }
    }
  }
  return out;
}

type Edit = { mode: 'create' } | { mode: 'edit'; unit: Unit };

function UnitDialog({
  edit,
  units,
  lang,
  save,
  onClose,
  onSaved,
  onConflict,
}: {
  edit: Edit;
  units: Unit[];
  lang: string;
  save: OrgUnitsProps['save'];
  onClose: () => void;
  onSaved: () => void;
  onConflict: () => void;
}) {
  const { t } = useTranslation('shell');
  const unit = edit.mode === 'edit' ? edit.unit : null;
  const [name, setName] = useState(unit ? text(unit.name as LocalizedText, lang) : '');
  const [kind, setKind] = useState<string>(unit?.kind ?? ORG_UNIT_KINDS[1]);
  const [code, setCode] = useState(unit?.code ?? '');
  const [parentId, setParentId] = useState<string>(unit?.parentId ?? TOP);
  const [archived, setArchived] = useState(unit?.archived ?? false);
  const [problem, setProblem] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const excluded = unit ? subtreeOf(units, unit.id) : new Set<string>();
  const parents = rowsOf(units, lang).filter(
    ({ unit: u }) => !excluded.has(u.id) && (!u.archived || u.id === unit?.parentId),
  );

  function submit() {
    setProblem(null);
    setPending(true);
    const input: OrgUnitInput = {
      ...(unit ? { id: unit.id, version: unit.version, archived } : {}),
      parentId: parentId === TOP ? null : parentId,
      kind,
      code: code.trim() === '' ? null : code.trim(),
      name: { ...(unit?.name ?? {}), [lang]: name.trim() },
    };
    save(input).then(onSaved, (error: unknown) => {
      setPending(false);
      const key = problemOf(error);
      if (key === 'reloaded') onConflict();
      else setProblem(key);
    });
  }

  return (
    <Dialog open onOpenChange={(open) => (open ? null : onClose())}>
      <DialogContent closeLabel={t('common:close')}>
        <DialogHeader>
          <DialogTitle>
            {unit
              ? t('organisation.editFor', { name: text(unit.name as LocalizedText, lang) })
              : t('organisation.addTitle')}
          </DialogTitle>
          <DialogDescription>{t('organisation.dialogHelp')}</DialogDescription>
        </DialogHeader>
        {problem ? (
          <Alert variant="destructive">
            <AlertDescription>{t(`organisation.${problem}`)}</AlertDescription>
          </Alert>
        ) : null}
        <div className="flex flex-col gap-2">
          <Label htmlFor="unit-name">{t('organisation.name')}</Label>
          <Input
            id="unit-name"
            autoComplete="off"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="unit-kind">{t('organisation.kind')}</Label>
          <select
            id="unit-kind"
            className={SELECT}
            value={kind}
            onChange={(e) => setKind(e.target.value)}
          >
            {ORG_UNIT_KINDS.map((k) => (
              <option key={k} value={k}>
                {t(`organisation.kinds.${k}`)}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="unit-code">{t('organisation.code')}</Label>
          <Input
            id="unit-code"
            autoComplete="off"
            aria-describedby="unit-code-help"
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
          <p id="unit-code-help" className="text-xs text-muted-foreground">
            {t('organisation.codeHelp')}
          </p>
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="unit-parent">{t('organisation.parent')}</Label>
          <select
            id="unit-parent"
            className={SELECT}
            value={parentId}
            onChange={(e) => setParentId(e.target.value)}
          >
            <option value={TOP}>{t('organisation.noParent')}</option>
            {parents.map(({ unit: u, depth }) => (
              <option key={u.id} value={u.id}>
                {`${'– '.repeat(depth)}${text(u.name as LocalizedText, lang)}`}
              </option>
            ))}
          </select>
        </div>
        {unit ? (
          <div className="flex items-center gap-2">
            <Checkbox
              id="unit-archived"
              checked={archived}
              onCheckedChange={(on) => setArchived(on === true)}
            />
            <Label htmlFor="unit-archived">{t('organisation.archived')}</Label>
          </div>
        ) : null}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            {t('organisation.cancel')}
          </Button>
          <Button type="button" disabled={pending || name.trim() === ''} onClick={submit}>
            {t('organisation.save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function OrganisationPage({ units: listing, failed, save }: OrgUnitsProps) {
  const { t, i18n } = useTranslation('shell');
  const [edit, setEdit] = useState<Edit | null>(null);
  const [reloaded, setReloaded] = useState(false);
  const lang = i18n.language;
  const units = listing ?? [];

  return (
    <section className="flex max-w-4xl flex-col gap-6" aria-labelledby="organisation-title">
      <div className="flex flex-col gap-1">
        <h1 id="organisation-title" className="text-xl font-semibold">
          {t('organisation.title')}
        </h1>
        <p className="text-sm text-muted-foreground">{t('organisation.help')}</p>
      </div>
      {reloaded ? (
        <Alert variant="destructive">
          <AlertDescription>{t('organisation.reloaded')}</AlertDescription>
        </Alert>
      ) : null}
      {failed ? (
        <Alert variant="destructive">
          <AlertDescription>{t('organisation.loadFailed')}</AlertDescription>
        </Alert>
      ) : null}
      {!listing && !failed ? (
        <p className="text-sm text-muted-foreground">{t('organisation.loading')}</p>
      ) : null}
      <div>
        <Button
          type="button"
          disabled={!listing}
          onClick={() => {
            setReloaded(false);
            setEdit({ mode: 'create' });
          }}
        >
          {t('organisation.add')}
        </Button>
      </div>
      {listing ? (
        units.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('organisation.empty')}</p>
        ) : (
          <Table aria-label={t('organisation.treeLabel')}>
            <TableHeader>
              <TableRow>
                <TableHead>{t('organisation.name')}</TableHead>
                <TableHead>{t('organisation.kind')}</TableHead>
                <TableHead>{t('organisation.code')}</TableHead>
                <TableHead>
                  <span className="sr-only">{t('members.actions')}</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rowsOf(units, lang).map(({ unit, depth }) => {
                const name = text(unit.name as LocalizedText, lang);
                return (
                  <TableRow key={unit.id} data-unit={name} data-depth={depth}>
                    <TableCell style={{ paddingInlineStart: `${depth * 1.5 + 0.5}rem` }}>
                      <span className={unit.archived ? 'text-muted-foreground' : undefined}>
                        {name}
                      </span>
                      {unit.archived ? (
                        <span
                          data-slot="archived-mark"
                          className="ms-2 text-xs text-muted-foreground"
                        >
                          {t('organisation.archivedUnit')}
                        </span>
                      ) : null}
                    </TableCell>
                    <TableCell>
                      {t(`organisation.kinds.${unit.kind}`, { defaultValue: unit.kind })}
                    </TableCell>
                    <TableCell>{unit.code ?? ''}</TableCell>
                    <TableCell>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        aria-label={t('organisation.editFor', { name })}
                        onClick={() => {
                          setReloaded(false);
                          setEdit({ mode: 'edit', unit });
                        }}
                      >
                        {t('organisation.edit')}
                      </Button>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )
      ) : null}
      {edit ? (
        <UnitDialog
          key={edit.mode === 'edit' ? edit.unit.id : 'new'}
          edit={edit}
          units={units}
          lang={lang}
          save={save}
          onClose={() => setEdit(null)}
          onSaved={() => setEdit(null)}
          onConflict={() => {
            setEdit(null);
            setReloaded(true);
          }}
        />
      ) : null}
    </section>
  );
}
