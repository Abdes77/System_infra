// The buttons in the head of the timeline that add a related record: one per `add` entry whose type
// the user may create. What a press does is the page's action on the event `add`; without one there
// are no buttons (`BlockProps.leads`).
import { text as pickText, useTranslation } from '@erp/i18n';
import { Button } from '@erp/ui';
import type { BlockProps } from '../../contract.ts';
import { usePageScope } from '../../hooks.ts';
import type { AddButton } from './settings.ts';

export function AddButtons({
  buttons,
  emit,
  leads,
}: {
  buttons: readonly AddButton[];
  emit: BlockProps<unknown>['emit'];
  leads: BlockProps<unknown>['leads'];
}) {
  const { i18n } = useTranslation('records');
  const { recordTypes } = usePageScope();
  const shown = buttons.flatMap((button, index) => {
    const type = recordTypes.find((t) => t.id === button.typeId);
    return type?.access.create.allow ? [{ button, type, index }] : [];
  });
  if (shown.length === 0 || leads?.('add') === false) return null;
  return (
    <div data-slot="timeline-add" className="ms-auto flex max-w-full flex-wrap justify-end gap-2">
      {shown.map(({ button, type, index }) => (
        <Button
          key={index}
          type="button"
          variant="outline"
          // A long label wraps in its button: it never makes the page scroll sideways.
          className="h-auto min-h-9 max-w-full min-w-0 py-[7px] wrap-anywhere whitespace-normal"
          onClick={() => emit('add', { typeId: button.typeId, value: button.value ?? null })}
        >
          {pickText(button.label, i18n.language) || pickText(type.name, i18n.language)}
        </Button>
      ))}
    </div>
  );
}
