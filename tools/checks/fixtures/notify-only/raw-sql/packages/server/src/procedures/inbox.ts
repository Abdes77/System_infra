export const markSeen = (tx: { query(text: string, params: unknown[]): Promise<unknown> }) =>
  tx.query(
    `INSERT  INTO "tenant" .
       "notifications" (tenant_id, id, user_id, kind) values ($1, $2, $3, 'system.test')`,
    [],
  );
