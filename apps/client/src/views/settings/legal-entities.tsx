// `/settings/legal-entities` (autobuild/SPEC.md QU06.2): the companies (legal entities) of the workspace,
// listed, added, edited, made default, archived and restored. Who may open it stands in
// `data-in-pages.tsx`; everyone else gets the not-found page. Data comes from
// `api.money.entities.*`; every change is a `money` mutation, so the runtime's amounts follow.
import { useTranslation } from '@erp/i18n';
import { MONEY_MUTATION } from '@erp/runtime';
import {
  Alert,
  AlertDescription,
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Label,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@erp/ui';
import { type QueryClient, useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { api, meQuery, queryClient } from '../../api';
import type { PageMe } from '../../page-chunk';
import { loadFresh } from '../../page-data';
import { NotFound } from '../not-found';
import { entitiesPage, pageAllowed } from './data-in-pages';
import { EntityDrawer } from './legal-entities/EntityDrawer';
import { PackDialog } from './legal-entities/PackDialog';
import { PackState } from './legal-entities/PackState';
import { PACK_FEATURE } from './legal-entities/pack';
import { ENTITIES_KEY, entitiesQuery, type LegalEntity } from './legal-entities/queries';
import { issueKey } from './legal-entities/texts';
import { PageFrame, type PageState } from './parts/PageFrame';
import { issuesOf } from './parts/problem';
import { useReturnFocus } from './parts/return-focus';

/** The route's data loader: the fresh companies, before the page shows, for who may open it. */
export async function loadData(me: PageMe, client: QueryClient): Promise<void> {
  if (!pageAllowed(entitiesPage, me)) return;
  await loadFresh(ENTITIES_KEY, () => client.prefetchQuery(entitiesQuery()));
}

const PHONE = '(max-width: 639px)';

/** Below the phone width a company is a card instead of a table row. */
function usePhone(): boolean {
  return useSyncExternalStore(
    (changed) => {
      const media = window.matchMedia(PHONE);
      media.addEventListener('change', changed);
      return () => media.removeEventListener('change', changed);
    },
    () => window.matchMedia(PHONE).matches,
  );
}

type RowAction = 'default' | 'archive' | 'restore';
type Change = { action: RowAction; entity: LegalEntity };
/** `focus`: the action took its own button away, so the focus goes to what it says. */
type Notice = { kind: 'done' | 'error'; text: string; focus?: boolean } | null;

const DONE: Record<RowAction, string> = {
  default: 'entities.done.default',
  archive: 'entities.done.archived',
  restore: 'entities.done.restored',
};

export function EntitiesPage() {
  const { t, i18n } = useTranslation('money');
  const switchId = useId();
  const me = useQuery(meQuery(), queryClient);
  const allowed = me.data !== undefined && pageAllowed(entitiesPage, me.data);
  const listing = useQuery(
    { ...entitiesQuery(), enabled: allowed, refetchOnMount: false, retryOnMount: false },
    queryClient,
  );
  const phone = usePhone();
  const [showArchived, setShowArchived] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  // Kept after closing, so the drawer closes itself and gives the focus back.
  const [drawer, setDrawer] = useState<{
    n: number;
    id: string | null;
    open: boolean;
    /** Opened from "Choose a country first". */
    atCountry: boolean;
  }>();
  const [applying, setApplying] = useState<{
    n: number;
    id: string;
    kind: 'apply' | 'update';
    open: boolean;
  }>();
  const [archiving, setArchiving] = useState<LegalEntity | null>(null);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const archiveFocus = useReturnFocus();
  const noticeBox = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (notice?.focus) noticeBox.current?.focus();
  }, [notice]);

  const change = useMutation({
    mutationKey: [MONEY_MUTATION, 'entities', 'change'],
    mutationFn: ({ action, entity }: Change) =>
      action === 'default'
        ? api.money.entities.setDefault({ id: entity.id })
        : api.money.entities.setArchived({ id: entity.id, archived: action === 'archive' }),
    onSuccess: async (_saved, { action, entity }) => {
      await queryClient.invalidateQueries({ queryKey: ENTITIES_KEY });
      setNotice({ kind: 'done', text: t(DONE[action], { name: entity.name }), focus: true });
    },
    onError: async (error) => {
      const issue = issuesOf(error)[0];
      const key = issue ? issueKey(issue.path, issue.code) : 'entities.errors.general';
      setNotice({ kind: 'error', text: t(key, { limit: listing.data?.limit }) });
      await queryClient.invalidateQueries({ queryKey: ENTITIES_KEY });
    },
  });

  if (!me.data) return null;
  if (!allowed) return <NotFound />;

  const packs = me.data.features.includes(PACK_FEATURE);
  const entities = listing.data?.entities;
  const archivedCount = entities?.filter((e) => e.archivedAt !== null).length ?? 0;
  const shown = [...(entities ?? [])]
    .sort((a, b) => Number(a.archivedAt !== null) - Number(b.archivedAt !== null))
    .filter((e) => showArchived || e.archivedAt === null);

  const state: PageState = entities
    ? entities.length === 0
      ? { kind: 'empty', text: t('entities.empty') }
      : { kind: 'ready' }
    : listing.isError
      ? { kind: 'error', onRetry: () => void listing.refetch(), text: t('entities.loadFailed') }
      : { kind: 'loading' };

  const regions = new Intl.DisplayNames(i18n.language, { type: 'region' });
  const money = new Intl.DisplayNames(i18n.language, { type: 'currency' });
  const nameOf = (names: Intl.DisplayNames, code: string) => {
    try {
      return names.of(code) ?? code;
    } catch {
      return code;
    }
  };
  const countryOf = (e: LegalEntity) => (e.country ? nameOf(regions, e.country) : '–');
  const currencyOf = (e: LegalEntity) =>
    t('entities.currencyName', { name: nameOf(money, e.baseCurrency), code: e.baseCurrency });

  const open = (id: string | null, atCountry = false) => {
    setNotice(null);
    setDrawer((d) => ({ n: (d?.n ?? 0) + 1, id, open: true, atCountry }));
  };
  const closePack = () => setApplying((a) => (a ? { ...a, open: false } : a));
  const applyingTo = entities?.find((e) => e.id === applying?.id);
  const close = () => setDrawer((d) => (d ? { ...d, open: false } : d));
  const act = (action: RowAction, entity: LegalEntity) => {
    if (change.isPending) return;
    setNotice(null);
    change.mutate({ action, entity });
  };

  const badges = (e: LegalEntity) => (
    <>
      {e.isDefault ? <Badge variant="secondary">{t('entities.default')}</Badge> : null}
      {e.archivedAt !== null ? <Badge variant="outline">{t('entities.archived')}</Badge> : null}
    </>
  );

  // Keyed by its label: "Archive" and "Restore" stand in the same place, and a button that was
  // pressed must not live on as the other one (the closing dialog would give it the focus).
  const button = (e: LegalEntity, label: string, onClick: () => void) => (
    <Button
      key={label}
      type="button"
      size="sm"
      variant="outline"
      aria-label={`${label}: ${e.name}`}
      aria-disabled={change.isPending || undefined}
      className="aria-disabled:opacity-50"
      onClick={() => {
        if (!change.isPending) onClick();
      }}
    >
      {label}
    </Button>
  );

  const actions = (e: LegalEntity) => (
    <div className="flex flex-wrap gap-2">
      {button(e, t('entities.edit'), () => open(e.id))}
      {e.archivedAt === null && !e.isDefault
        ? button(e, t('entities.makeDefault'), () => act('default', e))
        : null}
      {e.archivedAt === null
        ? button(e, t('entities.archive'), () => {
            setNotice(null);
            setArchiving(e);
            setArchiveOpen(true);
          })
        : button(e, t('entities.restore'), () => act('restore', e))}
    </div>
  );

  const packState = (e: LegalEntity) => (
    <PackState
      entity={e}
      onApply={(kind) => {
        setNotice(null);
        setApplying((a) => ({ n: (a?.n ?? 0) + 1, id: e.id, kind, open: true }));
      }}
      onChooseCountry={() => open(e.id, true)}
    />
  );

  const HEAD =
    'bg-background px-3 text-xs font-bold tracking-[0.06em] text-muted-foreground uppercase rtl:tracking-normal';

  return (
    <div data-slot="entities-page">
      <PageFrame
        title={t('entities.title')}
        help={t('entities.help')}
        action={
          entities ? (
            <Button type="button" onClick={() => open(null)}>
              {entities.length === 0 ? t('entities.addFirst') : t('entities.add')}
            </Button>
          ) : undefined
        }
        state={state}
      >
        <div className="flex flex-col gap-3">
          {archivedCount > 0 ? (
            <div className="flex items-center justify-end gap-2">
              <Switch id={switchId} checked={showArchived} onCheckedChange={setShowArchived} />
              <Label htmlFor={switchId}>{t('entities.showArchived')}</Label>
            </div>
          ) : null}
          {phone ? (
            <ul className="flex flex-col gap-2.5">
              {shown.map((e) => (
                <li
                  key={e.id}
                  data-entity={e.code}
                  className="flex flex-col gap-1.5 rounded-xl border bg-card px-4 py-3.5 text-card-foreground"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="min-w-0 text-base font-bold break-words">{e.name}</span>
                    <span className="flex gap-1">{badges(e)}</span>
                  </div>
                  <p className="text-[13px] text-muted-foreground">
                    <bdi>{e.code}</bdi> · {countryOf(e)}
                  </p>
                  <p className="text-[13px] font-semibold">{currencyOf(e)}</p>
                  {packs ? packState(e) : null}
                  {actions(e)}
                </li>
              ))}
            </ul>
          ) : (
            <div className="overflow-hidden rounded-xl border bg-card text-card-foreground">
              <Table aria-label={t('entities.title')}>
                <TableHeader>
                  <TableRow>
                    <TableHead className={HEAD}>{t('entities.columns.name')}</TableHead>
                    <TableHead className={HEAD}>{t('entities.columns.code')}</TableHead>
                    <TableHead className={HEAD}>{t('entities.columns.country')}</TableHead>
                    <TableHead className={HEAD}>{t('entities.columns.baseCurrency')}</TableHead>
                    {packs ? <TableHead className={HEAD}>{t('pack.column')}</TableHead> : null}
                    <TableHead className={HEAD}>{t('entities.columns.actions')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {shown.map((e) => (
                    <TableRow key={e.id} data-entity={e.code}>
                      <th scope="row" className="px-3 py-2 text-start align-middle">
                        <span className="flex flex-wrap items-center gap-2 text-sm font-bold">
                          {e.name}
                          {badges(e)}
                        </span>
                      </th>
                      <TableCell className="px-3">
                        <bdi>{e.code}</bdi>
                      </TableCell>
                      <TableCell className="px-3">{countryOf(e)}</TableCell>
                      <TableCell className="px-3">{currencyOf(e)}</TableCell>
                      {packs ? (
                        <TableCell className="px-3 whitespace-normal">{packState(e)}</TableCell>
                      ) : null}
                      <TableCell className="px-3">{actions(e)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </div>
      </PageFrame>

      {notice?.kind === 'done' ? (
        <p ref={noticeBox} role="status" tabIndex={-1} className="mt-4 text-sm">
          {notice.text}
        </p>
      ) : null}
      {notice?.kind === 'error' ? (
        <Alert variant="destructive" className="mt-4 max-w-[936px]">
          <AlertDescription>{notice.text}</AlertDescription>
        </Alert>
      ) : null}

      {drawer ? (
        <EntityDrawer
          key={`drawer-${drawer.n}`}
          open={drawer.open}
          limit={listing.data?.limit}
          entity={entities?.find((e) => e.id === drawer.id) ?? null}
          packs={packs}
          focusCountry={drawer.atCountry}
          onClose={close}
          onSaved={(name, added) => {
            close();
            setNotice({
              kind: 'done',
              // The button that opened the drawer goes with the country it asked for.
              focus: drawer.atCountry,
              text: t(added ? 'entities.done.added' : 'entities.done.saved', { name }),
            });
          }}
        />
      ) : null}

      {packs && applying && applyingTo ? (
        <PackDialog
          key={`pack-${applying.n}`}
          open={applying.open}
          kind={applying.kind}
          entity={applyingTo}
          onClose={closePack}
          onApplied={(packName) => {
            closePack();
            // The button that opened the dialog is gone with the old state.
            setNotice({
              kind: 'done',
              text: t('pack.done', { pack: packName, name: applyingTo.name }),
              focus: true,
            });
          }}
        />
      ) : null}

      <Dialog open={archiveOpen} onOpenChange={setArchiveOpen}>
        <DialogContent
          closeLabel={t('common:close')}
          // The shared dialog starts at the logical middle but shifts to the physical left.
          className="bg-card rtl:translate-x-1/2"
          {...archiveFocus}
        >
          <DialogHeader>
            <DialogTitle>{t('entities.archiveTitle', { name: archiving?.name })}</DialogTitle>
            <DialogDescription>{t('entities.archiveText')}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setArchiveOpen(false)}>
              {t('common:cancel')}
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => {
                setArchiveOpen(false);
                if (archiving) act('archive', archiving);
              }}
            >
              {t('entities.archive')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
