// The browser script of a site. It is loaded with `defer`, so the document is read when it runs,
// and it starts only the modules the page names. Every page works without it.
import { MODULES } from './modules.ts';

const started = new WeakSet<HTMLElement>();

/** Starts the module of each `[data-module]` under `root`, each element once. */
export function start(root: ParentNode, modules: typeof MODULES = MODULES): void {
  for (const element of root.querySelectorAll<HTMLElement>('[data-module]')) {
    const module = modules.get(element.dataset.module ?? '');
    if (module === undefined || started.has(element)) continue;
    started.add(element);
    try {
      module(element);
    } catch (error) {
      // One broken module does not take the others with it.
      console.error(error);
    }
  }
}

start(document);
