// `personal`: what the signed-in user makes of their role's app for themselves
// (docs/design/part-47.md). The user is always the one of the session: no input names one, but for
// the member an admin resets (admin.ts). A thing of somebody else answers as one that does not
// exist. A file for each part of the layer.
import { admin } from './admin.ts';
import { layout } from './layout.ts';
import { pages } from './pages.ts';

export const personal = { admin, layout, pages };
