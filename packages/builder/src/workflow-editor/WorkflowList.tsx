// The workflows as a table, below 640 px as cards: name, what starts each, steps, state,
// problems and the row's menu.
import { TABLE_HEAD_CLASS } from '@erp/blocks';
import { text, useTranslation } from '@erp/i18n';
import {
  Badge,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@erp/ui';
import { type RefObject, useRef, useSyncExternalStore } from 'react';
import type { FormLookups } from '../forms/index.ts';
import { useToldLookups } from './inputs/offered.tsx';
import type { WorkflowListRow } from './list.ts';
import { triggerWords } from './trigger-words.ts';

const NARROW = '(max-width: 639px)';

/** A long name or sentence wraps in its cell; the app's build has no class for it here. */
const WRAP = { whiteSpace: 'normal', overflowWrap: 'anywhere' } as const;

function useNarrow(): boolean {
  return useSyncExternalStore(
    (change) => {
      const query = window.matchMedia(NARROW);
      query.addEventListener('change', change);
      return () => query.removeEventListener('change', change);
    },
    () => window.matchMedia(NARROW).matches,
    () => false,
  );
}

export interface WorkflowListProps {
  rows: readonly WorkflowListRow[];
  lookups: FormLookups;
  /** No change can be sent now: one is on its way, or the workspace only reads. */
  locked: boolean;
  /** The menu button of each row, by workflow id: where the focus returns to. */
  menus: RefObject<Map<string, HTMLButtonElement>>;
  onOpen(id: string): void;
  onDuplicate(id: string): void;
  onToggle(id: string): void;
  onRemove(id: string): void;
}

export function WorkflowList(props: WorkflowListProps) {
  const { rows } = props;
  const lookups = useToldLookups(
    props.lookups,
    rows.flatMap(({ trigger }) =>
      trigger.kind === 'record' && trigger.fieldIds.length > 0 ? [trigger.typeId] : [],
    ),
  );
  const { t, i18n } = useTranslation('workflowEditor');
  const narrow = useNarrow();
  const lang = i18n.language;
  const view = rows.map((row) => ({
    row,
    name: text(row.name, lang) || t('list.unnamed'),
    starts: triggerWords(t, row.trigger, lookups, lang),
  }));
  const state = (row: WorkflowListRow) => (
    <Badge data-slot="workflow-state" variant={row.enabled ? 'default' : 'outline'}>
      {row.enabled ? t('list.on') : t('list.off')}
    </Badge>
  );
  const problems = (row: WorkflowListRow, name: string) =>
    row.issueCount === 0 ? (
      <span data-slot="workflow-problems" className="text-muted-foreground">
        {t('list.noProblems')}
      </span>
    ) : (
      <Button
        type="button"
        variant="link"
        size="xs"
        data-slot="workflow-problems"
        className="h-auto p-0 text-destructive"
        aria-label={t('list.openProblems', { count: row.issueCount, name })}
        onClick={() => props.onOpen(row.id)}
      >
        {t('list.problemCount', { count: row.issueCount })}
      </Button>
    );
  const menu = (row: WorkflowListRow, name: string) => <RowMenu {...props} row={row} name={name} />;

  if (narrow) {
    return (
      <ul data-slot="workflow-cards" className="m-0 flex list-none flex-col gap-3 p-0">
        {view.map(({ row, name, starts }) => (
          <li
            key={row.id}
            data-slot="workflow-row"
            data-workflow-key={row.key}
            className="min-w-0 rounded-xl border bg-card p-4 break-words"
          >
            <div className="flex items-start gap-2">
              <span className="min-w-0 flex-1 font-bold">{name}</span>
              {state(row)}
              {menu(row, name)}
            </div>
            <p className="m-0 text-sm text-muted-foreground">
              {starts} · {t('list.stepCount', { count: row.stepCount })}
            </p>
            {/* A card has no column head: a lone "None" would not say of what. */}
            {row.issueCount === 0 ? null : <div className="text-sm">{problems(row, name)}</div>}
          </li>
        ))}
      </ul>
    );
  }

  return (
    <div data-slot="workflow-table" className="rounded-xl border bg-card p-6">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className={TABLE_HEAD_CLASS}>{t('list.name')}</TableHead>
            <TableHead className={TABLE_HEAD_CLASS}>{t('list.starts')}</TableHead>
            <TableHead className={TABLE_HEAD_CLASS}>{t('list.steps')}</TableHead>
            <TableHead className={TABLE_HEAD_CLASS}>{t('list.state')}</TableHead>
            <TableHead className={TABLE_HEAD_CLASS}>{t('list.problems')}</TableHead>
            <TableHead className={TABLE_HEAD_CLASS}>
              <span className="sr-only">{t('list.actions')}</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {view.map(({ row, name, starts }) => (
            <TableRow key={row.id} data-slot="workflow-row" data-workflow-key={row.key}>
              <TableCell className="p-3 font-medium" style={WRAP}>
                {name}
              </TableCell>
              <TableCell className="p-3" style={WRAP}>
                {starts}
              </TableCell>
              <TableCell className="p-3">{row.stepCount}</TableCell>
              <TableCell className="p-3">{state(row)}</TableCell>
              <TableCell className="p-3">{problems(row, name)}</TableCell>
              <TableCell className="p-3 text-end">{menu(row, name)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function RowMenu({
  row,
  name,
  locked,
  menus,
  onOpen,
  onDuplicate,
  onToggle,
  onRemove,
}: WorkflowListProps & { row: WorkflowListRow; name: string }) {
  const { t } = useTranslation('workflowEditor');
  // "Remove" opens a dialog, which takes the focus: the menu must not take it back.
  const keepFocus = useRef(false);
  const change = (run: (id: string) => void) => () => {
    if (!locked) run(row.id);
  };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          data-slot="workflow-menu"
          aria-label={t('list.menu', { name })}
          ref={(el) => {
            if (el) menus.current.set(row.id, el);
            else menus.current.delete(row.id);
          }}
        >
          <span aria-hidden="true">⋯</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        onCloseAutoFocus={(e) => {
          if (keepFocus.current) e.preventDefault();
          keepFocus.current = false;
        }}
      >
        <DropdownMenuItem onSelect={() => onOpen(row.id)}>{t('list.open')}</DropdownMenuItem>
        <DropdownMenuItem aria-disabled={locked || undefined} onSelect={change(onDuplicate)}>
          {t('list.duplicate')}
        </DropdownMenuItem>
        <DropdownMenuItem aria-disabled={locked || undefined} onSelect={change(onToggle)}>
          {row.enabled ? t('list.turnOff') : t('list.turnOn')}
        </DropdownMenuItem>
        <DropdownMenuItem
          variant="destructive"
          aria-disabled={locked || undefined}
          onSelect={change((id) => {
            keepFocus.current = true;
            onRemove(id);
          })}
        >
          {t('list.remove')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
