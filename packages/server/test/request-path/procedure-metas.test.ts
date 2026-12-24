// TVSP2S06c: the request path reads the path and the meta of every procedure from the contract
// itself (`METAS` of src/middleware/rpc.ts) instead of from `contractToJson`, which builds every
// JSON Schema for it. What it reads must stay what `contractToJson` says: a procedure missing here
// is answered "not found", and scope, feature, grant, stage, quota and lazy access all come from
// this map.
import { contract, contractToJson, eachProcedure } from '@erp/api-contract';
import { describe, expect, it } from 'vitest';
import { METAS } from '../../src/middleware/rpc.ts';

describe('the metas of the request path', () => {
  it('are those of contractToJson: every procedure, in the same order, with the same meta', () => {
    const { procedures } = contractToJson(contract);
    expect(procedures.length).toBeGreaterThan(200);
    expect([...METAS.keys()]).toEqual(procedures.map((p) => p.path.replaceAll('.', '/')));
    for (const p of procedures) {
      expect(METAS.get(p.path.replaceAll('.', '/')), p.path).toStrictEqual(p.meta);
    }
  });

  it('are copies: a contract object changed later changes no check', () => {
    eachProcedure(contract, (path, p) => {
      const { meta } = (p as unknown as { '~orpc': { meta: object } })['~orpc'];
      expect(METAS.get(path.join('/')), path.join('.')).not.toBe(meta);
    });
  });
});
