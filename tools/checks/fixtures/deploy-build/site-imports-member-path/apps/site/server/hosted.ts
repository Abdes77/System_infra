// An entry of the websites that pulls in a member procedure file: the bundle builds and starts, and only the
// metafile scan of the deploy-build check shows that the website function holds the member path.
import { memberProcedure } from '../../../packages/server/src/procedures/members.ts';

export default (_req: unknown, res: { end: (text: string) => void }) => res.end(memberProcedure());
