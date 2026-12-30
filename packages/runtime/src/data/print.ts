// `BlockRuntime.print` (docs/design/part-10.md 4.2 "Client"): print templates, the preview of a
// document and the PDF a job makes; `BlockRuntime.outputs`: the state of a made file and its
// download link; `BlockRuntime.emails`: the e-mail preview. All call `print.*` of the tenant API.
// Reads are TanStack queries keyed by tenant (`keys.ts`); `lang` comes from the i18n language and
// `timeZone` from the browser. Errors reach blocks as `BlockDataError`. After a refusal
// (`NOT_FOUND`, `FORBIDDEN`) a read gives nothing of its last answer until a read succeeds
// (`refusal.ts`); after any other failure it keeps it. A file in the making is asked for again after a
// failure that refuses nothing (no network, a fault of the server): it is being made all the same.
// What a press asks for goes out for the user who pressed, and for nobody after them (`own.ts`).
import type { TenantContract } from '@erp/api-contract';
import type {
  EmailTemplatesRuntime,
  OutputsRuntime,
  PrintOutputInfo,
  PrintRuntime,
} from '@erp/blocks';
import { useTranslation } from '@erp/i18n';
import type { ContractRouterClient } from '@orpc/contract';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { type MutableRefObject, useEffect, useState } from 'react';
import { pollEvery, refuses } from './cache.ts';
import { RuntimeDataError, toDataError } from './errors.ts';
import { printEmailKey, printOutputKey, printPreviewKey, printTemplatesKey } from './keys.ts';
import type { Ask } from './own.ts';
import { isRefusal, readAfterRefusal } from './refusal.ts';

/** The part of `print.*` the runtime calls. */
export type PrintApi = Pick<
  ContractRouterClient<TenantContract>['print'],
  'templates' | 'preview' | 'render' | 'outputGet' | 'outputDownload' | 'emailPreview'
>;

/** How often a queued or running file is asked for. */
export const PRINT_POLL_MS = 1_000;
/** How long a file is waited for before `print_timeout`. */
export const PRINT_WAIT_MS = 120_000;

const mapStatus = (s: 'pending' | 'success' | 'error') => s;

/** What a read brought last, or nothing while it stands refused. */
const standing = <T>(q: { data: T | undefined; error: unknown }): T | null =>
  isRefusal(q.error) ? null : (q.data ?? null);

const isWorking = (output: PrintOutputInfo | undefined): boolean =>
  output?.state === 'queued' || output?.state === 'running';

/**
 * Whether the file is asked for again: it is not known to be finished, and the last question was not
 * refused. One that failed otherwise is not told of: the next, a second later, may be answered.
 */
const goesOn = ({ data, error }: { data: PrintOutputInfo | undefined; error: unknown }): boolean =>
  !refuses(error) && (!data || isWorking(data));

/** The browser's IANA time zone, or nothing when it does not say. */
export function browserTimeZone(): string | undefined {
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return typeof zone === 'string' && zone !== '' ? zone : undefined;
  } catch {
    return undefined;
  }
}

/** The document inputs every build sends: the language, when known, and the time zone. */
function docOptions(lang: string | null): { lang?: string; timeZone?: string } {
  const timeZone = browserTimeZone();
  return {
    ...(lang ? { lang } : {}),
    ...(timeZone ? { timeZone } : {}),
  };
}

/** The i18n language of the surrounding tree, or null outside an i18n provider. */
function useLanguage(): string | null {
  const { i18n } = useTranslation();
  const lang = (i18n as { language?: unknown } | undefined)?.language;
  return typeof lang === 'string' && lang !== '' ? lang : null;
}

/** Keeps `into` at the i18n language, so `render` (not a hook) sends the language shown. */
export function PrintLanguage({ into }: { into: MutableRefObject<string | null> }): null {
  const lang = useLanguage();
  useEffect(() => {
    into.current = lang;
  }, [into, lang]);
  return null;
}

export interface OutputsRuntimeOptions {
  /** The tenant of the provider (a hook). */
  useTenantId(): string;
  /** False once somebody else is signed in (`OwnCache.mine`): a file is downloaded by its user alone. */
  mine(): boolean;
}

/** `BlockRuntime.outputs`: the user's made files. */
export function createOutputsRuntime(
  print: Pick<PrintApi, 'outputGet' | 'outputDownload'>,
  { useTenantId, mine }: OutputsRuntimeOptions,
): OutputsRuntime {
  const stillMine = (): void => {
    if (!mine()) throw new RuntimeDataError('UNAUTHENTICATED', 'Somebody else is signed in');
  };
  return {
    useOutput(outputId) {
      const client = useQueryClient();
      const tenantId = useTenantId();
      // The wait of the id shown now: each time an id is shown its two minutes start again, so
      // an id that timed out before and is shown again is polled anew.
      const [wait, setWait] = useState<{ id: string; over: boolean } | null>(null);
      useEffect(() => {
        if (outputId === null) return;
        setWait({ id: outputId, over: false });
        const timer = setTimeout(() => setWait({ id: outputId, over: true }), PRINT_WAIT_MS);
        return () => clearTimeout(timer);
      }, [outputId]);
      const timedOut = outputId !== null && wait?.id === outputId && wait.over;
      const q = useQuery({
        queryKey: printOutputKey(tenantId, outputId ?? ''),
        queryFn: (context) =>
          readAfterRefusal(context, () => print.outputGet({ outputId: outputId as string })),
        enabled: outputId !== null,
        refetchOnWindowFocus: false,
        refetchInterval: ({ state }) =>
          !timedOut && goesOn(state) ? pollEvery(client, PRINT_POLL_MS) : false,
      });
      if (outputId === null) return { status: 'success', output: null, error: null };
      const output = standing(q);
      if (goesOn(q)) {
        if (!timedOut) return { status: output ? 'success' : 'pending', output, error: null };
        return {
          status: 'error',
          output,
          error: new RuntimeDataError('print_timeout', 'The file was not ready in two minutes'),
        };
      }
      return {
        status: mapStatus(q.status),
        output,
        error: q.error ? toDataError(q.error) : null,
      };
    },
    async download(outputId) {
      stillMine();
      let url: string;
      try {
        ({ url } = await print.outputDownload({ outputId }));
      } catch (error) {
        throw toDataError(error);
      }
      // The link opens the file for whoever holds it.
      stillMine();
      window.location.assign(url);
    },
  };
}

/** `BlockRuntime.emails`: the previews of e-mail templates. */
export function createEmailTemplatesRuntime(
  print: Pick<PrintApi, 'emailPreview'>,
  { useTenantId }: { useTenantId(): string },
): EmailTemplatesRuntime {
  return {
    useEmailPreview({ pageId, recordId, withoutRecord = false }) {
      const tenantId = useTenantId();
      const lang = useLanguage();
      const timeZone = browserTimeZone() ?? 'UTC';
      const asks = recordId !== null || withoutRecord;
      const q = useQuery({
        queryKey: printEmailKey(tenantId, { pageId, recordId, lang, timeZone }),
        queryFn: (context) =>
          readAfterRefusal(context, () =>
            print.emailPreview({
              pageId,
              ...(recordId === null ? {} : { recordId }),
              ...docOptions(lang),
            }),
          ),
        enabled: asks,
      });
      if (!asks) return { status: 'success', email: null, error: null };
      return {
        status: mapStatus(q.status),
        email: standing(q),
        error: q.error ? toDataError(q.error) : null,
      };
    },
  };
}

export interface PrintRuntimeOptions {
  /** The tenant of the provider (a hook). */
  useTenantId(): string;
  /** The i18n language last seen, for `render`. */
  language(): string | null;
  /** Asks for the user of the provider, and for nobody after them (`askFor`). */
  ask: Ask;
  /** The files (`createOutputsRuntime`), whose two members `print` has too. */
  outputs: OutputsRuntime;
  /** The e-mail previews; absent without `print.emails`. */
  emails?: EmailTemplatesRuntime | undefined;
}

export function createPrintRuntime(print: PrintApi, options: PrintRuntimeOptions): PrintRuntime {
  const { useTenantId, language, ask, outputs, emails } = options;
  const runtime: PrintRuntime = {
    useTemplates(typeId) {
      const tenantId = useTenantId();
      const q = useQuery({
        queryKey: printTemplatesKey(tenantId, typeId),
        queryFn: (context) => readAfterRefusal(context, () => print.templates({ typeId })),
      });
      return { status: mapStatus(q.status), templates: standing(q)?.templates ?? [] };
    },
    usePreview({ pageId, recordId }) {
      const tenantId = useTenantId();
      const lang = useLanguage();
      const timeZone = browserTimeZone() ?? 'UTC';
      const q = useQuery({
        queryKey: printPreviewKey(tenantId, { pageId, recordId: recordId ?? '', lang, timeZone }),
        queryFn: (context) =>
          readAfterRefusal(context, () =>
            print.preview({ pageId, recordId: recordId as string, ...docOptions(lang) }),
          ),
        enabled: recordId !== null,
      });
      if (recordId === null) return { status: 'success', doc: null, error: null };
      return {
        status: mapStatus(q.status),
        doc: standing(q),
        error: q.error ? toDataError(q.error) : null,
      };
    },
    async render({ pageId, recordId }) {
      try {
        const answer = await ask(() =>
          print.render({ pageId, recordId, ...docOptions(language()) }),
        );
        return { outputId: answer.outputId };
      } catch (error) {
        throw toDataError(error);
      }
    },
    // The same functions as `BlockRuntime.outputs`.
    useOutput: outputs.useOutput,
    download: outputs.download,
  };
  if (emails) {
    runtime.useEmailPreview = ({ pageId, recordId }) => {
      const { status, email } = emails.useEmailPreview({ pageId, recordId });
      return { status, email };
    };
  }
  return runtime;
}
