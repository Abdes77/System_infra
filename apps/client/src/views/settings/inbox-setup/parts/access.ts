// Who may open a setup page; asked by the page, by its data loader and by the links to it.
import type { PageMe } from '../../../../page-chunk';
import type { SetupPage } from '../routes';

/** Whether this member may open the page; everyone else gets the not-found page. */
export function mayOpen(
  me: PageMe | undefined,
  page: Pick<SetupPage, 'feature' | 'right'>,
): me is PageMe {
  return me?.features.includes(page.feature) === true && me.grants[page.right] === true;
}
