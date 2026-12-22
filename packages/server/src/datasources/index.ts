// Data sources of packages/server (docs/design/part-09.md 4.6), for code inside this package: the
// kinds with the built-in one registered, and the helper that reads rows of an outside system.
import { connectorKind } from './connector-kind.ts';
import { defineDataSourceKind } from './kinds.ts';

defineDataSourceKind(connectorKind);

export { connectorKind } from './connector-kind.ts';
export {
  type DataSourceContext,
  type DataSourceKind,
  dataSourceKind,
  defineDataSourceKind,
} from './kinds.ts';
export {
  type ConnectorRowsInput,
  type ConnectorRowsResult,
  connectorRows,
  ParamValueError,
  type ParamValues,
  type RowsColumn,
  substituteParams,
} from './rows.ts';
