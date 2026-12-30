// What the member `print` of the runtime does, over `print.*` (`print.ts` says which members there
// are). In a chunk of its own, loaded when something first uses one. Reads are TanStack queries keyed
// by tenant (`keys.ts`); `lang` comes from the i18n language and `timeZone` from the browser. Errors
// reach blocks as `BlockDataError`.
import type { PrintOutputInfo, PrintRuntime } from '@erp/blocks';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { pollEvery } from '../cache.ts';
import { RuntimeDataError, toDataError } from '../errors.ts';
import { printEmailKey, printOutputKey, printPreviewKey, printTemplatesKey } from '../keys.ts';
import {
  browserTimeZone,
  PRINT_POLL_MS,
  PRINT_WAIT_MS,
  type PrintApi,
  type PrintRuntimeOptions,
  useLanguage,
} from '../print.ts';

const mapStatus = (s: 'pending' | 'success' | 'error') => s;

const isWorking = (output: PrintOutputInfo | undefined): boolean =>
  output?.state === 'queued' || output?.state === 'running';

/** The document inputs every build sends: the language, when known, and the time zone. */
function docOptions(lang: string | null): { lang?: string; timeZone?: string } {
  const timeZone = browserTimeZone();
  return {
    ...(lang ? { lang } : {}),
    ...(timeZone ? { timeZone } : {}),
  };
}

/** Every member; which of them the runtime offers is decided in `print.ts`. */
export function createPrintMembers(
  print: PrintApi,
  { useTenantId, language }: PrintRuntimeOptions,
): Required<PrintRuntime> {
  return {
    useTemplates(typeId) {
      const tenantId = useTenantId();
      const q = useQuery({
        queryKey: printTemplatesKey(tenantId, typeId),
        queryFn: () => print.templates({ typeId }),
      });
      return { status: mapStatus(q.status), templates: q.data?.templates ?? [] };
    },
    usePreview({ pageId, recordId }) {
      const tenantId = useTenantId();
      const lang = useLanguage();
      const timeZone = browserTimeZone() ?? 'UTC';
      const q = useQuery({
        queryKey: printPreviewKey(tenantId, { pageId, recordId: recordId ?? '', lang, timeZone }),
        queryFn: () => print.preview({ pageId, recordId: recordId as string, ...docOptions(lang) }),
        enabled: recordId !== null,
      });
      if (recordId === null) return { status: 'success', doc: null, error: null };
      return {
        status: mapStatus(q.status),
        doc: q.data ?? null,
        error: q.error ? toDataError(q.error) : null,
      };
    },
    async render({ pageId, recordId }) {
      try {
        const answer = await print.render({ pageId, recordId, ...docOptions(language()) });
        return { outputId: answer.outputId };
      } catch (error) {
        throw toDataError(error);
      }
    },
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
        queryFn: () => print.outputGet({ outputId: outputId as string }),
        enabled: outputId !== null,
        refetchOnWindowFocus: false,
        refetchInterval: (query) =>
          !timedOut && query.state.status === 'success' && isWorking(query.state.data)
            ? pollEvery(client, PRINT_POLL_MS)
            : false,
      });
      if (outputId === null) return { status: 'success', output: null, error: null };
      const output = q.data ?? null;
      if (timedOut && (output === null || isWorking(output)) && !q.error) {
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
      let url: string;
      try {
        ({ url } = await print.outputDownload({ outputId }));
      } catch (error) {
        throw toDataError(error);
      }
      window.location.assign(url);
    },
    useEmailPreview({ pageId, recordId }) {
      const tenantId = useTenantId();
      const q = useQuery({
        queryKey: printEmailKey(tenantId, { pageId, recordId }),
        queryFn: () => print.emailPreview({ pageId, recordId: recordId as string }),
        enabled: recordId !== null,
      });
      if (recordId === null) return { status: 'success', email: null };
      return { status: mapStatus(q.status), email: q.data ?? null };
    },
  };
}
