// The document of a print template for one record as it will be printed (QU10.4): header, body and
// footer in their frames on a sheet of the paper's size. It asks through `usePrint` alone, so the
// page editor can draw it too. A frame cannot be measured and page breaks do nothing on a screen:
// a longer document scrolls in the body's frame, and a line says that the PDF divides it.
import { useTranslation } from '@erp/i18n';
import { Button, Skeleton } from '@erp/ui';
import { type ReactNode, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { type BlockDataError, type PreviewDoc, type PrintRuntime, usePrint } from '../hooks.ts';
import { drawable } from './allow.ts';
import { DocumentActions } from './DocumentActions.tsx';
import { DocumentFrame } from './DocumentFrame.tsx';
import { ReaderBoundary } from './ReaderBoundary.tsx';

export interface DocumentPreviewProps {
  /** The page of the print template. */
  pageId: string;
  /** The record type of the template. */
  typeId: string;
  /** Without a record the preview asks for one to be chosen. */
  recordId?: string | null | undefined;
  /** Whether "Download PDF" is offered. */
  actions: boolean;
}

type Zoom = 'fit' | 'full';

/** At most 2 mm of each side margin. */
const GUTTER_PX = 8;

const px = (mm: number) => Math.round((mm * 96) / 25.4);

// The builder's documents bring a screen look of their own (a sheet on grey) and are laid out by
// the renderer in the PDF. Here the sheet is ours, and header and footer stand where the renderer
// puts them: 4 mm from the edge of the paper.
const bodyStyle = (gutterPx: number) =>
  `<style>@media screen { html { background: none; } body { inline-size: auto; min-block-size: 0; margin: 0; padding-block: 0; padding-inline: ${gutterPx}px; background: none; box-shadow: none; } .p-page-break { margin-inline: 0; } }</style>`;
const HEADER_STYLE = '<style>html { padding-block-start: 4mm; }</style>';
const FOOTER_STYLE =
  '<style>html { box-sizing: border-box; min-block-size: 100vh; display: flex; flex-direction: column; justify-content: flex-end; padding-block-end: 4mm; }</style>';

/** The document with `style` last in its head (a text of the record is escaped, so it has none). */
const styled = (html: string, style: string) => html.replace('</head>', () => `${style}</head>`);

export function DocumentPreview({ pageId, typeId, recordId, actions }: DocumentPreviewProps) {
  const print = usePrint();
  const { t } = useTranslation('print');
  const [attempt, setAttempt] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  if (!print) return null;
  if (!recordId) return <Note>{t('preview.choose')}</Note>;
  const retry = () => {
    box.current?.focus();
    setAttempt((n) => n + 1);
  };
  return (
    <div ref={box} tabIndex={-1} data-slot="document-preview" className="outline-none">
      {/* Drawn anew for another document, and for another try: a new reader asks again. */}
      <ReaderBoundary
        key={`${pageId} ${typeId} ${recordId} ${attempt}`}
        loading={<Loading />}
        failed={<Problem text={t('preview.failed')} onRetry={retry} />}
      >
        <Loaded
          pageId={pageId}
          recordId={recordId}
          actions={actions}
          print={print}
          onRetry={retry}
        />
      </ReaderBoundary>
    </div>
  );
}

function Note({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-xl border bg-card p-4.5 text-sm text-muted-foreground">{children}</p>
  );
}

function Problem({ text, onRetry }: { text: string; onRetry?: () => void }) {
  const { t } = useTranslation('print');
  return (
    <div className="flex flex-col items-start gap-3.5 rounded-xl border bg-card p-4.5">
      <p role="alert" className="text-sm">
        {text}
      </p>
      {onRetry ? (
        <Button type="button" variant="outline" className="max-sm:h-11" onClick={onRetry}>
          {t('preview.tryAgain')}
        </Button>
      ) : null}
    </div>
  );
}

interface LoadedProps {
  pageId: string;
  recordId: string;
  actions: boolean;
  print: PrintRuntime;
  onRetry(): void;
}

function Loaded({ pageId, recordId, actions, print, onRetry }: LoadedProps) {
  const { t, i18n } = useTranslation('print');
  const { doc, error } = print.usePreview({ pageId, recordId });

  // A template and a record that are not the person's read the same, also when they were a moment
  // ago; after any other failure the sheet that stands is kept.
  const gone = error?.code === 'NOT_FOUND' || error?.code === 'FORBIDDEN';
  if (gone) return <Problem text={t('preview.unavailable')} />;
  if (doc) return <Sheet doc={doc} pageId={pageId} recordId={recordId} actions={actions} />;
  if (error) {
    // The text comes from the catalog by the code, never from the server's message.
    const code = codeOf(error);
    const known = /^[a-z_]+$/.test(code) && i18n.exists(`print:error.${code}`);
    return <Problem text={t(known ? `error.${code}` : 'preview.failed')} onRetry={onRetry} />;
  }
  return <Loading />;
}

function Loading() {
  const { t } = useTranslation('print');
  return (
    <div role="status" className="rounded-xl border bg-muted p-4 max-sm:p-2">
      <span className="sr-only">{t('preview.loading')}</span>
      <Skeleton
        className="mx-auto w-full"
        style={{ aspectRatio: '210 / 297', maxWidth: '49.625rem' }}
      />
    </div>
  );
}

const codeOf = (error: BlockDataError) => error.issues?.[0]?.code ?? error.code;

function Sheet({
  doc,
  pageId,
  recordId,
  actions,
}: { doc: PreviewDoc } & Omit<LoadedProps, 'print' | 'onRetry'>) {
  const { t } = useTranslation('print');
  const [zoom, setZoom] = useState<Zoom>('fit');
  const [room, setRoom] = useState(0);
  const measure = useRef<HTMLDivElement>(null);
  const { html, headerHtml, footerHtml, paper } = doc;
  const { start, end } = paper.marginsMm;
  // The body's frame reaches a little into the side margins, so that its focus ring and its
  // scrollbar stand clear of the text.
  const gutter = Math.min(GUTTER_PX, px(start), px(end));
  const parts = useMemo(
    () => ({
      body: styled(html, bodyStyle(gutter)),
      header: headerHtml === null ? null : styled(headerHtml, HEADER_STYLE),
      footer: footerHtml === null ? null : styled(footerHtml, FOOTER_STYLE),
    }),
    [html, headerHtml, footerHtml, gutter],
  );
  // One refused part refuses the document: said once and at full size, not on the scaled sheet.
  const drawn = useMemo(
    () =>
      drawable(parts.body, true) !== null &&
      [parts.header, parts.footer].every((part) => part === null || drawable(part) !== null),
    [parts],
  );

  useLayoutEffect(() => {
    const el = measure.current;
    // No sheet, no room to measure: it is looked for again once there is one.
    if (!drawn || !el) return;
    const read = () => setRoom(el.clientWidth);
    read();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(read);
    observer.observe(el);
    return () => observer.disconnect();
  }, [drawn]);

  if (!drawn) return <Problem text={t('preview.refused')} />;

  const width = px(paper.landscape ? paper.heightMm : paper.widthMm);
  const height = px(paper.landscape ? paper.widthMm : paper.heightMm);
  const top = px(paper.marginsMm.top);
  const bottom = px(paper.marginsMm.bottom);
  // Before the room is known, and in a room wider than the paper, the paper has its own size.
  const scale = zoom === 'fit' && room > 0 ? Math.min(1, room / width) : 1;
  const scrolls = zoom === 'full' && room > 0 && room < width;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <fieldset className="m-0 flex gap-2 border-0 p-0">
          <legend className="sr-only">{t('preview.zoom')}</legend>
          {(['fit', 'full'] as const).map((z) => (
            <Button
              key={z}
              type="button"
              variant={z === zoom ? 'secondary' : 'outline'}
              className="max-sm:h-11"
              aria-pressed={z === zoom}
              onClick={() => setZoom(z)}
            >
              {t(`preview.${z}`)}
            </Button>
          ))}
        </fieldset>
        {actions ? (
          <div className="ms-auto">
            <DocumentActions pageId={pageId} recordId={recordId} />
          </div>
        ) : null}
      </div>

      <div
        {...(scrolls
          ? { role: 'region', 'aria-label': t('preview.scroll'), tabIndex: 0 }
          : undefined)}
        className="overflow-auto rounded-xl border bg-muted p-4 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 max-sm:p-2"
      >
        <div ref={measure} />
        {/* Left to right, so that the scaled sheet starts at the corner it is scaled from. */}
        <div dir="ltr" className="mx-auto" style={{ width: width * scale, height: height * scale }}>
          {/* Paper is white in the dark design too: the system colour of a light page. */}
          <div
            dir={doc.dir}
            data-slot="document-sheet"
            className="relative shadow-md"
            style={{
              background: 'Canvas',
              colorScheme: 'light',
              width,
              height,
              transformOrigin: '0 0',
              ...(scale === 1 ? {} : { transform: `scale(${scale})` }),
            }}
          >
            {parts.header === null ? null : (
              <div className="absolute inset-x-0 top-0">
                <DocumentFrame
                  html={parts.header}
                  title={t('preview.header')}
                  widthPx={width}
                  heightPx={top}
                  scrolls={false}
                />
              </div>
            )}
            <section
              aria-label={doc.title || t('preview.document')}
              className="absolute"
              style={{ top, insetInlineStart: px(start) - gutter }}
            >
              <DocumentFrame
                html={parts.body}
                title={t('preview.document')}
                widthPx={Math.max(0, width - px(start) - px(end) + 2 * gutter)}
                heightPx={Math.max(0, height - top - bottom)}
              />
            </section>
            {parts.footer === null ? null : (
              <div className="absolute inset-x-0 bottom-0">
                <DocumentFrame
                  html={parts.footer}
                  title={t('preview.footer')}
                  widthPx={width}
                  heightPx={bottom}
                  scrolls={false}
                />
              </div>
            )}
          </div>
        </div>
      </div>

      <p className="text-sm text-muted-foreground">{t('preview.pages')}</p>
      {doc.notices.length > 0 ? (
        <ul
          aria-label={t('preview.notices')}
          className="flex flex-col gap-1 text-sm text-muted-foreground"
        >
          {doc.notices.map((notice) => (
            <li key={notice.key}>{t(notice.key, { count: notice.count })}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
