import { notifications } from '@erp/db/schema/tenant';

export const mention = (db: { insert(table: unknown): { values(v: unknown): Promise<void> } }) =>
  db.insert(notifications).values({ kind: 'comment.mention' });
