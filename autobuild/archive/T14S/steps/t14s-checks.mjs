// Checks of track T14S (the Sweden pack and the EU layer, data of @erp/country-packs), written by
// the planning agent. Builders do not edit files under autobuild/ (autobuild/RULES.md, builder
// rule 11), so these checks are fixed for the whole run. Each subcommand exits 1 with one line per
// problem, or 0 with one short line. Every expected value below comes from autobuild/SPEC.md,
// docs/design/part-14.md (P3 to P8), part 17 (D16, D24) and part 18 (4.1), or from the briefs'
// own decisions; none is read from the builders' tables.
//
//   node autobuild/steps/t14s-checks.mjs eu        the EU layer (Q14.70), its registry line, a layer code used by a country pack
//   node autobuild/steps/t14s-checks.mjs tax       Swedish tax codes (Q14.71), OSS lookups, determineTax with the pack
//   node autobuild/steps/t14s-checks.mjs chart     the se-bas chart (Q14.72)
//   node autobuild/steps/t14s-checks.mjs return    se-vat-return (Q14.73) and the hand-computed cases
//   node autobuild/steps/t14s-checks.mjs invoice   pack.json: invoice rules, formats, defaults (Q14.74)
//   node autobuild/steps/t14s-checks.mjs sources [eu:<topic> | se:<topic> ...]
//                                                  sources, version and checkedOn (all topics of both packs, or only those named)
//   node autobuild/steps/t14s-checks.mjs schema    the JSON Schema (ajv 2020) on the raw eu, and on the raw and resolved se once it exists
//   node autobuild/steps/t14s-checks.mjs sound     validatePack, the JSON Schema and the registry on both packs (Q14.75)
//   node autobuild/steps/t14s-checks.mjs titles <tax|return>
//                                                  test titles of .tmp/t14s-se.json (vitest JSON of test/packs/se.test.ts)
//   node autobuild/steps/t14s-checks.mjs verified <step id>
//                                                  .tmp/<step>-verify.log ends "exit 0 in <n> s" and the report says "Verify: exit 0 in <n> s"
//   node autobuild/steps/t14s-checks.mjs surface   public surface unchanged, changed paths, no importer, nothing for deployment
//   node autobuild/steps/t14s-checks.mjs kc2       KC2 from .tmp/t14s-kc2.json (vitest JSON of test/packs/se.test.ts): every title shape, >= 100 tests
//   node autobuild/steps/t14s-checks.mjs docs      the added document lines of Q14.77 (T14SS09)
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(new URL('../..', import.meta.url).pathname);
const [cmd] = process.argv.slice(2);
const bad = [];
const fail = (m) => bad.push(m);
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
const eq = (got, want, what) => {
  if (!same(got, want)) fail(`${what}: got ${canon(got)}, want ${canon(want)}`);
};
const text = (v) => typeof v === 'string' && v.trim() !== '';
const svEn = (map, what) => {
  if (!map || !text(map.en) || !text(map.sv)) fail(`${what}: needs non-empty "en" and "sv"`);
};

/** The commit the track started from (T14C's head plus chain C's start commit). */
const BASE = '4786b90a1fca6abf197d15ee352be0482f22b91b';
const DAY = '2026-12-08'; // the day `starter.ts` of @erp/tax was read (STARTER_CHECKED_ON)

const SALES = ['S25', 'S12', 'S6', 'Z', 'E', 'AE', 'K', 'G', 'O'];
const APPLIES = { S25: 'both', S12: 'both', S6: 'both', Z: 'both', E: 'both', AE: 'sales', K: 'sales', G: 'sales', O: 'sales' };
const RC = { 25: 'standard', 12: 'reduced', 6: 'reduced2' };
const PURCHASE = {};
for (const [prefix, kind, rates] of [
  ['PEG', 'eu_goods', [25, 12, 6]],
  ['PES', 'eu_services', [25, 12, 6]],
  ['PNS', 'non_eu_services', [25, 12, 6]],
  ['PRG', 'domestic_reverse_goods', [25]],
  ['PRS', 'domestic_reverse_services', [25]],
  ['PIM', 'import', [25, 12, 6]],
]) {
  for (const r of rates) PURCHASE[`${prefix}${r}`] = { kind, rateClass: RC[r] };
}
const ALL_CODES = [...SALES, ...Object.keys(PURCHASE)];
const EXEMPTIONS = {
  'VATEX-EU-132': ['E'],
  'VATEX-EU-AE': ['AE'],
  'VATEX-EU-IC': ['K'],
  'VATEX-EU-G': ['G'],
  'VATEX-EU-O': ['O'],
};
/** The boxes in the order of form SKV 4700 (sections A, B, C, D, H, I, E, F, G). */
const BOXES = ['05', '10', '11', '12', '20', '21', '22', '23', '24', '30', '31', '32', '50', '60', '61', '62', '35', '36', '39', '40', '42', '48', '49'];
const FOOD_CUT = ['2026-04-01', '2028-01-01']; // Sweden's temporary food VAT cut: a re-coding of products, no row of S12 or S6
const ABBR = { standard: 'STD', reduced: 'RED', reduced2: 'RED2', super_reduced: 'SRED', parking: 'PARK' };
/** Account kinds each role may map to (part 18 4.1; the role_kind rule of T18L's checkChart). */
const ROLE_KINDS = {
  receivables: ['asset'], bank: ['asset'], card: ['asset'], cash: ['asset'], other_payment: ['asset'],
  sales_goods: ['income'], sales_services: ['income'], sales_goods_eu: ['income'], sales_services_eu: ['income'],
  sales_export: ['income'], sales_exempt: ['income'], output_vat: ['liability'], input_vat: ['asset', 'liability'],
  vat_settlement: ['liability', 'asset'], fx_gain: ['income'], fx_loss: ['expense'], rounding: ['expense', 'income'],
  retained_earnings: ['equity'], year_result: ['equity'], opening_balance: ['equity'], inventory: ['asset'],
  cogs: ['expense'], stock_adjustment: ['expense'], payables: ['liability'], purchases_goods: ['expense'],
  purchases_services: ['expense'], grni: ['liability'], purchase_variance: ['expense'],
};
const ROLE_LINES = {
  receivables: 'bs.assets.receivables', bank: 'bs.assets.cash', cash: 'bs.assets.cash',
  sales_goods: 'pl.revenue', sales_services: 'pl.revenue', sales_goods_eu: 'pl.revenue',
  sales_services_eu: 'pl.revenue', sales_export: 'pl.revenue', sales_exempt: 'pl.revenue',
  output_vat: 'bs.vat.output', input_vat: 'bs.vat.input', vat_settlement: 'bs.vat.settlement',
  retained_earnings: 'bs.equity.retained', year_result: 'bs.equity.result',
  inventory: 'bs.assets.inventory', cogs: 'pl.goods', purchases_goods: 'pl.goods', payables: 'bs.liabilities.payables',
};
/** Design P6's conditions widened to the chosen code's category (a chosen K, G or AE answers reason 'chosen'). */
const EU_MENTIONS = [
  ['eu-reverse-charge', { any: [{ fact: 'reasons', has: 'reverse_charge' }, { fact: 'categories', has: 'AE' }] }],
  ['eu-intra-goods', { any: [{ fact: 'reasons', has: 'intra_eu_goods' }, { fact: 'categories', has: 'K' }] }],
  ['eu-export', { any: [{ fact: 'reasons', has: 'export' }, { fact: 'categories', has: 'G' }] }],
  ['eu-oss', { fact: 'reasons', has: 'oss' }],
];
const EXPORTS_35 = ['ACCOUNT_KINDS', 'ACCOUNT_ROLE_KEYS', 'EINVOICE_FORMATS', 'ENGINES', 'EXPORT_FORMATS', 'FACT_KEYS', 'NUMBER_TOKENS', 'PACKS', 'PACK_FORMAT', 'PACK_ISSUE_CODES', 'PROVIDERS', 'PURCHASE_KINDS', 'PackRegistryError', 'RATE_CLASSES', 'REGIMES', 'REPORT_LINE_KEYS', 'REPORT_LINE_KINDS', 'TAX_REASONS', 'US_REGIONS', 'VAT_ROLES', 'createRegistry', 'defaultsOf', 'evaluateCondition', 'evaluateTaxReport', 'findTaxCode', 'form1099Threshold', 'legalMentions', 'listPacks', 'nexusRule', 'packFor', 'rateOn', 'reportOf', 'resolvePack', 'taxCodesOn', 'validatePack'];

function finish(okLine) {
  if (bad.length) {
    for (const b of bad.slice(0, 60)) console.error(`t14s ${cmd}: ${b}`);
    if (bad.length > 60) console.error(`t14s ${cmd}: ... and ${bad.length - 60} more`);
    process.exit(1);
  }
  console.log(`t14s ${cmd}: ${okLine}`);
}

function stop(message) {
  console.error(`t14s ${cmd}: ${message}`);
  process.exit(1);
}

function isDeepFrozen(v) {
  if (typeof v !== 'object' || v === null) return true;
  if (!Object.isFrozen(v)) return false;
  return Object.values(v).every(isDeepFrozen);
}

async function modules() {
  const m = await load('packages/country-packs/src/index.ts');
  const tax = await load('packages/tax/src/index.ts');
  return { m, tax };
}

function rawPack(m, id) {
  const p = Array.isArray(m.PACKS) ? m.PACKS.find((x) => x && x.id === id) : undefined;
  if (!p) stop(`PACKS (packages/country-packs/src/registry.ts) has no entry with id "${id}"`);
  return p;
}

function resolvedSe(m) {
  const a = m.packFor('SE');
  if (!a || a.ok !== true || !a.pack || a.pack.id !== 'se') stop(`packFor('SE') answers ${canon(a)}, want the se pack`);
  return a.pack;
}

const issueList = (issues) => issues.map((i) => `${i.path} ${i.code}`).join(', ');
function noIssues(m, data, what) {
  let issues;
  try {
    issues = m.validatePack(data);
  } catch (e) {
    fail(`validatePack(${what}) throws ${e}`);
    return;
  }
  if (issues.length) fail(`validatePack(${what}) answers ${issues.length} issue(s): ${issueList(issues).slice(0, 600)}`);
}

// ---------------------------------------------------------------- eu

async function checkEu() {
  const { m, tax } = await modules();
  const eu = rawPack(m, 'eu');
  noIssues(m, eu, 'the eu entry of PACKS');
  eq([eu.format, eu.id, eu.kind], [1, 'eu', 'layer'], 'eu format, id, kind');
  eq([...(eu.countries || [])].sort(), [...tax.EU_COUNTRIES], 'eu countries (the 27 of EU_COUNTRIES, Greece as GR)');
  if (eu.extends !== undefined) fail('the eu layer extends nothing: no "extends" member');
  svEn(eu.name, 'eu name');
  const t = eu.tax || {};
  eq(t.regime, 'eu_vat', 'eu tax.regime');
  if (t.codes !== undefined) fail('eu tax.codes: the layer defines no tax codes (T14SS01 brief); OSS codes are synthesized by findTaxCode');
  for (const k of ['exemptions', 'taxClasses']) if (t[k] !== undefined) fail(`eu tax.${k}: not part of the layer`);
  const foreign = Array.isArray(t.foreign) ? t.foreign : [];
  for (const f of foreign) {
    if (!Object.hasOwn(ABBR, f.rateClass)) fail(`eu foreign ${f.country} ${f.rateClass}: rate class must be standard, reduced, reduced2, super_reduced or parking`);
    let r = null;
    try {
      r = m.rateOn({ rates: f.rates }, DAY);
    } catch (e) {
      fail(`eu foreign ${f.country} ${f.rateClass}: rateOn throws ${e}`);
    }
    if (r === null) fail(`eu foreign ${f.country} ${f.rateClass}: no rate on ${DAY}`);
  }
  for (const cc of tax.EU_COUNTRIES) {
    const own = foreign.filter((f) => f.country === cc);
    const std = own.find((f) => f.rateClass === 'standard');
    const starter = tax.starterCodes(cc).find((c) => c.category === 'S' && c.rateClass === 'standard');
    if (!std) {
      fail(`eu foreign: ${cc} has no standard entry`);
      continue;
    }
    const want = m.rateOn({ rates: starter.rates }, DAY);
    const got = m.rateOn({ rates: std.rates }, DAY);
    if (got !== want) fail(`eu foreign ${cc} standard on ${DAY}: ${got}, starterCodes('${cc}') says ${want}`);
    if (cc !== 'DK' && !own.some((f) => f.rateClass === 'reduced')) fail(`eu foreign: ${cc} has no reduced entry (every member state but DK has a reduced rate)`);
    if (cc === 'DK' && own.length !== 1) fail('eu foreign: DK has only the standard rate');
    const today = own.map((f) => m.rateOn({ rates: f.rates }, DAY));
    if (new Set(today).size !== today.length) fail(`eu foreign ${cc}: two rate classes share a rate on ${DAY} (${today.join(', ')}); a rate goes into one class only`);
    for (const f of own) {
      const r = Number(m.rateOn({ rates: f.rates }, DAY));
      if (f.rateClass !== 'standard' && !(r < Number(got))) fail(`eu foreign ${cc} ${f.rateClass} ${r} is not below the standard ${got}`);
      if (f.rateClass === 'super_reduced' && !(r < 5)) fail(`eu foreign ${cc} super_reduced ${r} is not below 5`);
      if (f.rateClass === 'parking' && !(r >= 12)) fail(`eu foreign ${cc} parking ${r} is below 12`);
    }
  }
  const reports = Array.isArray(eu.reports) ? eu.reports : [];
  eq(reports.map((r) => [r.id, r.kind]), [['ec-sales-list', 'ec_sales_list']], 'eu reports');
  if (reports[0]) svEn(reports[0].name, 'ec-sales-list name');
  eq(Object.keys(eu.invoice || {}), ['legalMentions'], 'eu invoice members');
  const mentions = (eu.invoice && eu.invoice.legalMentions) || [];
  eq(mentions.map((x) => [x.id, x.when]), EU_MENTIONS, 'eu legal mentions (ids, order and conditions: design P6 widened to the chosen category)');
  for (const x of mentions) svEn(x.text, `eu mention ${x.id} text`);
  const topics = (eu.sources || []).map((s) => s.topic);
  for (const want of ['EU VAT rates', 'EU legal mentions']) if (!topics.includes(want)) fail(`eu sources lack the topic "${want}"`);
  // The registry: the layer resolves, is never answered by packFor, and is frozen.
  const r = m.resolvePack('eu');
  if (!r || r.kind !== 'layer') fail("resolvePack('eu') is not the layer");
  else if (!isDeepFrozen(r)) fail("resolvePack('eu') is not deeply frozen");
  if (!Object.isFrozen(m.PACKS) || !m.PACKS.every(isDeepFrozen)) fail('PACKS and each entry must be deeply frozen');
  for (const cc of tax.EU_COUNTRIES) {
    if (cc === 'SE') continue;
    eq(m.packFor(cc), { ok: false, reason: 'no_pack' }, `packFor('${cc}')`);
  }
  // Design note of T14C: a country pack may name a code only its layer defines (validated after the merge).
  const layer = structuredClone(eu);
  layer.tax.codes = [{ code: 'EUX', name: { en: 'Layer code' }, category: 'K', rateClass: 'none', appliesTo: 'sales', exemptionCode: 'VATEX-EU-IC', rates: [{ validFrom: '2000-01-01', rate: '0' }] }];
  const country = (sales) => ({
    format: 1, id: 'fi', kind: 'country', extends: ['eu'], countries: ['FI'], version: '2026-12-21', checkedOn: '2026-12-21',
    name: { en: 'Test country' }, sources: [{ topic: 'test', source: 't14s-checks', readOn: '2026-12-21' }],
    tax: { regime: 'eu_vat', engine: 'pack', codes: [{ code: 'S1', name: { en: 'Standard' }, category: 'S', rateClass: 'standard', appliesTo: 'both', rates: [{ validFrom: '2000-01-01', rate: '25.5' }] }], registrationSchemes: ['vat'], defaults: { sales } },
  });
  try {
    const reg = m.createRegistry([layer, country('EUX')]);
    const fi = reg.resolvePack('fi');
    if (!fi || !fi.tax.codes.some((c) => c.code === 'EUX')) fail('a country pack extending a layer with code EUX does not get EUX');
    else noIssues(m, fi, 'the resolved test pack naming the layer code EUX');
    if (!m.validatePack(country('EUX')).some((i) => i.code === 'unknown_tax_code')) fail('validatePack of the unresolved test pack should answer unknown_tax_code for EUX (it validates one pack alone)');
  } catch (e) {
    fail(`createRegistry refuses a country pack naming its layer's code: ${e}`);
  }
  let refused = null;
  try {
    m.createRegistry([layer, country('NOPE')]);
  } catch (e) {
    refused = e;
  }
  if (!(refused instanceof m.PackRegistryError) || !refused.issues.some((i) => i.code === 'unknown_tax_code')) fail('createRegistry must refuse a code neither the pack nor its layer defines (unknown_tax_code)');
  finish(`eu layer: 27 states, ${foreign.length} foreign entries, 4 mentions, ec-sales-list`);
}

// ---------------------------------------------------------------- tax

async function checkTax() {
  const { m, tax } = await modules();
  const se = rawPack(m, 'se');
  eq([se.format, se.id, se.kind, se.countries, se.extends], [1, 'se', 'country', ['SE'], ['eu']], 'se format, id, kind, countries, extends');
  svEn(se.name, 'se name');
  const t = se.tax;
  if (!t) stop('the se entry of PACKS has no tax section (packages/country-packs/packs/se/tax.json)');
  eq([t.regime, t.engine, t.provider, t.registrationSchemes], ['eu_vat', 'pack', undefined, ['vat', 'oss']], 'se tax regime, engine, provider, schemes');
  eq(t.defaults, { sales: 'S25', purchases: 'S25' }, 'se tax.defaults');
  if (t.foreign !== undefined) fail('se tax.json holds no foreign rates (they come from the eu layer)');
  const codes = Array.isArray(t.codes) ? t.codes : [];
  eq(codes.map((c) => c.code).sort(), [...ALL_CODES].sort(), 'se tax codes (9 sales codes and the 14 purchase codes of part 17 D16)');
  noIssues(m, se, 'the se entry of PACKS alone (it names only its own codes)');
  for (const code of ['S12', 'S6']) {
    const c = codes.find((x) => x.code === code);
    for (const r of (c && c.rates) || []) if (r.validFrom >= FOOD_CUT[0] && r.validFrom <= FOOD_CUT[1]) fail(`se ${code} has a row from ${r.validFrom}: the food VAT cut is a re-coding of products, not a rate row of ${code}`);
  }
  const byCode = new Map(codes.map((c) => [c.code, c]));
  for (const s of tax.starterCodes('SE')) {
    const c = byCode.get(s.code);
    if (!c) continue;
    eq([c.category, c.rateClass, c.exemptionCode], [s.category, s.rateClass, s.exemptionCode], `se ${s.code} category, rate class, exemption code (as starterCodes('SE'))`);
    const want = m.rateOn({ rates: s.rates }, DAY);
    const got = m.rateOn(c, DAY);
    if (got !== want) fail(`se ${s.code} on ${DAY}: ${got}, starterCodes('SE') says ${want}`);
    if (s.exemptionText) svEn(c.exemptionText, `se ${s.code} exemptionText`);
  }
  for (const code of SALES) {
    const c = byCode.get(code);
    if (!c) continue;
    if (c.appliesTo !== APPLIES[code]) fail(`se ${code} appliesTo ${c.appliesTo}, want ${APPLIES[code]}`);
    if (c.purchaseKind !== undefined) fail(`se ${code} has a purchaseKind`);
    svEn(c.name, `se ${code} name`);
  }
  for (const [code, want] of Object.entries(PURCHASE)) {
    const c = byCode.get(code);
    if (!c) continue;
    eq([c.category, c.rateClass, c.appliesTo, c.exemptionCode, c.purchaseKind], ['AE', want.rateClass, 'purchases', 'VATEX-EU-AE', want.kind], `se ${code}`);
    if (m.rateOn(c, DAY) !== '0') fail(`se ${code} rate on ${DAY} is ${m.rateOn(c, DAY)}, want 0`);
    svEn(c.name, `se ${code} name`);
  }
  const ex = Array.isArray(t.exemptions) ? t.exemptions : [];
  for (const [code, cats] of Object.entries(EXEMPTIONS)) {
    if (!ex.some((e) => e.exemptionCode === code && same([...e.categories].sort(), cats))) fail(`se tax.exemptions lacks ${code} for ${cats.join(',')}`);
  }
  for (const e of ex) svEn(e.text, `se exemption ${e.id} text`);
  // Resolved through the registry: the layer's rates for OSS, the own codes for determineTax.
  const r = resolvedSe(m);
  noIssues(m, r, "packFor('SE').pack");
  eq([...new Set((r.tax.foreign || []).map((f) => f.country))].sort(), tax.EU_COUNTRIES.filter((c) => c !== 'SE'), 'resolved se foreign countries');
  eq(m.taxCodesOn(r, DAY, 'sales').map((c) => c.code).sort(), [...SALES].sort(), `taxCodesOn(se, ${DAY}, 'sales')`);
  eq(m.taxCodesOn(r, DAY, 'purchases').map((c) => c.code).sort(), ['S25', 'S12', 'S6', 'Z', 'E', ...Object.keys(PURCHASE)].sort(), `taxCodesOn(se, ${DAY}, 'purchases')`);
  const find = m.findTaxCode(r, DAY);
  for (const f of r.tax.foreign || []) {
    const got = find(f.country, { rateClass: f.rateClass });
    const want = [`OSS_${f.country}_${ABBR[f.rateClass]}`, m.rateOn({ rates: f.rates }, DAY), 'S', f.country, `se:OSS_${f.country}_${ABBR[f.rateClass]}`];
    eq(got && [got.code, got.rate, got.category, got.country, got.id], want, `findTaxCode(se)('${f.country}', ${f.rateClass})`);
  }
  const own = [[{ rateClass: 'standard' }, 'S25'], [{ rateClass: 'reduced' }, 'S12'], [{ rateClass: 'reduced2' }, 'S6'], [{ category: 'Z' }, 'Z'], [{ category: 'E' }, 'E'], [{ category: 'AE' }, 'AE'], [{ category: 'K' }, 'K'], [{ category: 'G' }, 'G'], [{ category: 'O' }, 'O']];
  for (const [by, code] of own) {
    const got = find('SE', by);
    eq(got && [got.code, got.id], [code, `se:${code}`], `findTaxCode(se)('SE', ${canon(by)})`);
  }
  const seller = { country: 'SE', registrations: [{ country: 'SE', scheme: 'vat' }, { country: 'SE', scheme: 'oss' }] };
  const chosen = (by) => find('SE', by);
  const det = (buyer, supply, by) => {
    const res = tax.determineTax({ seller, buyer, supply, chosen: chosen(by), find });
    return res.ok ? [res.reason, res.code.code, res.code.rate] : [res.issue];
  };
  const deReduced = (r.tax.foreign || []).find((f) => f.country === 'FR' && f.rateClass === 'reduced');
  eq(det({ country: 'SE', vatNumber: null, vatValid: null }, 'goods', { rateClass: 'standard' }), ['domestic', 'S25', '25'], 'determineTax domestic');
  eq(det({ country: 'DE', vatNumber: null, vatValid: null }, 'goods', { rateClass: 'standard' }), ['oss', 'OSS_DE_STD', '19'], 'determineTax OSS to a consumer in DE');
  eq(det({ country: 'FR', vatNumber: null, vatValid: null }, 'goods', { rateClass: 'reduced' }), ['oss', 'OSS_FR_RED', deReduced ? m.rateOn({ rates: deReduced.rates }, DAY) : 'missing'], 'determineTax OSS reduced to FR');
  eq(det({ country: 'DE', vatNumber: 'DE123456789', vatValid: true }, 'goods', { rateClass: 'standard' }), ['intra_eu_goods', 'K', '0'], 'determineTax intra-EU goods');
  eq(det({ country: 'DE', vatNumber: 'DE123456789', vatValid: true }, 'services', { rateClass: 'standard' }), ['reverse_charge', 'AE', '0'], 'determineTax EU services reverse charge');
  eq(det({ country: 'US', vatNumber: null, vatValid: null }, 'goods', { rateClass: 'standard' }), ['export', 'G', '0'], 'determineTax export');
  eq(det({ country: 'US', vatNumber: 'US-12-3456789', vatValid: null }, 'services', { rateClass: 'standard' }), ['outside_scope', 'O', '0'], 'determineTax services outside the EU');
  finish(`se tax: ${codes.length} codes, ${(r.tax.foreign || []).length} OSS lookups`);
}

// ---------------------------------------------------------------- chart

async function checkChart() {
  const { m } = await modules();
  const se = rawPack(m, 'se');
  const c = se.chart;
  if (!c) stop('the se entry of PACKS has no chart (packages/country-packs/packs/se/chart.json)');
  noIssues(m, se, 'the se entry of PACKS');
  noIssues(m, resolvedSe(m), "packFor('SE').pack");
  eq([c.id, c.statementLayout], ['se-bas', 'by_nature'], 'chart id and statementLayout');
  svEn(c.name, 'chart name');
  const accounts = Array.isArray(c.accounts) ? c.accounts : [];
  if (accounts.length < 80 || accounts.length > 110) fail(`chart has ${accounts.length} accounts, want about 90 (80 to 110)`);
  const byNumber = new Map();
  for (const a of accounts) {
    if (!/^[1-8][0-9]{3}$/.test(a.number)) fail(`account ${a.number}: a four-digit BAS number of classes 1 to 8`);
    byNumber.set(a.number, a);
    svEn(a.name, `account ${a.number} name`);
    if (a.name && a.name.sv === a.name.en) fail(`account ${a.number}: Swedish and English names are equal`);
    if (!/^[0-9]{4}$/.test(a.sruCode || '')) fail(`account ${a.number}: sruCode must be four digits`);
    if (a.taxCode !== undefined && !ALL_CODES.includes(a.taxCode)) fail(`account ${a.number}: taxCode ${a.taxCode} is not a code of the pack`);
  }
  if (byNumber.has('8999')) fail('account 8999: leave it out (the year result is booked on the year_result role)');
  const roles = c.roles || {};
  eq(Object.keys(roles).sort(), Object.keys(ROLE_KINDS).sort(), 'chart roles (every role of ACCOUNT_ROLE_KEYS)');
  for (const [role, kinds] of Object.entries(ROLE_KINDS)) {
    const a = byNumber.get(roles[role]);
    if (!a) continue;
    if (!kinds.includes(a.kind)) fail(`role ${role} -> ${a.number} of kind ${a.kind}, want ${kinds.join(' or ')}`);
    if (ROLE_LINES[role] && a.reportLine !== ROLE_LINES[role]) fail(`role ${role} -> ${a.number} on ${a.reportLine}, want ${ROLE_LINES[role]}`);
  }
  const ta = c.taxAccounts || {};
  eq(Object.keys(ta).sort(), [...ALL_CODES].sort(), 'chart taxAccounts keys (every sales and purchase code)');
  const line = (n) => byNumber.get(n)?.reportLine;
  const side = (code, member, want) => {
    const n = ta[code]?.[member];
    if (!n) fail(`taxAccounts.${code}.${member} is missing`);
    else if (line(n) !== want) fail(`taxAccounts.${code}.${member} -> ${n} on ${line(n)}, want ${want}`);
    return n;
  };
  const outs = ['S25', 'S12', 'S6'].map((code) => {
    side(code, 'input', 'bs.vat.input');
    return side(code, 'output', 'bs.vat.output');
  });
  if (new Set(outs).size !== 3) fail('S25, S12 and S6 need three different output VAT accounts');
  if (ta.S25 && roles.output_vat !== ta.S25.output) fail('role output_vat must be the output account of S25');
  if (ta.S25 && roles.input_vat !== ta.S25.input) fail('role input_vat must be the input account of S25');
  for (const code of Object.keys(PURCHASE)) {
    side(code, 'reverseOutput', 'bs.vat.output');
    side(code, 'reverseInput', 'bs.vat.input');
    for (const k of ['output', 'input']) if (ta[code]?.[k] !== undefined) fail(`taxAccounts.${code}.${k}: a self-assessed code books reverseOutput and reverseInput only`);
  }
  for (const prefix of ['PEG', 'PES', 'PNS', 'PIM']) {
    const set = new Set([25, 12, 6].map((r) => ta[`${prefix}${r}`]?.reverseOutput));
    if (set.size !== 3) fail(`${prefix}25, ${prefix}12 and ${prefix}6 need three different reverseOutput accounts (one per rate)`);
  }
  for (const code of ['Z', 'E', 'AE', 'K', 'G', 'O']) eq(ta[code], {}, `taxAccounts.${code} (no VAT is booked)`);
  // One-stop shop: one output VAT account and one sales account for every OSS_* code (T18L books them there).
  const ossVat = accounts.filter((a) => a.reportLine === 'bs.vat.output' && a.kind === 'liability' && /\bOSS\b/.test(a.name?.en || ''));
  if (ossVat.length !== 1) fail(`chart needs exactly one output VAT account for one-stop-shop sales (bs.vat.output, liability, "OSS" in its English name); found ${ossVat.length}`);
  else if (outs.includes(ossVat[0].number)) fail(`the OSS output VAT account ${ossVat[0].number} is also the output account of a Swedish code`);
  const ossSales = accounts.filter((a) => a.reportLine === 'pl.revenue' && a.kind === 'income' && /\bOSS\b/.test(a.name?.en || ''));
  if (ossSales.length !== 1) fail(`chart needs exactly one sales account for one-stop-shop sales (pl.revenue, income, "OSS" in its English name); found ${ossSales.length}`);
  // classReportLines: the report line and kind of an imported account by its number prefix (T18S).
  const crl = Array.isArray(c.classReportLines) ? c.classReportLines : [];
  const prefixes = new Set();
  for (const x of crl) {
    if (!/^[1-8][0-9]{0,3}$/.test(x.prefix)) fail(`classReportLines prefix ${x.prefix}: one to four digits, classes 1 to 8`);
    if (prefixes.has(x.prefix)) fail(`classReportLines prefix ${x.prefix} repeats`);
    prefixes.add(x.prefix);
  }
  const longest = (n) => crl.filter((x) => n.startsWith(x.prefix)).sort((a, b) => b.prefix.length - a.prefix.length)[0];
  for (const a of accounts) {
    const x = longest(a.number);
    if (!x) fail(`account ${a.number}: no classReportLines prefix matches it`);
    else if (x.kind !== a.kind || x.reportLine !== a.reportLine) fail(`account ${a.number} (${a.kind}, ${a.reportLine}) differs from its prefix ${x.prefix} (${x.kind}, ${x.reportLine})`);
  }
  const groups = [];
  for (let g = 10; g <= 84; g++) groups.push(String(g));
  groups.push('88', '89');
  for (const g of groups) if (!crl.some((x) => x.prefix.length <= 2 && g.startsWith(x.prefix))) fail(`classReportLines: no one- or two-digit prefix covers BAS group ${g}`);
  finish(`se-bas: ${accounts.length} accounts, ${crl.length} class prefixes, 28 roles, ${Object.keys(ta).length} tax codes mapped`);
}

// ---------------------------------------------------------------- return

const F = (role, amount, category, rateClass, purchaseKind = null) => ({ taxCode: 'X', category, rateClass, purchaseKind, role, amount });
const SELF_KINDS = ['eu_goods', 'eu_services', 'non_eu_services', 'domestic_reverse_goods', 'domestic_reverse_services'];

async function checkReturn() {
  const { m } = await modules();
  const se = rawPack(m, 'se');
  const r = resolvedSe(m);
  noIssues(m, se, 'the se entry of PACKS');
  noIssues(m, r, "packFor('SE').pack");
  const own = (Array.isArray(se.reports) ? se.reports : []).map((x) => [x.id, x.kind]);
  eq(own, [['se-vat-return', 'tax_return']], 'se reports (packs/se/reports.json)');
  eq((r.reports || []).map((x) => x.id).sort(), ['ec-sales-list', 'se-vat-return'], 'resolved se reports');
  const def = m.reportOf(r, 'se-vat-return');
  if (!def) stop("reportOf(se, 'se-vat-return') is null");
  eq([def.kind, def.periods, def.rounding], ['tax_return', ['month', 'quarter', 'year'], 'whole_units_toward_zero'], 'se-vat-return kind, periods, rounding');
  svEn(def.name, 'se-vat-return name');
  eq(def.boxes.map((b) => b.box), BOXES, 'se-vat-return boxes (SKV 4700 numbers, in the order of the form)');
  for (const b of def.boxes) svEn(b.label, `box ${b.box} label`);
  const b49 = def.boxes.find((b) => b.box === '49');
  eq(b49 && b49.formula && [[...b49.formula.add].sort(), b49.formula.subtract], [['10', '11', '12', '30', '31', '32', '60', '61', '62'], ['48']], 'box 49 formula');
  for (const b of def.boxes) if (b.box !== '49' && !b.sum) fail(`box ${b.box} must be a sum box`);
  const run = (figures) => {
    const out = {};
    for (const line of m.evaluateTaxReport(def, figures, 'SEK')) out[line.box] = line.amount;
    return out;
  };
  const expect = (what, figures, nonZero) => {
    let got;
    try {
      got = run(figures);
    } catch (e) {
      fail(`${what}: evaluateTaxReport throws ${e}`);
      return;
    }
    const want = Object.fromEntries(BOXES.map((b) => [b, nonZero[b] ?? 0]));
    eq(got, want, what);
  };
  // One figure at a time: where design part 18 4.1 and part 17 D24 put it (credit-positive sales, debit-positive purchases).
  const classes = [['standard', '10', '30', '60'], ['reduced', '11', '31', '61'], ['reduced2', '12', '32', '62']];
  for (const [rc, own, self, imp] of classes) {
    expect(`sales_base S ${rc}`, [F('sales_base', -100000, 'S', rc)], { '05': 100000 });
    expect(`sales_tax S ${rc}`, [F('sales_tax', -25000, 'S', rc)], { [own]: 25000, 49: 25000 });
    for (const k of SELF_KINDS) expect(`sales_tax AE ${rc} ${k} (self-assessed output VAT)`, [F('sales_tax', -25000, 'AE', rc, k)], { [self]: 25000, 49: 25000 });
    expect(`sales_tax AE ${rc} import`, [F('sales_tax', -25000, 'AE', rc, 'import')], { [imp]: 25000, 49: 25000 });
  }
  const bases = [['eu_goods', '20'], ['eu_services', '21'], ['non_eu_services', '22'], ['domestic_reverse_goods', '23'], ['domestic_reverse_services', '24'], ['import', '50']];
  for (const [k, box] of bases) expect(`purchase_base AE ${k}`, [F('purchase_base', 100000, 'AE', 'standard', k)], { [box]: 100000 });
  for (const [cat, box] of [['K', '35'], ['G', '36'], ['AE', '39'], ['O', '40'], ['E', '42'], ['Z', '42']]) {
    expect(`sales_base ${cat}`, [F('sales_base', -100000, cat, cat === 'Z' ? 'zero' : 'none')], { [box]: 100000 });
  }
  expect('purchase_base S standard (a domestic purchase: no box)', [F('purchase_base', 100000, 'S', 'standard')], {});
  expect('purchase_tax S standard', [F('purchase_tax', 25000, 'S', 'standard')], { 48: 25000, 49: -25000 });
  expect('purchase_tax AE eu_goods (self-assessed input VAT)', [F('purchase_tax', 25000, 'AE', 'standard', 'eu_goods')], { 48: 25000, 49: -25000 });
  expect('truncation of 05 and 10', [F('sales_base', -100099, 'S', 'standard'), F('sales_tax', -25099, 'S', 'standard')], { '05': 100000, 10: 25000, 49: 25000 });
  expect('a credit note lowers 05 and 10', [F('sales_base', -100000, 'S', 'standard'), F('sales_base', 40000, 'S', 'standard'), F('sales_tax', -25000, 'S', 'standard'), F('sales_tax', 10000, 'S', 'standard')], { '05': 60000, 10: 15000, 49: 15000 });
  // Every code of the pack lands in a box.
  for (const code of se.tax.codes) {
    const kind = code.purchaseKind ?? null;
    if (kind === null) {
      const g = run([F('sales_base', -100, code.category, code.rateClass)]);
      if (!BOXES.some((b) => b !== '49' && g[b] !== 0)) fail(`sales_base of ${code.code} lands in no box`);
      if (code.category === 'S') {
        const tx = run([F('sales_tax', -10000, 'S', code.rateClass)]);
        if (!['10', '11', '12'].some((b) => tx[b] === 10000)) fail(`sales_tax of ${code.code} lands in none of 10 to 12`);
      }
    } else {
      const base = run([F('purchase_base', 10000, 'AE', code.rateClass, kind)]);
      if (!['20', '21', '22', '23', '24', '50'].some((b) => base[b] === 10000)) fail(`purchase_base of ${code.code} lands in none of 20 to 24, 50`);
      const out = run([F('sales_tax', -10000, 'AE', code.rateClass, kind)]);
      if (!['30', '31', '32', '60', '61', '62'].some((b) => out[b] === 10000)) fail(`self-assessed output VAT of ${code.code} lands in none of 30 to 32, 60 to 62`);
    }
  }
  // The hand-computed cases of test/packs/se-return-cases.ts.
  const file = 'packages/country-packs/test/packs/se-return-cases.ts';
  if (!existsSync(join(root, file))) stop(`${file} is missing`);
  const { SE_RETURN_CASES: cases } = await load(file);
  if (!Array.isArray(cases) || cases.length < 40) fail(`SE_RETURN_CASES has ${Array.isArray(cases) ? cases.length : 'no'} cases, want at least 40`);
  const list = Array.isArray(cases) ? cases : [];
  if (new Set(list.map((x) => x.name)).size !== list.length) fail('SE_RETURN_CASES names repeat');
  for (const x of list) if (typeof x.name !== 'string' || x.name.length === 0 || x.name.length > 40) fail(`case name "${x.name}": 1 to 40 characters (vitest shortens longer titles)`);
  const seen = new Set();
  let refund = false;
  let creditNote = false;
  let truncation = 0;
  for (const x of list) {
    const got = run(x.figures);
    const want = Object.fromEntries(BOXES.map((b) => [b, x.expected?.[b] ?? 0]));
    for (const b of Object.keys(x.expected || {})) if (!BOXES.includes(b)) fail(`case "${x.name}": unknown box ${b}`);
    if (!same(got, want)) fail(`case "${x.name}": evaluateTaxReport answers ${canon(got)}, the case expects ${canon(want)}`);
    for (const b of BOXES) if (want[b] !== 0) seen.add(b);
    if (want['49'] < 0) refund = true;
    const sb = x.figures.filter((f) => f.role === 'sales_base' || f.role === 'sales_tax');
    if (sb.some((f) => f.amount > 0) && sb.some((f) => f.amount < 0)) creditNote = true;
    if (x.figures.some((f) => f.amount % 100 !== 0)) truncation++;
  }
  for (const b of BOXES) if (!seen.has(b)) fail(`no case gives box ${b} a non-zero amount`);
  if (!refund) fail('no case with box 49 below zero (VAT to get back)');
  if (!creditNote) fail('no case where a credit note lowers a sales box');
  if (truncation < 3) fail(`only ${truncation} cases have amounts that are not whole kronor (want at least 3)`);
  finish(`se-vat-return: ${def.boxes.length} boxes, ${list.length} hand-computed cases`);
}

// ---------------------------------------------------------------- invoice

async function checkInvoice() {
  const { m } = await modules();
  const se = rawPack(m, 'se');
  const r = resolvedSe(m);
  noIssues(m, se, 'the se entry of PACKS');
  noIssues(m, r, "packFor('SE').pack");
  const locale = { language: 'sv', numberLocale: 'sv-SE', dateFormat: 'YYYY-MM-DD', currency: 'SEK', timeZone: 'Europe/Stockholm', weekStart: 1 };
  eq(se.locale, locale, 'se locale');
  eq(se.fiscalYear, { defaultStartMonth: 1, allowedStartMonths: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] }, 'se fiscalYear');
  eq(se.einvoice, { formats: ['peppol-bis-billing-3'], default: 'peppol-bis-billing-3' }, 'se einvoice');
  eq(se.exports, ['sie4'], 'se exports');
  eq(m.defaultsOf(r), { currency: 'SEK', timeZone: 'Europe/Stockholm', fiscalYearStartMonth: 1, locale }, 'defaultsOf(se)');
  const inv = se.invoice;
  if (!inv) stop('the se entry of PACKS has no invoice section (packs/se/pack.json)');
  eq(inv.numbering, { gapFree: true, perEntity: true, perFiscalYear: true, suggestedPattern: 'INV-{ENTITY}-{FY}-{seq:6}', creditNotes: 'same_series' }, 'se invoice numbering');
  eq([...(inv.requiredSellerFields || [])].sort(), ['address', 'legalName', 'registrationNumber', 'vatNumber'], 'se requiredSellerFields');
  const ownIds = (inv.legalMentions || []).map((x) => x.id).sort();
  eq(ownIds, ['se-f-skatt', 'se-reverse-charge'], 'se own legal mentions');
  for (const x of inv.legalMentions || []) svEn(x.text, `se mention ${x.id} text`);
  const fsk = (inv.legalMentions || []).find((x) => x.id === 'se-f-skatt');
  const rc = (inv.legalMentions || []).find((x) => x.id === 'se-reverse-charge');
  eq(fsk && [fsk.when, fsk.text.sv], [{ fact: 'sellerFTax', eq: true }, 'Godkänd för F-skatt'], 'se-f-skatt condition and Swedish text');
  eq(rc && [rc.when, rc.text.sv], [{ any: [{ fact: 'reasons', has: 'reverse_charge' }, { fact: 'categories', has: 'AE' }] }, 'Omvänd betalningsskyldighet'], 'se-reverse-charge condition and Swedish text');
  const bf = inv.requiredBuyerFields || [];
  const facts = (x) => ({ categories: ['S'], reasons: ['domestic'], kind: 'invoice', sellerCountry: 'SE', buyerBusiness: true, buyerEu: false, foreignCurrency: false, sellerFTax: false, ...x });
  const buyerFields = (f) => [...new Set(bf.filter((x) => m.evaluateCondition(x.when, f)).flatMap((x) => x.fields))].sort();
  eq(buyerFields(facts({})), ['address'], 'required buyer fields of a domestic invoice');
  eq(buyerFields(facts({ kind: 'credit_note' })), ['address'], 'required buyer fields of a domestic credit note');
  eq(buyerFields(facts({ categories: ['AE'], reasons: ['reverse_charge'], buyerEu: true })), ['address', 'vatNumber'], 'required buyer fields under reverse charge');
  eq(buyerFields(facts({ categories: ['K'], reasons: ['intra_eu_goods'], buyerEu: true })), ['address', 'vatNumber'], 'required buyer fields of intra-EU goods');
  const ids = (f) => m.legalMentions(r, f).map((x) => x.id).sort();
  eq(ids(facts({})), [], 'mentions of a domestic invoice, no F-tax');
  eq(ids(facts({ sellerFTax: true })), ['se-f-skatt'], 'mentions with F-tax');
  eq(ids(facts({ categories: ['AE'], reasons: ['reverse_charge'], buyerEu: true })), ['eu-reverse-charge', 'se-reverse-charge'], 'mentions of EU reverse charge');
  eq(ids(facts({ categories: ['AE'], reasons: ['chosen'], buyerEu: true })), ['eu-reverse-charge', 'se-reverse-charge'], 'mentions of EU services with AE chosen');
  eq(ids(facts({ categories: ['K'], reasons: ['intra_eu_goods'], buyerEu: true, sellerFTax: true })), ['eu-intra-goods', 'se-f-skatt'], 'mentions of intra-EU goods with F-tax');
  eq(ids(facts({ categories: ['K'], reasons: ['chosen'], buyerEu: true })), ['eu-intra-goods'], 'mentions of intra-EU goods with K chosen');
  eq(ids(facts({ categories: ['G'], reasons: ['export'] })), ['eu-export'], 'mentions of an export');
  eq(ids(facts({ categories: ['G'], reasons: ['chosen'] })), ['eu-export'], 'mentions of an export with G chosen');
  eq(ids(facts({ categories: ['S'], reasons: ['oss'], buyerBusiness: false, buyerEu: true })), ['eu-oss'], 'mentions of an OSS sale');
  eq(ids(facts({ kind: 'credit_note', categories: ['AE'], reasons: ['reverse_charge'], buyerEu: true, sellerFTax: true })), ['eu-reverse-charge', 'se-f-skatt', 'se-reverse-charge'], 'mentions of a reverse-charge credit note with F-tax');
  finish('se invoice rules, formats and defaults');
}

// ---------------------------------------------------------------- sources

async function checkSources() {
  const { m } = await modules();
  const all = {
    eu: ['EU VAT rates', 'EU legal mentions'],
    se: ['Swedish VAT rates', 'Swedish purchase codes', 'BAS chart of accounts', 'SKV 4700 VAT return', 'Swedish invoice rules'],
  };
  // `sources <pack>:<topic> ...` checks only the named topics (a step before T14SS05 has not written them all).
  const named = process.argv.slice(3);
  const want = { eu: [], se: [] };
  if (named.length === 0) Object.assign(want, all);
  for (const n of named) {
    const [id, ...rest] = n.split(':');
    if (!want[id] || !all[id].includes(rest.join(':'))) stop(`unknown topic argument ${n}`);
    want[id].push(rest.join(':'));
  }
  const ids = named.length === 0 ? ['eu', 'se'] : ['eu', 'se'].filter((id) => want[id].length > 0);
  for (const id of ids) {
    const p = rawPack(m, id);
    const src = Array.isArray(p.sources) ? p.sources : [];
    for (const t of want[id]) if (!src.some((s) => s.topic === t)) fail(`${id} sources lack the topic "${t}"`);
    let max = '';
    for (const s of src) {
      if (!text(s.topic) || !text(s.source)) fail(`${id} source ${canon(s)}: topic and source are needed`);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(s.readOn || '')) fail(`${id} source "${s.topic}": readOn must be a day`);
      else if (s.readOn > max) max = s.readOn;
      const memory = typeof s.note === 'string' && s.note.includes('from memory');
      if (!memory && !(typeof s.url === 'string' && s.url.startsWith('https://'))) fail(`${id} source "${s.topic}": an https url of what was read, or a note containing "from memory"`);
      if (memory && s.url !== undefined && !(typeof s.note === 'string' && s.note.length > 'from memory'.length)) fail(`${id} source "${s.topic}": a url beside "from memory" needs the note to say what the url is`);
    }
    if (p.checkedOn !== max) fail(`${id} checkedOn ${p.checkedOn} must be the latest readOn of its sources (${max})`);
    if (!/^\d{4}-\d{2}-\d{2}(\.\d{1,3})?$/.test(p.version || '') || p.version.slice(0, 10) < p.checkedOn) fail(`${id} version ${p.version} must be a day on or after checkedOn ${p.checkedOn}`);
  }
  finish('sources of eu and se');
}

// ---------------------------------------------------------------- schema

async function schemaCheck() {
  const req = createRequire(join(root, 'packages/country-packs/package.json'));
  const A = await import(pathToFileURL(req.resolve('ajv/dist/2020.js')).href);
  const Ajv = A.default.default || A.default;
  const schema = JSON.parse(read('packages/country-packs/schema/country-pack.schema.json'));
  return new Ajv({ strict: true, allErrors: true }).compile(schema);
}

async function checkSchema() {
  const { m } = await modules();
  const check = await schemaCheck();
  const list = [['eu', rawPack(m, 'eu')]];
  if (m.PACKS.some((p) => p && p.id === 'se')) list.push(['se', rawPack(m, 'se')], ['resolved se', resolvedSe(m)]);
  for (const [what, data] of list) if (check(structuredClone(data)) !== true) fail(`the JSON Schema refuses ${what}: ${canon(check.errors).slice(0, 400)}`);
  finish(`the JSON Schema accepts ${list.map(([w]) => w).join(', ')}`);
}

// ---------------------------------------------------------------- sound

async function checkSound() {
  const { m, tax } = await modules();
  eq(m.PACKS.map((p) => p.id), ['eu', 'se'], 'PACKS ids in order');
  const eu = rawPack(m, 'eu');
  const se = rawPack(m, 'se');
  const r = resolvedSe(m);
  const reu = m.resolvePack('eu');
  noIssues(m, eu, 'the eu entry of PACKS');
  noIssues(m, se, 'the se entry of PACKS');
  noIssues(m, r, "packFor('SE').pack");
  if (reu) noIssues(m, reu, "resolvePack('eu')");
  else fail("resolvePack('eu') is null");
  for (const k of ['tax', 'chart', 'reports', 'invoice', 'locale', 'fiscalYear', 'einvoice', 'exports']) if (se[k] === undefined) fail(`the se entry of PACKS lacks ${k}`);
  const check = await schemaCheck();
  for (const [what, data] of [['eu', eu], ['se', se], ['resolved se', r]]) {
    if (check(structuredClone(data)) !== true) fail(`the JSON Schema refuses ${what}: ${canon(check.errors).slice(0, 400)}`);
  }
  try {
    m.createRegistry(m.PACKS);
  } catch (e) {
    fail(`createRegistry(PACKS) throws ${e}`);
  }
  eq(m.listPacks().map((p) => p.id), ['se'], 'listPacks()');
  if (m.resolvePack('se') !== r) fail("resolvePack('se') is not packFor('SE').pack");
  if (!isDeepFrozen(r)) fail("packFor('SE').pack is not deeply frozen");
  for (const cc of tax.EU_COUNTRIES) if (cc !== 'SE') eq(m.packFor(cc), { ok: false, reason: 'no_pack' }, `packFor('${cc}')`);
  eq(m.packFor('se'), { ok: false, reason: 'no_country' }, "packFor('se')");
  if (r.kind !== 'country' || r.extends !== undefined) fail('the resolved se pack is kind country without extends');
  finish('eu and se are sound: validatePack, JSON Schema, registry');
}

// ---------------------------------------------------------------- surface

async function checkSurface() {
  const m = await load('packages/country-packs/src/index.ts');
  const t = await load('packages/country-packs/src/testing.ts');
  eq(Object.keys(m).sort(), EXPORTS_35, 'src/index.ts exports (unchanged by this track)');
  eq(Object.keys(t).sort(), ['FIXTURE_PACKS', 'fixtureRegistry'], 'src/testing.ts exports');
  const p = JSON.parse(read('packages/country-packs/package.json'));
  eq([p.name, p.sideEffects, p.exports, p.dependencies], ['@erp/country-packs', false, { '.': './src/index.ts', './testing': './src/testing.ts' }, { '@erp/money': 'workspace:*', '@erp/tax': 'workspace:*' }], 'packages/country-packs/package.json');
  const changed = new Set();
  const diff = git('diff', '--name-only', BASE, '--', '.', ':!autobuild');
  if (diff.status !== 0) stop(`git diff against ${BASE} failed: ${diff.stderr}`);
  for (const f of diff.stdout.split('\n').filter(Boolean)) changed.add(f);
  for (const f of git('ls-files', '--others', '--exclude-standard', '--', '.', ':!autobuild').stdout.split('\n').filter(Boolean)) changed.add(f);
  const allowed = [
    /^packages\/country-packs\/packs\/(eu|se)\/[a-z-]+\.json$/,
    /^packages\/country-packs\/src\/registry\.ts$/,
    /^packages\/country-packs\/test\/packs\/[A-Za-z0-9.-]+\.ts$/,
    /^packages\/country-packs\/test\/registry-run\.ts$/,
    /^docs\/(DECISIONS|HUMAN_TODO|BUILD_REPORT|ARCHITECTURE|HOWTO|KPI_LOG)\.md$/,
    /^docs\/acceptance\//,
  ];
  for (const f of changed) if (!allowed.some((re) => re.test(f))) fail(`changed outside the track's paths: ${f}`);
  const importers = git('grep', '-n', '-I', '@erp/country-packs', '--', 'apps', 'packages', ':!packages/country-packs');
  if (importers.stdout.trim()) fail(`a package or app imports @erp/country-packs:\n${importers.stdout.trim().slice(0, 400)}`);
  const impure = git('grep', '-n', '-E', 'process\\.env|Date\\.now|Math\\.random|new Date\\(\\)', '--', 'packages/country-packs/src');
  if (impure.stdout.trim()) fail(`packages/country-packs/src reads the environment or the clock:\n${impure.stdout.trim().slice(0, 400)}`);
  if (git('grep', '-n', '-E', 'export \\*', '--', 'packages/country-packs/src').stdout.trim()) fail('packages/country-packs/src has an export *');
  finish(`public surface unchanged; ${changed.size} changed path(s), all the track's; no importer; nothing a deployment reads`);
}

// ---------------------------------------------------------------- titles, kc2

const dayBefore = (day) => {
  const t = new Date(`${day}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() - 1);
  return t.toISOString().slice(0, 10);
};

/** The tests of test/packs/se.test.ts in a vitest JSON report; stops unless all passed, none skipped. */
function seTests(rel) {
  const file = join(root, rel);
  if (!existsSync(file)) stop(`${rel} is missing (run the vitest JSON command of the plan first)`);
  const j = JSON.parse(readFileSync(file, 'utf8'));
  if (j.numFailedTests !== 0 || j.numPendingTests !== 0 || j.numTodoTests !== 0 || j.numFailedTestSuites !== 0) fail(`failed ${j.numFailedTests}, skipped ${j.numPendingTests}, todo ${j.numTodoTests}, failed files ${j.numFailedTestSuites}`);
  const results = j.testResults.filter((f) => f.name.endsWith('/test/packs/se.test.ts'));
  if (results.length !== 1) stop(`the report holds ${results.length} runs of test/packs/se.test.ts, want 1`);
  const tests = results[0].assertionResults;
  if (tests.some((x) => x.status !== 'passed')) fail('a test of se.test.ts did not pass');
  return tests;
}

/**
 * The fixed title shapes of se.test.ts: `rate <code> <day>` twice per rate row of every se code (the
 * day before `validFrom` and `validFrom`), `OSS <CC> <rateClass>` once per foreign entry of the
 * resolved pack; with `return`, every case of SE_RETURN_CASES under its own name.
 */
async function titleProblems(tests, stage) {
  const { m } = await modules();
  const titles = new Set(tests.map((x) => x.title));
  const want = [];
  for (const c of rawPack(m, 'se').tax.codes) for (const r of c.rates || []) want.push(`rate ${c.code} ${dayBefore(r.validFrom)}`, `rate ${c.code} ${r.validFrom}`);
  for (const f of resolvedSe(m).tax.foreign || []) want.push(`OSS ${f.country} ${f.rateClass}`);
  let cases = [];
  if (stage === 'return') {
    ({ SE_RETURN_CASES: cases } = await load('packages/country-packs/test/packs/se-return-cases.ts'));
    for (const x of cases) want.push(x.name);
  }
  for (const t of new Set(want)) if (!titles.has(t)) fail(`se.test.ts has no test titled "${t}"`);
  return { wanted: new Set(want).size, cases: cases.length };
}

async function checkTitles() {
  const stage = process.argv[3];
  if (stage !== 'tax' && stage !== 'return') stop('usage: titles <tax|return>');
  const tests = seTests('.tmp/t14s-se.json');
  const { wanted } = await titleProblems(tests, stage);
  finish(`${tests.length} tests of se.test.ts passed; ${wanted} fixed titles present`);
}

async function checkKc2() {
  const tests = seTests('.tmp/t14s-kc2.json');
  const { wanted, cases } = await titleProblems(tests, 'return');
  if (cases < 40) fail(`${cases} return cases, want at least 40`);
  if (tests.length < 100) fail(`se.test.ts has ${tests.length} tests, want at least 100`);
  if (bad.length) finish('');
  console.log(`KC2 met: ${tests.length} of ${tests.length} tests of test/packs/se.test.ts passed, none skipped; ${wanted} fixed titles present (rates around every row, every OSS entry, ${cases} hand-computed return cases)`);
}

// ---------------------------------------------------------------- verified

async function checkVerified() {
  const id = process.argv[3];
  if (!/^T14SS\d\d[a-z]?$/.test(id || '')) stop('usage: verified <step id>');
  const log = join(root, `.tmp/${id}-verify.log`);
  if (!existsSync(log)) stop(`.tmp/${id}-verify.log is missing: run the full pnpm verify as the brief's gate note says`);
  const last = readFileSync(log, 'utf8').trimEnd().split('\n').pop();
  const lm = /^exit 0 in (\d+) s$/.exec(last);
  if (!lm) stop(`the last line of .tmp/${id}-verify.log is "${last}", want "exit 0 in <n> s"`);
  const rep = join(root, `autobuild/reports/${id}.md`);
  const rm = existsSync(rep) ? /^Verify: exit 0 in (\d+) s$/m.exec(readFileSync(rep, 'utf8')) : null;
  if (!rm) stop(`autobuild/reports/${id}.md lacks the line "Verify: exit 0 in <n> s"`);
  if (rm[1] !== lm[1]) stop(`the report says ${rm[1]} s, the log ${lm[1]} s`);
  finish(`full pnpm verify exited 0 in ${lm[1]} s`);
}

// ---------------------------------------------------------------- docs

async function checkDocs() {
  const m = await load('packages/country-packs/src/index.ts');
  const eu = rawPack(m, 'eu');
  const se = rawPack(m, 'se');
  const numstat = git('diff', '--numstat', BASE, '--', 'docs/ARCHITECTURE.md', 'docs/BUILD_REPORT.md', 'docs/DECISIONS.md', 'docs/HOWTO.md', 'docs/HUMAN_TODO.md');
  for (const l of numstat.stdout.split('\n').filter(Boolean)) {
    const [, removed, f] = l.split('\t');
    if (removed !== '0') fail(`${f}: ${removed} line(s) removed or changed; this track only adds lines`);
  }
  const todo = read('docs/HUMAN_TODO.md').split('\n');
  const own = todo.filter((l) => l.startsWith('9.T14S-'));
  if (own.length < 3) fail(`docs/HUMAN_TODO.md has ${own.length} lines starting "9.T14S-", want at least 3`);
  const has = (words) => own.some((l) => words.every((w) => l.includes(w)));
  const need = (words, what) => {
    if (!has(words)) fail(`no 9.T14S- line ${what} (it must hold: ${words.join(' | ')})`);
  };
  need(['packages/country-packs/packs/se/chart.json', se.checkedOn], 'names the chart file and the se checkedOn day');
  need(['packages/country-packs/packs/se/reports.json', 'SKV 4700', se.checkedOn], 'names the return file, SKV 4700 and the se checkedOn day');
  need(['packages/country-packs/packs/se/pack.json', 'Godkänd för F-skatt', se.checkedOn], 'names pack.json, the legal mentions and the se checkedOn day');
  need(['packages/country-packs/packs/se/tax.json', se.checkedOn], 'names the Swedish rates file and the se checkedOn day');
  need(['packages/country-packs/packs/eu/tax.json', eu.checkedOn], 'names the EU rates file and the eu checkedOn day');
  need(['BAS', 'terms of use'], 'about the BAS terms of use');
  need(['S12', 'S6', '2026-04-01', '2028-01-01'], 'about re-coding food products for the temporary VAT cut');
  need(['INK2', 'limited compan'], 'about the pack serving limited companies (INK2 SRU codes)');
  const i10 = todo.findIndex((l) => l.startsWith('## 10.'));
  if (own.length && todo.findIndex((l) => l.startsWith('9.T14S-')) > i10) fail('the 9.T14S- lines belong to section 9 of docs/HUMAN_TODO.md, before "## 10."');
  const report = read('docs/BUILD_REPORT.md');
  const heads = report.split('\n').filter((l) => l.startsWith('## '));
  if (heads[heads.length - 1] !== '## Final build, track T14S') fail('the last "## " heading of docs/BUILD_REPORT.md must be "## Final build, track T14S"');
  const section = report.slice(report.lastIndexOf('## Final build, track T14S'));
  const k6 = read('docs/KPI_LOG.md').split('\n').filter((l) => l.includes('| T14SS08 | K6 |')).pop();
  const k6m = k6 && /navigation p95 ([0-9.]+) ms; shell ([0-9.]+) kB/.exec(k6);
  if (!k6m) fail('docs/KPI_LOG.md has no "| T14SS08 | K6 |" row with the navigation p95 and the shell size');
  const words = ['KC2', 'K6', 'T14SS01', 'T14SS02', 'T14SS03', 'T14SS04', 'T14SS05', 'T14SS06', 'T14SS07', 'T14SS08', 'T14SS09', 'pnpm test packages/country-packs', 'pnpm kpi:k6 --gate', 'Not verified', 'Deploy: nothing', 'from memory', 'se-vat-return', 'se-bas', 'T18V', 'OSS'];
  if (k6m) words.push(`${k6m[1]} ms`, `${k6m[2]} kB`);
  for (const w of words) {
    if (!section.includes(w)) fail(`the T14S section of docs/BUILD_REPORT.md lacks "${w}"`);
  }
  const arch = read('docs/ARCHITECTURE.md').split('\n');
  const a = arch.findIndex((l) => l.startsWith('## 6f. '));
  const b = arch.findIndex((l, i) => i > a && l.startsWith('## '));
  const h = arch.findIndex((l) => l === '### Sweden pack and the EU layer (track T14S)');
  if (a < 0 || h < a || (b > 0 && h > b)) fail('docs/ARCHITECTURE.md: "### Sweden pack and the EU layer (track T14S)" belongs inside section 6f');
  else {
    const end = arch.findIndex((l, i) => i > h && /^##+ /.test(l));
    const body = arch.slice(h, end < 0 ? undefined : end).join('\n');
    for (const w of ['packs/eu/', 'packs/se/', 'pack.json', 'tax.json', 'chart.json', 'reports.json', 'extends', 'se-bas', 'se-vat-return', 'ec-sales-list', 'OSS_', 'PEG25', 'S25', 'eu-reverse-charge', 'se-f-skatt', 'packFor', 'PACKS', 'unknown_tax_code']) {
      if (!body.includes(w)) fail(`the T14S part of docs/ARCHITECTURE.md lacks "${w}"`);
    }
  }
  const dec = read('docs/DECISIONS.md').split('\n');
  if (dec.filter((l) => l === '## Final build, track T14S').length !== 1) fail('docs/DECISIONS.md needs exactly one "## Final build, track T14S"');
  const s = dec.indexOf('## Final build, track T14S');
  const e = dec.findIndex((l, i) => i > s && l.startsWith('## '));
  const lines = dec.slice(s, e < 0 ? undefined : e);
  if (lines.filter((l) => l.startsWith('- T14SS')).length < 8) fail('the T14S section of docs/DECISIONS.md has fewer than 8 "- T14SS" lines');
  if (lines.filter((l) => l.startsWith('- T14SS09:')).length < 3) fail('the T14S section of docs/DECISIONS.md needs the three "- T14SS09:" lines of the spec\'s decisions taken by default');
  finish('documents of T14S');
}

const commands = { eu: checkEu, tax: checkTax, chart: checkChart, return: checkReturn, invoice: checkInvoice, sources: checkSources, schema: checkSchema, sound: checkSound, surface: checkSurface, titles: checkTitles, kc2: checkKc2, verified: checkVerified, docs: checkDocs };
if (!commands[cmd]) {
  console.error(`usage: node autobuild/steps/t14s-checks.mjs <${Object.keys(commands).join('|')}>`);
  process.exit(2);
}
await commands[cmd]();
