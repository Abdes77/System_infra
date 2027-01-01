// Every module of the browser script, by the name in `data-module`: one line a module. A module of
// a part lies in `src/parts/<key>/client.ts`, a general one here.
import { visits } from './consent.ts';
import { menu } from './menu.ts';

export const MODULES: ReadonlyMap<string, (element: HTMLElement) => void> = new Map([
  ['menu', menu],
  ['visits', visits],
]);
