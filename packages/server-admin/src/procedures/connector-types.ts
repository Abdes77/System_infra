// `connectorTypes.list`: the approved kinds of outside system, read from the code registry only.
// No database access: staff see no tenant's connection, setting or secret.
import { connectorTypes, shownHosts } from '@erp/server/connectors/registry';
import { impl } from './base.ts';

export const connectorTypesList = impl.connectorTypes.list.handler(() => ({
  types: connectorTypes().map((def) => ({
    key: def.key,
    feature: def.feature,
    nameKey: def.nameKey,
    hosts: shownHosts(def),
    operations: def.operations.map((op) => ({ key: op.key, labelKey: op.labelKey })),
  })),
}));
