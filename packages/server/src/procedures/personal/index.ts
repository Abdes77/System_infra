// The handlers of `personal` (packages/api-contract/src/contract/personal), a file for each part.
// The first line of each is `personalCaller`, which says whose rows are meant;
// only an admin's reset (admin.ts) goes on to another member's.
import { admin } from './admin.ts';
import { layout } from './layout.ts';
import { pages } from './pages.ts';

export const personal = { admin, layout, pages };
