// `BlockRuntime.print` (docs/design/part-10.md 4.2 "Client"): print templates, the preview of a
// document and the PDF a job makes; `BlockRuntime.outputs`: the state of a made file and its
// download link; `BlockRuntime.emails`: the e-mail preview. This file is in the shell of the app and
// says which members there are; what they do is `print/access.ts`, loaded when something first uses
// one (`live/later.ts`).
import type { TenantContract } from '@erp/api-contract';
import type { EmailTemplatesRuntime, OutputsRuntime, PrintRuntime } from '@erp/blocks';
import { useTranslation } from '@erp/i18n';
import type { ContractRouterClient } from '@orpc/contract';
import { type MutableRefObject, useEffect } from 'react';
import { RuntimeDataError } from './errors.ts';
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

const layer = later(() => import('./print/access.ts'));

export interface OutputsRuntimeOptions {
  /** The tenant of the provider (a hook). */
  useTenantId(): string;
  /** False once somebody else is signed in (`OwnCache.mine`): what a press asks for is for its user alone. */
  mine(): boolean;
}

/** `call`, refused before anything else once somebody else is signed in than who was given it. */
const own =
  <A extends unknown[], T>(mine: () => boolean, call: (...args: A) => Promise<T>) =>
  async (...args: A): Promise<T> => {
    if (!mine()) throw new RuntimeDataError('UNAUTHENTICATED', 'Somebody else is signed in');
    return call(...args);
  };

/** `BlockRuntime.outputs`: the user's made files. */
export function createOutputsRuntime(
  print: Pick<PrintApi, 'outputGet' | 'outputDownload'>,
  options: OutputsRuntimeOptions,
): OutputsRuntime {
  const { mine } = options;
  const { hook, call } = layer((module) => module.createOutputMembers(print, options), mine);
  return { useOutput: hook('useOutput'), download: own(mine, call('download')) };
}

/** `BlockRuntime.emails`: the previews of e-mail templates. */
export function createEmailTemplatesRuntime(
  print: Pick<PrintApi, 'emailPreview'>,
  options: OutputsRuntimeOptions,
): EmailTemplatesRuntime {
  const { hook } = layer((module) => module.createEmailMembers(print, options), options.mine);
  return { useEmailPreview: hook('useEmailPreview') };
}

export interface PrintRuntimeOptions extends OutputsRuntimeOptions {
  /** The i18n language last seen, for `render`. */
  language(): string | null;
  /** The files (`createOutputsRuntime`), whose two members `print` has too. */
  outputs: OutputsRuntime;
  /** The e-mail previews; absent without `print.emails`. */
  emails?: EmailTemplatesRuntime | undefined;
}

export function createPrintRuntime(print: PrintApi, options: PrintRuntimeOptions): PrintRuntime {
  const { mine, outputs, emails } = options;
  const { hook, call } = layer((module) => module.createPrintMembers(print, options), mine);
  return {
    useTemplates: hook('useTemplates'),
    usePreview: hook('usePreview'),
    render: own(mine, call('render')),
    // The same functions as `BlockRuntime.outputs`.
    useOutput: outputs.useOutput,
    download: outputs.download,
    ...(emails && {
      useEmailPreview({ pageId, recordId }) {
        const { status, email } = emails.useEmailPreview({ pageId, recordId });
        return { status, email };
      },
    }),
  };
}
