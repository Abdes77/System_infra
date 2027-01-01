// The section "Workflows": the draft's workflows, a new one, duplicate, on and off, remove. Every
// change goes to the draft through `store.applyOps`. Which workflow is open is kept by the builder; its
// page takes the place of the list.

import { newId } from '@erp/db/id';
import { text, useTranslation } from '@erp/i18n';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@erp/ui';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useBuilder, useKeyPrefix } from '../context.tsx';
import { lookupsOf } from '../page-editor/lookups.ts';
import { workflowListRows, workflowObjectsOf } from './list.ts';
import { NewWorkflow, WORKFLOW_NAME_MAX } from './NewWorkflow.tsx';
import {
  workflowDuplicateOps,
  workflowRemoveOps,
  workflowTakenKeys,
  workflowUpdateOps,
} from './ops.ts';
import { RefusedNote } from './RefusedNote.tsx';
import { WorkflowEditor } from './WorkflowEditor.tsx';
import { WorkflowList } from './WorkflowList.tsx';

/** Whether the workspace stopped taking changes (an overdue payment). */
function useReadOnly(): boolean {
  const { api } = useBuilder();
  const [readOnly, setReadOnly] = useState(false);
  useEffect(() => {
    let current = true;
    api.me
      .get()
      .then((me) => current && setReadOnly(me.stage === 'restricted' || me.stage === 'shut'))
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [api]);
  return readOnly;
}

export function Workflows() {
  const { t, i18n } = useTranslation('workflowEditor');
  const { store, openWorkflowId: openId, openWorkflow: setOpenId } = useBuilder();
  const prefix = useKeyPrefix();
  const readOnly = useReadOnly();
  const locked = readOnly || store.saving;
  const [creating, setCreating] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [said, setSaid] = useState('');

  const rows = useMemo(
    () => workflowListRows(store.objects, store.state?.issues ?? []),
    [store.objects, store.state],
  );
  const lookups = useMemo(() => lookupsOf(store.objects), [store.objects]);
  const nameOf = (id: string) =>
    text(rows.find((r) => r.id === id)?.name, i18n.language) || t('list.unnamed');

  const open = workflowObjectsOf(store.objects).find((w) => w.id === openId);
  const openRow = rows.find((r) => r.id === openId);
  /** The workflow whose page was just left: its row gets the focus. */
  const backFrom = useRef<string | null>(null);
  useEffect(() => {
    if (openId !== null || backFrom.current === null) return;
    menus.current.get(backFrom.current)?.focus();
    backFrom.current = null;
  }, [openId]);

  const newButton = useRef<HTMLButtonElement>(null);
  const menus = useRef(new Map<string, HTMLButtonElement>());
  /** Where the focus goes when a dialog closes: a row's menu, else "New workflow". */
  const focusNext = useRef<string | null>(null);
  /** What asked on a workflow's page, which has neither of the two. */
  const askedFrom = useRef<HTMLElement | null>(null);
  const restoreFocus = (e: Event) => {
    e.preventDefault();
    const id = focusNext.current;
    const row = id === null ? null : menus.current.get(id);
    (row ?? newButton.current ?? askedFrom.current)?.focus();
  };

  async function duplicate(id: string) {
    const source = workflowObjectsOf(store.objects).find((w) => w.id === id);
    if (!source) return;
    const name = Object.fromEntries(
      Object.entries(source.body.name).map(([lng, value]) => {
        const suffix = t('list.copyName', { name: '', lng });
        const room = WORKFLOW_NAME_MAX - [...suffix].length;
        return [lng, t('list.copyName', { name: [...value].slice(0, room).join(''), lng })];
      }),
    );
    const ops = workflowDuplicateOps(source, newId, workflowTakenKeys(store.objects), prefix, name);
    setSaid('');
    if (await store.applyOps(ops)) setSaid(t('list.duplicated', { name: nameOf(id) }));
  }

  async function toggle(id: string) {
    const source = workflowObjectsOf(store.objects).find((w) => w.id === id);
    if (!source) return;
    const enabled = !source.body.enabled;
    setSaid('');
    if (await store.applyOps(workflowUpdateOps(id, { ...source.body, enabled }))) {
      setSaid(t(enabled ? 'list.turnedOn' : 'list.turnedOff', { name: nameOf(id) }));
    }
  }

  async function remove(id: string) {
    const name = nameOf(id);
    const next = rows[rows.findIndex((r) => r.id === id) + 1]?.id ?? null;
    setSaid('');
    const ok = await store.applyOps(workflowRemoveOps(id));
    focusNext.current = ok ? next : id;
    if (ok) {
      if (openId === id) setOpenId(null);
      setSaid(t('list.removed', { name }));
    }
    setRemovingId(null);
  }

  return (
    <div data-slot="workflows" className="flex min-w-0 flex-col gap-4">
      {open ? null : (
        <div className="flex flex-wrap items-start gap-3">
          <div className="me-auto min-w-0">
            <h2 className="m-0 text-2xl font-bold tracking-tight">{t('list.title')}</h2>
            <p className="m-0 text-sm text-muted-foreground">{t('list.help')}</p>
          </div>
          <Button
            type="button"
            ref={newButton}
            data-slot="workflow-new"
            aria-disabled={locked || undefined}
            onClick={() => {
              if (locked) return;
              focusNext.current = null;
              setCreating(true);
            }}
          >
            {t('new.button')}
          </Button>
        </div>
      )}
      {readOnly ? (
        <p data-slot="workflows-read-only" className="m-0 text-sm text-muted-foreground">
          {t('list.readOnly')}
        </p>
      ) : null}
      {/* On a workflow's page the page says it, beside what was refused. */}
      {creating || open ? null : <RefusedNote />}
      <p role="status" className="sr-only">
        {said}
      </p>

      {open && openRow ? (
        <WorkflowEditor
          key={open.id}
          row={openRow}
          body={open.body}
          lookups={lookups}
          locked={locked}
          onBack={() => {
            backFrom.current = open.id;
            setOpenId(null);
          }}
          onRemove={() => {
            focusNext.current = open.id;
            askedFrom.current = document.activeElement as HTMLElement | null;
            setRemovingId(open.id);
          }}
        />
      ) : rows.length === 0 ? (
        <p data-slot="workflows-empty" className="m-0 rounded-xl border bg-card p-6 text-sm">
          {t('list.empty')}
        </p>
      ) : (
        <WorkflowList
          rows={rows}
          lookups={lookups}
          locked={locked}
          menus={menus}
          onOpen={setOpenId}
          onDuplicate={(id) => void duplicate(id)}
          onToggle={(id) => void toggle(id)}
          onRemove={(id) => {
            focusNext.current = id;
            setRemovingId(id);
          }}
        />
      )}

      {creating ? (
        <NewWorkflow
          lookups={lookups}
          onCloseAutoFocus={restoreFocus}
          onClose={() => setCreating(false)}
          onCreated={(id) => {
            focusNext.current = id;
            setOpenId(id);
            setCreating(false);
          }}
        />
      ) : null}

      {/* Taken away at once: while it faded out it would ask about a workflow without a name. */}
      {removingId === null ? null : (
        <Dialog open onOpenChange={(open) => !open && setRemovingId(null)}>
          <DialogContent closeLabel={t('new.close')} onCloseAutoFocus={restoreFocus}>
            {/* A long name without a space wraps instead of widening the dialog. */}
            <DialogHeader className="min-w-0">
              <DialogTitle className="break-words">
                {t('list.removeTitle', { name: nameOf(removingId) })}
              </DialogTitle>
              <DialogDescription>{t('list.removeText')}</DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setRemovingId(null)}>
                {t('new.cancel')}
              </Button>
              <Button
                type="button"
                variant="destructive"
                data-slot="workflow-remove-confirm"
                aria-disabled={locked || undefined}
                onClick={() => {
                  if (!locked) void remove(removingId);
                }}
              >
                {t('list.remove')}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
