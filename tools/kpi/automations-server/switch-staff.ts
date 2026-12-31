// KSI 11, the process that changes something: what staff do in the admin app, by the functions the
// procedures `automations.putBack` and `automations.switch` call and in one transaction, as there.
// Its answer comes after the commit and carries the database's clock, read after the commit.

import { newId } from '../../../packages/db/src/id.ts';
import { authDb, setDbRole } from '../../../packages/db/src/index.ts';
import {
  putBackByStaff,
  switchByStaff,
} from '../../../packages/server-admin/src/automations/store.ts';
import { serve, switchDefinitions } from './child.ts';

type Request =
  | { do: 'put_back'; key: string; number: number }
  | {
      do: 'switch';
      key: string;
      tenantId: string | null;
      freeze?: boolean;
      base?: boolean;
    };

setDbRole('admin');
const db = authDb('admin');
const staffId = newId();
const definitions = new Map(switchDefinitions().map((def) => [def.key, def]));
/** The `rev` of every row changed so far, as a screen has it. */
const revs = new Map<string, number>();

serve(async (r: Request) => {
  const row = r.do === 'switch' ? `${r.key} ${r.tenantId}` : r.key;
  const rev = revs.get(row) ?? 0;
  const { rev: next } = await db.transaction<{ rev: number }>((tx) =>
    r.do === 'put_back'
      ? putBackByStaff(tx, definitions.get(r.key), {
          key: r.key,
          number: r.number,
          rev,
          reason: 'measured',
          confirm: true,
          staffId,
        })
      : switchByStaff(tx, { ...r, inCode: true, rev, staffId }),
  );
  revs.set(row, next);
  const [clock] = await db.query<{ at: number }>(
    'select (extract(epoch from clock_timestamp()) * 1000000)::float8 as at',
  );
  return { committedAt: clock?.at };
});
