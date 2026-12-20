// A hosted entry that imports a workspace package that does not exist: the build cannot resolve it.
import { missing } from '@erp/deploy-build-missing';

export default (_req: unknown, res: { end: (text: string) => void }) => res.end(String(missing));
