// The handlers of the staff API. A later step adds its procedures to `implemented`; every
// procedure of the contract without one answers `501` (`NOT_IMPLEMENTED`).
import { adminContract } from '@erp/api-contract-admin';
import { isContractProcedure } from '@orpc/contract';
import type { Router } from '@orpc/server';
import {
  feesList,
  feesSetPlan,
  feesSetTenant,
  fundsAdjust,
  fundsCompare,
  fundsGet,
  fundsList,
  fundsRefund,
} from './advertising/funds.ts';
import {
  advertisingManagersCheck,
  advertisingManagersList,
  advertisingManagersSetCredential,
} from './advertising/managers.ts';
import { assistantSwitchGet, assistantSwitchSet } from './assistant-switch.ts';
import { auditList } from './audit.ts';
import {
  automationsDifferences,
  automationsEvents,
  automationsGet,
  automationsList,
  automationsPutBack,
  automationsSwitch,
  automationsTenantSwitches,
  automationsVersions,
  automationsWrite,
} from './automations.ts';
import { type AdminContext, impl } from './base.ts';
import { billingPoliciesList, billingPoliciesSave } from './billing-policies.ts';
import {
  changeSetsApply,
  changeSetsCreate,
  changeSetsGet,
  changeSetsList,
  changeSetsPreview,
} from './change-sets.ts';
import { connectorTypesList } from './connector-types.ts';
import {
  creditsApply,
  creditsCompute,
  creditsHold,
  creditsMonth,
  creditsMonths,
  creditsSchedule,
  creditsSetSchedule,
  creditsSetUptime,
  creditsWaive,
} from './credits.ts';
import { databasesList, databasesUpdate } from './databases.ts';
import { tenantsDelete } from './delete.ts';
import { designPlatformGet, designPlatformSet } from './design.ts';
import { emailOpsDomains, emailOpsPause, emailOpsPaused, emailOpsResume } from './email.ts';
import {
  experimentsAppliesList,
  experimentsCreate,
  experimentsDecide,
  experimentsEvents,
  experimentsForecast,
  experimentsGet,
  experimentsKindsList,
  experimentsKindsSetMode,
  experimentsLimitsGet,
  experimentsLimitsHistory,
  experimentsLimitsSave,
  experimentsList,
  experimentsReport,
  experimentsSetShares,
  experimentsStart,
  experimentsStop,
  experimentsSwitch,
  experimentsUndo,
} from './experiments.ts';
import { tenantsExport } from './export.ts';
import {
  finderCatalogueActivate,
  finderCatalogueList,
  finderChangesList,
  finderChangesUndo,
  finderRemovalsAdd,
  finderRemovalsList,
} from './finder.ts';
import {
  alertsAcknowledge,
  alertsList,
  alertsResolve,
  fleetHealth,
  fleetOverview,
  isolationChecks,
  isolationRun,
} from './fleet.ts';
import {
  intakeProfilesGet,
  intakeProfilesList,
  intakeProfilesOffer,
  intakeProfilesOffers,
  intakeProfilesPublish,
  intakeProfilesReject,
  intakeProfilesRename,
  intakeProfilesRetire,
} from './intake-profiles.ts';
import { jobsDiscard, jobsFailures, jobsOverview, jobsRetry } from './jobs.ts';
import {
  lifecycleArchiveLink,
  lifecycleArchiveRuns,
  lifecycleArchives,
  lifecycleCancel,
  lifecycleCertificate,
  lifecycleExportLink,
  lifecycleOperations,
  lifecycleRetention,
  lifecycleSetRetention,
} from './lifecycle.ts';
import { limitsReport } from './limits.ts';
import {
  overridesGet,
  overridesSetFeature,
  overridesSetGrace,
  overridesSetLimit,
  overridesSetPlan,
  overridesSetStage,
} from './overrides.ts';
import { paymentsRefundsCancel, paymentsRefundsOpen } from './payments.ts';
import { personalSwitchGet, personalSwitchSet } from './personal-switch.ts';
import {
  plansPriceAdopt,
  plansPriceMake,
  plansPriceStop,
  plansPrices,
  plansPriceUse,
} from './plan-prices.ts';
import { plansGet, plansList, plansSave, plansSetFeature, plansSetLimit } from './plans.ts';
import { playbooksEdit, playbooksGenerate, playbooksList, playbooksPublish } from './playbooks.ts';
import { recordStorageTenant } from './record-storage.ts';
import {
  recordTypeMovesCancel,
  recordTypeMovesConfirm,
  recordTypeMovesList,
  recordTypeMovesPrepare,
  recordTypeMovesRetry,
  recordTypeMovesSettings,
  recordTypeMovesSettingsSet,
} from './record-type-moves.ts';
import { tenantsReopen } from './reopen.ts';
import { reportingStatus } from './reporting.ts';
import {
  rolloutsCancel,
  rolloutsCreate,
  rolloutsGet,
  rolloutsList,
  rolloutsPause,
  rolloutsResume,
  rolloutsRollback,
  rolloutsStart,
  rolloutsTargets,
} from './rollouts.ts';
import {
  settingPresetsAssign,
  settingPresetsList,
  settingPresetsModules,
  settingPresetsRemove,
  settingPresetsSet,
} from './setting-presets.ts';
import { signinAuthenticatorRemove } from './signin.ts';
import {
  sitesBuild,
  sitesClear,
  sitesEndStop,
  sitesGet,
  sitesGetSwitch,
  sitesGiveMainDomain,
  sitesList,
  sitesLook,
  sitesReportsClose,
  sitesReportsList,
  sitesStop,
  sitesSwitch,
} from './sites.ts';
import { staffMe } from './staff-me.ts';
import { staffRolesList, staffRolesRemove, staffRolesSave } from './staff-roles.ts';
import {
  staffUsersAdd,
  staffUsersList,
  staffUsersOpenEnrolment,
  staffUsersSetDisabled,
  staffUsersSetRole,
} from './staff-users.ts';
import { supportStart } from './support.ts';
import {
  templatesCreate,
  templatesDraftApply,
  templatesDraftGet,
  templatesGet,
  templatesList,
  templatesPublish,
  templatesVersions,
} from './templates.ts';
import { templatesAiPropose } from './templates-ai.ts';
import {
  tenantConfigDraftApply,
  tenantConfigDraftDiscard,
  tenantConfigDraftGet,
  tenantConfigPublish,
  tenantConfigRollback,
  tenantConfigVersions,
} from './tenant-config.ts';
import { tenantsPriceGet, tenantsPriceGive } from './tenant-price.ts';
import {
  tenantRestoreCancel,
  tenantRestoreGet,
  tenantRestoreList,
  tenantRestorePreview,
  tenantRestoreStart,
} from './tenant-restore.ts';
import { tenantsClose, tenantsCreate, tenantsGet, tenantsList, tenantsPlans } from './tenants.ts';
import {
  totalsRollupsCreate,
  totalsRollupsRebuild,
  totalsRollupsSetEnabled,
  totalsRollupsTenant,
} from './totals-rollups.ts';
import { trialsOffersFigures, trialsRunning } from './trial-figures.ts';
import {
  trialsExtend,
  trialsOffersEnd,
  trialsOffersList,
  trialsOffersReoffer,
  trialsOffersSave,
} from './trials.ts';
import { upgradesApply, upgradesCandidates, upgradesPlan, upgradesRollback } from './upgrades.ts';
import { usageDaily } from './usage.ts';
import { views } from './views/index.ts';

type Tree = { [key: string]: Tree | unknown };

/** The handlers written so far, in the shape of the contract. */
export const implemented: Tree = {
  staff: {
    me: staffMe,
    settingPresets: {
      modules: settingPresetsModules,
      list: settingPresetsList,
      set: settingPresetsSet,
      remove: settingPresetsRemove,
      assign: settingPresetsAssign,
    },
    playbooks: {
      list: playbooksList,
      generate: playbooksGenerate,
      publish: playbooksPublish,
      edit: playbooksEdit,
    },
    intakeProfiles: {
      offers: intakeProfilesOffers,
      offer: intakeProfilesOffer,
      publish: intakeProfilesPublish,
      reject: intakeProfilesReject,
      list: intakeProfilesList,
      get: intakeProfilesGet,
      rename: intakeProfilesRename,
      retire: intakeProfilesRetire,
    },
    sites: {
      list: sitesList,
      get: sitesGet,
      look: sitesLook,
      clear: sitesClear,
      stop: sitesStop,
      endStop: sitesEndStop,
      giveMainDomain: sitesGiveMainDomain,
      reports: { list: sitesReportsList, close: sitesReportsClose },
      build: sitesBuild,
      getSwitch: sitesGetSwitch,
      switch: sitesSwitch,
    },
  },
  staffRoles: { list: staffRolesList, save: staffRolesSave, remove: staffRolesRemove },
  staffUsers: {
    list: staffUsersList,
    add: staffUsersAdd,
    setRole: staffUsersSetRole,
    setDisabled: staffUsersSetDisabled,
    openEnrolment: staffUsersOpenEnrolment,
  },
  tenants: {
    list: tenantsList,
    get: tenantsGet,
    plans: tenantsPlans,
    create: tenantsCreate,
    close: tenantsClose,
    reopen: tenantsReopen,
    export: tenantsExport,
    delete: tenantsDelete,
    price: { get: tenantsPriceGet, give: tenantsPriceGive },
  },
  templates: {
    list: templatesList,
    get: templatesGet,
    create: templatesCreate,
    draftGet: templatesDraftGet,
    draftApply: templatesDraftApply,
    publish: templatesPublish,
    versions: templatesVersions,
    aiPropose: templatesAiPropose,
  },
  upgrades: {
    candidates: upgradesCandidates,
    plan: upgradesPlan,
    apply: upgradesApply,
    rollback: upgradesRollback,
  },
  tenantConfig: {
    draftGet: tenantConfigDraftGet,
    draftApply: tenantConfigDraftApply,
    draftDiscard: tenantConfigDraftDiscard,
    publish: tenantConfigPublish,
    versions: tenantConfigVersions,
    rollback: tenantConfigRollback,
  },
  overrides: {
    get: overridesGet,
    setPlan: overridesSetPlan,
    setFeature: overridesSetFeature,
    setLimit: overridesSetLimit,
    setGrace: overridesSetGrace,
    setStage: overridesSetStage,
  },
  support: { start: supportStart },
  signin: { authenticatorRemove: signinAuthenticatorRemove },
  audit: { list: auditList },
  usage: { daily: usageDaily },
  limits: { report: limitsReport },
  recordStorage: { tenant: recordStorageTenant },
  recordTypeMoves: {
    list: recordTypeMovesList,
    settings: recordTypeMovesSettings,
    settingsSet: recordTypeMovesSettingsSet,
    prepare: recordTypeMovesPrepare,
    confirm: recordTypeMovesConfirm,
    cancel: recordTypeMovesCancel,
    retry: recordTypeMovesRetry,
  },
  totalsRollups: {
    tenant: totalsRollupsTenant,
    create: totalsRollupsCreate,
    rebuild: totalsRollupsRebuild,
    setEnabled: totalsRollupsSetEnabled,
  },
  reporting: { status: reportingStatus },
  emailOps: {
    domains: emailOpsDomains,
    paused: emailOpsPaused,
    pause: emailOpsPause,
    resume: emailOpsResume,
  },
  connectorTypes: { list: connectorTypesList },
  credits: {
    months: creditsMonths,
    month: creditsMonth,
    schedule: creditsSchedule,
    setSchedule: creditsSetSchedule,
    setUptime: creditsSetUptime,
    compute: creditsCompute,
    apply: creditsApply,
    hold: creditsHold,
    waive: creditsWaive,
  },
  jobs: {
    overview: jobsOverview,
    failures: jobsFailures,
    retry: jobsRetry,
    discard: jobsDiscard,
  },
  tenantRestore: {
    preview: tenantRestorePreview,
    start: tenantRestoreStart,
    cancel: tenantRestoreCancel,
    get: tenantRestoreGet,
    list: tenantRestoreList,
  },
  plans: {
    list: plansList,
    get: plansGet,
    save: plansSave,
    setFeature: plansSetFeature,
    setLimit: plansSetLimit,
    prices: plansPrices,
    priceMake: plansPriceMake,
    priceAdopt: plansPriceAdopt,
    priceUse: plansPriceUse,
    priceStop: plansPriceStop,
  },
  billingPolicies: { list: billingPoliciesList, save: billingPoliciesSave },
  trials: {
    offers: {
      list: trialsOffersList,
      save: trialsOffersSave,
      reoffer: trialsOffersReoffer,
      end: trialsOffersEnd,
      figures: trialsOffersFigures,
    },
    running: trialsRunning,
    extend: trialsExtend,
  },
  fleet: { overview: fleetOverview, health: fleetHealth },
  alerts: { list: alertsList, acknowledge: alertsAcknowledge, resolve: alertsResolve },
  isolation: { checks: isolationChecks, run: isolationRun },
  databases: { list: databasesList, update: databasesUpdate },
  design: { platformGet: designPlatformGet, platformSet: designPlatformSet },
  advertisingFunds: {
    fees: { list: feesList, setPlan: feesSetPlan, setTenant: feesSetTenant },
    funds: {
      get: fundsGet,
      list: fundsList,
      adjust: fundsAdjust,
      refund: fundsRefund,
      compare: fundsCompare,
    },
  },
  assistantSwitch: { get: assistantSwitchGet, set: assistantSwitchSet },
  personalSwitch: { get: personalSwitchGet, set: personalSwitchSet },
  lifecycle: {
    retention: lifecycleRetention,
    setRetention: lifecycleSetRetention,
    exportLink: lifecycleExportLink,
    operations: lifecycleOperations,
    cancel: lifecycleCancel,
    certificate: lifecycleCertificate,
    archives: lifecycleArchives,
    archiveLink: lifecycleArchiveLink,
    archiveRuns: lifecycleArchiveRuns,
  },
  rollouts: {
    create: rolloutsCreate,
    list: rolloutsList,
    get: rolloutsGet,
    targets: rolloutsTargets,
    start: rolloutsStart,
    pause: rolloutsPause,
    resume: rolloutsResume,
    cancel: rolloutsCancel,
    rollback: rolloutsRollback,
  },
  changeSets: {
    create: changeSetsCreate,
    list: changeSetsList,
    get: changeSetsGet,
    preview: changeSetsPreview,
    apply: changeSetsApply,
  },
  finder: {
    catalogue: { list: finderCatalogueList, activate: finderCatalogueActivate },
    changes: { list: finderChangesList, undo: finderChangesUndo },
    removals: { list: finderRemovalsList, add: finderRemovalsAdd },
  },
  experiments: {
    list: experimentsList,
    get: experimentsGet,
    events: experimentsEvents,
    report: experimentsReport,
    forecast: experimentsForecast,
    create: experimentsCreate,
    start: experimentsStart,
    setShares: experimentsSetShares,
    stop: experimentsStop,
    decide: experimentsDecide,
    undo: experimentsUndo,
    switch: experimentsSwitch,
    kinds: { list: experimentsKindsList, setMode: experimentsKindsSetMode },
    limits: {
      get: experimentsLimitsGet,
      save: experimentsLimitsSave,
      history: experimentsLimitsHistory,
    },
    applies: { list: experimentsAppliesList },
  },
  advertisingManagers: {
    list: advertisingManagersList,
    setCredential: advertisingManagersSetCredential,
    check: advertisingManagersCheck,
  },
  payments: {
    refunds: { open: paymentsRefundsOpen, cancel: paymentsRefundsCancel },
  },
  automations: {
    list: automationsList,
    tenantSwitches: automationsTenantSwitches,
    get: automationsGet,
    versions: automationsVersions,
    differences: automationsDifferences,
    events: automationsEvents,
    write: automationsWrite,
    putBack: automationsPutBack,
    switch: automationsSwitch,
  },
  views,
};

type Implementer = {
  handler(fn: (opts: { errors: Record<string, () => Error> }) => never): unknown;
};

function build(contract: Tree, done: Tree | undefined, path: string[]): Tree {
  const out: Tree = {};
  for (const [key, child] of Object.entries(contract)) {
    const here = [...path, key];
    const have = done?.[key];
    if (isContractProcedure(child)) {
      if (have) {
        out[key] = have;
        continue;
      }
      const node = here.reduce<unknown>((n, k) => (n as Record<string, unknown>)[k], impl);
      out[key] = (node as Implementer).handler(({ errors }) => {
        throw (errors.NOT_IMPLEMENTED as () => Error)();
      });
    } else {
      out[key] = build(child as Tree, have as Tree | undefined, here);
    }
  }
  return out;
}

export const procedures = build(
  adminContract as unknown as Tree,
  implemented,
  [],
) as unknown as Router<never, AdminContext>;
