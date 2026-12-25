// The chat a customer's website loads with one script tag; `bundleChat()` in tools/build/widget.mjs
// makes it one file. This is the only file of the package that reads the build's constants and the
// page's globals: everything else is given what it needs.

import { createClient } from '@erp/inbox-widget-client/browser';
import texts from '../locales/en.json' with { type: 'json' };
import { directionOf } from './direction.ts';
import { HOST, mount } from './mount.ts';
import { readTag } from './tag.ts';

/** `src/chat.css`, shortened. */
declare const __CHAT_CSS__: string;
/** The design's values the styles name, as declarations: `--card:…;--primary:…`. */
declare const __CHAT_COLORS__: string;

/** Whatever goes wrong here is the chat's own trouble: the page gets one line and no error. */
function guarded(run: () => void): void {
  try {
    run();
  } catch {
    console.warn(texts.notStarted);
  }
}

function start(): void {
  // Only now is it the tag of this script. An element of the page with the name `currentScript`
  // would be answered instead, so its kind is asked for.
  const script = document.currentScript;
  if (!(script instanceof HTMLScriptElement)) throw new TypeError();
  const { baseUrl, key, title, color } = readTag(script);
  // Throws for a key or an address that is none.
  const client = createClient({ baseUrl, key, nameRequired: true });
  const draw = () =>
    guarded(() => {
      // A second copy of the script finds the first one's element. One without anything in it is
      // what a page's own copy of itself left behind: no chat.
      const there = document.querySelector(HOST);
      if (there?.shadowRoot) throw new TypeError();
      there?.remove();
      mount({
        document,
        window,
        client,
        css: __CHAT_CSS__,
        colors: __CHAT_COLORS__,
        texts,
        config: {
          title: title ?? texts.title,
          color,
          dir: directionOf(script, document.documentElement),
        },
      });
    });
  // While the page is still being read there may be no `body`, and its end is not known.
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', draw, { once: true });
  } else draw();
}

guarded(start);
