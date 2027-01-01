// No staff procedure returns the records of a tenant (docs/ARCHITECTURE.md section 13). A tenant
// holds one record whose every text value contains a sentinel string; every procedure of the staff
// contract is called for that tenant and the sentinel appears in no answer, whatever the status.
// The first exception is the archive of `tenants.export`, which holds the tenant's records by design:
// since T11FS07 the procedure answers the id of its operation and `lifecycle.exportLink` a link to
// the file; both answers carry no record data (a link is accepted as such), and the file behind
// the link, read through the ops store's local route, must contain the sentinel, which shows that
// the sentinel would be seen. The tenant is closed and deleted last. The second exception is a
// retained file of the audit log: the deletion writes one with the sentinel, `lifecycle.archives`
// and `lifecycle.certificate` name it without a value and `lifecycle.archiveLink` answers a link to
// it. Every call that changed something left its `platform.staff_audit` row, and no read left one.
// `templates.versions` and `upgrades.candidates` see this file's own tenant alone among the active
// ones of the shared test database (`../own-tenants.ts`).
import { gunzipSync } from 'node:zlib';
import { adminContract, procedurePaths } from '@erp/api-contract-admin';
import { commitChange, getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { testApp } from '@erp/server/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { changesSomething } from '../../src/audit.ts';
import { setIsolationCheckForTests } from '../../src/fleet/isolation.ts';
import { runOperationInline } from '../../src/lifecycle/tick.ts';
import {
  ADMIN_TEST_HOST,
  type StaffTestSession,
  signInStaff,
  staffApp,
} from '../../src/testing.ts';
import { ROOFING_PLAYBOOK } from '../fixtures/playbooks/documents.ts';
import { fakeIsolationSeam } from '../fleet/isolation-seam.ts';
import { owned } from '../own-tenants.ts';
import { REFUSED_SETTINGS } from '../record-type-moves/inputs.ts';
import { COMPANY, COMPANY_FIELDS, crmWorkspace, unique, type Workspace } from './support.ts';

vi.mock('@erp/db', async (importOriginal) =>
  (await import('../own-tenants.ts')).withOwnTenants(await importOriginal()),
);

const SENTINEL = 'zq9sentinel7x4k';
/** Returns record data by design (S075): its archive must hold the sentinel. */
const EXPORT = 'tenants.export';
/** Answers the link to that archive: called with the export's operation, after the others. */
const LINK = 'lifecycle.exportLink';
/** Answers the link to a retained file of the audit log: called once the deletion wrote one. */
const ARCHIVE_LINK = 'lifecycle.archiveLink';
/** Called after every other procedure, in this order: they end the tenant. */
const LAST = ['tenants.close', 'tenants.delete'];

/** A playbook with a price outside its price norms, which no write accepts. */
const PRICED_PLAYBOOK = {
  ...ROOFING_PLAYBOOK,
  seasonalPatterns: ['A winter check costs $450.'],
};

const staff = staffApp();
let ws: Workspace;
let owner: StaffTestSession;
/** `isolation.run` succeeds here through the seam, never with the real probe. */
const isolation = fakeIsolationSeam('nrd');

afterAll(async () => {
  setIsolationCheckForTests(null);
  await isolation.cleanup();
});

beforeAll(async () => {
  setIsolationCheckForTests(isolation.options);
  ws = await crmWorkspace();
  owned.ids.add(ws.tenantId);
  owner = await signInStaff('owner');
  const created = await testApp()
    .as(ws.session, ws.host)
    .call('records.create', {
      typeId: COMPANY,
      values: {
        [COMPANY_FIELDS.name]: `Acme ${SENTINEL}`,
        [COMPANY_FIELDS.website]: `https://${SENTINEL}.example.test`,
        [COMPANY_FIELDS.email]: `${SENTINEL}@example.test`,
        [COMPANY_FIELDS.address]: `${SENTINEL} street 1`,
      },
    });
  expect(created.status, JSON.stringify(created.data)).toBe(200);
  // A sentinel written straight into the audit log, under keys of every kind.
  await commitChange(getTenantDb(ws.tenantId), {
    actor: { userId: null, staffId: null, requestId: 'sentinel-audit' },
    action: 'sentinel.write',
    object: { kind: 'sentinel', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply: async () => 'ok',
    audit: () => ({
      note: SENTINEL,
      title: `Acme ${SENTINEL}`,
      changes: { [COMPANY_FIELDS.name]: [null, `Acme ${SENTINEL}`] },
      nested: { list: [SENTINEL], deep: { website: SENTINEL } },
    }),
    events: () => [{ topic: 'sentinel.write', payload: {} }],
  });
});

describe('no record data in a staff answer', () => {
  it('audit.list returns the changed field ids and never a value', async () => {
    const res = await staff.call('audit.list', { tenantId: ws.tenantId }, owner.cookie);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    const text = JSON.stringify(res.data).toLowerCase();
    expect(text).not.toContain(SENTINEL);
    const items = (res.data as { items: { action: string; detail: unknown }[] }).items;
    expect(items.some((i) => i.action === 'sentinel.write')).toBe(true);
    const created = items.find((i) => i.action === 'record.create');
    expect(JSON.stringify(created?.detail)).toContain(COMPANY_FIELDS.name);
  });

  it('the tenant holds the record', async () => {
    const listed = await testApp()
      .as(ws.session, ws.host)
      .call('records.list', { typeId: COMPANY });
    expect(JSON.stringify(listed.data)).toContain(SENTINEL);
  });

  // About sixty staff calls one after another, some of which create, upgrade or delete a
  // tenant: under the full parallel run they need more than the default 5 seconds.
  it('every staff procedure but the export answers without the sentinel', async () => {
    const tenantId = ws.tenantId;
    const crm = (await staff.call('templates.list', {}, owner.cookie)).data as {
      templates: { id: string; key: string; latestVersion: number }[];
    };
    const template = crm.templates.find((t) => t.key === 'crm');
    const templateId = template?.id as string;
    const version = template?.latestVersion as number;
    const member = (await staff.call('tenants.get', { tenantId }, owner.cookie)).data as {
      members: { userId: string }[];
    };
    const other = { subdomain: unique('nr'), ownerEmail: `${unique('o')}@example.test` };

    const inputs: Record<string, unknown> = {
      'staff.me': undefined,
      // The websites: this tenant has none of these ids. The switch is refused without a write: it is
      // on, as every other file of the run needs it.
      'staff.sites.list': {},
      'staff.sites.get': { tenantId, siteId: newId() },
      'staff.sites.look': { tenantId, siteId: newId(), versionId: newId() },
      'staff.sites.clear': {
        ...{ tenantId, siteId: newId(), versionId: newId(), flagId: newId() },
        reason: 'sentinel test',
      },
      'staff.sites.stop': { tenantId, siteId: newId(), code: 'other', reason: 'sentinel test' },
      'staff.sites.endStop': { tenantId, siteId: newId(), expectedRev: 1, reason: 'sentinel test' },
      'staff.sites.giveMainDomain': { tenantId, siteId: newId(), on: false, reason: 'sentinel' },
      // No automation makes websites: refused without a write.
      'staff.sites.build': { tenantId },
      'staff.sites.reports.list': { tenantId },
      'staff.sites.reports.close': { id: newId(), note: 'sentinel test' },
      'staff.sites.getSwitch': undefined,
      'staff.sites.switch': { on: false, expected: false, reason: 'sentinel test' },
      // Refused without a write: owner is fixed, and no role has this key.
      'staffRoles.list': undefined,
      'staffRoles.save': { key: 'owner', name: 'Owner', permissions: [] },
      'staffRoles.remove': { key: 'nr-no-such-role' },
      // Refused without a write: a malformed address, the own account, an unknown staff id.
      'staffUsers.list': undefined,
      'staffUsers.add': { email: 'not-an-address', name: 'Nobody', roleKey: 'support' },
      'staffUsers.setRole': { staffId: owner.staffId, roleKey: 'support' },
      'staffUsers.setDisabled': { staffId: newId(), disabled: true },
      'staffUsers.openEnrolment': { staffId: newId() },
      'tenants.list': { search: ws.host.split('.')[0] },
      'tenants.get': { tenantId },
      'tenants.plans': undefined,
      'tenants.price.get': { tenantId },
      'tenants.price.give': {
        tenantId,
        priceId: newId(),
        reason: 'sentinel test',
        expectedVersion: 'x',
      },
      'tenants.create': { name: 'Other', planKey: 'standard', ...other },
      'tenants.close': { tenantId },
      // Called before the tenant is closed: refused, nothing is opened.
      'tenants.reopen': { tenantId, reason: 'sentinel test', expectedClosedAt: null },
      'tenants.delete': { tenantId, confirmSubdomain: ws.host.split('.')[0] },
      'templates.list': undefined,
      'templates.get': { templateId },
      'templates.create': { key: unique('k').slice(0, 16), name: 'Throwaway' },
      'templates.draftGet': { templateId },
      'templates.draftApply': { templateId, draftRev: 0, ops: [] },
      'templates.publish': { templateId: newId() },
      'templates.versions': { templateId },
      // Refused before the model: no template of that id (no model is configured in tests).
      'templates.aiPropose': { templateId: newId(), description: 'sentinel test', focus: 'page' },
      'upgrades.candidates': { templateId, version },
      'upgrades.plan': { tenantIds: [tenantId], target: { templateId, version } },
      'upgrades.apply': { tenantIds: [tenantId], target: { templateId, version } },
      'upgrades.rollback': { tenantId },
      'tenantConfig.draftGet': { tenantId },
      'tenantConfig.draftApply': { tenantId, expectedRev: 0, ops: [] },
      'tenantConfig.draftDiscard': { tenantId, expectedRev: 0 },
      'tenantConfig.publish': { tenantId, baseVersion: 1, expectedRev: 0 },
      'tenantConfig.versions': { tenantId },
      'tenantConfig.rollback': { tenantId, toVersion: 1 },
      'overrides.get': { tenantId },
      'overrides.setPlan': { tenantId, planKey: 'standard' },
      'overrides.setFeature': { tenantId, key: 'builder', enabled: null },
      'overrides.setLimit': { tenantId, key: 'projects', value: null },
      'overrides.setGrace': { tenantId, graceDays: 14 },
      // Refused without a write: no stage field, a reason that is missing, an id that is no id.
      'overrides.setStage': { tenantId },
      'audit.list': { tenantId },
      'connectorTypes.list': undefined,
      'recordStorage.tenant': { tenantId },
      // The moves of large record types: no tenant and no type of these ids, so nothing is asked
      // for; the settings are refused, so the shared row other files assert is never written here.
      'recordTypeMoves.list': { tenantId },
      'recordTypeMoves.settings': undefined,
      'recordTypeMoves.settingsSet': REFUSED_SETTINGS,
      'recordTypeMoves.prepare': { tenantId: newId(), typeId: newId() },
      'recordTypeMoves.confirm': { tenantId, typeId: newId() },
      'recordTypeMoves.cancel': { tenantId, typeId: newId() },
      'recordTypeMoves.retry': { tenantId, typeId: newId() },
      // Writes refused without a write: no record type of that id, no rollup of those ids.
      // Refused: the tenant is not closed.
      'payments.refunds.open': { tenantId },
      'payments.refunds.cancel': { tenantId, refundId: newId(), reason: 'x' },
      'totalsRollups.tenant': { tenantId },
      'totalsRollups.create': {
        tenantId,
        typeId: newId(),
        dateField: null,
        dims: [],
        measures: [],
      },
      'totalsRollups.rebuild': { tenantId, rollupId: newId() },
      'totalsRollups.setEnabled': { tenantId, rollupId: newId(), enabled: false },
      'reporting.status': undefined,
      'usage.daily': { tenantId, from: '2020-01-01', to: '2030-01-01' },
      'emailOps.domains': {},
      'emailOps.paused': {},
      'emailOps.pause': { tenantId, reason: `sentinel test` },
      'emailOps.resume': { tenantId, reason: `sentinel test` },
      'support.start': {
        tenantId,
        userId: member.members[0]?.userId,
        reason: 'sentinel test',
        staffId: owner.staffId,
      },
      'signin.authenticatorRemove': { tenantId, userId: member.members[0]?.userId },
      'jobs.overview': undefined,
      'jobs.failures': { tenantId },
      'jobs.retry': { id: newId() },
      'jobs.discard': { id: newId() },
      'lifecycle.retention': { tenantId },
      'lifecycle.setRetention': { tenantId, reason: 'sentinel test' },
      'lifecycle.operations': { tenantId },
      // No operation of that id; the certificate comes with the deletion (both called again below).
      'lifecycle.cancel': { operationId: newId(), reason: 'sentinel test' },
      'lifecycle.certificate': { tenantId },
      'lifecycle.archives': { tenantId },
      'lifecycle.archiveRuns': {},
      // Month 2014-01 has no figure, so no credits write succeeds here.
      'credits.months': {},
      'credits.month': { month: '2014-01' },
      'credits.schedule': undefined,
      'credits.setSchedule': { bands: [] },
      'credits.setUptime': { month: '2014-01', availabilityPct: 101 },
      'credits.compute': { month: '2014-01' },
      'credits.apply': { month: '2014-01' },
      'credits.hold': { month: '2014-01', held: true },
      'credits.waive': { tenantId, month: '2014-01', reason: 'sentinel test' },
      // Refused before a run is written: the feature `tenant_restore` (off unless switched on),
      // a restore point before the tenant, no dry run, no run of that id.
      'tenantRestore.preview': { tenantId, at: '2020-01-01T00:00:00Z', reason: 'sentinel test' },
      'tenantRestore.start': { previewRunId: newId(), confirmSubdomain: 'sentinel' },
      'tenantRestore.cancel': { runId: newId() },
      'tenantRestore.get': { runId: newId() },
      'tenantRestore.list': { tenantId },
      // Plans and billing policies hold no tenant data; each write is refused without a write:
      // a malformed key, an unknown plan, a malformed `expectedUpdatedAt`.
      'plans.list': undefined,
      'plans.get': { key: 'standard' },
      'plans.save': {
        key: 'NR',
        name: 'Nope',
        description: {},
        public: false,
        sort: 0,
        seatMin: 1,
        seatMax: null,
        billingPolicy: null,
        status: 'active',
      },
      'plans.setFeature': { key: 'nr-no-such-plan', feature: 'core', on: true },
      'plans.setLimit': { key: 'nr-no-such-plan', limitKey: 'projects', value: 1 },
      'trials.running': {},
      'trials.offers.figures': {},
      'plans.prices': { key: 'standard' },
      'plans.priceMake': {
        key: 'nr-no-such-plan',
        id: newId(),
        currency: 'EUR',
        amountMinor: 900,
        interval: 'month',
        tax: 'exclusive',
        expectedVersion: 'x',
      },
      'plans.priceAdopt': {
        key: 'nr-no-such-plan',
        seen: { amountMinor: 900, currency: 'EUR', interval: 'month' },
        expectedVersion: 'x',
      },
      'plans.priceUse': { key: 'nr-no-such-plan', id: newId(), expectedVersion: 'x' },
      'plans.priceStop': { key: 'nr-no-such-plan', id: newId(), expectedVersion: 'x' },
      'trials.offers.list': {},
      'trials.offers.save': {
        scope: 'campaign',
        planKey: 'standard',
        days: 14,
        cardRequired: false,
      },
      'trials.offers.reoffer': { id: 'not an id' },
      'trials.offers.end': { id: 'not an id' },
      'trials.extend': { tenantId, until: '2020-01-01T00:00:00Z', reason: 'sentinel test' },
      'billingPolicies.list': undefined,
      'billingPolicies.save': {
        key: 'nr-no-such-policy',
        name: 'Nope',
        graceDays: 14,
        shutDays: 30,
        trialReadonlyDays: 30,
        reminderDays: [0],
        trialReminderDays: [1],
        readonlyFeatures: null,
        expectedUpdatedAt: 'not a date',
      },
      // The fleet: the tenant's health and alerts, the checks; no alert of that id to
      // acknowledge or close.
      'fleet.overview': undefined,
      'fleet.health': { tenantId, days: 90 },
      'alerts.list': { tenantId, state: 'all' },
      'alerts.acknowledge': { id: newId() },
      'alerts.resolve': { id: newId(), note: 'sentinel test' },
      'isolation.checks': { limit: 5 },
      'isolation.run': undefined,
      // The registry of databases holds no tenant data; the change is refused (an unknown id).
      'databases.list': undefined,
      'databases.update': { id: 'nr-no-such-database', acceptsNew: false },
      // The platform default is read; the change is refused (an unknown key), so the shared row
      // other files assert is never written here.
      'design.platformGet': undefined,
      'design.platformSet': { pack: 'no-such-pack' },
      // The switch of the assistant is read; the change is refused (a reason too short), for the
      // same reason.
      'assistantSwitch.get': undefined,
      'assistantSwitch.set': { mode: 'on', reason: 'no' },
      // Our manager credentials: refused inputs (an unknown platform), so the platform rows other
      // files hold a lock for are never written here.
      'advertisingManagers.list': undefined,
      'advertisingManagers.setCredential': {
        platform: 'nr-no-such-platform',
        externalId: '1',
        billingId: null,
        refreshToken: 'x',
      },
      'advertisingManagers.check': { platform: 'nr-no-such-platform' },
      // The stop of the personal layer is read; the change is refused (a reason too short) and
      // names the seeded values, so the one row every test file shares is never written here.
      'personalSwitch.get': undefined,
      'personalSwitch.set': { layout: true, fields: true, pages: true, share: true, reason: 'no' },
      'limits.report': { days: 7 },
      // Presets of module settings hold no record data; `set` names no declared module and is
      // refused, `remove` of a value that is not there and `assign` succeed.
      'staff.settingPresets.modules': undefined,
      'staff.settingPresets.list': { preset: 'sentinel-test' },
      'staff.settingPresets.set': {
        preset: 'sentinel-test',
        module: 'sentinel_test',
        key: 'sentinel',
        value: 1,
      },
      'staff.settingPresets.remove': {
        preset: 'sentinel-test',
        module: 'sentinel_test',
        key: 'sentinel',
      },
      'staff.settingPresets.assign': { tenantId, preset: null },
      // Fees hold no record data; `setPlan` is refused (an unknown plan), so no shared plan gets a
      // fee here, and `setTenant` succeeds.
      'advertisingFunds.fees.list': {},
      'advertisingFunds.fees.setPlan': { planKey: 'nr-no-such-plan', feeBp: 1 },
      'advertisingFunds.fees.setTenant': { tenantId, feeBp: null },
      // The money of a tenant that never set a budget: the reads and the refund (of nothing) succeed,
      // the correction is refused, since no currency is known.
      'advertisingFunds.funds.get': { tenantId },
      'advertisingFunds.funds.list': { tenantId },
      'advertisingFunds.funds.adjust': { tenantId, mediaMinor: 1, reason: 'sentinel test' },
      'advertisingFunds.funds.refund': { tenantId },
      'advertisingFunds.funds.compare': {
        lines: [
          { tenantId, accountId: 'act_1', month: '2026-12', invoicedMinor: 0, currency: 'EUR' },
        ],
      },
      // Playbooks are platform content; every write is refused before a row is written: no model
      // to research with, a document that breaks a rule (a price outside the norms), no version.
      'staff.playbooks.list': { segment: 'sentinel-test' },
      'staff.playbooks.generate': { segment: 'sentinel-test', name: 'Sentinel test' },
      'staff.playbooks.edit': { segment: 'sentinel-test', document: PRICED_PLAYBOOK },
      'staff.playbooks.publish': { segment: 'sentinel-test', version: 1 },
      // Learned import profiles hold headers and keys, no record; the lists are read, and every
      // other call names an id that does not exist, so nothing is written here.
      'staff.intakeProfiles.offers': {},
      'staff.intakeProfiles.offer': { offerId: newId() },
      'staff.intakeProfiles.publish': {
        offerId: newId(),
        name: 'No such system',
        confirmHeaders: [],
      },
      'staff.intakeProfiles.reject': { offerId: newId(), reason: 'duplicate' },
      'staff.intakeProfiles.list': {},
      'staff.intakeProfiles.get': { profileId: newId() },
      'staff.intakeProfiles.rename': { profileId: newId(), name: 'No such system' },
      'staff.intakeProfiles.retire': { profileId: newId() },
      // Rollouts and change sets hold ids, names, versions, counts and codes: the lists are read,
      // every write is refused (an unpublished version, no rollout or change set of that id, an op
      // `draftOpSchema` refuses), so nothing is created here.
      'rollouts.create': { templateId: newId(), version: 1, selector: { tenantIds: [tenantId] } },
      'rollouts.list': { limit: 5 },
      'rollouts.get': { rolloutId: newId() },
      'rollouts.targets': { rolloutId: newId(), limit: 5 },
      'rollouts.start': { rolloutId: newId() },
      'rollouts.pause': { rolloutId: newId(), reason: 'sentinel test' },
      'rollouts.resume': { rolloutId: newId() },
      'rollouts.cancel': { rolloutId: newId() },
      'rollouts.rollback': { rolloutId: newId(), tenantIds: [tenantId] },
      'changeSets.create': { name: 'sentinel test', ops: [{ op: 'sentinel' }] },
      'changeSets.list': { limit: 5 },
      'changeSets.get': { changeSetId: newId() },
      'changeSets.preview': { changeSetId: newId(), templateIds: [newId()] },
      'changeSets.apply': { changeSetId: newId(), templateIds: [newId()] },
      // The tests with real visitors hold their own content, never a record: the lists are read, a
      // test of that id does not exist, and create and the switch are refused, so nothing is written.
      'experiments.list': { tenantId },
      'experiments.get': { testId: newId(), tenantId },
      'experiments.events': { testId: newId(), tenantId },
      'experiments.report': { testId: newId(), tenantId },
      'experiments.forecast': { testId: newId(), tenantId },
      'experiments.create': {
        kind: 'sentinel.none',
        subject: 'sentinel test',
        name: 'sentinel test',
        versions: [],
        shares: {},
        minDays: 1,
        maxDays: 1,
      },
      'experiments.start': { testId: newId(), rev: 1 },
      'experiments.setShares': { testId: newId(), tenantId, shares: {} },
      'experiments.stop': { testId: newId(), tenantId, reason: 'sentinel test' },
      'experiments.switch': { scope: 'nobody', off: true, reason: 'sentinel test' },
      // What a test put into use is its own content too. No kind, no apply and no test of these names.
      'experiments.decide': {
        testId: newId(),
        tenantId,
        rev: 1,
        use: 'keep',
        reason: 'sentinel test',
      },
      'experiments.undo': { applyId: newId(), tenantId, reason: 'sentinel test' },
      'experiments.kinds.list': undefined,
      'experiments.kinds.setMode': {
        target: 'sentinel.none',
        mode: 'staff_first',
        expectedRev: 0,
      },
      'experiments.limits.get': { kind: 'sentinel.none' },
      'experiments.limits.save': {
        kind: 'sentinel.none',
        values: {},
        expectedRev: 0,
        reason: 'sentinel test',
      },
      'experiments.limits.history': { kind: 'sentinel.none' },
      'experiments.applies.list': { tenantId },
      // Lead finding: public data and changes of the platform; both writes are refused (no release
      // of that day, no change of that id), so the catalogue every file shares stays as it is.
      'finder.catalogue.list': {},
      'finder.catalogue.activate': {
        release: '2000-01-01.0',
        content: '0'.repeat(32),
        reason: 'sentinel test',
      },
      'finder.changes.list': {},
      'finder.changes.undo': { id: newId(), reason: 'sentinel test' },
      'finder.removals.list': {},
      // Refused too: a dataset without the id in it.
      'finder.removals.add': { source: 'meta', reason: 'sentinel test' },
      // Automations are platform content; `tenantSwitches` names the tenant and its switches. Every
      // write is refused: nobody has this automation.
      'automations.list': undefined,
      'automations.tenantSwitches': { tenantId },
      'automations.get': { key: 'nr.no_such' },
      'automations.versions': { key: 'nr.no_such' },
      'automations.differences': { key: 'nr.no_such', number: 1 },
      'automations.events': { limit: 5 },
      'automations.write': { key: 'nr.no_such', basedOn: 1, content: {} },
      'automations.putBack': { key: 'nr.no_such', number: 1, rev: 0, reason: 'sentinel test' },
      'automations.switch': { scope: 'tenant', tenantId, key: 'nr.no_such', base: true, rev: 0 },
      // The platform's own tables; neither opens a workspace.
      'views.tenants.all': { limit: 100 },
      'views.plans.all': {},
    };
    // A procedure added to the contract must be listed here.
    const paths = procedurePaths(adminContract).filter(
      (p) => ![EXPORT, LINK, ARCHIVE_LINK].includes(p),
    );
    expect(Object.keys(inputs).sort()).toEqual([...paths].sort());

    const succeeded: string[] = [];
    const answers = new Map<string, { status: number; data: unknown }>();
    const callOne = async (name: string) => {
      const res = await staff.call(name, inputs[name], owner.cookie);
      answers.set(name, res);
      expect(res.status, `${name}: ${JSON.stringify(res.data)}`).toBeLessThan(500);
      expect(res.status, name).not.toBe(501);
      expect(JSON.stringify(res.data).toLowerCase(), name).not.toContain(SENTINEL);
      if (res.status === 200) succeeded.push(name);
    };
    for (const name of Object.keys(inputs).filter((n) => !LAST.includes(n))) await callOne(name);
    // Both walks ran on this file's tenant only.
    expect(owned.narrowed).toBe(2);

    // No credits write succeeded: each was refused for the reason pinned by its input.
    const refusal = (name: string) => {
      const res = answers.get(name) as { status: number; data: { code?: string; data?: unknown } };
      return { status: res.status, code: res.data.code, data: res.data.data };
    };
    const issue = (path: string, code: string) => ({ issues: [{ path, code }] });
    expect(refusal('credits.setUptime')).toMatchObject({
      status: 422,
      data: issue('availabilityPct', 'out_of_range'),
    });
    expect(refusal('credits.setSchedule')).toMatchObject({
      status: 422,
      data: issue('bands', 'count'),
    });
    expect(refusal('credits.compute')).toMatchObject({
      status: 422,
      data: issue('month', 'no_uptime'),
    });
    expect(refusal('credits.apply')).toMatchObject({
      status: 422,
      data: issue('month', 'not_computed'),
    });
    expect(refusal('credits.hold')).toMatchObject({ status: 404, code: 'NOT_FOUND' });
    expect(refusal('credits.waive')).toMatchObject({ status: 404, code: 'NOT_FOUND' });
    expect(refusal('plans.save')).toMatchObject({ status: 422, data: issue('key', 'invalid_key') });
    expect(refusal('plans.setFeature')).toMatchObject({
      status: 422,
      data: issue('key', 'unknown_plan'),
    });
    expect(refusal('plans.setLimit')).toMatchObject({
      status: 422,
      data: issue('key', 'unknown_plan'),
    });
    for (const name of ['priceMake', 'priceAdopt', 'priceUse', 'priceStop']) {
      expect(refusal(`plans.${name}`), name).toMatchObject({
        status: 422,
        data: issue('key', 'unknown_plan'),
      });
    }
    expect(refusal('overrides.setStage')).toMatchObject({
      status: 422,
      data: issue('policy', 'required'),
    });
    expect(refusal('trials.offers.save')).toMatchObject({
      status: 422,
      data: issue('code', 'required'),
    });
    expect(refusal('trials.offers.reoffer')).toMatchObject({
      status: 422,
      data: issue('id', 'invalid_id'),
    });
    expect(refusal('trials.offers.end')).toMatchObject({
      status: 422,
      data: issue('id', 'invalid_id'),
    });
    expect(refusal('trials.extend')).toMatchObject({
      status: 422,
      data: issue('until', 'not_future'),
    });
    expect(refusal('tenants.price.give')).toMatchObject({
      status: 422,
      data: issue('priceId', 'unknown_price'),
    });
    expect(refusal('tenants.reopen')).toMatchObject({
      status: 409,
      data: { reason: 'stale' },
    });
    expect(refusal('billingPolicies.save')).toMatchObject({
      status: 422,
      data: issue('expectedUpdatedAt', 'invalid_date'),
    });
    // The fleet's writes without an alert answer NOT_FOUND; the check (fake probe) succeeded.
    expect(refusal('alerts.acknowledge')).toMatchObject({ status: 404, code: 'NOT_FOUND' });
    expect(refusal('alerts.resolve')).toMatchObject({ status: 404, code: 'NOT_FOUND' });
    expect(succeeded).toEqual(
      expect.arrayContaining(['fleet.overview', 'fleet.health', 'alerts.list', 'isolation.run']),
    );
    // No rollout or change set write succeeded: each was refused before anything was written.
    expect(refusal('rollouts.create')).toMatchObject({
      status: 422,
      data: issue('version', 'unknown_template_version'),
    });
    for (const name of [
      'rollouts.get',
      'rollouts.targets',
      'rollouts.start',
      'rollouts.pause',
      'rollouts.resume',
      'rollouts.cancel',
      'rollouts.rollback',
      'changeSets.get',
      'changeSets.preview',
      'changeSets.apply',
    ]) {
      expect(refusal(name), name).toMatchObject({ status: 404, code: 'NOT_FOUND' });
    }
    expect(succeeded).toEqual(
      expect.arrayContaining(['staff.intakeProfiles.offers', 'staff.intakeProfiles.list']),
    );
    for (const name of ['offer', 'publish', 'reject', 'get', 'rename', 'retire']) {
      expect(refusal(`staff.intakeProfiles.${name}`), name).toMatchObject({
        status: 404,
        code: 'NOT_FOUND',
      });
    }
    expect(refusal('changeSets.create')).toMatchObject({ status: 400 });
    expect(succeeded).toEqual(expect.arrayContaining(['rollouts.list', 'changeSets.list']));
    // Of the tests the tenant's list succeeded; every write was refused.
    expect(succeeded).toEqual(
      expect.arrayContaining([
        'experiments.list',
        'experiments.kinds.list',
        'experiments.limits.history',
        'experiments.applies.list',
      ]),
    );
    for (const name of [
      ...['get', 'events', 'report', 'forecast', 'start', 'setShares', 'stop'],
      ...['decide', 'undo'],
    ]) {
      expect(refusal(`experiments.${name}`), name).toMatchObject({ status: 404 });
    }
    for (const name of ['kinds.setMode', 'limits.get', 'limits.save']) {
      expect(refusal(`experiments.${name}`), name).toMatchObject({
        status: 422,
        data: issue('kind', 'unknown_kind'),
      });
    }
    expect(refusal('experiments.create')).toMatchObject({
      status: 422,
      data: issue('kind', 'unknown_kind'),
    });
    expect(refusal('experiments.switch')).toMatchObject({
      status: 422,
      data: issue('scope', 'format'),
    });
    expect(refusal('design.platformSet')).toMatchObject({
      status: 422,
      data: issue('pack', 'unknown_pack'),
    });
    expect(refusal('assistantSwitch.set')).toMatchObject({ status: 400 });
    for (const name of ['finder.catalogue.activate', 'finder.changes.undo']) {
      expect(refusal(name), name).toMatchObject({ status: 404, code: 'NOT_FOUND' });
    }
    expect(refusal('finder.removals.add')).toMatchObject({
      status: 422,
      data: issue('recordId', 'required'),
    });
    expect(succeeded).toEqual(
      expect.arrayContaining([
        'finder.catalogue.list',
        'finder.changes.list',
        'finder.removals.list',
      ]),
    );
    expect(succeeded).toContain('personalSwitch.get');
    expect(refusal('personalSwitch.set')).toMatchObject({ status: 400 });

    // No move was asked for and the settings stay: only the two reads succeeded.
    expect(succeeded).toEqual(
      expect.arrayContaining(['recordTypeMoves.list', 'recordTypeMoves.settings']),
    );
    expect(refusal('recordTypeMoves.settingsSet')).toMatchObject({ status: 400 });
    expect(refusal('recordTypeMoves.prepare')).toMatchObject({ status: 404, code: 'NOT_FOUND' });
    for (const name of ['confirm', 'cancel', 'retry']) {
      expect(refusal(`recordTypeMoves.${name}`), name).toMatchObject({
        status: 422,
        data: issue('state', 'invalid_state'),
      });
    }

    // No playbook was written: each write was refused for the reason pinned by its input.
    expect(succeeded).toContain('staff.playbooks.list');
    expect(refusal('staff.playbooks.generate')).toMatchObject({
      status: 422,
      data: issue('segment', 'playbook_search_unavailable'),
    });
    expect(refusal('staff.playbooks.edit')).toMatchObject({
      status: 422,
      data: issue('seasonalPatterns[0]', 'money_outside_price_norms'),
    });
    expect(refusal('staff.playbooks.publish')).toMatchObject({ status: 404, code: 'NOT_FOUND' });

    // The export is the one way to record data: its answer and its link carry none, the archive
    // behind the link holds the sentinel.
    const exported = await staff.call(EXPORT, { tenantId }, owner.cookie);
    expect(exported.status, JSON.stringify(exported.data)).toBe(200);
    expect(JSON.stringify(exported.data).toLowerCase()).not.toContain(SENTINEL);
    const { operationId } = exported.data as { operationId: string };
    let state: string | null = null;
    for (let i = 0; i < 20 && state !== 'done'; i++)
      state = await runOperationInline(operationId, 20_000);
    expect(state).toBe('done');
    succeeded.push(EXPORT);
    const link = await staff.call(LINK, { operationId }, owner.cookie);
    expect(link.status, JSON.stringify(link.data)).toBe(200);
    expect(JSON.stringify(link.data).toLowerCase()).not.toContain(SENTINEL);
    succeeded.push(LINK);
    const file = await staff.fetch(
      new Request(`https://${ADMIN_TEST_HOST}${(link.data as { url: string }).url}`),
    );
    expect(file.status).toBe(200);
    const archive = gunzipSync(Buffer.from(await file.arrayBuffer())).toString('utf8');
    expect(archive).toContain(SENTINEL);

    for (const name of LAST) await callOne(name);
    expect(succeeded).toEqual(expect.arrayContaining(['tenants.close', 'tenants.delete']));

    // The deletion runs to its end; what staff read of it holds no value.
    const deleted = answers.get('tenants.delete')?.data as { operationId: string };
    const deletion = deleted.operationId;
    state = null;
    for (let i = 0; i < 20 && state !== 'done'; i++)
      state = await runOperationInline(deletion, 20_000);
    expect(state).toBe('done');
    for (const name of [
      'lifecycle.operations',
      'lifecycle.certificate',
      'lifecycle.archives',
      'lifecycle.archiveRuns',
    ]) {
      await callOne(name);
      expect(answers.get(name)?.status, name).toBe(200);
    }
    const operations = answers.get('lifecycle.operations')?.data as { items: { id: string }[] };
    expect(operations.items.map((o) => o.id).sort()).toEqual([operationId, deletion].sort());

    // The audit log the deletion kept holds the sentinel, behind an audited link only.
    const kept = answers.get('lifecycle.archives')?.data as { items: { id: string }[] };
    expect(kept.items.length).toBeGreaterThan(0);
    const retained: string[] = [];
    for (const { id } of kept.items) {
      const res = await staff.call(ARCHIVE_LINK, { archiveId: id }, owner.cookie);
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      expect(Object.keys(res.data as object).sort()).toEqual(['expiresAt', 'url']);
      expect(JSON.stringify(res.data).toLowerCase()).not.toContain(SENTINEL);
      const got = await staff.fetch(
        new Request(`https://${ADMIN_TEST_HOST}${(res.data as { url: string }).url}`),
      );
      expect(got.status).toBe(200);
      retained.push(gunzipSync(Buffer.from(await got.arrayBuffer())).toString('utf8'));
    }
    expect(retained.join('')).toContain(SENTINEL);
    succeeded.push(ARCHIVE_LINK);

    // Every success that changed something left its audit row; no read left one.
    const actions = new Set(
      (
        await withConn('migrator', 'platform', (c) =>
          c.query<{ action: string }>(
            'select action from platform.staff_audit where staff_id = $1',
            [owner.staffId],
          ),
        )
      ).map((r) => r.action),
    );
    for (const name of succeeded) {
      expect(actions.has(name), name).toBe(changesSomething(name));
    }
    // The rows named after a procedure of the contract are all changes (the template store adds
    // rows of its own, `template.*`).
    for (const name of [...actions].filter((a) => procedurePaths(adminContract).includes(a))) {
      expect(changesSomething(name), name).toBe(true);
    }
  }, 60_000);
});
