// The parts of a page that an app or a block builds itself: its frame with the states, the drawer
// with a form, the return of the focus and the look of a select (TBLK1S04). They hold no text of
// their own. An entry of its own, not part of `@erp/ui`: what the start of the client imports from
// there lands in its first load.
export { SELECT_CLASS, usePhone } from './controls';
export { focusLost } from './focus-lost';
export { FormDrawer, type FormDrawerProps, type FormDrawerTexts } from './form-drawer';
export { PageFrame, type PageFrameTexts, type PageState, PageStateView } from './page-frame';
export { useReturnFocus } from './return-focus';
