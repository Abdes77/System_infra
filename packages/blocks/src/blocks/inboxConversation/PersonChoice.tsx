// Who a lead or a conversation is assigned to, and the way to change it: "Me", "Nobody", or a
// person found by name with the input of the `user` field. Without the right, or without a people
// lookup, it is a line of text.
import type { ResolvedField } from '@erp/config';
import { useTranslation } from '@erp/i18n';
import { Button, Label } from '@erp/ui';
import { type ComponentProps, type RefObject, useId, useState } from 'react';
import { FieldInput } from '../../fields/index.ts';
import { hasPeople, usePageScope, usePeopleNames } from '../../hooks.ts';
import { useFocusLost } from './reply-context.ts';

export interface PersonChoiceProps {
  /** Says whose assignee it is: the lead's, or the conversation's. */
  label: string;
  /** The user id; null: nobody. */
  value: string | null;
  field: ResolvedField;
  /** The member may change it. */
  may: boolean;
  /** A change of this record is under way: a choice meanwhile is not taken. */
  isBusy?: boolean;
  onChoose(userId: string | null): void;
  /** The button, while there is one. */
  control: RefObject<HTMLButtonElement | null>;
  /** The button is taken away while it has the focus. */
  onLost?(): void;
  /** The element that tells which conversation it is about. */
  describedBy?: string | undefined;
}

/** The button of the closed choice. `onLost` is told when it is taken away with the focus on it. */
function Trigger({
  control,
  onLost,
  ...props
}: ComponentProps<typeof Button> & {
  control: RefObject<HTMLButtonElement | null>;
  onLost(): void;
}) {
  useFocusLost(control, onLost);
  return <Button ref={control} {...props} />;
}

export function PersonChoice({
  label,
  value,
  field,
  may,
  isBusy = false,
  onChoose,
  control,
  onLost,
  describedBy,
}: PersonChoiceProps) {
  const { t } = useTranslation('inbox');
  const me = usePageScope().scope.user.id;
  const canLookUp = hasPeople();
  const names = usePeopleNames(value === null ? [] : [value]);
  const [isOpen, setOpen] = useState(false);
  const id = useId();
  const name =
    value === null ? t('conversation.nobody') : names[value] || t('conversation.author.member');
  const labelId = `${id}label`;
  const valueId = `${id}value`;
  const panelId = `${id}panel`;
  const searchId = `${id}search`;

  if (!may || !canLookUp) {
    return (
      <p data-slot="inbox-person" className="min-w-0 text-sm wrap-anywhere">
        <span className="text-muted-foreground">{label}</span> <bdi>{name}</bdi>
      </p>
    );
  }

  const close = () => {
    setOpen(false);
    control.current?.focus();
  };
  const choose = (userId: string | null) => {
    close();
    onChoose(userId);
  };
  const option = (userId: string | null, text: string) => (
    <Button
      type="button"
      variant="outline"
      aria-current={value === userId ? 'true' : undefined}
      className="max-md:h-11 aria-[current=true]:bg-accent"
      onClick={() => choose(userId)}
    >
      {text}
    </Button>
  );
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: it only closes what its button opened.
    <div
      data-slot="inbox-person"
      className="flex min-w-0 flex-col gap-2"
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !isOpen) return;
        // While the picker lists people, Escape closes that list and the choices stay.
        if (event.currentTarget.querySelector('[role="option"]')) return;
        event.preventDefault();
        close();
      }}
      onBlur={(event) => {
        // A click that focuses nothing names no next element: the choices stay.
        const next = event.relatedTarget;
        if (next && !event.currentTarget.contains(next)) setOpen(false);
      }}
    >
      <div className="flex min-w-0 flex-wrap items-center gap-2 text-sm">
        <span id={labelId} className="text-muted-foreground">
          {label}
        </span>{' '}
        <Trigger
          control={control}
          onLost={() => onLost?.()}
          id={valueId}
          type="button"
          variant="outline"
          aria-labelledby={`${labelId} ${valueId}`}
          aria-describedby={describedBy}
          aria-expanded={isOpen}
          aria-disabled={isBusy}
          aria-controls={isOpen ? panelId : undefined}
          className="h-auto min-h-9 max-w-full min-w-0 py-[7px] wrap-anywhere whitespace-normal aria-disabled:opacity-50 max-md:min-h-11"
          onClick={() => setOpen(!isOpen && !isBusy)}
        >
          <bdi>{name}</bdi>
        </Trigger>
      </div>
      {isOpen ? (
        <div
          id={panelId}
          data-slot="inbox-person-choices"
          // The input and its found people are the forms' own, which are lower than a finger needs.
          className="flex w-full max-w-72 flex-col gap-2 rounded-[8px] border border-border bg-popover p-3 text-popover-foreground max-md:[&_[role=option]]:py-3 max-md:[&_input]:h-11"
        >
          <div className="flex flex-wrap gap-2">
            {me ? option(me, t('list.filter.me')) : null}
            {/* The server refuses to empty a field that must have a value. */}
            {field.required ? null : option(null, t('list.filter.nobody'))}
          </div>
          <Label htmlFor={searchId}>{t('list.filter.search')}</Label>
          {/* For a `user` field this is the person picker of the forms. */}
          <FieldInput
            id={searchId}
            field={field}
            value={null}
            onChange={(userId) => {
              if (typeof userId === 'string') choose(userId);
            }}
          />
        </div>
      ) : null}
    </div>
  );
}
