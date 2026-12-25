import { namedDatabases } from './lane.ts';

export const seam = (options: { databaseIds: string[] }) => namedDatabases(options.databaseIds);
