// "Add step" at one place of the tree: a menu of the step types the workspace has, and the small
// form for what a type needs before there can be a step of it.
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
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Label,
} from '@erp/ui';
import type { LocalizedText, Step, WorkflowBody } from '@erp/workflow';
import {
  type WorkflowStarterStepInput,
  workflowStarterStep,
  workflowStepTypesOffered,
} from '@erp/workflow/editor';
import { Plus } from 'lucide-react';
import { type FormEvent, useId, useRef, useState } from 'react';
import type { PickerRecordType } from '../forms/index.ts';
import { ErrorList, selectClass } from '../forms/parts.tsx';
import { type Choice, ConnectionPicker } from './ConnectionPicker.tsx';

/** The smallest target on a phone. */
export const TARGET = { minHeight: 40 } as const;

type Preset = 'emailSubject' | 'emailBody' | 'notifyTitle' | 'approvalTitle' | 'instruction';

/** The first of `answer`, `answer_2`, … no step saves under. */
function freeName(body: WorkflowBody): string {
  const taken = new Set(body.steps.map((s) => ('saveAs' in s ? s.saveAs : undefined)));
  let name = 'answer';
  for (let n = 2; taken.has(name); n += 1) name = `answer_${n}`;
  return name;
}

/** What a person says before there can be a step of a type. */
export type StepAnswer = { typeId: string } | Choice;

/**
 * The fresh step of `type`, with the preset texts of the catalog; `null` when the type needs
 * something only a person can say.
 */
export function useFreshStep(body: WorkflowBody) {
  const { i18n } = useTranslation('workflowEditor');
  return (type: Step['type'], answer?: StepAnswer): Step | null => {
    // A stored text always has English, whatever language the person reads.
    const english = i18n.getFixedT('en', 'workflowEditor');
    const preset = (key: Preset): LocalizedText => ({ en: english(`tree.preset.${key}`) });
    const input: WorkflowStarterStepInput = {
      id: newId(),
      ...answer,
      ...(type === 'email' ? { subject: preset('emailSubject'), body: preset('emailBody') } : {}),
      ...(type === 'notify' ? { title: preset('notifyTitle') } : {}),
      ...(type === 'approval' ? { title: preset('approvalTitle') } : {}),
      ...(type === 'ai' ? { instruction: preset('instruction'), saveAs: freeName(body) } : {}),
    };
    return workflowStarterStep(type, input, body.trigger);
  };
}

export interface AddStepProps {
  /** The place in words, for a screen reader. */
  label: string;
  features: readonly string[];
  locked: boolean;
  /** Why it cannot be used, as the id of the text that says so. */
  describedBy?: string | undefined;
  /** A click while nothing can be added. */
  onRefused?(): void;
  /** No step fits any more. */
  full: boolean;
  onPick(type: Step['type'], opener: HTMLElement): void;
}

export function AddStep(props: AddStepProps) {
  const { label, features, locked, describedBy, full, onPick } = props;
  const { t } = useTranslation('workflowEditor');
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const picked = useRef<Step['type'] | null>(null);
  const types = workflowStepTypesOffered(features);
  const blocked = locked || full;
  return (
    <DropdownMenu
      open={open}
      onOpenChange={(next) => {
        if (next && blocked) {
          props.onRefused?.();
          return;
        }
        setOpen(next);
      }}
    >
      <DropdownMenuTrigger asChild>
        <Button
          ref={trigger}
          type="button"
          variant="ghost"
          size="sm"
          data-slot="add-step"
          aria-label={label}
          aria-disabled={blocked || undefined}
          aria-describedby={describedBy}
          className="self-start"
          style={TARGET}
        >
          <Plus aria-hidden />
          {t('tree.add')}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        data-slot="add-step-menu"
        onCloseAutoFocus={(e) => {
          const type = picked.current;
          picked.current = null;
          if (type === null || !trigger.current) return;
          e.preventDefault();
          trigger.current.focus();
          onPick(type, trigger.current);
        }}
      >
        {types.map((type) => (
          <DropdownMenuItem
            key={type}
            data-type={type}
            style={TARGET}
            onSelect={() => {
              picked.current = type;
            }}
          >
            {t(`steps.${type}.name`)}
          </DropdownMenuItem>
        ))}
        {types.length === 0 ? (
          <DropdownMenuItem aria-disabled style={TARGET} onSelect={(e) => e.preventDefault()}>
            {t('tree.noTypes')}
          </DropdownMenuItem>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export interface AskStepProps {
  type: Step['type'];
  recordTypes: readonly PickerRecordType[];
  onAdd(answer: StepAnswer): void;
  onClose(): void;
}

/** What `type` needs first: a record type, or, for a call, a connection and its operation. */
export function AskStep({ type, recordTypes, onAdd, onClose }: AskStepProps) {
  const { t, i18n } = useTranslation('workflowEditor');
  const base = useId();
  const [typeId, setTypeId] = useState('');
  const [missing, setMissing] = useState(false);
  const [chosen, setChosen] = useState<Choice>({ connectionId: '', operation: '' });
  const call = type === 'callConnector';
  const none = !call && recordTypes.length === 0;
  const errors = missing ? [t('tree.ask.chooseType')] : [];
  const bothChosen = chosen.connectionId !== '' && chosen.operation !== '';

  function submit(event: FormEvent) {
    event.preventDefault();
    if (call ? !bothChosen : typeId === '') setMissing(true);
    else onAdd(call ? chosen : { typeId });
  }

  const footer = (add: boolean, unchosen: boolean) => (
    <>
      <ErrorList errors={unchosen ? [t('tree.ask.chooseBoth')] : []} />
      <DialogFooter>
        <Button type="button" variant="outline" style={TARGET} onClick={onClose}>
          {t('editor.cancel')}
        </Button>
        {add ? (
          <Button type="submit" style={TARGET}>
            {t('tree.add')}
          </Button>
        ) : null}
      </DialogFooter>
    </>
  );

  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent
        closeLabel={t('editor.close')}
        data-slot="add-step-ask"
        // The tree puts the focus where it belongs.
        onCloseAutoFocus={(e) => e.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle>{t(`steps.${type}.name`)}</DialogTitle>
          <DialogDescription>
            {t(call ? 'tree.ask.connection' : none ? 'tree.ask.noTypes' : 'tree.ask.recordType')}
          </DialogDescription>
        </DialogHeader>
        <form
          noValidate
          onSubmit={submit}
          className="flex min-w-0 flex-col gap-4 [&_[data-slot=label]]:font-semibold"
        >
          {call ? (
            // Mounted with this dialog only: it asks for the connections.
            <ConnectionPicker
              {...chosen}
              onChange={(next, { from, to }) => {
                setMissing(false);
                const only = to?.operations.length === 1 ? (to.operations[0]?.key ?? '') : '';
                const kept = from === to || from?.key === to?.key;
                setChosen({
                  connectionId: next.connectionId,
                  operation: kept && next.operation !== '' ? next.operation : only,
                });
              }}
            >
              {({ ready }) => footer(ready, missing)}
            </ConnectionPicker>
          ) : null}
          {call || none ? null : (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${base}-type`}>{t('trigger.recordType')}</Label>
              <select
                id={`${base}-type`}
                className={selectClass}
                style={TARGET}
                value={typeId}
                aria-invalid={missing || undefined}
                aria-describedby={missing ? `${base}-error` : undefined}
                onChange={(e) => {
                  setTypeId(e.target.value);
                  setMissing(false);
                }}
              >
                <option value="">{t('tree.ask.chooseType')}</option>
                {recordTypes.map((r) => (
                  <option key={r.id} value={r.id}>
                    {text(r.name, i18n.language)}
                  </option>
                ))}
              </select>
              <ErrorList id={`${base}-error`} errors={errors} />
            </div>
          )}
          {call ? null : footer(!none, false)}
        </form>
      </DialogContent>
    </Dialog>
  );
}
