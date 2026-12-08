// The navigation editor (S061): the tree of the sidebar with add (a page link or a group), rename,
// reorder, nest, remove and the roles an item is limited to. Every change is one `draftApply`.
import { newId } from '@erp/db/id';
import { text, useTranslation } from '@erp/i18n';
import { Button, Label } from '@erp/ui';
import { useId, useMemo, useState } from 'react';
import { useBuilder, useKeyPrefix } from '../context.tsx';
import { LocalizedTextEditor } from '../forms/index.ts';
import { selectClass } from '../forms/parts.tsx';
import { limitsOf } from '../source.ts';
import {
  addOps,
  buildNav,
  findNav,
  flatten,
  indentOps,
  levelOf,
  moveOps,
  type NavNode,
  outdentOps,
  removeOps,
  updateOp,
} from './tree.ts';

const LABEL_MAX = 200;

/** Whether a label can be stored: `en` is there and no text is empty or too long. */
export function labelValid(label: Record<string, string>): boolean {
  const texts = Object.values(label);
  return (
    (label.en ?? '').trim() !== '' &&
    texts.every((v) => v.trim().length >= 1 && v.length <= LABEL_MAX)
  );
}

export function NavEditor() {
  const { t, i18n } = useTranslation('builder');
  const { store } = useBuilder();
  const prefix = useKeyPrefix();
  const limits = limitsOf(store.state);
  const tree = useMemo(() => buildNav(store.objects), [store.objects]);
  const all = useMemo(() => flatten(tree), [tree]);
  const pages = useMemo(
    () =>
      store.pages
        .map((p) => ({ id: p.id, title: text(p.body.title, i18n.language) || p.key }))
        .sort((a, b) => a.title.localeCompare(b.title)),
    [store.pages, i18n.language],
  );
  const roles = useMemo(
    () =>
      store.objects.flatMap((o) =>
        o.kind === 'role' ? [{ id: o.id, name: text(o.body.name, i18n.language) || o.key }] : [],
      ),
    [store.objects, i18n.language],
  );
  const [editing, setEditing] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const pageTitle = (id: string | undefined) => pages.find((p) => p.id === id)?.title;
  const nameOf = (n: NavNode) => text(n.body.label, i18n.language) || n.key;

  async function send(ops: ReturnType<typeof moveOps>) {
    if (!ops) {
      setNotice(t('nav.refused', { depth: limits.navDepth }));
      return false;
    }
    setNotice(null);
    return store.applyOps(ops);
  }

  function renderNode(node: NavNode, siblings: readonly NavNode[], index: number) {
    const name = nameOf(node);
    const group = !node.body.pageId;
    const canOut =
      node.body.parentId !== undefined && findNav(tree, node.body.parentId) !== undefined;
    return (
      <li key={node.id} className="flex flex-col gap-1">
        <div
          data-slot="nav-row"
          data-nav-key={node.key}
          data-nav-kind={group ? 'group' : 'page'}
          className="flex flex-wrap items-center gap-2 rounded-md border p-2"
        >
          <span className="me-auto min-w-0 truncate text-sm font-medium">{name}</span>
          <span className="text-xs text-muted-foreground">
            {group ? t('nav.group') : (pageTitle(node.body.pageId) ?? t('nav.missingPage'))}
          </span>
          <div data-slot="nav-actions" className="flex flex-wrap gap-1">
            <Button
              type="button"
              size="sm"
              variant="outline"
              aria-label={t('nav.moveUp', { name })}
              disabled={index === 0}
              onClick={() => void send(moveOps(tree, node.id, -1, limits.navDepth))}
            >
              {t('nav.up')}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              aria-label={t('nav.moveDown', { name })}
              disabled={index === siblings.length - 1}
              onClick={() => void send(moveOps(tree, node.id, 1, limits.navDepth))}
            >
              {t('nav.down')}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              aria-label={t('nav.nest', { name })}
              disabled={index === 0}
              onClick={() => void send(indentOps(tree, node.id, limits.navDepth))}
            >
              {t('nav.nestShort')}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              aria-label={t('nav.unnest', { name })}
              disabled={!canOut}
              onClick={() => void send(outdentOps(tree, node.id, limits.navDepth))}
            >
              {t('nav.unnestShort')}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              aria-label={t('nav.rename', { name })}
              aria-expanded={editing === node.id}
              onClick={() => setEditing(editing === node.id ? null : node.id)}
            >
              {t('nav.renameShort')}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              aria-label={t('nav.remove', { name })}
              onClick={() => {
                const below = flatten([node]).length - 1;
                if (below > 0 && !window.confirm(t('nav.confirmRemove', { name, count: below }))) {
                  return;
                }
                void send(removeOps(tree, node.id));
              }}
            >
              {t('nav.removeShort')}
            </Button>
          </div>
        </div>
        {editing === node.id ? (
          <ItemSettings
            key={node.id}
            node={node}
            roles={roles}
            pages={pages}
            rolesPerItem={limits.rolesPerItem}
            onSave={async (patch) => {
              if (await send([updateOp(node, patch)])) setEditing(null);
            }}
            onCancel={() => setEditing(null)}
          />
        ) : null}
        {node.children.length > 0 ? (
          <ul className="m-0 ms-6 flex list-none flex-col gap-1 p-0">
            {node.children.map((c, i) => renderNode(c, node.children, i))}
          </ul>
        ) : null}
      </li>
    );
  }

  return (
    <div data-slot="nav-editor" className="flex flex-col gap-4">
      <h2 className="m-0 text-lg font-semibold">{t('nav.title')}</h2>
      {notice ? (
        <p role="alert" className="text-sm text-destructive">
          {notice}
        </p>
      ) : null}
      {tree.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('nav.none')}</p>
      ) : (
        <ul data-slot="nav-tree" className="m-0 flex list-none flex-col gap-1 p-0">
          {tree.map((n, i) => renderNode(n, tree, i))}
        </ul>
      )}
      <AddItem
        navDepth={limits.navDepth}
        parents={all.map((n) => ({ id: n.id, name: nameOf(n), level: levelOf(tree, n.id) }))}
        pages={pages}
        onAdd={(item) => send(addOps(tree, item, prefix, limits.navDepth))}
      />
    </div>
  );
}

interface RoleChoice {
  id: string;
  name: string;
}

/** The label, the page and the roles of one item. */
function ItemSettings({
  node,
  roles,
  pages,
  rolesPerItem,
  onSave,
  onCancel,
}: {
  rolesPerItem: number;
  node: NavNode;
  roles: readonly RoleChoice[];
  pages: readonly { id: string; title: string }[];
  onSave(patch: { label: Record<string, string>; pageId?: string; roles?: string[] }): void;
  onCancel(): void;
}) {
  const { t } = useTranslation('builder');
  const base = useId();
  const [label, setLabel] = useState<Record<string, string>>(node.body.label);
  const [pageId, setPageId] = useState(node.body.pageId ?? '');
  const [held, setHeld] = useState<string[]>(node.body.roles ?? []);
  const valid = labelValid(label) && held.length <= rolesPerItem;
  return (
    <section
      data-slot="nav-item-settings"
      className="ms-6 flex flex-col gap-3 rounded-md border bg-muted/30 p-3"
    >
      <LocalizedTextEditor label={t('nav.label')} value={label} onChange={setLabel} />
      {node.body.pageId !== undefined ? (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${base}-page`}>{t('nav.page')}</Label>
          <select
            id={`${base}-page`}
            className={selectClass}
            value={pageId}
            onChange={(e) => setPageId(e.target.value)}
          >
            {pageId !== '' && !pages.some((p) => p.id === pageId) ? (
              <option value={pageId}>{t('nav.missingPage')}</option>
            ) : null}
            {pages.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>
        </div>
      ) : null}
      <fieldset className="m-0 flex min-w-0 flex-col gap-1 border-0 p-0">
        <legend className="mb-1 text-sm font-medium">{t('nav.roles')}</legend>
        {roles.map((r) => (
          <label key={r.id} className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={held.includes(r.id)}
              onChange={(e) =>
                setHeld(e.target.checked ? [...held, r.id] : held.filter((id) => id !== r.id))
              }
            />
            {r.name}
          </label>
        ))}
        <p className="m-0 text-xs text-muted-foreground">{t('nav.rolesHint')}</p>
      </fieldset>
      <div className="flex gap-2">
        <Button
          type="button"
          size="sm"
          disabled={!valid}
          onClick={() =>
            onSave({
              label,
              ...(pageId !== '' ? { pageId } : {}),
              ...(held.length > 0 ? { roles: held } : { roles: undefined }),
            })
          }
        >
          {t('nav.save')}
        </Button>
        <Button type="button" size="sm" variant="outline" onClick={onCancel}>
          {t('nav.cancel')}
        </Button>
      </div>
    </section>
  );
}

function AddItem({
  parents,
  pages,
  navDepth,
  onAdd,
}: {
  navDepth: number;
  parents: readonly { id: string; name: string; level: number }[];
  pages: readonly { id: string; title: string }[];
  onAdd(item: {
    id: string;
    label: Record<string, string>;
    parentId?: string;
    pageId?: string;
  }): Promise<boolean>;
}) {
  const { t } = useTranslation('builder');
  const base = useId();
  const [kind, setKind] = useState<'page' | 'group'>('page');
  const [label, setLabel] = useState<Record<string, string>>({ en: '' });
  const [pageId, setPageId] = useState('');
  const [parentId, setParentId] = useState('');
  const page = pages.find((p) => p.id === pageId);
  // A link without a label of its own is called after its page.
  const effective =
    kind === 'page' && (label.en ?? '').trim() === '' && page ? { en: page.title } : label;
  const valid = labelValid(effective) && (kind === 'group' || page !== undefined);
  return (
    <section data-slot="nav-add" className="flex flex-col gap-3 rounded-md border p-3">
      <h3 className="m-0 text-base font-medium">{t('nav.add')}</h3>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${base}-kind`}>{t('nav.kind')}</Label>
        <select
          id={`${base}-kind`}
          className={selectClass}
          value={kind}
          onChange={(e) => setKind(e.target.value as 'page' | 'group')}
        >
          <option value="page">{t('nav.kindPage')}</option>
          <option value="group">{t('nav.kindGroup')}</option>
        </select>
      </div>
      {kind === 'page' ? (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${base}-page`}>{t('nav.page')}</Label>
          <select
            id={`${base}-page`}
            className={selectClass}
            value={pageId}
            onChange={(e) => setPageId(e.target.value)}
          >
            <option value="">{t('forms.choose')}</option>
            {pages.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>
        </div>
      ) : null}
      <LocalizedTextEditor label={t('nav.label')} value={label} onChange={setLabel} />
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${base}-parent`}>{t('nav.parent')}</Label>
        <select
          id={`${base}-parent`}
          className={selectClass}
          value={parentId}
          onChange={(e) => setParentId(e.target.value)}
        >
          <option value="">{t('nav.topLevel')}</option>
          {parents.map((p) => (
            <option key={p.id} value={p.id} disabled={p.level >= navDepth}>
              {' '.repeat(p.level - 1)}
              {p.name}
            </option>
          ))}
        </select>
      </div>
      <div>
        <Button
          type="button"
          size="sm"
          disabled={!valid}
          onClick={async () => {
            const ok = await onAdd({
              id: newId(),
              label: effective,
              ...(parentId ? { parentId } : {}),
              ...(kind === 'page' && pageId ? { pageId } : {}),
            });
            if (ok) {
              setLabel({ en: '' });
              setPageId('');
            }
          }}
        >
          {t('nav.addItem')}
        </Button>
      </div>
    </section>
  );
}
