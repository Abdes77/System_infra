// `BlockRuntime.print` (docs/design/part-10.md 4.2 "Client"): print templates, the preview of a
// document, the PDF a job makes and its download link, and the e-mail preview. This file is in the
// shell of the app and says which members there are; what they do is `print/access.ts`, loaded when
// something first uses one (`live/later.ts`).
import type { TenantContract } from '@erp/api-contract';
import type { PrintRuntime } from '@erp/blocks';
import { useTranslation } from '@erp/i18n';
import type { ContractRouterClient } from '@orpc/contract';
import { type MutableRefObject, useEffect } from 'react';
import { later } from './live/later.ts';

/** The part of `print.*` the runtime calls. */
export type PrintApi = Pick<
  ContractRouterClient<TenantContract>['print'],
  'templates' | 'preview' | 'render' | 'outputGet' | 'outputDownload' | 'emailPreview'
>;

/** How often a queued or running file is asked for. */
export const PRINT_POLL_MS = 1_000;
/** How long a file is waited for before `print_timeout`. */
export const PRINT_WAIT_MS = 120_000;

/** The browser's IANA time zone, or nothing when it does not say. */
export function browserTimeZone(): string | undefined {
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return typeof zone === 'string' && zone !== '' ? zone : undefined;
  } catch {
    return undefined;
  }
}

/** The i18n language of the surrounding tree, or null outside an i18n provider. */
export function useLanguage(): string | null {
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

export interface PrintRuntimeOptions {
  /** The tenant of the provider (a hook). */
  useTenantId(): string;
  /** The i18n language last seen, for `render`. */
  language(): string | null;
  /** Whether the tenant has `print.emails` and the client `print.emailPreview`. */
  withEmail: boolean;
  /** Whether the client is still the user's this member is for. */
  mine(): boolean;
}

const layer = later(() => import('./print/access.ts'));

export function createPrintRuntime(print: PrintApi, options: PrintRuntimeOptions): PrintRuntime {
  const { hook, call } = layer((module) => module.createPrintMembers(print, options), options.mine);
  return {
    useTemplates: hook('useTemplates'),
    usePreview: hook('usePreview'),
    render: call('render'),
    useOutput: hook('useOutput'),
    download: call('download'),
    ...(options.withEmail && { useEmailPreview: hook('useEmailPreview') }),
  };
}
