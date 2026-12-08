// The page itself: title, parameters, variables and the roles it is limited to.
import { DEFAULT_CONFIG_LIMITS, PARAM_TYPES, type PageBody } from '@erp/config';
import { useTranslation } from '@erp/i18n';
import { Button, Input, Label } from '@erp/ui';
import { useId } from 'react';
import { LocalizedTextEditor } from '../forms/index.ts';
import { Row, selectClass } from '../forms/parts.tsx';

const NAME = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;
const PARAMS_MAX = 20;
const VARS_MAX = 50;

type Param = PageBody['params'][number];
type Variable = PageBody['vars'][number];
type ParamType = Param['type'];

/** Whether a page's own parts can be stored: what the contract says of §2.5. */
export function metaValid(
  body: PageBody,
  rolesPerItem: number = DEFAULT_CONFIG_LIMITS.rolesPerItem,
): boolean {
  const names = (list: { name: string }[]) =>
    list.every((x) => NAME.test(x.name)) && new Set(list.map((x) => x.name)).size === list.length;
  const titles = Object.values(body.title);
  return (
    (body.title.en ?? '') !== '' &&
    titles.every((v) => v.length >= 1 && v.length <= 200) &&
    names(body.params) &&
    names(body.vars) &&
    body.params.length <= PARAMS_MAX &&
    body.vars.length <= VARS_MAX &&
    (body.roles?.length ?? 0) <= rolesPerItem
  );
}

export interface PageMetaProps {
  body: PageBody;
  roles: readonly { id: string; name: Record<string, string> }[];
  onChange(next: PageBody): void;
}

const unused = (names: readonly string[], base: string): string => {
  for (let i = 1; ; i++) if (!names.includes(`${base}${i}`)) return `${base}${i}`;
};

export function PageMeta({ body, roles, onChange }: PageMetaProps) {
  const { t, i18n } = useTranslation('builder');
  const nameLabel = t('pages.page.name');
  const typeLabel = t('pages.page.type');
  const set = (patch: Partial<PageBody>) => onChange({ ...body, ...patch });
  const setParam = (i: number, patch: Partial<Param>) =>
    set({ params: body.params.map((p, j) => (j === i ? { ...p, ...patch } : p)) });
  const setVar = (i: number, patch: Partial<Variable>) =>
    set({ vars: body.vars.map((v, j) => (j === i ? { ...v, ...patch } : v)) });
  const typeOptions = PARAM_TYPES.map((p) => (
    <option key={p} value={p}>
      {t(`pages.page.type_${p}`)}
    </option>
  ));
  const baseId = useId();

  return (
    <section data-slot="page-meta" className="flex flex-col gap-4">
      <LocalizedTextEditor
        label={t('pages.page.title')}
        value={body.title}
        onChange={(title) => set({ title })}
      />

      <fieldset className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0">
        <legend className="mb-1 text-sm font-medium">{t('pages.page.params')}</legend>
        {body.params.map((p, i) => (
          <div key={i} data-slot="page-param" className="flex flex-wrap items-end gap-2">
            <Row label={nameLabel} htmlFor={`${baseId}-p${i}`} errors={[]}>
              <Input
                id={`${baseId}-p${i}`}
                value={p.name}
                aria-invalid={!NAME.test(p.name) || undefined}
                onChange={(e) => setParam(i, { name: e.target.value })}
              />
            </Row>
            <Row label={typeLabel} htmlFor={`${baseId}-pt${i}`} errors={[]}>
              <select
                id={`${baseId}-pt${i}`}
                className={selectClass}
                value={p.type}
                onChange={(e) => setParam(i, { type: e.target.value as ParamType })}
              >
                {typeOptions}
              </select>
            </Row>
            <label className="flex items-center gap-1 text-sm">
              <input
                type="checkbox"
                checked={p.required === true}
                onChange={(e) => {
                  const { required: _, ...rest } = p;
                  const next: Param = e.target.checked ? { ...rest, required: true } : rest;
                  set({ params: body.params.map((q, j) => (j === i ? next : q)) });
                }}
              />
              {t('pages.page.required')}
            </label>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => set({ params: body.params.filter((_, j) => j !== i) })}
            >
              {t('pages.page.removeParam', { name: p.name })}
            </Button>
          </div>
        ))}
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={body.params.length >= PARAMS_MAX}
          onClick={() =>
            set({
              params: [
                ...body.params,
                {
                  name: unused(
                    body.params.map((p) => p.name),
                    'param',
                  ),
                  type: 'text',
                },
              ],
            })
          }
        >
          {t('pages.page.addParam')}
        </Button>
      </fieldset>

      <fieldset className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0">
        <legend className="mb-1 text-sm font-medium">{t('pages.page.vars')}</legend>
        {body.vars.map((v, i) => (
          <div key={i} data-slot="page-var" className="flex flex-wrap items-end gap-2">
            <Row label={nameLabel} htmlFor={`${baseId}-v${i}`} errors={[]}>
              <Input
                id={`${baseId}-v${i}`}
                value={v.name}
                aria-invalid={!NAME.test(v.name) || undefined}
                onChange={(e) => setVar(i, { name: e.target.value })}
              />
            </Row>
            <Row label={typeLabel} htmlFor={`${baseId}-vt${i}`} errors={[]}>
              <select
                id={`${baseId}-vt${i}`}
                className={selectClass}
                value={v.type}
                onChange={(e) => {
                  // A value of the old type means nothing for the new one.
                  const { initial: _, ...rest } = v;
                  onChange({
                    ...body,
                    vars: body.vars.map((q, j) =>
                      j === i ? { ...rest, type: e.target.value as ParamType } : q,
                    ),
                  });
                }}
              >
                {typeOptions}
              </select>
            </Row>
            <InitialInput id={`${baseId}-vi${i}`} variable={v} onChange={(p) => replaceVar(p, i)} />
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => set({ vars: body.vars.filter((_, j) => j !== i) })}
            >
              {t('pages.page.removeVar', { name: v.name })}
            </Button>
          </div>
        ))}
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={body.vars.length >= VARS_MAX}
          onClick={() =>
            set({
              vars: [
                ...body.vars,
                {
                  name: unused(
                    body.vars.map((v) => v.name),
                    'var',
                  ),
                  type: 'text',
                },
              ],
            })
          }
        >
          {t('pages.page.addVar')}
        </Button>
      </fieldset>

      <fieldset className="m-0 flex min-w-0 flex-col gap-1 border-0 p-0">
        <legend className="mb-1 text-sm font-medium">{t('pages.page.roles')}</legend>
        {roles.map((r) => {
          const on = body.roles?.includes(r.id) === true;
          return (
            <label key={r.id} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={on}
                onChange={(e) => {
                  const held = body.roles ?? [];
                  const next = e.target.checked
                    ? [...held, r.id]
                    : held.filter((id) => id !== r.id);
                  const { roles: _, ...rest } = body;
                  onChange(next.length > 0 ? { ...rest, roles: next } : rest);
                }}
              />
              {r.name[i18n.language] ?? r.name.en ?? r.id}
            </label>
          );
        })}
        <p className="m-0 text-xs text-muted-foreground">{t('pages.page.rolesHint')}</p>
      </fieldset>
    </section>
  );

  function replaceVar(patch: Partial<Variable> & { clear?: boolean }, i: number) {
    const { clear, ...rest } = patch;
    onChange({
      ...body,
      vars: body.vars.map((q, j) => {
        if (j !== i) return q;
        const { initial: _, ...without } = q;
        return clear ? without : { ...q, ...rest };
      }),
    });
  }
}

/** The starting value of a variable, as the input of its type. */
function InitialInput({
  id,
  variable,
  onChange,
}: {
  id: string;
  variable: Variable;
  onChange(patch: Partial<Variable> & { clear?: boolean }): void;
}) {
  const { t } = useTranslation('builder');
  const label = t('pages.page.initial');
  if (variable.type === 'boolean') {
    return (
      <Row label={label} htmlFor={id} errors={[]}>
        <select
          id={id}
          className={selectClass}
          value={variable.initial === undefined ? '' : String(variable.initial)}
          onChange={(e) =>
            e.target.value === ''
              ? onChange({ clear: true })
              : onChange({ initial: e.target.value === 'true' })
          }
        >
          <option value="">{t('forms.none')}</option>
          <option value="true">{t('pages.page.true')}</option>
          <option value="false">{t('pages.page.false')}</option>
        </select>
      </Row>
    );
  }
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        type={variable.type === 'number' ? 'number' : variable.type === 'date' ? 'date' : 'text'}
        value={variable.initial === undefined ? '' : String(variable.initial)}
        onChange={(e) => {
          const raw = e.target.value;
          if (raw === '') return onChange({ clear: true });
          if (variable.type === 'number') {
            const n = Number(raw);
            return Number.isFinite(n) ? onChange({ initial: n }) : undefined;
          }
          return onChange({ initial: raw });
        }}
      />
    </div>
  );
}
