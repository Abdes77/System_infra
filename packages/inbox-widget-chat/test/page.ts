// A page of a customer's website: a window of happy-dom with a document of its own, that loads the
// built script by its tag, as a browser does. Every request of the page is noted.
import { runInContext } from 'node:vm';
import { type Document, type HTMLElement, type ShadowRoot, Window } from 'happy-dom';
// @ts-expect-error: plain Node code, without types.
import { bundleChat } from '../../../tools/build/widget.mjs';

export const KEY = `wpk_${'aB3dE6gH'.repeat(3)}`;
export const SITE = 'https://shop.example';
export const APP = 'https://acme.app.example';
export const SRC = `${APP}/widget/v1/chat.js`;
export const HTML =
  '<!doctype html><html lang="en"><head><title>Shop</title><style>p { color: red }</style></head>' +
  '<body class="home"><main id="main"><p>Welcome</p></main></body></html>';

let built: Promise<{ code: string }> | undefined;
/** The bytes `pnpm build:widget` writes, built once for a test file. */
export async function script(): Promise<string> {
  built ??= bundleChat() as Promise<{ code: string }>;
  return (await built).code;
}

export interface Page {
  window: Window;
  document: Document;
  /** Every request but the script's own: `METHOD url`. */
  calls: string[];
  /** How often the script itself was asked for. */
  loads(): number;
  /** What was written with `console.warn`. */
  warnings: string[];
  /** Errors nobody caught. */
  errors: string[];
  /** Adds the script's tag to the head and waits until it ran. */
  load(attributes?: Record<string, string>, src?: string): Promise<void>;
  /**
   * The page as it is while the browser still reads it: `readyState` is `loading`. The function it
   * returns ends that, with the event a browser sends then.
   */
  stillReading(): () => void;
  /** Runs a line of the page's own code. */
  run<T>(source: string): T;
  hosts(): HTMLElement[];
  /** The chat's shadow root; throws where there is no chat, or more than one. */
  chat(): ShadowRoot;
  close(): Promise<void>;
}

/** `api` answers the calls of the chat; without it each is a 404. */
export async function openPage(
  html = HTML,
  api?: (request: Request) => Promise<Response>,
): Promise<Page> {
  const code = await script();
  const calls: string[] = [];
  const warnings: string[] = [];
  const errors: string[] = [];
  let loads = 0;
  const window = new Window({
    url: `${SITE}/products?id=1`,
    settings: {
      enableJavaScriptEvaluation: true,
      suppressInsecureJavaScriptEnvironmentWarning: true,
      fetch: {
        interceptor: {
          beforeAsyncRequest: async ({ request, window: page }) => {
            if (new URL(request.url).pathname !== '/widget/v1/chat.js') {
              calls.push(`${request.method} ${request.url}`);
              if (!api) return new page.Response('', { status: 404 });
              const { method, url } = request;
              const headers = { ...Object.fromEntries(request.headers), origin: SITE };
              const body = method === 'GET' ? null : new Uint8Array(await request.arrayBuffer());
              const given = await api(new Request(url, { method, headers, body }));
              return new page.Response(await given.text(), {
                status: given.status,
                headers: Object.fromEntries(given.headers),
              });
            }
            loads++;
            return new page.Response(code, { headers: { 'content-type': 'text/javascript' } });
          },
        },
      },
    },
  });
  const { document } = window;
  window.console.warn = (...line: unknown[]) => void warnings.push(line.join(' '));
  window.console.error = (...line: unknown[]) => void errors.push(line.join(' '));
  window.addEventListener('error', (event) => {
    errors.push(String((event as unknown as { message: string }).message));
  });
  document.write(html);
  const settle = () => window.happyDOM.waitUntilComplete();
  await settle();
  const hosts = () => [...document.querySelectorAll('vanyre-chat')] as HTMLElement[];
  return {
    window,
    document,
    calls,
    loads: () => loads,
    warnings,
    errors,
    async load(attributes = { 'data-key': KEY }, src = SRC) {
      const tag = document.createElement('script');
      tag.async = true;
      for (const [name, value] of Object.entries(attributes)) tag.setAttribute(name, value);
      tag.src = src;
      document.head.appendChild(tag);
      await settle();
    },
    stillReading() {
      let state = 'loading';
      Object.defineProperty(document, 'readyState', { configurable: true, get: () => state });
      return () => {
        state = 'interactive';
        document.dispatchEvent(new window.Event('DOMContentLoaded'));
      };
    },
    run: <T>(source: string) => runInContext(source, window) as T,
    hosts,
    chat() {
      const [host, second] = hosts();
      if (!host?.shadowRoot || second) throw new Error(`${hosts().length} chats on the page`);
      return host.shadowRoot;
    },
    close: () => window.happyDOM.close(),
  };
}

/** The style sheet of a chat, as the browser reads it. */
export function sheetOf(root: ShadowRoot): string {
  return root.adoptedStyleSheets
    .flatMap((sheet) => sheet.cssRules.map((rule) => rule.cssText))
    .join('\n');
}
