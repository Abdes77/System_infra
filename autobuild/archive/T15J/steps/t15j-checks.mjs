// Checks of track T15J (determineSaleTax and the nexus arithmetic in @erp/tax), written by the
// planning agent. Builders do not edit files under autobuild/ (autobuild/RULES.md, builder rule
// 11), so these checks are fixed for the whole run. Each subcommand exits 1 with one line per
// problem, or 0 with one short line. The contract they check is autobuild/steps/T15J-contract.md;
// every expected answer below is derived from it by hand, independently of the builders' tables.
//
//   node autobuild/steps/t15j-checks.mjs checks [--sale]  input checks of 2.1 (checkSaleInput; --sale: also determineSaleTax)
//   node autobuild/steps/t15j-checks.mjs eu                regime eu_vat (2.2): every T15T case and the spot rows
//   node autobuild/steps/t15j-checks.mjs us                regime us_sales_tax (2.3): the spot rows
//   node autobuild/steps/t15j-checks.mjs nexus             nexusPeriod and nexusStatus (3): the spot rows
//   node autobuild/steps/t15j-checks.mjs cases <stage>     the tables of 4 (stage s01 to s06; s04 and s05 compare with the commit before the step)
//   node autobuild/steps/t15j-checks.mjs files [--nexus]   the source list, the unchanged T15T files
//   node autobuild/steps/t15j-checks.mjs surface           src/index.ts and package.json (Q15.113)
//   node autobuild/steps/t15j-checks.mjs kt2               KT2: the tables in happy-dom and node, vitest JSON
//   node autobuild/steps/t15j-checks.mjs docs              the added lines of Q15.115 (T15JS08)
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(new URL('../..', import.meta.url).pathname);
const [cmd, ...rest] = process.argv.slice(2);
const flag = (name) => rest.includes(name);
const bad = [];
const read = (rel) => readFileSync(join(root, rel), 'utf8');
const git = (...args) => spawnSync('git', args, { cwd: root, encoding: 'utf8' });
const load = (rel) => import(pathToFileURL(join(root, rel)).href);
const canon = (v) =>
  JSON.stringify(v, (_k, x) =>
    x && typeof x === 'object' && !Array.isArray(x)
      ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : x,
  );
const same = (a, b) => canon(a) === canon(b);

function finish(okLine) {
  if (bad.length) {
    for (const b of bad) console.error(`t15j ${cmd}: ${b}`);
    process.exit(1);
  }
  console.log(`t15j ${cmd}: ${okLine}`);
}

/** The error class `run` throws, or 'none'. */
function thrown(run) {
  try {
    run();
    return 'none';
  } catch (e) {
    return e instanceof TypeError ? 'TypeError' : e instanceof RangeError ? 'RangeError' : `other: ${e}`;
  }
}

const deepClone = (v) =>
  typeof v === 'function'
    ? v
    : Array.isArray(v)
      ? v.map(deepClone)
      : v && typeof v === 'object'
        ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, deepClone(x)]))
        : v;
const deepFreeze = (v) => {
  if (v && typeof v === 'object') {
    for (const x of Object.values(v)) deepFreeze(x);
    Object.freeze(v);
  }
  return v;
};

const C = (country, code, category, rateClass, rate) => ({ id: `${country}-${code}`, code, category, rateClass, country, rate });
const CODES = [
  C('SE', 'S25', 'S', 'standard', '25'),
  C('SE', 'S12', 'S', 'reduced', '12'),
  C('SE', 'AE', 'AE', 'none', '0'),
  C('SE', 'K', 'K', 'none', '0'),
  C('SE', 'G', 'G', 'none', '0'),
  C('SE', 'O', 'O', 'none', '0'),
  C('FR', 'S20', 'S', 'standard', '20'),
  C('FR', 'S10', 'S', 'reduced', '10'),
  C('US', 'US_ST', 'S', 'standard', '0'),
  C('US', 'US_EX', 'E', 'none', '0'),
  C('US', 'US_NT', 'O', 'none', '0'),
];
const code = (id) => CODES.find((c) => c.id === id);
/** A find over CODES (or `answer`) that records its calls. */
function recorder(answer) {
  const calls = [];
  const find = (country, by) => {
    calls.push([country, by]);
    if (answer) return answer(country, by);
    return (
      CODES.find(
        (c) => c.country === country && ('category' in by ? c.category === by.category : c.rateClass === by.rateClass),
      ) ?? null
    );
  };
  return { calls, find };
}

// ---------- 2.1 input checks ----------

const usBase = () => ({
  seller: { country: 'US', regime: 'us_sales_tax', registrations: [{ country: 'US', region: 'CA', scheme: 'us_sales_tax' }] },
  buyer: { country: 'US', region: 'CA', postalCode: '94105', vatNumber: null, vatValid: null },
  item: { supply: 'goods', taxClass: 'general_goods', regionHasSalesTax: true },
  chosen: code('US-US_ST'),
  find: () => null,
});
const euBase = () => ({
  seller: { country: 'SE', regime: 'eu_vat', registrations: [{ country: 'SE', scheme: 'vat' }] },
  buyer: { country: 'AU', region: 'NSW', postalCode: '2000', vatNumber: null, vatValid: null },
  item: { supply: 'services', taxClass: 'general_services' },
  chosen: code('SE-S25'),
  find: () => null,
});
const reg0 = () => ({ country: 'US', region: 'CA', scheme: 'us_sales_tax' });
/** [why, patch of a fresh base input, expected]. */
const CHECKS = [
  ['input null', () => null, 'TypeError'],
  ['input a string', () => 'x', 'TypeError'],
  ['seller null', (i) => ((i.seller = null), i), 'TypeError'],
  ['buyer missing', (i) => (delete i.buyer, i), 'TypeError'],
  ['item null', (i) => ((i.item = null), i), 'TypeError'],
  ['item null beats a bad seller country', (i) => ((i.item = null), (i.seller.country = 'us'), i), 'TypeError'],
  ['seller country lower case', (i) => ((i.seller.country = 'us'), i), 'RangeError'],
  ['seller country three letters', (i) => ((i.seller.country = 'USA'), i), 'RangeError'],
  ['seller country a number', (i) => ((i.seller.country = 12), i), 'RangeError'],
  ['buyer country one letter', (i) => ((i.buyer.country = 'U'), i), 'RangeError'],
  ['buyer country null', (i) => ((i.buyer.country = null), i), 'none'],
  ['regime vat', (i) => ((i.seller.regime = 'vat'), i), 'RangeError'],
  ['regime missing', (i) => (delete i.seller.regime, i), 'RangeError'],
  ['region lower case', (i) => ((i.buyer.region = 'ca'), i), 'RangeError'],
  ['region three letters', (i) => ((i.buyer.region = 'CAL'), i), 'RangeError'],
  ['region empty', (i) => ((i.buyer.region = ''), i), 'RangeError'],
  ['region null', (i) => ((i.buyer.region = null), i), 'none'],
  ['postal code empty', (i) => ((i.buyer.postalCode = ''), i), 'RangeError'],
  ['postal code blank', (i) => ((i.buyer.postalCode = '   '), i), 'RangeError'],
  ['postal code eleven characters', (i) => ((i.buyer.postalCode = '12345-67890'), i), 'RangeError'],
  ['postal code ten characters', (i) => ((i.buyer.postalCode = '12345-6789'), i), 'none'],
  ['postal code a number', (i) => ((i.buyer.postalCode = 94105), i), 'RangeError'],
  ['postal code null', (i) => ((i.buyer.postalCode = null), i), 'none'],
  ['supply both', (i) => ((i.item.supply = 'both'), i), 'RangeError'],
  ['tax class empty', (i) => ((i.item.taxClass = ''), i), 'RangeError'],
  ['tax class a number', (i) => ((i.item.taxClass = 5), i), 'RangeError'],
  ['tax class null', (i) => ((i.item.taxClass = null), i), 'none'],
  ['tax class blank', (i) => ((i.item.taxClass = '   '), i), 'RangeError'],
  ['regionHasSalesTax null', (i) => ((i.item.regionHasSalesTax = null), i), 'RangeError'],
  ['regionHasSalesTax text', (i) => ((i.item.regionHasSalesTax = 'yes'), i), 'RangeError'],
  ['regionHasSalesTax true', (i) => ((i.item.regionHasSalesTax = true), i), 'none'],
  ['regionHasSalesTax false', (i) => ((i.item.regionHasSalesTax = false), i), 'none'],
  ['regionHasSalesTax absent for a US region', (i) => (delete i.item.regionHasSalesTax, i), 'TypeError'],
  ['regionHasSalesTax absent, buyer country null', (i) => (delete i.item.regionHasSalesTax, (i.buyer.country = null), i), 'TypeError'],
  ['regionHasSalesTax absent without a region', (i) => (delete i.item.regionHasSalesTax, (i.buyer.region = null), i), 'none'],
  ['regionHasSalesTax absent (9) beats bad chosen category (10)', (i) => (delete i.item.regionHasSalesTax, (i.chosen = { ...i.chosen, category: 'X' }), i), 'TypeError'],
  ['US seller, Australian buyer, region NSW ignored', (i) => ((i.buyer = { ...i.buyer, country: 'AU', region: 'NSW', postalCode: '2000' }), i), 'none'],
  ['US seller, British buyer, long postcode and no flag ignored', (i) => (delete i.item.regionHasSalesTax, (i.buyer = { ...i.buyer, country: 'GB', region: 'ENGLAND', postalCode: 'SW1A 1AA 99X' }), i), 'none'],
  ['US seller, buyer country null, region lower case', (i) => ((i.buyer.country = null), (i.buyer.region = 'ca'), i), 'RangeError'],
  ['EU seller, Australian region NSW and flag text ignored', () => { const i = euBase(); i.item.regionHasSalesTax = 'yes'; return i; }, 'none'],
  ['EU seller, US buyer, region lower case ignored', () => { const i = euBase(); i.buyer = { ...i.buyer, country: 'US', region: 'ca', postalCode: '' }; return i; }, 'none'],
  ['EU seller, tax class blank', () => { const i = euBase(); i.item.taxClass = ''; return i; }, 'RangeError'],
  ['chosen null', (i) => ((i.chosen = null), i), 'TypeError'],
  ['chosen category X', (i) => ((i.chosen = { ...i.chosen, category: 'X' }), i), 'RangeError'],
  ['registrations null', (i) => ((i.seller.registrations = null), i), 'TypeError'],
  ['registration null', (i) => ((i.seller.registrations = [null]), i), 'TypeError'],
  ['registrations with a hole', (i) => ((i.seller.registrations = [reg0(), , reg0()]), i), 'TypeError'],
  ['registrations of length 2 with one item', (i) => { const r = [reg0()]; r.length = 2; i.seller.registrations = r; return i; }, 'TypeError'],
  ['registration country lower case', (i) => ((i.seller.registrations = [{ country: 'us', region: 'CA', scheme: 'us_sales_tax' }]), i), 'RangeError'],
  ['registration scheme sales', (i) => ((i.seller.registrations = [{ country: 'US', region: 'CA', scheme: 'sales' }]), i), 'RangeError'],
  ['registration region lower case', (i) => ((i.seller.registrations = [{ country: 'US', region: 'ca', scheme: 'us_sales_tax' }]), i), 'RangeError'],
  ['us_sales_tax registration without region', (i) => ((i.seller.registrations = [{ country: 'US', scheme: 'us_sales_tax' }]), i), 'RangeError'],
  ['oss registration with a region', (i) => ((i.seller.registrations = [{ country: 'SE', region: 'CA', scheme: 'oss' }]), i), 'RangeError'],
  ['vat registration without region', (i) => ((i.seller.registrations = [{ country: 'SE', scheme: 'vat' }]), i), 'none'],
  ['vat registration region null', (i) => ((i.seller.registrations = [{ country: 'SE', region: null, scheme: 'vat' }]), i), 'none'],
  ['no registrations', (i) => ((i.seller.registrations = []), i), 'none'],
  ['find a string', (i) => ((i.find = 'x'), i), 'TypeError'],
  ['bad supply (7) beats chosen null (10)', (i) => ((i.chosen = null), (i.item.supply = 'x'), i), 'RangeError'],
  ['bad chosen category (10) beats registrations null (11)', (i) => ((i.seller.registrations = null), (i.chosen = { ...i.chosen, category: 'X' }), i), 'RangeError'],
  ['bad registration region (11) beats find missing (12)', (i) => (delete i.find, (i.seller.registrations = [{ country: 'US', region: 'c', scheme: 'us_sales_tax' }]), i), 'RangeError'],
  ['bad seller country (3) beats chosen null (10)', (i) => ((i.chosen = null), (i.seller.country = 'u'), i), 'RangeError'],
  ['bad postal code (6) beats find missing (12)', (i) => (delete i.find, (i.buyer.postalCode = ''), i), 'RangeError'],
];

async function checks() {
  const sale = await load('packages/tax/src/sale.ts');
  const fns = [['checkSaleInput', sale.checkSaleInput]];
  if (flag('--sale')) fns.push(['determineSaleTax', sale.determineSaleTax]);
  for (const [name, fn] of fns) {
    if (typeof fn !== 'function') {
      bad.push(`src/sale.ts does not export ${name}`);
      continue;
    }
    for (const [why, patch, want] of CHECKS) {
      const got = thrown(() => fn(patch(usBase())));
      if (got !== want) bad.push(`${name}, ${why}: ${got}, want ${want}`);
    }
    const frozen = deepFreeze(usBase());
    const before = canon(frozen);
    const got = thrown(() => fn(frozen));
    if (got !== 'none' || canon(frozen) !== before) bad.push(`${name}: a deeply frozen valid input gives ${got}`);
  }
  finish(`${CHECKS.length} spot inputs give the error class of contract 2.1 (${fns.map((f) => f[0]).join(', ')})`);
}

// ---------- 2.2 eu_vat ----------

async function eu() {
  const { determineSaleTax, checkSaleInput } = await load('packages/tax/src/sale.ts');
  const { determineTax } = await load('packages/tax/src/determine.ts');
  const t = await load('packages/tax/test/determine-cases.ts');
  if (typeof determineSaleTax !== 'function') {
    bad.push('src/sale.ts does not export determineSaleTax');
    return finish('');
  }
  let rows = 0;
  for (const variant of ['plain', 'with US facts']) {
    for (const c of t.DETERMINE_CASES) {
      const extra = variant !== 'plain';
      const chosen = t.codeById(t.TAX_CODES, c.chosen);
      const d = { calls: [] }, s = { calls: [] };
      const fd = (country, by) => (d.calls.push([country, by]), t.findIn(t.TAX_CODES)(country, by));
      const fs = (country, by) => (s.calls.push([country, by]), t.findIn(t.TAX_CODES)(country, by));
      const input = {
        seller: {
          country: c.seller.country,
          regime: 'eu_vat',
          registrations: [...c.seller.registrations, ...(extra ? [{ country: 'US', region: 'NY', scheme: 'us_sales_tax' }] : [])],
        },
        buyer: { ...c.buyer, region: extra ? 'NY' : null, postalCode: extra ? '10001' : null },
        item: extra
          ? { supply: c.supply, taxClass: c.supply === 'services' ? 'electronically_supplied_services' : 'general_goods', regionHasSalesTax: false }
          : { supply: c.supply, taxClass: null },
        chosen,
        find: fs,
      };
      const before = canon(input);
      const want = (() => {
        try {
          const r = determineTax({ seller: c.seller, buyer: c.buyer, supply: c.supply, chosen, find: fd });
          return r.ok ? { ok: true, engine: 'pack', code: r.code, reason: r.reason } : { ok: false, issue: r.issue };
        } catch (e) {
          return { error: e.constructor.name };
        }
      })();
      let got;
      try {
        got = determineSaleTax(input);
      } catch (e) {
        got = { error: e.constructor.name };
      }
      rows++;
      if (!same(got, want)) bad.push(`${variant}, "${c.why}": ${canon(got)}, want ${canon(want)}`);
      else if (want.code && got.code !== want.code) bad.push(`${variant}, "${c.why}": code is not the object find gave`);
      if (!same(s.calls, d.calls)) bad.push(`${variant}, "${c.why}": find calls ${canon(s.calls)}, determineTax made ${canon(d.calls)}`);
      if (canon(input) !== before) bad.push(`${variant}, "${c.why}": the input was changed`);
    }
  }
  // Rule 4 for an electronically supplied service, and the US registration ignored.
  const r = recorder();
  const ess = determineSaleTax({
    seller: { country: 'SE', regime: 'eu_vat', registrations: [{ country: 'SE', scheme: 'oss' }, { country: 'US', region: 'CA', scheme: 'us_sales_tax' }] },
    buyer: { country: 'FR', region: null, postalCode: null, vatNumber: null, vatValid: null },
    item: { supply: 'services', taxClass: 'electronically_supplied_services' },
    chosen: code('SE-S25'),
    find: r.find,
  });
  if (!same(ess, { ok: true, engine: 'pack', code: code('FR-S20'), reason: 'oss' }) || ess.code !== code('FR-S20'))
    bad.push(`electronically supplied service to a French consumer: ${canon(ess)}`);
  if (!same(r.calls, [['FR', { rateClass: 'standard' }]])) bad.push(`electronically supplied service: calls ${canon(r.calls)}`);
  if (typeof checkSaleInput === 'function' && thrown(() => determineSaleTax({ ...usBase(), seller: { country: 'SE', regime: 'eu', registrations: [] } })) !== 'RangeError')
    bad.push('determineSaleTax does not refuse regime eu with RangeError');
  finish(`${rows} T15T rows (plain and with US facts) answer as determineTax, with the same find calls; rule 4 for e-services holds`);
}

// ---------- 2.3 us_sales_tax ----------

const NT_CALL = [['US', { category: 'O' }]];
const reg = (region, country = 'US') => ({ country, region, scheme: 'us_sales_tax' });
function usInput({ seller = {}, buyer = {}, item = {}, chosen = 'US-US_ST' } = {}) {
  return {
    seller: { country: 'US', regime: 'us_sales_tax', registrations: [reg('CA'), reg('OR')], ...seller },
    buyer: { country: 'US', region: 'CA', postalCode: '94105', vatNumber: null, vatValid: null, ...buyer },
    item: { supply: 'goods', taxClass: 'general_goods', regionHasSalesTax: true, ...item },
    chosen: code(chosen),
  };
}
const provider = (region, postalCode, taxClass) => ({
  ok: true,
  engine: 'provider',
  jurisdiction: { country: 'US', region, postalCode },
  taxClass,
  reason: 'us_destination',
});
const none = (reason, c = 'US-US_NT') => ({ ok: true, engine: 'none', code: c === null ? null : code(c), reason });
const issue = (i) => ({ ok: false, issue: i });
/** [why, input, expected, expected calls, find answer?]. */
const US_ROWS = [
  ['registered state, goods', usInput({ item: { regionHasSalesTax: true } }), provider('CA', '94105', 'general_goods'), []],
  ['registered state, several registrations', usInput({ seller: { registrations: [reg('NY'), reg('TX'), reg('CA')] } }), provider('CA', '94105', 'general_goods'), []],
  ['registered state, services, no postal code, no class', usInput({ buyer: { postalCode: null }, item: { supply: 'services', taxClass: null } }), provider('CA', null, null), []],
  ['chosen US_EX is not consulted', usInput({ chosen: 'US-US_EX' }), provider('CA', '94105', 'general_goods'), []],
  ['buyer country null counts as US', usInput({ buyer: { country: null } }), provider('CA', '94105', 'general_goods'), []],
  ['state not registered', usInput({ buyer: { region: 'NY', postalCode: '10001' } }), none('us_not_registered'), NT_CALL],
  ['registration of another country does not count', usInput({ seller: { registrations: [reg('CA', 'PR')] } }), none('us_not_registered'), NT_CALL],
  ['vat and oss registrations do not count', usInput({ seller: { registrations: [{ country: 'US', scheme: 'vat' }, { country: 'SE', region: null, scheme: 'oss' }] } }), none('us_not_registered'), NT_CALL],
  ['no registration at all', usInput({ seller: { registrations: [] } }), none('us_not_registered'), NT_CALL],
  ['state without sales tax, registered', usInput({ buyer: { region: 'OR', postalCode: '97201' }, item: { regionHasSalesTax: false } }), none('us_no_sales_tax'), NT_CALL],
  ['state without sales tax, not registered', usInput({ buyer: { region: 'MT', postalCode: '59601' }, item: { regionHasSalesTax: false } }), none('us_no_sales_tax'), NT_CALL],
  ['no region', usInput({ buyer: { region: null } }), issue('buyer_region_required'), []],
  ['no region and no country', usInput({ buyer: { country: null, region: null } }), issue('buyer_region_required'), []],
  ['no region comes before no sales tax', usInput({ buyer: { region: null }, item: { regionHasSalesTax: false } }), issue('buyer_region_required'), []],
  ['Canada, goods', usInput({ buyer: { country: 'CA', region: null, postalCode: null } }), none('us_export'), NT_CALL],
  ['Canada, services to a consumer', usInput({ buyer: { country: 'CA', region: 'ON', postalCode: 'M5V 2T6' }, item: { supply: 'services' } }), none('us_export'), NT_CALL],
  ['Sweden, goods to a consumer', usInput({ buyer: { country: 'SE', region: null, postalCode: null } }), none('us_export'), NT_CALL],
  ['Sweden, services to a business', usInput({ buyer: { country: 'SE', region: null, postalCode: null, vatNumber: 'SE556677889901', vatValid: null }, item: { supply: 'services' } }), none('us_export'), NT_CALL],
  ['Sweden, e-services to a consumer', usInput({ buyer: { country: 'SE', region: null, postalCode: null }, item: { supply: 'services', taxClass: 'electronically_supplied_services' } }), issue('regime_not_supported'), []],
  ['France, SaaS, blank VAT number', usInput({ buyer: { country: 'FR', region: null, postalCode: null, vatNumber: '  ', vatValid: null }, item: { supply: 'services', taxClass: 'software_as_a_service' } }), issue('regime_not_supported'), []],
  ['Germany, digital goods (supply goods) to a consumer', usInput({ buyer: { country: 'DE', region: null, postalCode: null }, item: { supply: 'goods', taxClass: 'digital_goods' } }), issue('regime_not_supported'), []],
  ['Germany, SaaS, VAT number found invalid', usInput({ buyer: { country: 'DE', region: null, postalCode: null, vatNumber: 'DE123456789', vatValid: false }, item: { supply: 'services', taxClass: 'software_as_a_service' } }), issue('regime_not_supported'), []],
  ['Germany, SaaS to a business, number unchecked', usInput({ buyer: { country: 'DE', region: null, postalCode: null, vatNumber: 'DE123456789', vatValid: null }, item: { supply: 'services', taxClass: 'software_as_a_service' } }), none('us_export'), NT_CALL],
  ['France, general services to a consumer', usInput({ buyer: { country: 'FR', region: null, postalCode: null }, item: { supply: 'services', taxClass: 'general_services' } }), none('us_export'), NT_CALL],
  ['France, services without a class to a consumer', usInput({ buyer: { country: 'FR', region: null, postalCode: null }, item: { supply: 'services', taxClass: null } }), none('us_export'), NT_CALL],
  ['United Kingdom, e-services to a consumer', usInput({ buyer: { country: 'GB', region: null, postalCode: null }, item: { supply: 'services', taxClass: 'electronically_supplied_services' } }), none('us_export'), NT_CALL],
  ['Northern Ireland, e-services to a consumer', usInput({ buyer: { country: 'XI', region: null, postalCode: null }, item: { supply: 'services', taxClass: 'electronically_supplied_services' } }), none('us_export'), NT_CALL],
  ['Australia, region NSW, no flag', usInput({ buyer: { country: 'AU', region: 'NSW', postalCode: '2000' }, item: { regionHasSalesTax: undefined } }), none('us_export'), NT_CALL],
  ['seller outside the US', usInput({ seller: { country: 'CA' } }), issue('regime_not_supported'), []],
  ['export, find has no US code', usInput({ buyer: { country: 'CA', region: null, postalCode: null } }), none('us_export', null), NT_CALL, () => null],
  ['not registered, find answers undefined', usInput({ buyer: { region: 'NY' } }), none('us_not_registered', null), NT_CALL, () => undefined],
];

async function us() {
  const { determineSaleTax } = await load('packages/tax/src/sale.ts');
  if (typeof determineSaleTax !== 'function') {
    bad.push('src/sale.ts does not export determineSaleTax');
    return finish('');
  }
  for (const [why, data, want, calls, answer] of US_ROWS) {
    const r = recorder(answer);
    const input = { ...deepClone(data), find: r.find };
    const before = canon(input);
    let got;
    try {
      got = determineSaleTax(input);
    } catch (e) {
      got = { error: String(e) };
    }
    if (!same(got, want)) bad.push(`${why}: ${canon(got)}, want ${canon(want)}`);
    else if (want.code && got.code !== want.code) bad.push(`${why}: code is not the object find gave`);
    if (!same(r.calls, calls)) bad.push(`${why}: find calls ${canon(r.calls)}, want ${canon(calls)}`);
    if (canon(input) !== before) bad.push(`${why}: the input was changed`);
  }
  // Mixed sellers: a Swedish seller to a US buyer goes through determineTax.
  const se = (buyer, supply) => ({
    seller: { country: 'SE', regime: 'eu_vat', registrations: [{ country: 'SE', scheme: 'vat' }] },
    buyer: { country: 'US', region: 'CA', postalCode: '94105', vatNumber: null, vatValid: null, ...buyer },
    item: { supply, taxClass: null },
    chosen: code('SE-S25'),
    find: recorder().find,
  });
  const mixed = [
    ['Swedish seller, US consumer, goods', se({}, 'goods'), { ok: true, engine: 'pack', code: code('SE-G'), reason: 'export' }],
    ['Swedish seller, US business, services', se({ vatNumber: 'US12-3456789', vatValid: null }, 'services'), { ok: true, engine: 'pack', code: code('SE-O'), reason: 'outside_scope' }],
    ['Swedish seller, US consumer, services', se({}, 'services'), { ok: true, engine: 'pack', code: code('SE-S25'), reason: 'domestic' }],
  ];
  for (const [why, input, want] of mixed) {
    const got = determineSaleTax(input);
    if (!same(got, want)) bad.push(`${why}: ${canon(got)}, want ${canon(want)}`);
  }
  finish(`${US_ROWS.length} US rows and ${mixed.length} mixed-seller rows answer as contract 2.3`);
}

// ---------- 3 nexus ----------

const R = (from, to) => ({ from, to });
const PERIOD_ROWS = [
  ['current_or_previous_calendar_year', '2026-12-20', [R('2026-01-01', '2026-12-20'), R('2025-01-01', '2025-12-31')]],
  ['current_or_previous_calendar_year', '2026-01-01', [R('2026-01-01', '2026-01-01'), R('2025-01-01', '2025-12-31')]],
  ['current_or_previous_calendar_year', '2000-02-29', [R('2000-01-01', '2000-02-29'), R('1999-01-01', '1999-12-31')]],
  ['previous_calendar_year', '2026-03-15', [R('2025-01-01', '2025-12-31')]],
  ['previous_calendar_year', '2025-12-31', [R('2024-01-01', '2024-12-31')]],
  ['rolling_12_months', '2026-12-20', [R('2025-12-21', '2026-12-20')]],
  ['rolling_12_months', '2026-12-31', [R('2026-01-01', '2026-12-31')]],
  ['rolling_12_months', '2026-01-01', [R('2025-01-02', '2026-01-01')]],
  ['rolling_12_months', '2024-02-29', [R('2023-03-01', '2024-02-29')]],
  ['rolling_12_months', '2025-02-28', [R('2024-02-29', '2025-02-28')]],
  ['rolling_12_months', '2000-02-29', [R('1999-03-01', '2000-02-29')]],
  ['rolling_12_months', '2026-03-31', [R('2025-04-01', '2026-03-31')]],
  ['previous_four_quarters', '2026-02-10', [R('2025-01-01', '2025-12-31')]],
  ['previous_four_quarters', '2026-03-31', [R('2025-01-01', '2025-12-31')]],
  ['previous_four_quarters', '2026-04-01', [R('2025-04-01', '2026-03-31')]],
  ['previous_four_quarters', '2026-07-01', [R('2025-07-01', '2026-06-30')]],
  ['previous_four_quarters', '2026-12-20', [R('2025-10-01', '2026-09-30')]],
  ['previous_four_quarters', '2024-05-15', [R('2023-04-01', '2024-03-31')]],
  ['rolling_12_months', '1901-01-01', [R('1900-01-02', '1901-01-01')]],
  ['previous_calendar_year', '9999-12-31', [R('9998-01-01', '9998-12-31')]],
];
const PERIOD_ERRORS = [
  [{ period: 'rolling_12_months' }, '2026-02-29', 'RangeError'],
  [{ period: 'rolling_12_months' }, '1900-02-29', 'RangeError'],
  [{ period: 'rolling_12_months' }, '2026-13-01', 'RangeError'],
  [{ period: 'rolling_12_months' }, '2026-04-31', 'RangeError'],
  [{ period: 'rolling_12_months' }, '2026-00-10', 'RangeError'],
  [{ period: 'rolling_12_months' }, '2026-1-01', 'RangeError'],
  [{ period: 'rolling_12_months' }, '1899-12-31', 'RangeError'],
  [{ period: 'previous_calendar_year' }, '1900-12-31', 'RangeError'],
  [{ period: 'previous_calendar_year' }, '10000-01-01', 'RangeError'],
  [{ period: 'rolling_12_months' }, '2026-12-20T00:00', 'RangeError'],
  [{ period: 'rolling_12_months' }, 20261220, 'RangeError'],
  [{ period: 'monthly' }, '2026-12-20', 'RangeError'],
  [null, '2026-12-20', 'TypeError'],
  [{ period: 'previous_calendar_year' }, '2024-02-29', 'none'],
  [{ period: 'previous_calendar_year' }, '2000-02-29', 'none'],
];
const A = R('2025-01-01', '2025-12-31');
const B = R('2026-01-01', '2026-12-20');
const rule = (patch = {}) => ({ salesThreshold: 10_000_000, transactionThreshold: 200, combine: 'or', period: 'previous_calendar_year', ...patch });
const tot = (range, sales, transactions) => ({ range, sales, transactions });
/** [why, rule, totals, reached index or null]. */
const STATUS_ROWS = [
  ['or, sales exactly at the threshold', rule(), [tot(A, 10_000_000, 0)], 0],
  ['or, both just below', rule(), [tot(A, 9_999_999, 199)], null],
  ['or, transactions alone', rule(), [tot(A, 0, 200)], 0],
  ['and, sales alone', rule({ combine: 'and' }), [tot(A, 10_000_000, 199)], null],
  ['and, both', rule({ combine: 'and' }), [tot(A, 10_000_000, 200)], 0],
  ['and, transactions alone', rule({ combine: 'and' }), [tot(A, 1, 5000)], null],
  ['sales threshold null, transactions reached', rule({ salesThreshold: null, combine: 'and' }), [tot(A, 0, 200)], 0],
  ['sales threshold null, sales huge', rule({ salesThreshold: null }), [tot(A, 9_000_000_000, 0)], null],
  ['transaction threshold null, and', rule({ transactionThreshold: null, combine: 'and' }), [tot(A, 10_000_000, 0)], 0],
  ['both thresholds null', rule({ salesThreshold: null, transactionThreshold: null }), [tot(A, 9_000_000_000, 100000)], null],
  ['previous year only', rule({ period: 'current_or_previous_calendar_year' }), [tot(B, 5, 1), tot(A, 10_000_000, 0)], 1],
  ['both years, the first answers', rule({ period: 'current_or_previous_calendar_year' }), [tot(B, 10_000_000, 0), tot(A, 10_000_000, 0)], 0],
  ['no totals', rule(), [], null],
  ['negative sales', rule({ transactionThreshold: null }), [tot(A, -500, 3)], null],
  ['zero threshold reached by zero', rule({ salesThreshold: 0, transactionThreshold: null }), [tot(A, 0, 0)], 0],
  ['a range of 1900 is accepted', rule(), [tot(R('1900-01-01', '1900-12-31'), 10_000_000, 0)], 0],
  ['a one-day range', rule(), [tot(R('2026-03-01', '2026-03-01'), 0, 200)], 0],
];
const STATUS_ERRORS = [
  [null, [], 'TypeError'],
  [rule({ salesThreshold: -1 }), [], 'RangeError'],
  [rule({ salesThreshold: 1.5 }), [], 'RangeError'],
  [rule({ transactionThreshold: '200' }), [], 'RangeError'],
  [rule({ combine: 'xor' }), [], 'RangeError'],
  [rule({ period: 'weekly' }), [], 'RangeError'],
  [rule(), null, 'TypeError'],
  [rule(), [null], 'TypeError'],
  [rule(), [{ range: null, sales: 1, transactions: 1 }], 'TypeError'],
  [rule(), [tot(R('2025-12-31', '2025-01-01'), 1, 1)], 'RangeError'],
  [rule(), [tot(R('2025-02-30', '2025-12-31'), 1, 1)], 'RangeError'],
  [rule(), [tot(A, 1.5, 1)], 'RangeError'],
  [rule(), [tot(A, 1, -1)], 'RangeError'],
  [rule(), [tot(A, 1, 0.5)], 'RangeError'],
  [rule(), [tot(A, 10_000_000, 0), tot(A, 1, -1)], 'RangeError'],
  [rule(), [tot(A, 10_000_000, 0), null], 'TypeError'],
  [rule(), [tot(R('1899-12-31', '1900-01-05'), 1, 1)], 'RangeError'],
  [rule(), (() => { const t = [tot(A, 10_000_000, 0)]; t.length = 2; return t; })(), 'TypeError'],
];

async function nexus() {
  const { nexusPeriod, nexusStatus } = await load('packages/tax/src/nexus.ts');
  if (typeof nexusPeriod !== 'function' || typeof nexusStatus !== 'function') {
    bad.push('src/nexus.ts does not export nexusPeriod and nexusStatus');
    return finish('');
  }
  for (const [period, day, want] of PERIOD_ROWS) {
    const r = { period };
    const got = nexusPeriod(r, day);
    if (!same(got, want)) bad.push(`nexusPeriod ${period} ${day}: ${canon(got)}, want ${canon(want)}`);
    if (nexusPeriod(r, day) === got) bad.push(`nexusPeriod ${period}: the same array twice`);
  }
  for (const [r, day, want] of PERIOD_ERRORS) {
    const got = thrown(() => nexusPeriod(r, day));
    if (got !== want) bad.push(`nexusPeriod ${canon(r)} ${String(day)}: ${got}, want ${want}`);
  }
  for (const [why, r, totals, index] of STATUS_ROWS) {
    const frozen = deepFreeze(deepClone(totals));
    const got = nexusStatus(deepFreeze({ ...r }), frozen);
    const want = index === null ? { reached: false, range: null } : { reached: true, range: frozen[index].range };
    if (!same(got, want)) bad.push(`nexusStatus, ${why}: ${canon(got)}, want ${canon(want)}`);
    else if (index !== null && got.range !== frozen[index].range) bad.push(`nexusStatus, ${why}: range is not the object given`);
  }
  for (const [r, totals, want] of STATUS_ERRORS) {
    const got = thrown(() => nexusStatus(r, totals));
    if (got !== want) bad.push(`nexusStatus ${canon(r)} ${canon(totals)}: ${got}, want ${want}`);
  }
  finish(`${PERIOD_ROWS.length + PERIOD_ERRORS.length} period rows and ${STATUS_ROWS.length + STATUS_ERRORS.length} status rows answer as contract 3`);
}

// ---------- 4 the tables ----------

const EU_REASONS = ['chosen', 'domestic', 'intra_eu_goods', 'reverse_charge', 'oss', 'export', 'outside_scope'];
const EU_ISSUES = ['buyer_vat_required', 'vat_number_unchecked', 'vat_number_invalid', 'no_code_for_country', 'no_code_for_category'];
const US_ANSWERS = ['us_export', 'us_no_sales_tax', 'us_not_registered', 'us_destination', 'buyer_region_required', 'regime_not_supported'];

const EU_RE = /^(AT|BE|BG|HR|CY|CZ|DK|EE|FI|FR|DE|GR|HU|IE|IT|LV|LT|LU|MT|NL|PL|PT|RO|SK|SI|ES|SE)$/;

/** The tables as they were before the step: the parent of the step's build commit, else HEAD. */
async function tablesBefore(stepId) {
  // The step's first commit (the build; a review commit follows it).
  const built = git('log', '--format=%H', `--grep=^${stepId}: `).stdout.trim().split('\n').filter(Boolean).pop();
  const rev = built ? `${built}^` : 'HEAD';
  const dir = join(root, '.tmp', `t15j-before-${stepId}`);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  for (const f of ['sale-cases.ts', 'determine-cases.ts']) {
    const r = git('show', `${rev}:packages/tax/test/${f}`);
    if (r.status !== 0) return null;
    writeFileSync(join(dir, f), r.stdout);
  }
  return import(pathToFileURL(join(dir, 'sale-cases.ts')).href);
}

async function cases() {
  const stage = rest[0];
  if (!['s01', 's02', 's03', 's04', 's05', 's06'].includes(stage)) {
    bad.push('cases needs a stage: s01, s02, s03, s04, s05 or s06');
    return finish('');
  }
  const t = await load('packages/tax/test/sale-cases.ts');
  const sale = await load('packages/tax/src/sale.ts');
  const note = [];
  const need = (ok, what) => {
    if (!ok) bad.push(what);
  };
  const whys = (list, name) => {
    if (!Array.isArray(list)) return bad.push(`${name} is not an array`);
    for (const c of list) if (typeof c.why !== 'string' || c.why.trim() === '') bad.push(`${name}: a row without why`);
    if (new Set(list.map((c) => c.why)).size !== list.length) bad.push(`${name}: a why is used twice`);
  };
  // Input cases (T15JS01).
  const inputs = t.SALE_INPUT_CASES;
  whys(inputs, 'SALE_INPUT_CASES');
  if (Array.isArray(inputs)) {
    const te = inputs.filter((c) => c.error === 'TypeError').length;
    const re = inputs.filter((c) => c.error === 'RangeError').length;
    const pass = inputs.filter((c) => c.error === null).length;
    need(inputs.length >= 24 && te >= 6 && re >= 14 && pass >= 3, `SALE_INPUT_CASES has ${inputs.length} rows (${te} TypeError, ${re} RangeError, ${pass} passing); want >= 24, >= 6, >= 14, >= 3`);
    for (const c of inputs) {
      const want = c.error === null ? 'none' : c.error;
      const got = thrown(() => sale.checkSaleInput(c.input));
      if (got !== want) bad.push(`SALE_INPUT_CASES "${c.why}": checkSaleInput gives ${got}, the table says ${want}`);
      if (stage !== 's01' && c.error !== null && typeof sale.determineSaleTax === 'function') {
        const g2 = thrown(() => sale.determineSaleTax(c.input));
        if (g2 !== want) bad.push(`SALE_INPUT_CASES "${c.why}": determineSaleTax gives ${g2}`);
      }
    }
    note.push(`${inputs.length} input cases`);
  }
  need(Array.isArray(t.SALE_CODES) && t.SALE_CODES.some((c) => c.id === 'US-US_NT' && c.category === 'O'), 'SALE_CODES lacks US-US_NT (category O)');
  // Answer cases (T15JS02, T15JS03, T15JS05).
  if (stage !== 's01' && stage !== 's04') {
    const list = t.SALE_CASES;
    whys(list, 'SALE_CASES');
    const all = Array.isArray(list) ? list : [];
    const euRows = all.filter((c) => c.seller.regime === 'eu_vat');
    const usRows = all.filter((c) => c.seller.regime === 'us_sales_tax');
    const answer = (c) => (c.expected.ok ? c.expected.reason : c.expected.issue);
    const count = (rows, a) => rows.filter((c) => answer(c) === a).length;
    const has = (rows, pred, what) => need(rows.some(pred), `no row: ${what}`);
    const consumer = (c) => !(typeof c.buyer.vatNumber === 'string' && c.buyer.vatNumber.trim() !== '');
    need(euRows.length >= 32, `SALE_CASES has ${euRows.length} eu_vat rows; want >= 32`);
    for (const r of EU_REASONS) need(count(euRows, r) >= 3, `fewer than 3 eu_vat rows with reason ${r}`);
    for (const i of EU_ISSUES) need(count(euRows, i) >= 1, `no eu_vat row with issue ${i}`);
    has(euRows, (c) => answer(c) === 'oss' && c.item.supply === 'services' && c.item.taxClass, 'eu_vat OSS for a service with a tax class');
    has(euRows, (c) => c.seller.registrations.some((g) => g.scheme === 'us_sales_tax'), 'eu_vat seller holding a us_sales_tax registration');
    has(euRows, (c) => c.buyer.region !== null && c.buyer.postalCode !== null, 'eu_vat buyer with a region and a postal code');
    has(euRows, (c) => c.buyer.country === 'US' && c.item.supply === 'goods' && answer(c) === 'export', 'Swedish-style seller to a US buyer, goods, export');
    has(euRows, (c) => c.buyer.country === 'US' && c.item.supply === 'services' && !consumer(c) && answer(c) === 'outside_scope', 'eu_vat seller to a US business, services, outside_scope');
    has(euRows, (c) => c.buyer.country === 'US' && c.item.supply === 'services' && consumer(c) && answer(c) === 'domestic', 'eu_vat seller to a US consumer, services, domestic');
    if (stage !== 's02') {
      need(usRows.length >= 34, `SALE_CASES has ${usRows.length} us_sales_tax rows; want >= 34`);
      for (const a of US_ANSWERS) need(count(usRows, a) >= 3, `fewer than 3 us_sales_tax rows answering ${a}`);
      has(usRows, (c) => c.expected.engine === 'provider' && c.buyer.postalCode === null && c.item.taxClass === null, 'provider with a null postal code and a null tax class');
      has(usRows, (c) => c.buyer.country === null, 'us_sales_tax buyer with country null');
      has(usRows, (c) => answer(c) === 'us_not_registered' && c.seller.registrations.some((g) => g.scheme === 'us_sales_tax' && g.country === 'US' && g.region !== c.buyer.region), 'not registered with a registration in another state');
      has(usRows, (c) => answer(c) === 'us_not_registered' && c.seller.registrations.some((g) => g.scheme === 'us_sales_tax' && g.country !== 'US'), 'not registered with a registration of another country');
      has(usRows, (c) => answer(c) === 'us_not_registered' && c.seller.registrations.some((g) => g.scheme === 'vat'), 'not registered with a vat registration');
      has(usRows, (c) => answer(c) === 'buyer_region_required' && c.item.regionHasSalesTax === false, 'no region with regionHasSalesTax false');
      has(usRows, (c) => c.buyer.country === 'SE' && c.item.supply === 'goods' && answer(c) === 'us_export', 'US seller to Sweden, goods');
      has(usRows, (c) => EU_RE.test(c.buyer.country || '') && !consumer(c) && c.buyer.vatValid !== false && answer(c) === 'us_export', 'US seller to an EU business, us_export');
      has(usRows, (c) => EU_RE.test(c.buyer.country || '') && answer(c) === 'regime_not_supported' && consumer(c), 'US seller, digital service to an EU consumer');
      has(usRows, (c) => EU_RE.test(c.buyer.country || '') && answer(c) === 'regime_not_supported' && c.buyer.vatValid === false, 'US seller, digital service, EU VAT number found invalid');
      has(usRows, (c) => EU_RE.test(c.buyer.country || '') && consumer(c) && c.item.supply === 'services' && answer(c) === 'us_export', 'US seller, non-digital service to an EU consumer, us_export');
      has(usRows, (c) => c.buyer.country === 'CA' && answer(c) === 'us_export', 'US seller to Canada');
      has(usRows, (c) => c.buyer.country === 'GB' && answer(c) === 'us_export', 'US seller to the United Kingdom');
      has(usRows, (c) => c.buyer.country !== null && c.buyer.country !== 'US' && c.buyer.region !== null && !/^[A-Z]{2}$/.test(c.buyer.region) && answer(c) === 'us_export', 'US seller to a foreign buyer with a region that is not two letters (ignored)');
      has(usRows, (c) => c.catalog === 'eu_only' && c.expected.ok && c.expected.engine === 'none' && c.expected.code === null, 'us row whose find has no US code (code null)');
    }
    if (stage === 's05' || stage === 's06') {
      need(all.length >= 80, `SALE_CASES has ${all.length} rows; want >= 80`);
      has(euRows, (c) => c.buyer.region !== null && /^\s*(XI|EL)/i.test(c.buyer.vatNumber || ''), 'eu_vat row with an XI or EL number and US facts present');
      has(usRows, (c) => !['US-US_ST'].includes(c.chosen) && c.expected.engine === 'provider', 'us_sales_tax provider row with a chosen code other than US_ST');
      has(usRows, (c) => typeof c.buyer.postalCode === 'string' && c.buyer.postalCode.length === 10, 'postal code of exactly 10 characters');
      has(euRows, (c) => ['FI', 'FR'].includes(c.seller.country) && c.buyer.country === 'US', 'Finnish or French seller to a US buyer');
      has(usRows, (c) => c.seller.registrations.filter((g) => g.scheme === 'us_sales_tax').length >= 2, 'US seller with several state registrations');
    }
    // Each row against the function, independently of the test runner.
    if (typeof sale.determineSaleTax === 'function') {
      const codes = t.SALE_CODES || [];
      const eu = codes.filter((c) => c.country !== 'US');
      for (const c of all) {
        if (stage === 's02' && c.seller.regime !== 'eu_vat') continue;
        const catalog = c.catalog === 'eu_only' ? eu : codes;
        const byId = (id) => codes.find((x) => x.id === id);
        const find = (country, by) =>
          catalog.find((x) => x.country === country && ('category' in by ? x.category === by.category : x.rateClass === by.rateClass)) ?? null;
        let got;
        try {
          got = sale.determineSaleTax({ seller: c.seller, buyer: c.buyer, item: c.item, chosen: byId(c.chosen), find });
        } catch (e) {
          got = { error: String(e) };
        }
        const e = c.expected;
        const want = e.ok && (e.engine === 'pack' || e.engine === 'none') ? { ...e, code: e.code === null ? null : byId(e.code) } : e;
        if (!same(got, want)) bad.push(`SALE_CASES "${c.why}": the function answers ${canon(got)}, the table says ${canon(e)}`);
      }
    }
    note.push(`${all.length} sale cases (${euRows.length} eu_vat, ${usRows.length} us_sales_tax)`);
  }
  // Nexus cases (T15JS04).
  if (stage === 's04' || stage === 's05' || stage === 's06') {
    const list = t.NEXUS_CASES;
    whys(list, 'NEXUS_CASES');
    const all = Array.isArray(list) ? list : [];
    const periods = all.filter((c) => c.kind === 'period');
    const status = all.filter((c) => c.kind === 'status');
    const answers = status.filter((c) => !('error' in c.expected));
    const has = (pred, what) => need(answers.some(pred), `no nexus row: ${what}`);
    need(all.length >= 44, `NEXUS_CASES has ${all.length} rows; want >= 44`);
    for (const p of ['current_or_previous_calendar_year', 'previous_calendar_year', 'rolling_12_months', 'previous_four_quarters'])
      need(periods.filter((c) => c.period === p && !('error' in c.expected)).length >= 5, `fewer than 5 period rows for ${p}`);
    for (const k of ['or', 'and']) need(answers.filter((c) => c.rule && c.rule.combine === k).length >= 5, `fewer than 5 status rows with combine ${k}`);
    need(answers.filter((c) => c.rule && (c.rule.salesThreshold === null) !== (c.rule.transactionThreshold === null)).length >= 3, 'fewer than 3 status rows with one null threshold');
    has((c) => c.rule.salesThreshold === null && c.rule.transactionThreshold === null, 'both thresholds null');
    has((c) => c.rule.period === 'current_or_previous_calendar_year' && c.expected.reached === true && c.expected.rangeIndex === 1, 'reached in the previous year only');
    has((c) => c.rule.period === 'current_or_previous_calendar_year' && c.expected.rangeIndex === 0 && c.totals.length === 2, 'both ranges, the first answers');
    has((c) => Array.isArray(c.totals) && c.totals.length === 0, 'empty totals');
    has((c) => Array.isArray(c.totals) && c.totals.some((x) => x.sales < 0), 'negative sales');
    need(all.filter((c) => 'error' in c.expected).length >= 6, 'fewer than 6 nexus rows that throw');
    const nx = await load('packages/tax/src/nexus.ts').catch(() => ({}));
    if (typeof nx.nexusPeriod === 'function') {
      for (const c of all) {
        if (c.kind === 'period') {
          if ('error' in c.expected) {
            const got = thrown(() => nx.nexusPeriod({ period: c.period }, c.day));
            if (got !== c.expected.error) bad.push(`NEXUS_CASES "${c.why}": ${got}, the table says ${c.expected.error}`);
          } else if (!same(nx.nexusPeriod({ period: c.period }, c.day), c.expected)) bad.push(`NEXUS_CASES "${c.why}": the function answers otherwise`);
        } else if ('error' in c.expected) {
          const got = thrown(() => nx.nexusStatus(c.rule, c.totals));
          if (got !== c.expected.error) bad.push(`NEXUS_CASES "${c.why}": ${got}, the table says ${c.expected.error}`);
        } else {
          const got = nx.nexusStatus(c.rule, c.totals);
          const i = c.expected.rangeIndex;
          if (got.reached !== c.expected.reached || (i === null ? got.range !== null : got.range !== c.totals[i].range))
            bad.push(`NEXUS_CASES "${c.why}": the function answers ${canon(got)}`);
        }
      }
    }
    note.push(`${all.length} nexus cases (${periods.length} period, ${status.length} status)`);
  }
  // Earlier rows: unchanged in T15JS04, kept as a prefix (append only) in T15JS05.
  if (stage === 's04' || stage === 's05') {
    const before = await tablesBefore(stage === 's04' ? 'T15JS04' : 'T15JS05');
    if (before) {
      for (const name of ['SALE_INPUT_CASES', 'SALE_CASES', ...(stage === 's05' ? ['NEXUS_CASES'] : [])]) {
        const old = before[name] || [];
        const now = t[name] || [];
        if (stage === 's04' && name !== 'NEXUS_CASES' && canon(old) !== canon(now)) bad.push(`${name} changed in T15JS04 (it may only add NEXUS_CASES)`);
        if (stage === 's05') {
          if (now.length < old.length) bad.push(`${name} lost rows (${old.length} before, ${now.length} now)`);
          old.forEach((row, k) => {
            if (canon(row) !== canon(now[k])) bad.push(`${name} row ${k} ("${row.why}") was changed or moved; T15JS05 only appends (a wrong row goes under "For T15JS06:" in the report)`);
          });
        }
      }
      note.push('earlier rows kept');
    }
  }
  finish(note.join(', '));
}

// ---------- files, surface ----------

const T15T_FILES = ['src/determine.ts', 'test/determine-cases.ts', 'test/determine.test.ts', 'test/calc-cases.ts', 'test/calc-run.ts', 'test/calc-reference.ts', 'test/calc-generate.ts'];

function files() {
  const src = readdirSync(join(root, 'packages/tax/src')).filter((n) => n.endsWith('.ts')).sort();
  const want = ['calculate.ts', 'categories.ts', 'countries.ts', 'determine.ts', 'index.ts', 'sale.ts', 'types.ts', 'vat-number.ts', ...(flag('--nexus') ? ['nexus.ts'] : [])];
  if (existsSync(join(root, 'packages/tax/src/starter.ts'))) want.push('starter.ts');
  want.sort();
  if (canon(src) !== canon(want)) bad.push(`packages/tax/src holds ${src.join(', ')}; want ${want.join(', ')}`);
  for (const f of ['sale.ts', ...(flag('--nexus') ? ['nexus.ts'] : [])]) {
    if (!read('packages/tax/test/edge.node.test.ts').includes(`'${f}'`)) bad.push(`test/edge.node.test.ts does not list ${f}`);
  }
  for (const f of ['test/sale-cases.ts', 'test/sale-run.ts', 'test/sale.test.ts', 'test/sale.node.test.ts']) {
    if (!existsSync(join(root, 'packages/tax', f))) bad.push(`packages/tax/${f} is missing`);
  }
  if (existsSync(join(root, 'packages/tax/test/sale.node.test.ts')) && read('packages/tax/test/sale.node.test.ts').split('\n')[0].trim() !== '// @vitest-environment node')
    bad.push('test/sale.node.test.ts does not start with // @vitest-environment node');
  const base = git('merge-base', 'HEAD', 'origin/main').stdout.trim();
  if (base) {
    const changed = git('diff', '--name-only', base, '--', ...T15T_FILES.map((f) => `packages/tax/${f}`)).stdout.trim();
    if (changed) bad.push(`T15T files changed since main: ${changed.split('\n').join(', ')}`);
  }
  finish(`src holds ${src.length} files; T15T's determine and calc files unchanged; the sale test files exist`);
}

const VALUES = [
  'EU_COUNTRIES', 'EXEMPTION_CODES', 'TAX_CATEGORIES', 'TaxCalcError', 'calculateDocument', 'categoryNeedsExemption',
  'countryOfVatPrefix', 'determineSaleTax', 'determineTax', 'isEuCountry', 'lineNet', 'nexusPeriod', 'nexusStatus',
  'normalizeVatNumber', 'swedishOrgNumberOk', 'toDecimalString', 'vatNumberShapeOk', 'vatPrefixOf',
];

async function surface() {
  const m = await load('packages/tax/src/index.ts');
  const want = [...VALUES, ...(existsSync(join(root, 'packages/tax/src/starter.ts')) ? ['STARTER_CHECKED_ON', 'starterCodes'] : [])].sort();
  const got = Object.keys(m).sort();
  if (canon(got) !== canon(want)) bad.push(`src/index.ts exports ${got.join(', ')}; want ${want.join(', ')}`);
  const index = read('packages/tax/src/index.ts').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  if (/export \*/.test(index)) bad.push('src/index.ts has export *');
  const typeFrom = (file) => [...index.matchAll(new RegExp(`export type \\{([^}]+)\\} from '\\./${file}'`, 'g'))].flatMap((x) => x[1].split(',').map((s) => s.trim()));
  for (const n of ['SaleTaxInput', 'SaleTaxResult']) if (!typeFrom('sale.ts').includes(n)) bad.push(`src/index.ts does not export type ${n} from ./sale.ts`);
  for (const n of ['NexusPeriodKind', 'NexusRange', 'NexusRuleInput', 'NexusTotal']) if (!typeFrom('nexus.ts').includes(n)) bad.push(`src/index.ts does not export type ${n} from ./nexus.ts`);
  const p = JSON.parse(read('packages/tax/package.json'));
  if (p.name !== '@erp/tax' || p.sideEffects !== false || canon(p.exports) !== canon({ '.': './src/index.ts' }) || Object.keys(p.dependencies || {}).length)
    bad.push('packages/tax/package.json changed its name, sideEffects, exports or dependencies');
  finish(`src/index.ts exports the ${want.length} values and the six new types by name`);
}

// ---------- KT2 ----------

async function kt2() {
  mkdirSync(join(root, '.tmp'), { recursive: true });
  const out = join(root, '.tmp/t15j-kt2.json');
  rmSync(out, { force: true });
  const files = ['sale.test.ts', 'sale.node.test.ts', 'determine.test.ts'].map((f) => `packages/tax/test/${f}`);
  const run = spawnSync('pnpm', ['exec', 'vitest', 'run', ...files, '--reporter=json', `--outputFile=${out}`], { cwd: root, encoding: 'utf8' });
  if (!existsSync(out)) {
    bad.push(`vitest wrote no report (exit ${run.status}): ${(run.stderr || '').slice(-400)}`);
    return finish('');
  }
  const j = JSON.parse(readFileSync(out, 'utf8'));
  const per = {};
  for (const f of j.testResults) {
    const k = f.name.endsWith('sale.node.test.ts') ? 'node' : f.name.endsWith('sale.test.ts') ? 'dom' : f.name.endsWith('determine.test.ts') ? 't15t' : null;
    if (!k) continue;
    const notPassed = f.assertionResults.filter((x) => x.status !== 'passed');
    if (notPassed.length) bad.push(`${k}: ${notPassed.length} tests not passed (${notPassed.slice(0, 3).map((x) => x.title).join('; ')})`);
    per[k] = f.assertionResults.length;
  }
  const t = await load('packages/tax/test/sale-cases.ts');
  const d = await load('packages/tax/test/determine-cases.ts');
  const s = t.SALE_CASES.length, i = t.SALE_INPUT_CASES.length, n = t.NEXUS_CASES.length;
  if (s < 80) bad.push(`SALE_CASES has ${s}; want >= 80`);
  if (n < 40) bad.push(`NEXUS_CASES has ${n}; want >= 40`);
  if (!(per.dom >= s + i + n && per.node === per.dom)) bad.push(`tests per environment ${canon(per)}; want happy-dom = node >= ${s + i + n}`);
  if (!(per.t15t >= d.DETERMINE_CASES.length)) bad.push(`determine.test.ts ran ${per.t15t} tests for ${d.DETERMINE_CASES.length} T15T cases`);
  finish(`KT2: ${s} determination, ${i} input and ${n} nexus cases, ${per.dom} tests in happy-dom and ${per.node} in node, all passed; T15T's ${per.t15t} determine tests pass`);
}

// ---------- docs ----------

function section(text, heading) {
  const lines = text.split('\n');
  const at = lines.findIndex((l) => l === heading);
  if (at < 0) return null;
  const end = lines.findIndex((l, k) => k > at && /^## /.test(l));
  return lines.slice(at + 1, end < 0 ? undefined : end).join('\n');
}

function docs() {
  const arch = read('docs/ARCHITECTURE.md');
  const tax = section(arch, '## 6c. Tax library (track T15T)');
  if (tax === null) bad.push('docs/ARCHITECTURE.md lost its heading "## 6c. Tax library (track T15T)"');
  else
    for (const w of ['determineSaleTax', 'SaleTaxInput', 'SaleTaxResult', 'nexusPeriod', 'nexusStatus', 'NexusRuleInput', 'sale.ts', 'nexus.ts', 'T15J', 'us_destination', 'us_export', 'us_not_registered', 'us_no_sales_tax', 'buyer_region_required', 'regime_not_supported', 'rolling_12_months', 'previous_four_quarters', 'US_DIGITAL_TAX_CLASSES', 'NexusRange', 'NexusTotal', 'NexusPeriodKind'])
      if (!tax.includes(w)) bad.push(`ARCHITECTURE section 6c lacks ${w}`);
  const report = read('docs/BUILD_REPORT.md');
  const heads = report.split('\n').filter((l) => /^## /.test(l));
  if (heads[heads.length - 1] !== '## Final build, track T15J') bad.push('docs/BUILD_REPORT.md does not end with the section "## Final build, track T15J"');
  const own = section(report, '## Final build, track T15J') || '';
  for (const w of ['KT2', 'K6', 'K1', 'K2', 'K3', 'K4', 'K5', 'K7', 'T15JS01', 'T15JS08', 'pnpm test packages/tax', 'pnpm kpi:k6 --gate', 'pnpm test:e2e', 'Not verified', 'The track adds no security finding.'])
    if (!own.includes(w)) bad.push(`BUILD_REPORT section of T15J lacks ${w}`);
  const dec = read('docs/DECISIONS.md');
  const dheads = dec.split('\n').filter((l) => /^## /.test(l));
  if (dheads[dheads.length - 1] !== '## Final build, track T15J') bad.push('docs/DECISIONS.md does not end with the section "## Final build, track T15J"');
  const dsec = section(dec, '## Final build, track T15J') || '';
  if (dsec.split('\n').filter((l) => /^- T15JS0\d:/.test(l)).length < 20) bad.push('fewer than 20 "- T15JS0n:" lines in the DECISIONS section of T15J');
  for (const w of ['regime_not_supported', 'buyer_region_required', 'US_NT', '02-28', 'accept:run', 'KT2', 'digital_goods', 'regionHasSalesTax', '1901']) if (!dsec.includes(w)) bad.push(`DECISIONS section of T15J lacks ${w}`);
  const base = git('log', '-1', '--format=%H', '--grep=^T15JS07: ').stdout.trim();
  const diff = git('diff', '--numstat', base || 'HEAD', '--', 'docs/ARCHITECTURE.md', 'docs/BUILD_REPORT.md', 'docs/DECISIONS.md', 'docs/HUMAN_TODO.md').stdout;
  for (const l of diff.split('\n').filter(Boolean)) {
    const [, removed, file] = l.split('\t');
    if (removed !== '0') bad.push(`${file}: ${removed} lines removed since T15JS07`);
  }
  finish('ARCHITECTURE 6c, BUILD_REPORT and DECISIONS carry the T15J lines; nothing removed');
}

const commands = { checks, eu, us, nexus, cases, files, surface, kt2, docs };
if (!commands[cmd]) {
  console.error(`usage: node autobuild/steps/t15j-checks.mjs ${Object.keys(commands).join('|')}`);
  process.exit(2);
}
await commands[cmd]();
