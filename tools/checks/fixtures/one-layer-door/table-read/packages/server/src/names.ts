import type { SqlRunner } from '@erp/db';

export const written = (db: SqlRunner, id: string) =>
  db.query(
    `select v.version, v.doc
       from platform.template_versions v where v.template_id = $1::uuid`,
    [id],
  );
export const joined = (db: SqlRunner) =>
  db.query('select doc ' + 'from platform.template_versions');
export const all = (db: SqlRunner) => db.query('select * from platform.template_versions');
