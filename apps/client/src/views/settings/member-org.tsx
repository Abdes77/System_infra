// The dialog "Units and groups" of the members page: the units and groups of one member, saved
// together in one `org.membershipSet` call, so the dialog never leaves a half-saved membership.
// Loaded on demand by `members.tsx` and only for a workspace with the feature `org.units`.
// Archived units and groups are offered only when the member already has them: they can be
// removed, not added. Data comes only from `api.org.*` through TanStack Query.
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
  Label,
} from '@erp/ui';
import { useState } from 'react';
import type { OrgDeps } from './org-deps';

type Org = OrgDeps['api']['org'];
type Unit = Awaited<ReturnType<Org['unitsList']>>['units'][number];
type Group = Awaited<ReturnType<Org['groupsList']>>['groups'][number];
type Membership = Awaited<ReturnType<Org['membershipGet']>>;
/** The state of one unit in the form: present means "member of". */
type UnitState = { isPrimary: boolean; includeBelow: boolean };

const REFUSALS = new Set([
  'primary_not_unique',
  'archived_org_unit',
  'archived_group',
  'out_of_range',
]);

/** The key (under `shell:memberOrg.errors`) for what the API refused with. */
function problemOf(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code;
  if (code === 'NOT_FOUND') return 'NOT_FOUND';
  if (code === 'VALIDATION') {
    const issues = ((error as { data?: unknown } | null)?.data as { issues?: { code?: string }[] })
      ?.issues;
    const issue = issues?.find((i) => REFUSALS.has(i.code ?? ''))?.code;
    if (issue) return issue;
  }
  return 'generic';
}

const byName = (lang: string) => (a: { name: unknown }, b: { name: unknown }) =>
  text(a.name as LocalizedText, lang).localeCompare(text(b.name as LocalizedText, lang), lang);

function Form({
  deps,
  userId,
  units,
  groups,
  current,
  lang,
  onClose,
}: {
  deps: OrgDeps;
  userId: string;
  units: Unit[];
  groups: Group[];
  current: Membership;
  lang: string;
  onClose: () => void;
}) {
  const { t } = useTranslation('shell');
  const { api, useMutation, useQueryClient } = deps;
  const client = useQueryClient();
  const [unitState, setUnitState] = useState<Record<string, UnitState>>(() =>
    Object.fromEntries(
      current.units.map((u) => [
        u.orgUnitId,
        { isPrimary: u.isPrimary, includeBelow: u.includeBelow },
      ]),
    ),
  );
  const [groupIds, setGroupIds] = useState<string[]>(current.groupIds);
  const [problem, setProblem] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: () =>
      api.org.membershipSet({
        userId,
        units: Object.entries(unitState).map(([orgUnitId, s]) => ({ orgUnitId, ...s })),
        groupIds,
      }),
    onSettled: () => client.invalidateQueries({ queryKey: ['org'] }),
    onSuccess: onClose,
    onError: (error) => setProblem(problemOf(error)),
  });

  // An archived unit or group is offered only when the member has it already.
  const offeredUnits = units
    .filter((u) => !u.archived || current.units.some((m) => m.orgUnitId === u.id))
    .sort(byName(lang));
  const offeredGroups = groups
    .filter((g) => !g.archived || current.groupIds.includes(g.id))
    .sort(byName(lang));
  const patch = (id: string, change: Partial<UnitState>) =>
    setUnitState((s) => ({ ...s, [id]: { ...(s[id] as UnitState), ...change } }));

  return (
    <>
      {problem ? (
        <Alert variant="destructive">
          <AlertDescription>{t(`memberOrg.errors.${problem}`)}</AlertDescription>
        </Alert>
      ) : null}
      <div className="flex max-h-[60vh] flex-col gap-4 overflow-y-auto">
        <section className="flex flex-col gap-2" aria-labelledby="member-org-units">
          <h3 id="member-org-units" className="text-sm font-medium">
            {t('memberOrg.unitsHeading')}
          </h3>
          {offeredUnits.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('memberOrg.noUnits')}</p>
          ) : null}
          {offeredUnits.map((unit) => {
            const name = text(unit.name as LocalizedText, lang);
            const state = unitState[unit.id];
            const id = `member-org-unit-${unit.id}`;
            return (
              <fieldset
                key={unit.id}
                data-unit={name}
                className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-md border p-2"
              >
                <legend className="px-1 text-sm">
                  {name}
                  {unit.archived ? (
                    <span className="ms-2 text-xs text-muted-foreground">
                      {t('memberOrg.archived')}
                    </span>
                  ) : null}
                </legend>
                <div className="flex items-center gap-2">
                  <Checkbox
                    id={`${id}-member`}
                    checked={state !== undefined}
                    onCheckedChange={(on) =>
                      setUnitState((s) => {
                        const { [unit.id]: _gone, ...rest } = s;
                        return on === true
                          ? { ...s, [unit.id]: { isPrimary: false, includeBelow: true } }
                          : rest;
                      })
                    }
                  />
                  <Label htmlFor={`${id}-member`}>{t('memberOrg.memberOf')}</Label>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    id={`${id}-primary`}
                    type="radio"
                    name="member-org-primary"
                    className="size-4 accent-primary"
                    disabled={state === undefined}
                    checked={state?.isPrimary === true}
                    onChange={() => {
                      setUnitState((s) =>
                        Object.fromEntries(
                          Object.entries(s).map(([k, v]) => [
                            k,
                            { ...v, isPrimary: k === unit.id },
                          ]),
                        ),
                      );
                    }}
                  />
                  <Label htmlFor={`${id}-primary`}>{t('memberOrg.primary')}</Label>
                </div>
                <div className="flex items-center gap-2">
                  <Checkbox
                    id={`${id}-below`}
                    disabled={state === undefined}
                    checked={state?.includeBelow ?? true}
                    onCheckedChange={(on) => patch(unit.id, { includeBelow: on === true })}
                  />
                  <Label htmlFor={`${id}-below`}>{t('memberOrg.includeBelow')}</Label>
                </div>
              </fieldset>
            );
          })}
        </section>
        <fieldset className="flex flex-col gap-2">
          <legend className="text-sm font-medium">{t('memberOrg.groupsHeading')}</legend>
          {offeredGroups.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('memberOrg.noGroups')}</p>
          ) : null}
          {offeredGroups.map((group) => {
            const id = `member-org-group-${group.id}`;
            return (
              <div key={group.id} className="flex items-center gap-2">
                <Checkbox
                  id={id}
                  checked={groupIds.includes(group.id)}
                  onCheckedChange={(on) =>
                    setGroupIds(
                      on === true
                        ? [...groupIds, group.id]
                        : groupIds.filter((g) => g !== group.id),
                    )
                  }
                />
                <Label htmlFor={id}>
                  {text(group.name as LocalizedText, lang)}
                  {group.archived ? (
                    <span className="ms-2 text-xs text-muted-foreground">
                      {t('memberOrg.archived')}
                    </span>
                  ) : null}
                </Label>
              </div>
            );
          })}
        </fieldset>
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          {t('memberOrg.cancel')}
        </Button>
        <Button
          type="button"
          disabled={save.isPending}
          onClick={() => {
            setProblem(null);
            save.mutate();
          }}
        >
          {t('memberOrg.save')}
        </Button>
      </DialogFooter>
    </>
  );
}

/** The dialog of one member (`name` is the name or the email); `onClose` is called on close and on save. */
export default function MemberOrgDialog({
  deps,
  userId,
  name,
  onClose,
}: {
  deps: OrgDeps;
  userId: string;
  name: string;
  onClose: () => void;
}) {
  const { t, i18n } = useTranslation('shell');
  const { api, errorCode, useQuery } = deps;
  const membership = useQuery({
    queryKey: ['org', 'membership', userId],
    queryFn: () => api.org.membershipGet({ userId }),
    gcTime: 0,
  });
  const units = useQuery({ queryKey: ['org', 'units'], queryFn: () => api.org.unitsList() });
  const groups = useQuery({ queryKey: ['org', 'groups'], queryFn: () => api.org.groupsList() });
  const failed = membership.isError || units.isError || groups.isError;

  return (
    <Dialog open onOpenChange={(open) => (open ? null : onClose())}>
      <DialogContent closeLabel={t('common:close')}>
        <DialogHeader>
          <DialogTitle>{t('memberOrg.title', { name })}</DialogTitle>
          <DialogDescription>{t('memberOrg.help')}</DialogDescription>
        </DialogHeader>
        {failed ? (
          <Alert variant="destructive">
            <AlertDescription>
              {t(
                errorCode(membership.error) === 'NOT_FOUND'
                  ? 'memberOrg.errors.NOT_FOUND'
                  : 'memberOrg.loadFailed',
              )}
            </AlertDescription>
          </Alert>
        ) : membership.data && units.data && groups.data ? (
          <Form
            deps={deps}
            userId={userId}
            units={units.data.units}
            groups={groups.data.groups}
            current={membership.data}
            lang={i18n.language}
            onClose={onClose}
          />
        ) : (
          <p className="text-sm text-muted-foreground">{t('memberOrg.loading')}</p>
        )}
      </DialogContent>
    </Dialog>
  );
}
