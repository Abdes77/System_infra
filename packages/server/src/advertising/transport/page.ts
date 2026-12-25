// Meta's Page calls (autobuild/SPEC.md Q41.425) of the advertising transport: a few operations
// (TADF's PAGE_TOKEN_OPERATIONS) are only allowed with the token of the Page itself. How it is read
// and used is `connectors/send/page.ts`; no other door of the transport can ask for it
// (`asksForPageToken`).
import * as sender from '../../connectors/send/index.ts';
import { type Call, callOf, closedAnswer } from './connected.ts';
import type { SendAnswer } from './index.ts';

export { isPageId } from '../../connectors/send/index.ts';

/** Sends a checked request at Meta with the token of the Page, which `source` must be able to read. */
export const sendAsPage = async (
  call: Call,
  source: sender.TokenSource,
  pageId: string,
): Promise<SendAnswer> => closedAnswer(await sender.sendAsPage(callOf(call), source, pageId));
