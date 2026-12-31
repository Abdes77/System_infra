// Adds a block from the registry: the types the tenant's features allow, into the selected
// container (or the page's top block), in the slot chosen when the container has several.
import type { AnyBlockDefinition } from '@erp/blocks';
import { useTranslation } from '@erp/i18n';
import { Button } from '@erp/ui';
import { useId, useState } from 'react';
import { Row, selectClass } from '../forms/parts.tsx';
import { useBlockName } from './BlockTreeView.tsx';
import type { Place } from './tree.ts';

export interface AddBlockProps {
  defs: readonly AnyBlockDefinition[];
  /** The type the user chose last ('' for none); one not on offer shows and adds the first type. */
  type: string;
  onType(type: string): void;
  /** The container the block goes into and its slots; none slots means the page must be wrapped. */
  target: { name: string; id: string; slots: readonly string[] };
  /** True when the target cannot hold blocks and no block can be put around it. */
  blocked: boolean;
  wraps: boolean;
  onAdd(def: AnyBlockDefinition, place: Place): void;
}

export function AddBlock({ defs, type, onType, target, blocked, wraps, onAdd }: AddBlockProps) {
  const { t } = useTranslation('builder');
  const typeId = useId();
  const slotId = useId();
  const nameOf = useBlockName();
  const [slot, setSlot] = useState('');
  // Worked out at every render, never written back by an effect: an effect left over from the render
  // before the types arrived would run after a quick choice and undo it.
  const chosen = defs.find((d) => d.type === type) ?? defs[0];
  const slotNow = target.slots.includes(slot) ? slot : (target.slots[0] ?? '');

  return (
    <div data-slot="add-block" className="flex flex-wrap items-end gap-2">
      <Row label={t('pages.blockType')} htmlFor={typeId} errors={[]}>
        <select
          id={typeId}
          className={selectClass}
          value={chosen?.type ?? ''}
          onChange={(e) => onType(e.target.value)}
        >
          {defs.map((d) => (
            <option key={d.type} value={d.type}>
              {nameOf({ id: '', type: d.type, v: d.version, settings: {} })}
            </option>
          ))}
        </select>
      </Row>
      {target.slots.length > 1 ? (
        <Row label={t('pages.slot')} htmlFor={slotId} errors={[]}>
          <select
            id={slotId}
            className={selectClass}
            value={slotNow}
            onChange={(e) => setSlot(e.target.value)}
          >
            {target.slots.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </Row>
      ) : null}
      <Button
        type="button"
        disabled={!chosen || blocked}
        onClick={() => chosen && onAdd(chosen, { parentId: target.id, slot: slotNow })}
      >
        {t('pages.addBlock')}
      </Button>
      <p className="m-0 w-full text-xs text-muted-foreground">
        {t('pages.addTo')}: {target.name}
        {wraps ? ` – ${t('pages.wrapNote')}` : ''}
      </p>
    </div>
  );
}
