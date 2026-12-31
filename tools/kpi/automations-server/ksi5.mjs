// KSI 5, part pick, the parent's side: the measuring is one child, pick.ts.
import { rows, startChild } from './host.mjs';
import { PICK, pickReading } from './verdicts.mjs';

export async function measurePick(seeded) {
  const child = await startChild('pick.ts');
  let measured;
  try {
    measured = await child.ask({ ...PICK, ...seeded });
  } finally {
    await child.stop();
  }
  // Counted in the tables and not taken from what the seed was told to write.
  const [there] = await rows(`
    select (select count(*)::int from platform.tenants where status = 'active' and name like 'pick%')
             as tenants,
           (select count(*)::int from platform.automations where key like 'kpi.pick_%') as automations,
           (select min(n)::int from (select count(*) as n from platform.automation_versions
                                      where key like 'kpi.pick_%' group by key) v) as versions,
           (select count(distinct tenant_id)::int from platform.automation_switches
             where scope = 'tenant' and (base or "freeze")
               and tenant_id in (select id from platform.tenants where name like 'pick%')) as switches`);
  return pickReading({ rows: there, ...measured });
}
