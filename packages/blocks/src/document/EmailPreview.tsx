// The e-mail of an e-mail template for one record, or for none (QU10.5): the subject, then the HTML
// in the safe frame and the plain text, under two tabs. It asks through `useEmailTemplates` alone,
// so the builder's preview panel can draw it outside a block.
import { useTranslation } from '@erp/i18n';
import { Button, Skeleton, Tabs, TabsContent, TabsList, TabsTrigger } from '@erp/ui';
import { type ReactNode, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  type BlockDataError,
  type EmailPreviewDoc,
  type EmailTemplatesRuntime,
  useEmailTemplates,
} from '../hooks.ts';
import { drawable } from './allow.ts';
import { DocumentFrame } from './DocumentFrame.tsx';
import { ReaderBoundary } from './ReaderBoundary.tsx';

/** The least width of a tab. A style, so that no class for it stands in the first load. */
const TAB = { minWidth: '5rem' };

export interface EmailPreviewProps {
  /** The page of the e-mail template. */
  pageId: string;
  /** Without a record the preview asks for one to be chosen. */
  recordId: string | null;
  /** The template has no record type: its e-mail is shown without a record. */
  withoutRecord?: boolean;
}

/** The height of the frame: nobody can measure the HTML, a longer e-mail scrolls in it. */
const FRAME_PX = 560;
/** The e-mail's card is 600 px wide with 8 px on each side. */
const EMAIL_PX = 616;
// A table does not take the `max-width` of the e-mail inside its cell, so in less room than the
// card has it would be cut off at the side: on the screen it is as wide as the room. A label (the cell
// of 35 %) then fills its cell, so it gets a gap to its value.
const NARROW_STYLE =
  '<style>@media screen { table[width="600"] { width: 100% !important; max-width: 600px; } td[width="35%"] { padding-inline-end: 8px !important; } }</style>';

const PANEL =
  'rounded-xl border outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 overflow-hidden';

export function EmailPreview({ pageId, recordId, withoutRecord = false }: EmailPreviewProps) {
  const emails = useEmailTemplates();
  const { t } = useTranslation('print');
  const [attempt, setAttempt] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  if (!emails) return null;
  if (recordId === null && !withoutRecord) return <Note>{t('preview.choose')}</Note>;
  const retry = () => {
    box.current?.focus();
    setAttempt((n) => n + 1);
  };
  return (
    <div ref={box} tabIndex={-1} data-slot="email-preview" className="outline-none">
      {/* Drawn anew for another e-mail, and for another try: a new reader asks again. */}
      <ReaderBoundary
        key={`${pageId} ${recordId} ${attempt}`}
        loading={<Loading />}
        failed={<Problem text={t('email.failed')} onRetry={retry} />}
      >
        <Loaded
          pageId={pageId}
          recordId={recordId}
          withoutRecord={withoutRecord}
          emails={emails}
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
  recordId: string | null;
  withoutRecord: boolean;
  emails: EmailTemplatesRuntime;
  onRetry(): void;
}

function Loaded({ pageId, recordId, withoutRecord, emails, onRetry }: LoadedProps) {
  const { t, i18n } = useTranslation('print');
  const { email, error } = emails.useEmailPreview({ pageId, recordId, withoutRecord });

  // A template and a record that are not the person's read the same, also when they were a moment
  // ago; after any other failure the e-mail that stands is kept.
  if (error?.code === 'NOT_FOUND' || error?.code === 'FORBIDDEN') {
    return <Problem text={t('preview.unavailable')} />;
  }
  if (email) return <Mail email={email} />;
  if (error) {
    // The text comes from the catalog by the code, never from the server's message.
    const code = codeOf(error);
    const known = /^[a-z_]+$/.test(code) && i18n.exists(`print:error.${code}`);
    return <Problem text={t(known ? `error.${code}` : 'email.failed')} onRetry={onRetry} />;
  }
  return <Loading />;
}

function Loading() {
  const { t } = useTranslation('print');
  return (
    <div role="status" className="flex flex-col gap-3.5 rounded-xl border bg-card p-4.5">
      <span className="sr-only">{t('email.loading')}</span>
      <Skeleton className="h-5 w-2/3" />
      <Skeleton className="w-full" style={{ height: '16rem' }} />
    </div>
  );
}

const codeOf = (error: BlockDataError) => error.issues?.[0]?.code ?? error.code;

function Mail({ email }: { email: EmailPreviewDoc }) {
  const { t, i18n } = useTranslation('print');
  // A text of the record is escaped, so it holds no `</head>` of its own.
  const html = useMemo(
    () => email.html.replace('</head>', () => `${NARROW_STYLE}</head>`),
    [email.html],
  );
  // Said in the page's own colours, not on the light sheet of the e-mail.
  const refused = useMemo(() => drawable(html, true) === null, [html]);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex min-w-0 flex-col gap-1 rounded-xl border bg-card p-4.5">
        <p className="text-xs text-muted-foreground">{t('email.subject')}</p>
        <p dir="auto" className="text-[15px] font-bold wrap-anywhere">
          {email.subject || t('email.noSubject')}
        </p>
      </div>
      <Tabs defaultValue="html" dir={i18n.dir()}>
        <TabsList
          aria-label={t('email.parts')}
          className="max-sm:group-data-[orientation=horizontal]/tabs:h-12.5"
        >
          <TabsTrigger value="html" style={TAB} className="max-sm:h-11">
            {t('email.html')}
          </TabsTrigger>
          <TabsTrigger value="text" style={TAB} className="max-sm:h-11">
            {t('email.text')}
          </TabsTrigger>
        </TabsList>
        <TabsContent value="html" tabIndex={-1}>
          {refused ? <Problem text={t('preview.refused')} /> : <Html html={html} />}
        </TabsContent>
        <TabsContent value="text" className={`${PANEL} bg-card`}>
          <pre dir="auto" className="m-0 p-4.5 font-mono text-sm whitespace-pre-wrap wrap-anywhere">
            {email.text}
          </pre>
        </TabsContent>
      </Tabs>
    </div>
  );
}

/** The frame as wide as the room, up to the width of the e-mail: it cannot be measured itself. */
function Html({ html }: { html: string }) {
  const { t } = useTranslation('print');
  const measure = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState(0);
  useLayoutEffect(() => {
    const el = measure.current;
    if (!el) return;
    const read = () => setRoom(el.clientWidth);
    read();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(read);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return (
    <div className="overflow-hidden rounded-xl border bg-card">
      <div ref={measure} />
      {/* The e-mail is made for a light page, in the dark design too. */}
      <div className="mx-auto w-fit" style={{ background: 'Canvas', colorScheme: 'light' }}>
        <DocumentFrame
          html={html}
          title={t('email.frame')}
          widthPx={room > 0 ? Math.min(EMAIL_PX, room) : EMAIL_PX}
          heightPx={FRAME_PX}
        />
      </div>
    </div>
  );
}
