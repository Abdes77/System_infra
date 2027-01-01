// The page's blocks as a tree: select a block, and the selected one shows what can be done with
// it: move up and down among its siblings, out of its container, into another container or slot,
// duplicate, remove.
import type { AnyBlockDefinition } from '@erp/blocks';
import type { BlockNode } from '@erp/config';
import { useTranslation } from '@erp/i18n';
import { Button, cn } from '@erp/ui';
import { selectClass } from '../forms/parts.tsx';
import { summaryOf } from './names.ts';
import { CHILDREN, findNode, listOf, locate, type Place, placesFor, slotNames } from './tree.ts';

export interface BlockTreeViewProps {
  root: BlockNode;
  selectedId: string | null;
  onSelect(id: string): void;
  defOf(type: string): AnyBlockDefinition | undefined;
  onMove(id: string, delta: -1 | 1): void;
  onMoveOut(id: string): void;
  onMoveInto(id: string, place: Place): void;
  onDuplicate(id: string): void;
  onRemove(id: string): void;
}

export function useBlockName(): (node: BlockNode) => string {
  const { t, i18n } = useTranslation('builder');
  return (node) => {
    const name = t(`pages.block.${node.type}`, { defaultValue: node.type });
    const summary = summaryOf(node, i18n.language);
    return summary ? `${name}: ${summary}` : name;
  };
}

export function BlockTreeView(props: BlockTreeViewProps) {
  const { root } = props;
  return (
    <ul data-slot="block-tree" className="m-0 flex list-none flex-col gap-1 p-0">
      <Row {...props} node={root} isRoot />
    </ul>
  );
}

function Row({
  node,
  isRoot = false,
  ...props
}: BlockTreeViewProps & { node: BlockNode; isRoot?: boolean }) {
  const { t } = useTranslation('builder');
  const nameOf = useBlockName();
  const { root, selectedId, onSelect, defOf } = props;
  const selected = selectedId === node.id;
  const def = defOf(node.type);
  const slots = slotNames(node, def);
  const at = isRoot ? undefined : locate(root, node.id);
  const siblings = at ? listOf(at.parent, at.slot) : [];
  const places = selected && !isRoot ? placesFor(root, node.id, defOf) : [];
  const canMoveOut = at !== undefined && locate(root, at.parent.id) !== undefined;
  const placeLabel = (p: Place): string => {
    const parent = findNode(root, p.parentId);
    const base = parent ? nameOf(parent) : p.parentId;
    return p.slot === CHILDREN ? base : `${base} / ${t('pages.slotName', { name: p.slot })}`;
  };
  const lists = [
    ...(node.children ? [CHILDREN] : []),
    ...Object.keys(node.slots ?? {}).filter((s) => slots.includes(s) || listOf(node, s).length > 0),
  ];

  return (
    <li
      data-slot="block-row"
      data-block-id={node.id}
      data-block-type={node.type}
      data-selected={selected ? 'true' : undefined}
      className="flex flex-col gap-1"
    >
      <div
        className={cn(
          'flex flex-wrap items-center gap-1 rounded-md border px-2 py-1',
          selected && 'border-ring bg-accent',
        )}
      >
        <button
          type="button"
          data-slot="block-select"
          aria-pressed={selected}
          // The company may have chosen a dark accent.
          className={cn(
            'min-w-0 flex-1 truncate text-start text-sm',
            selected && 'text-accent-foreground',
          )}
          onClick={() => onSelect(node.id)}
        >
          {isRoot ? `${t('pages.root')} – ${nameOf(node)}` : nameOf(node)}
        </button>
        {selected && !isRoot ? (
          <div data-slot="block-actions" className="flex flex-wrap items-center gap-1">
            <Button
              type="button"
              size="xs"
              variant="outline"
              disabled={!at || at.index === 0}
              onClick={() => props.onMove(node.id, -1)}
            >
              {t('pages.moveUp')}
            </Button>
            <Button
              type="button"
              size="xs"
              variant="outline"
              disabled={!at || at.index >= siblings.length - 1}
              onClick={() => props.onMove(node.id, 1)}
            >
              {t('pages.moveDown')}
            </Button>
            <Button
              type="button"
              size="xs"
              variant="outline"
              disabled={!canMoveOut}
              onClick={() => props.onMoveOut(node.id)}
            >
              {t('pages.moveOut')}
            </Button>
            <select
              aria-label={t('pages.moveInto')}
              className={cn(selectClass, 'h-6 w-auto bg-card text-xs')}
              value=""
              disabled={places.length === 0}
              onChange={(e) => {
                const place = places[Number(e.target.value)];
                if (place) props.onMoveInto(node.id, place);
              }}
            >
              <option value="">{t('pages.moveIntoNone')}</option>
              {places.map((p, i) => (
                <option key={`${p.parentId}/${p.slot}`} value={i}>
                  {placeLabel(p)}
                </option>
              ))}
            </select>
            <Button
              type="button"
              size="xs"
              variant="outline"
              onClick={() => props.onDuplicate(node.id)}
            >
              {t('pages.duplicate')}
            </Button>
            <Button
              type="button"
              size="xs"
              variant="destructive"
              onClick={() => props.onRemove(node.id)}
            >
              {t('pages.remove')}
            </Button>
          </div>
        ) : null}
      </div>
      {lists.map((slot) => {
        const list = listOf(node, slot);
        if (list.length === 0 && slot === CHILDREN) return null;
        return (
          <div key={slot} data-slot="block-slot" data-slot-name={slot} className="ms-4">
            {slot === CHILDREN ? null : (
              <p className="m-0 text-xs text-muted-foreground">
                {t('pages.slotName', { name: slot })}
              </p>
            )}
            <ul className="m-0 flex list-none flex-col gap-1 p-0">
              {list.map((child) => (
                <Row key={child.id} {...props} node={child} />
              ))}
            </ul>
          </div>
        );
      })}
    </li>
  );
}
