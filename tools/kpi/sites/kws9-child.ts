// The child of KWS9 (./kws9.mjs): `node --import tsx tools/kpi/sites/kws9-child.ts <json>` with
// `{ run, sendings, limits, parts }`, its environment pointed at the measurement's own database. It
// makes the tenants, runs the people and every group of `parts` ((a) to (c)) and prints
// `KWS9_HOUR <json>`: how many of each group were sent, what each was answered and what the
// database holds of them.
import { newId } from '../../../packages/db/src/id.ts';
import { createTestTenant } from '../../../packages/db/src/testing.ts';
import type { DoorRule, SiteRef } from '../../../packages/server/src/sites/door/index.ts';
import { KEY, newPlace } from '../../../packages/server/test/sites/door/support.ts';
import { hourFrom, newClock } from './kws9-clock.mjs';
import { newEndpoint, storedRows } from './kws9-door.ts';
import { type Hour, runHour, straightRequest } from './kws9-hour.ts';
import { countStored, planOf, STRAIGHT } from './kws9-plan.mjs';
import { runBrowsers, runSolver, startChromium } from './kws9-robots.ts';

const started = Date.now();
const say = (line: string) =>
  console.log(`${line} (${((Date.now() - started) / 1000).toFixed(1)} s)`);

const { run, sendings, limits, parts } = JSON.parse(process.argv[2] ?? '{}') as {
  run: string;
  sendings: number;
  limits: Omit<DoorRule, 'name' | 'usedBy'>;
  parts: string;
};
const plan = planOf({ sendings, parts });
const rule: DoorRule = { ...limits, name: `kws9-${run}`, usedBy: 'caller' };
const env = { SITES_SIGNING_KEY: KEY } as NodeJS.ProcessEnv;
/** The measurement's own endpoint is none of `DOOR_RULES`; its claim is in `command_log`. */
const lists = { rules: [rule], keeps: { [rule.name]: 'command_log' } };
const place = newPlace();

const browser = plan.browsers.length > 0 ? await startChromium() : 'not asked for';
const stop = async (code: number): Promise<never> => {
  if (typeof browser !== 'string') await browser.close();
  process.exit(code);
};
process.once('SIGTERM', () => void stop(1));

try {
  const [tenant, stranger] = await Promise.all([createTestTenant(), createTestTenant()]);
  const site: SiteRef = { tenantId: tenant.tenantId, siteId: newId(), host: 'www.kws9.test' };
  const today = Date.now();
  const start = hourFrom(today);
  const clock = newClock({ start });
  const deps = { env, ...lists, now: clock.now };
  const hour: Hour = {
    clock,
    deps,
    site,
    rule,
    otherSite: { ...site, siteId: newId() },
    otherTenant: { ...site, tenantId: stranger.tenantId },
    place,
    endpoint: newEndpoint(site, rule, deps),
  };

  // The control: what (a) sends is stored once what is wrong with it is put right, at a site of
  // its own. Without it a mistake in this file could look like a door that holds.
  const control = { ...site, siteId: newId() };
  const atControl = newEndpoint(control, rule, deps);
  for (const [i, kind] of STRAIGHT.entries()) {
    const one = { id: `k${i}`, at: 0, kind, address: `10.9.0.${i}`, withPlace: false, variant: 0 };
    const { code } = await atControl(straightRequest({ ...hour, site: control }, one, true));
    if (code !== 'stored') throw new Error(`the control of "${kind}" was answered ${code}`);
  }

  // Real time, but on the day of the simulated hour; at the second site of the tenant.
  const real = { env, ...lists, now: () => Date.now() + (start - today) };
  const second = { ...site, siteId: newId() };
  const inHour = async () => {
    const done = await runHour(hour, plan);
    say('the simulated hour is over');
    // The program that solves takes the place of the hour beside the browsers.
    const solver = await runSolver({
      site: second,
      door: rule.name,
      place,
      deps: real,
      endpoint: newEndpoint(second, rule, real),
      senders: plan.solver,
      atOnce: 2,
    });
    say('the solving program is done');
    return { ...done, solver };
  };
  const inBrowsers =
    typeof browser === 'string'
      ? Promise.resolve(null)
      : runBrowsers({
          browser,
          siteAt: (host) => {
            const at = { ...second, host };
            return { site: at, endpoint: newEndpoint(at, rule, real) };
          },
          door: rule.name,
          place,
          deps: real,
          senders: plan.browsers,
          atOnce: 3,
        }).then((done) => {
          say('the browsers are done');
          return done;
        });
  const [others, browsers] = await Promise.all([inHour(), inBrowsers]);
  const rows = [...(await storedRows(tenant.tenantId)), ...(await storedRows(stranger.tenantId))];
  const result = {
    ...others,
    stored: countStored(plan, rows),
    browsers,
    noBrowser: typeof browser === 'string' ? browser : null,
    seconds: Math.round((Date.now() - started) / 1000),
  };
  console.log(`KWS9_HOUR ${JSON.stringify(result)}`);
  await stop(0);
} catch (error) {
  console.error(`kws9-child: ${error instanceof Error ? error.stack : error}`);
  await stop(1);
}
