// The way to the setup pages' chunks. `routes.tsx`, which is part of the app's first load, imports
// this file only when a page is opened: the lists of files each page needs stand here and not there.
export const channels = () => import('./channels-page');
export const ai = () => import('./ai/ai-page');
export const knowledge = () => import('./knowledge/knowledge-page');
