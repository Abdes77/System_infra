// `/settings/groups`: the groups of the workspace (named sets of members that a rule can name).
// The admin adds a group, renames or archives it and sets who belongs to it with "Members". Loaded
// on demand by the router and only for a workspace with the feature `org.units` and a user who
// holds `manageMembers`. Data comes only from `api.org.*` and `api.members.list` through TanStack
// Query; every change is refetched.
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
import { NotFound } from '../not-found';
import type { OrgDeps } from './org-deps';

type Group = Awaited<ReturnType<OrgDeps['api']['org']['groupsList']>>['groups'][number];

const GROUPS = ['org', 'groups'] as const;
const MEMBERS = ['members'] as const;

const REFUSALS = new Set([
  'key_taken',
  'invalid_key',
  'invalid_name',
  'archived_group',
  'out_of_range',
]);

/** The key (under `shell:userGroups.errors`) for what the API refused with. */
function problemOf(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code;
  if (code === 'NOT_FOUND') return 'NOT_FOUND';
  if (code === 'CONFLICT') return 'CONFLICT';
  if (code === 'VALIDATION') {
    const issues = ((error as { data?: unknown } | null)?.data as { issues?: { code?: string }[] })
      ?.issues;
    const issue = issues?.find((i) => REFUSALS.has(i.code ?? ''))?.code;
    if (issue) return issue;
  }
  return 'generic';
}

type Edit = { mode: 'create' } | { mode: 'edit'; group: Group } | { mode: 'members'; group: Group };

function GroupDialog({
  deps,
  edit,
  lang,
  onClose,
  onSaved,
  onConflict,
}: {
  deps: OrgDeps;
  edit: Exclude<Edit, { mode: 'members' }>;
  lang: string;
  onClose: () => void;
  onSaved: () => void;
  onConflict: () => void;
}) {
  const { t } = useTranslation('shell');
  const { api, useMutation, useQueryClient } = deps;
  const client = useQueryClient();
  const group = edit.mode === 'edit' ? edit.group : null;
  const [key, setKey] = useState(group?.key ?? '');
  const [name, setName] = useState(group ? text(group.name as LocalizedText, lang) : '');
  const [archived, setArchived] = useState(group?.archived ?? false);
  const [problem, setProblem] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () =>
      api.org.groupSave({
        ...(group ? { id: group.id, version: group.version, archived } : {}),
        key: group ? group.key : key.trim(),
        name: { ...(group?.name ?? {}), [lang]: name.trim() },
      }),
    onSettled: () => client.invalidateQueries({ queryKey: ['org'] }),
    onSuccess: onSaved,
    onError: (error) => {
      const key = problemOf(error);
      if (key === 'CONFLICT') onConflict();
      else setProblem(key);
    },
  });

  return (
    <Dialog open onOpenChange={(open) => (open ? null : onClose())}>
      <DialogContent closeLabel={t('common:close')}>
        <DialogHeader>
          <DialogTitle>
            {group
              ? t('userGroups.editFor', { name: text(group.name as LocalizedText, lang) })
              : t('userGroups.addTitle')}
          </DialogTitle>
          <DialogDescription>{t('userGroups.dialogHelp')}</DialogDescription>
        </DialogHeader>
        {problem ? (
          <Alert variant="destructive">
            <AlertDescription>{t(`userGroups.errors.${problem}`)}</AlertDescription>
          </Alert>
        ) : null}
        {group ? null : (
          <div className="flex flex-col gap-2">
            <Label htmlFor="group-key">{t('userGroups.key')}</Label>
            <Input
              id="group-key"
              autoComplete="off"
              aria-describedby="group-key-help"
              value={key}
              onChange={(e) => setKey(e.target.value)}
            />
            <p id="group-key-help" className="text-xs text-muted-foreground">
              {t('userGroups.keyHelp')}
            </p>
          </div>
        )}
        <div className="flex flex-col gap-2">
          <Label htmlFor="group-name">{t('userGroups.name')}</Label>
          <Input
            id="group-name"
            autoComplete="off"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        {group ? (
          <div className="flex items-center gap-2">
            <Checkbox
              id="group-archived"
              checked={archived}
              onCheckedChange={(on) => setArchived(on === true)}
            />
            <Label htmlFor="group-archived">{t('userGroups.archived')}</Label>
          </div>
        ) : null}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            {t('userGroups.cancel')}
          </Button>
          <Button
            type="button"
            disabled={save.isPending || name.trim() === '' || (!group && key.trim() === '')}
            onClick={() => {
              setProblem(null);
              save.mutate();
            }}
          >
            {t('userGroups.save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function MembersDialog({
  deps,
  group,
  lang,
  onClose,
  onSaved,
}: {
  deps: OrgDeps;
  group: Group;
  lang: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useTranslation('shell');
  const { api, useMutation, useQuery, useQueryClient } = deps;
  const client = useQueryClient();
  const members = useQuery({ queryKey: MEMBERS, queryFn: () => api.members.list() });
  const [chosen, setChosen] = useState<string[]>(group.memberIds ?? []);
  const [problem, setProblem] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => api.org.groupMembersSet({ groupId: group.id, userIds: chosen }),
    onSettled: () => client.invalidateQueries({ queryKey: ['org'] }),
    onSuccess: onSaved,
    onError: (error) => setProblem(problemOf(error)),
  });
  const name = text(group.name as LocalizedText, lang);

  return (
    <Dialog open onOpenChange={(open) => (open ? null : onClose())}>
      <DialogContent closeLabel={t('common:close')}>
        <DialogHeader>
          <DialogTitle>{t('userGroups.membersFor', { name })}</DialogTitle>
          <DialogDescription>{t('userGroups.membersHelp')}</DialogDescription>
        </DialogHeader>
        {problem ? (
          <Alert variant="destructive">
            <AlertDescription>{t(`userGroups.errors.${problem}`)}</AlertDescription>
          </Alert>
        ) : null}
        {members.isError ? (
          <Alert variant="destructive">
            <AlertDescription>{t('userGroups.membersFailed')}</AlertDescription>
          </Alert>
        ) : null}
        {members.data ? (
          <fieldset className="flex max-h-72 flex-col gap-2 overflow-y-auto">
            <legend className="sr-only">{t('userGroups.membersLegend')}</legend>
            {members.data.members.map((m) => {
              const id = `group-member-${m.userId}`;
              return (
                <div key={m.userId} className="flex items-center gap-2">
                  <Checkbox
                    id={id}
                    checked={chosen.includes(m.userId)}
                    onCheckedChange={(on) =>
                      setChosen(
                        on === true ? [...chosen, m.userId] : chosen.filter((u) => u !== m.userId),
                      )
                    }
                  />
                  <Label htmlFor={id}>{m.name ? `${m.name} (${m.email})` : m.email}</Label>
                </div>
              );
            })}
          </fieldset>
        ) : members.isError ? null : (
          <p className="text-sm text-muted-foreground">{t('userGroups.loading')}</p>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            {t('userGroups.cancel')}
          </Button>
          <Button
            type="button"
            disabled={save.isPending || !members.data}
            onClick={() => {
              setProblem(null);
              save.mutate();
            }}
          >
            {t('userGroups.save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function GroupsList({ deps }: { deps: OrgDeps }) {
  const { t, i18n } = useTranslation('shell');
  const { api, useQuery } = deps;
  const listing = useQuery({ queryKey: GROUPS, queryFn: () => api.org.groupsList() });
  const [edit, setEdit] = useState<Edit | null>(null);
  const [reloaded, setReloaded] = useState(false);
  const lang = i18n.language;
  const groups = listing.data?.groups;
  const close = () => setEdit(null);

  return (
    <section className="flex max-w-4xl flex-col gap-6" aria-labelledby="groups-title">
      <div className="flex flex-col gap-1">
        <h1 id="groups-title" className="text-xl font-semibold">
          {t('userGroups.title')}
        </h1>
        <p className="text-sm text-muted-foreground">{t('userGroups.help')}</p>
      </div>
      {reloaded ? (
        <Alert variant="destructive">
          <AlertDescription>{t('userGroups.errors.CONFLICT')}</AlertDescription>
        </Alert>
      ) : null}
      {listing.isError ? (
        <Alert variant="destructive">
          <AlertDescription>{t('userGroups.loadFailed')}</AlertDescription>
        </Alert>
      ) : null}
      {!groups && !listing.isError ? (
        <p className="text-sm text-muted-foreground">{t('userGroups.loading')}</p>
      ) : null}
      <div>
        <Button
          type="button"
          disabled={!groups}
          onClick={() => {
            setReloaded(false);
            setEdit({ mode: 'create' });
          }}
        >
          {t('userGroups.add')}
        </Button>
      </div>
      {groups ? (
        groups.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('userGroups.empty')}</p>
        ) : (
          <Table aria-label={t('userGroups.tableLabel')}>
            <TableHeader>
              <TableRow>
                <TableHead>{t('userGroups.key')}</TableHead>
                <TableHead>{t('userGroups.name')}</TableHead>
                <TableHead>{t('userGroups.memberCount')}</TableHead>
                <TableHead>
                  <span className="sr-only">{t('members.actions')}</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {groups.map((group) => {
                const name = text(group.name as LocalizedText, lang);
                return (
                  <TableRow key={group.id} data-group={group.key}>
                    <TableCell>{group.key}</TableCell>
                    <TableCell>
                      <span className={group.archived ? 'text-muted-foreground' : undefined}>
                        {name}
                      </span>
                      {group.archived ? (
                        <span
                          data-slot="archived-mark"
                          className="ms-2 text-xs text-muted-foreground"
                        >
                          {t('userGroups.archivedMark')}
                        </span>
                      ) : null}
                    </TableCell>
                    <TableCell data-slot="member-count">{group.memberCount}</TableCell>
                    <TableCell className="flex gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        aria-label={t('userGroups.editFor', { name })}
                        onClick={() => {
                          setReloaded(false);
                          setEdit({ mode: 'edit', group });
                        }}
                      >
                        {t('userGroups.edit')}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        aria-label={t('userGroups.membersFor', { name })}
                        onClick={() => setEdit({ mode: 'members', group })}
                      >
                        {t('userGroups.members')}
                      </Button>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )
      ) : null}
      {edit && edit.mode !== 'members' ? (
        <GroupDialog
          deps={deps}
          key={edit.mode === 'edit' ? edit.group.id : 'new'}
          edit={edit}
          lang={lang}
          onClose={close}
          onSaved={close}
          onConflict={() => {
            close();
            setReloaded(true);
          }}
        />
      ) : null}
      {edit?.mode === 'members' ? (
        <MembersDialog
          deps={deps}
          key={edit.group.id}
          group={edit.group}
          lang={lang}
          onClose={close}
          onSaved={close}
        />
      ) : null}
    </section>
  );
}

/** The page behind the router: nothing but "not found" without the feature and `manageMembers`. */
export function GroupsPage({ deps }: { deps: OrgDeps }) {
  const me = deps.useQuery(deps.meQuery());
  if (!me.data) return null;
  if (!me.data.features.includes('org.units') || me.data.grants.manageMembers !== true) {
    return <NotFound />;
  }
  return <GroupsList deps={deps} />;
}
