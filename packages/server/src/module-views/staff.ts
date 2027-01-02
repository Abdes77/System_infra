// `@erp/server/module-views`: what packages/server-admin makes its own makers from (autobuild/SPEC.md
// Q60.26), so that the reading of a question, the statement and the pages exist once. It stands
// apart from `./index.ts`, because a maker of this file can read every row of a table of the
// platform: nothing of this package may import it.
export type {
  CanRun,
  HiddenColumns,
  PersonOptions,
  Side,
  ViewHandler,
  ViewRow,
} from './handler.ts';
export { viewRouter } from './input.ts';
export { type ListViewOptions, type LoadRows, listViewFor, type OrderKey } from './list.ts';
export { type LoadOne, oneViewFor } from './one.ts';
export {
  type Bind,
  codeSql,
  type OpenRows,
  type Reach,
  type SqlColumn,
  type SqlFragment,
  type SqlLookup,
  type SqlOrderKey,
  type SqlViewOptions,
  sql,
  sqlViewFor,
} from './sql.ts';
