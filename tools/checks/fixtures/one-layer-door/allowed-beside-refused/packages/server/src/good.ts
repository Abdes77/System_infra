import { layersOf } from '@erp/config/server';
import { platformApi, type SqlRunner } from '@erp/db';

// platform.template_versions holds a doc for each version.
export const layers = async () => {
  const newest = await platformApi().latest_template('crm');
  return newest ? layersOf([{ templateId: newest.templateId, version: newest.version }]) : [];
};
export const howMany = (db: SqlRunner) =>
  db.query('select count(*) from platform.template_versions');
