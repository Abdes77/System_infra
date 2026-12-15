// The search box of the app shell (feature `records.search`): one query over every record type
// the user may read, answered by `api.records.search`. Results are grouped by record type and a
// result opens the detail page of its record (the page that shows the type with a `detail`
// block whose record comes from one of the page's parameters). Every row, and every field in
// it, is what the API returned: nothing is filtered or added here.
import { text, useTranslation } from '@erp/i18n';
import { Input, inAppHref } from '@erp/ui';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { api, configQuery, queryClient } from '../api';

type Config = Awaited<ReturnType<typeof api.config.resolved>>['config'];
type Page = Config['pages'][number];
type RecordType = Config['recordTypes'][number];
type Row = Awaited<ReturnType<typeof api.records.search>>['rows'][number];

/** How long typing pauses before a search is asked, and the shortest text that is searched. */
const DEBOUNCE_MS = 250;
const MIN_CHARS = 2;

/** The nodes of a page tree (blocks and everything inside their settings and slots), deepest last. */
function* nodes(value: unknown): Generator<Record<string, unknown>> {
  if (Array.isArray(value)) {
    for (const item of value) yield* nodes(item);
  } else if (typeof value === 'object' && value !== null) {
    yield value as Record<string, unknown>;
    for (const item of Object.values(value)) yield* nodes(item);
  }
}

/**
 * The address of the page that shows a record of `typeId`: a page with a `detail` block of that
 * type whose `recordId` is a parameter of the page. Null when the workspace has no such page.
 */
export function detailHref(pages: readonly Page[], typeId: string, id: string): string | null {
  for (const page of pages) {
    for (const node of nodes(page.root)) {
      if (node.type !== 'detail') continue;
      const settings = node.settings as
        | { typeId?: unknown; recordId?: { var?: unknown } }
        | undefined;
      const variable = settings?.recordId?.var;
      if (settings?.typeId !== typeId || typeof variable !== 'string') continue;
      const name = variable.startsWith('page.') ? variable.slice(5) : '';
      if (name === '' || !page.params.some((p) => p.name === name)) continue;
      return `/p/${encodeURIComponent(page.id)}?${encodeURIComponent(name)}=${encodeURIComponent(id)}`;
    }
  }
  return null;
}

/** What a result is called: the label field of its type, else its first text value, else its id. */
export function titleOf(type: RecordType | undefined, row: Row): string {
  const label = type?.labelFieldId ? row.values[type.labelFieldId] : undefined;
  if (typeof label === 'string' && label !== '') return label;
  for (const field of type?.fields ?? []) {
    const value = row.values[field.id];
    if (typeof value === 'string' && value !== '') return value;
  }
  return row.id;
}

export function SearchBox() {
  const { t, i18n } = useTranslation('shell');
  const router = useRouter();
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [input, setInput] = useState('');
  const [term, setTerm] = useState('');
  const [open, setOpen] = useState(false);
  // The app's configuration, from the app's client: the box is drawn inside the runtime, whose
  // own client does not hold it (and would read it again at every start).
  const config = useQuery(configQuery(), queryClient);

  useEffect(() => {
    const timer = setTimeout(() => setTerm(input.trim()), DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [input]);

  const searching = term.length >= MIN_CHARS;
  const found = useQuery({
    queryKey: ['records.search', term],
    queryFn: () => api.records.search({ query: term }),
    enabled: searching,
    staleTime: 10_000,
  });

  const groups = useMemo(() => {
    const types = config.data?.config.recordTypes ?? [];
    const out: { type: RecordType | undefined; typeId: string; rows: Row[] }[] = [];
    for (const row of found.data?.rows ?? []) {
      let group = out.find((g) => g.typeId === row.typeId);
      if (!group) {
        group = { type: types.find((x) => x.id === row.typeId), typeId: row.typeId, rows: [] };
        out.push(group);
      }
      group.rows.push(row);
    }
    return out;
  }, [found.data, config.data]);

  const pages = config.data?.config.pages ?? [];
  const open_ = (href: string) => {
    setOpen(false);
    setInput('');
    setTerm('');
    router.history.push(href);
  };

  return (
    <search
      className="relative w-full max-w-sm"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
    >
      <Input
        ref={inputRef}
        type="search"
        role="combobox"
        aria-haspopup="dialog"
        value={input}
        placeholder={t('recordSearch.placeholder')}
        aria-label={t('recordSearch.label')}
        aria-controls={listId}
        aria-expanded={open && searching}
        autoComplete="off"
        onChange={(event) => {
          setInput(event.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') setOpen(false);
          if (event.key === 'ArrowDown' && open && searching) {
            const first = event.currentTarget.parentElement?.querySelector<HTMLElement>(
              `[id="${listId}"] a`,
            );
            if (first) {
              event.preventDefault();
              first.focus();
            }
          }
        }}
      />
      {open && searching ? (
        <div
          id={listId}
          role="dialog"
          aria-label={t('recordSearch.results')}
          onKeyDown={(event) => {
            if (event.key !== 'Escape') return;
            event.stopPropagation();
            inputRef.current?.focus();
            setOpen(false);
          }}
          className="bg-popover text-popover-foreground absolute start-0 end-0 top-full z-50 mt-1 max-h-96 overflow-y-auto rounded-md border p-2 shadow-md"
        >
          {found.isLoading ? <p className="p-2 text-sm">{t('recordSearch.loading')}</p> : null}
          {found.isError ? <p className="p-2 text-sm">{t('recordSearch.failed')}</p> : null}
          {found.data && groups.length === 0 ? (
            <p className="p-2 text-sm">{t('recordSearch.none')}</p>
          ) : null}
          {groups.map((group) => (
            <section key={group.typeId} aria-label={text(group.type?.pluralName, i18n.language)}>
              <h3 className="text-muted-foreground px-2 py-1 text-xs font-medium">
                {text(group.type?.pluralName, i18n.language) || group.typeId}
              </h3>
              <ul>
                {group.rows.map((row) => {
                  const href = detailHref(pages, group.typeId, row.id);
                  const title = titleOf(group.type, row);
                  return (
                    <li key={row.id}>
                      {href ? (
                        <a
                          href={href}
                          className="hover:bg-accent block rounded-sm px-2 py-1 text-sm"
                          onClick={(event) => {
                            // A plain click opens the record in the app; a ctrl-, middle- or
                            // shift-click is the browser's (a new tab or window).
                            const path = inAppHref(event);
                            if (path === null) return;
                            event.preventDefault();
                            open_(path);
                          }}
                        >
                          {title}
                        </a>
                      ) : (
                        <span className="block px-2 py-1 text-sm">{title}</span>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      ) : null}
    </search>
  );
}
