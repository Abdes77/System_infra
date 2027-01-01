// What the members `print`, `outputs` and `emails` of the runtime do, over `print.*` (`print.ts` says
// which there are). In a chunk of its own, loaded when something first uses one. Reads are TanStack
// queries keyed by tenant (`keys.ts`); `lang` comes from the i18n language and `timeZone` from the
// browser. Errors reach blocks as `BlockDataError`. After a refusal (`NOT_FOUND`, `FORBIDDEN`) a read
// gives nothing of its last answer until a read succeeds (`refusal.ts`); after any other failure it
// keeps it. A file in the making is asked for again after a failure that refuses nothing (no network,
// a fault of the server): it is being made all the same. What a press asks for goes out for the user
// who pressed, and for nobody after them (`own.ts`).
import type {
  EmailTemplatesRuntime,
  OutputsRuntime,
  PrintOutputInfo,
  PrintRuntime,
} from '@erp/blocks';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { pollEvery, refuses } from '../cache.ts';
import { RuntimeDataError, toDataError } from '../errors.ts';
import { printEmailKey, printOutputKey, printPreviewKey, printTemplatesKey } from '../keys.ts';
import { askFor } from '../own.ts';
import {
  browserTimeZone,
  type OutputsRuntimeOptions,
  PRINT_POLL_MS,
  PRINT_WAIT_MS,
  type PrintApi,
  type PrintRuntimeOptions,
  useLanguage,
} from '../print.ts';
import { isRefusal, readAfterRefusal } from '../refusal.ts';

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

/** The document inputs every build sends: the language, when known, and the time zone. */
function docOptions(lang: string | null): { lang?: string; timeZone?: string } {
  const timeZone = browserTimeZone();
  return {
    ...(lang ? { lang } : {}),
    ...(timeZone ? { timeZone } : {}),
  };
}

/** The user's made files. */
export function createOutputMembers(
  print: Pick<PrintApi, 'outputGet' | 'outputDownload'>,
  { useTenantId, mine }: OutputsRuntimeOptions,
): OutputsRuntime {
  const ask = askFor({ mine });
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
      try {
        // The link opens the file for whoever holds it.
        const { url } = await ask(() => print.outputDownload({ outputId }));
        window.location.assign(url);
      } catch (error) {
        throw toDataError(error);
      }
    },
  };
}

/** The previews of e-mail templates. */
export function createEmailMembers(
  print: Pick<PrintApi, 'emailPreview'>,
  { useTenantId }: Pick<OutputsRuntimeOptions, 'useTenantId'>,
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

/** What only the printing of a document has; the rest of `print` is `outputs` and `emails`. */
export function createPrintMembers(
  print: PrintApi,
  { useTenantId, language, mine }: PrintRuntimeOptions,
): Pick<PrintRuntime, 'useTemplates' | 'usePreview' | 'render'> {
  const ask = askFor({ mine });
  return {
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
  };
}
