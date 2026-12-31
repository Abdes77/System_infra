// One step as drawn: icon, name, one line of what it does, its problems, and one menu. The lanes
// of a branching step are drawn under it by the tree.
import { useTranslation } from '@erp/i18n';
import {
  Badge,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@erp/ui';
import type { Step, WorkflowIssue } from '@erp/workflow';
import {
  Bell,
  CheckCheck,
  Clock,
  Ellipsis,
  FilePen,
  FilePlus,
  GitBranch,
  type LucideIcon,
  Mail,
  Plug,
  Sparkles,
} from 'lucide-react';
import { type Ref, useId, useRef } from 'react';
import { TARGET } from './AddStep.tsx';
import { problemText } from './issue-text.ts';

const ICONS: Record<Step['type'], LucideIcon> = {
  condition: GitBranch,
  createRecord: FilePlus,
  updateRecord: FilePen,
  email: Mail,
  notify: Bell,
  approval: CheckCheck,
  wait: Clock,
  callConnector: Plug,
  ai: Sparkles,
};

/** Amber is the AI step's alone. */
const AI_CARD = { borderColor: 'var(--signal)' } as const;
export const AI_BADGE = {
  background: 'var(--signal)',
  borderColor: 'var(--signal)',
  color: 'var(--signal-foreground)',
} as const;
const MENU_BUTTON = { minHeight: 40, minWidth: 40 } as const;
const NAME = { minHeight: 40, overflowWrap: 'anywhere' } as const;
const ANYWHERE = { overflowWrap: 'anywhere' } as const;
const LIST = { paddingInlineStart: 16 } as const;

/** What a menu item does, or why it cannot. */
export interface CardAction {
  run(): void;
  /** In words; the item stays reachable and says it. */
  refused?: string | undefined;
}

export interface CardActions {
  edit: CardAction;
  up: CardAction;
  down: CardAction;
  remove: CardAction;
}

export interface StepCardProps {
  step: Step;
  /** The step's own name, or its type's. */
  name: string;
  /** The name that is the only one of its kind, for the menu. */
  label: string;
  words: string;
  issues: readonly WorkflowIssue[];
  body: unknown;
  featureOff: boolean;
  locked: boolean;
  describedBy?: string | undefined;
  buttonRef: Ref<HTMLButtonElement>;
  onOpen(): void;
  /** Asked only while the menu is open. */
  actions(): CardActions;
  /** A refused item was chosen. */
  onRefused(reason: string): void;
}

export function StepCard(props: StepCardProps) {
  const { step, name, label, words, issues, featureOff, locked, describedBy } = props;
  const { t } = useTranslation('workflowEditor');
  const Icon = ICONS[step.type];
  const type = t(`steps.${step.type}.name`);
  const button = useRef<HTMLButtonElement | null>(null);
  const pending = useRef<(() => void) | null>(null);
  const setRef = (element: HTMLButtonElement | null) => {
    button.current = element;
    if (typeof props.buttonRef === 'function') props.buttonRef(element);
  };
  return (
    <div
      data-slot="step-card"
      className="flex min-w-0 items-start gap-2 rounded-xl border bg-card p-4"
      style={step.type === 'ai' ? AI_CARD : undefined}
    >
      <span aria-hidden className="shrink-0 py-2.5 text-muted-foreground">
        <Icon className="size-5" />
      </span>
      <div className="min-w-0 flex-1" style={ANYWHERE}>
        <div className="flex flex-wrap items-center gap-2">
          <button
            ref={setRef}
            type="button"
            data-slot="step-open"
            className="min-w-0 text-start text-sm font-bold"
            style={NAME}
            aria-disabled={locked || undefined}
            aria-describedby={describedBy}
            onClick={props.onOpen}
          >
            {name}
          </button>
          {name === type ? null : <span className="text-sm text-muted-foreground">{type}</span>}
          {step.type === 'ai' ? (
            <Badge variant="outline" style={AI_BADGE}>
              {t('tree.ai')}
            </Badge>
          ) : null}
          {featureOff ? (
            <Badge variant="destructive" data-slot="step-off">
              {t('tree.off')}
            </Badge>
          ) : null}
        </div>
        <p data-slot="step-words" className="m-0 text-sm text-muted-foreground">
          {words}
        </p>
        {issues.length === 0 ? null : (
          <ul
            data-slot="step-issues"
            className="m-0 list-disc text-sm text-destructive"
            style={LIST}
          >
            {issues.map((issue) => (
              <li key={`${issue.path} ${issue.code} ${issue.from ?? ''}`} data-code={issue.code}>
                {problemText(t, props.body, issue)}
              </li>
            ))}
          </ul>
        )}
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            data-slot="step-menu"
            aria-label={t('tree.menu', { name: label })}
            style={MENU_BUTTON}
          >
            <Ellipsis aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          onCloseAutoFocus={(e) => {
            const action = pending.current;
            pending.current = null;
            if (!action) return;
            // What was chosen goes on from the card, so that closing a drawer comes back to it.
            e.preventDefault();
            button.current?.focus();
            action();
          }}
        >
          <Items
            actions={props.actions}
            onChoose={(run) => {
              pending.current = run;
            }}
            onRefused={props.onRefused}
          />
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

const ITEMS = ['edit', 'up', 'down', 'remove'] as const;

function Items({
  actions,
  onChoose,
  onRefused,
}: {
  actions(): CardActions;
  onChoose(run: () => void): void;
  onRefused(reason: string): void;
}) {
  const { t } = useTranslation('workflowEditor');
  const base = useId();
  const all = actions();
  return ITEMS.map((key) => {
    const { run, refused } = all[key];
    const why = `${base}-${key}`;
    return (
      <DropdownMenuItem
        key={key}
        data-action={key}
        variant={key === 'remove' ? 'destructive' : 'default'}
        aria-label={t(`tree.${key}`)}
        aria-disabled={refused !== undefined || undefined}
        aria-describedby={refused === undefined ? undefined : why}
        style={TARGET}
        onSelect={(e) => {
          if (refused === undefined) onChoose(run);
          else {
            e.preventDefault();
            onRefused(refused);
          }
        }}
      >
        <span className="flex min-w-0 flex-col">
          <span>{t(`tree.${key}`)}</span>
          {refused === undefined ? null : (
            <span id={why} className="text-muted-foreground" style={REASON}>
              {refused}
            </span>
          )}
        </span>
      </DropdownMenuItem>
    );
  });
}

/** A reason wraps inside the menu. */
const REASON = { maxWidth: 240, fontSize: 12 } as const;
