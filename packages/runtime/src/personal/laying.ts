// The functions that lay a user's own order over the menu and a page, as a chunk of their own: only
// who arranged something loads them (`loadPersonalCode`), the start of everybody else stays as
// small as it was. Nothing but usePersonal.ts imports this file, and only when it is needed.
export { applyPersonalNav, applyPersonalPage } from '@erp/config';
