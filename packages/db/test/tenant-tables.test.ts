// The restore manifest covers the catalog (design part 38, 2.4, KR3): in every tenant database of
// this run (`main`, and `b` under `pnpm test:split`), every table of schema `tenant` (tables and
// partitioned tables, never a partition) has an entry in `TENANT_TABLES`, and every entry has a
// table. The list is read from the catalog, never written here.
import { TENANT_TABLES, TRANSIENT_TABLES, tenantTableIssues } from '@erp/db';
import { tenantDatabases, withConn } from '@erp/db/testing';
import { describe, expect, it } from 'vitest';

const TABLES = `
  select c.relname::text as name
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'tenant' and c.relkind in ('r', 'p') and not c.relispartition
   order by c.relname`;

const TRANSIENT = [
  'restore_stage',
  'records_copy_dirty',
  // TIMPS1: what an import staged, read again from its source.
  'intake_objects',
  'intake_rows',
  'intake_keys',
  'intake_source_info',
  'record_type_move_dirty',
  'totals_rollup_rows',
  'totals_rollup_members',
  'assistant_turns',
  'site_previews',
  // TWS3: page views that wait to be made visits of.
  'site_beacons',
];

describe('TENANT_TABLES matches the catalog', () => {
  for (const db of tenantDatabases()) {
    it(`every table of schema tenant in database ${db.id} has an entry, every entry a table`, async () => {
      const rows = await withConn('migrator', db.target, (c) => c.query<{ name: string }>(TABLES));
      const names = rows.map((r) => r.name);
      expect(names.length, db.id).toBeGreaterThan(0);
      expect(tenantTableIssues(names, TENANT_TABLES), db.id).toEqual([]);
    });
  }

  it('TRANSIENT_TABLES are the entries of kind transient', () => {
    expect(TRANSIENT_TABLES).toEqual(TRANSIENT);
  });
});

describe('tenantTableIssues', () => {
  const manifest = {
    a: { restore: 'restore' },
    b: { restore: 'keep' },
    n: { restore: 'counter', columns: ['next_value'] },
  } as const;

  it('reports nothing when catalog and manifest match', () => {
    expect(tenantTableIssues(['a', 'b', 'n'], manifest)).toEqual([]);
  });

  it('reports a catalog table without an entry, by name', () => {
    const issues = tenantTableIssues(['a', 'b', 'n', 'new_table'], manifest);
    expect(issues).toHaveLength(1);
    expect(issues[0]).toContain('tenant.new_table');
    expect(issues[0]).toContain('no entry');
  });

  it('reports an entry without a table, by name', () => {
    const issues = tenantTableIssues(['a', 'n'], manifest);
    expect(issues).toHaveLength(1);
    expect(issues[0]).toContain('tenant.b');
    expect(issues[0]).toContain('without a table');
  });

  it('reports a counter without columns and a pageRows that is not a positive whole number', () => {
    const issues = tenantTableIssues(['c', 'p0', 'p1', 'p2', 'ok'], {
      c: { restore: 'counter' },
      p0: { restore: 'restore', pageRows: 0 },
      p1: { restore: 'restore', pageRows: 2.5 },
      p2: { restore: 'restore', pageRows: -3 },
      ok: { restore: 'restore', pageRows: 20 },
    });
    expect(issues).toHaveLength(4);
    expect(issues.join('\n')).toMatch(/tenant\.c: .*no columns/);
    for (const name of ['p0', 'p1', 'p2']) {
      expect(issues.join('\n')).toMatch(new RegExp(`tenant\\.${name}: pageRows`));
    }
  });
});

describe('the kinds of design part 38, 2.4', () => {
  const of = (kind: string) =>
    Object.entries(TENANT_TABLES)
      .filter(([, info]) => info.restore === kind)
      .map(([name]) => name);

  // The tables of the tracks merged into main before TRST1 (T02B, T07C, T10A, TINB) are classified
  // at TRST1's merge of main (docs/DECISIONS.md, "TRST1 merge of main"); T08E's nine workflow
  // tables at its merge (docs/DECISIONS.md, "T08E (restore manifest)"); T07D's three formula
  // tables at its merge (docs/DECISIONS.md, "Track T07D: merge of main"). T21BS01 adds the three
  // offline tables, all `keep`; TSET's `module_settings` (tenant configuration, `restore`) by
  // TSETS03. TOAUS01 adds the keep table `integration_oauth` (OAuth token metadata, kept with the
  // tokens of its connection); TDSN's `design_settings` at its merge (docs/DECISIONS.md, "TDSN
  // merge of main (restore manifest)"). TSCH's three schedule tables by TSCHS03a (docs/DECISIONS.md,
  // "TSCHS03a (restore manifest)"); TKNWS03 adds the three knowledge tables as `restore`; TINB3's
  // `inbox_ai_turns` (model calls already made) is `keep`; T19A adds script_invocations (keep);
  // T20A's four portal tables are keep (T20AS01). T14E's three money tables (`legal_entities`,
  // `currencies`, `exchange_rates`) are `restore`, classified at its merge of main (chain C).
  // T11A's two dated twins of the audit log and the outbox are `keep` like the old tables (T11AS01).
  // T05S02 adds the sign-in policy `signin_policy` as `keep` (a security setting a restore must
  // never weaken).
  // T06C adds the two `restore` tables of CSV import jobs, `imports` and `import_chunks` (merged at
  // "T06C merge of main", again at "T06C second merge of main", at "T06C merge of main (TKNW)", at
  // "T06C merge of main (TINB3)", at "T06C merge of main (T09D, T06A)", at "T06C merge of main
  // (T19A)", at "T06C merge of main (T20A)", at "T06C merge of main (T13C, T11A)" and at "T06C
  // merge of main (T05)").
  // TADYS01 adds the four tables of advertising money as `keep`.
  // TIMPS1S02 adds the nine intake tables: five `restore` (projects, runs, uploaded files, links and
  // the ledger of what an import wrote) and four `transient` (staged tables, rows, keys and what a
  // connected source says about itself), working rows that can be read again from their source.
  // TINB4S01 adds two `restore` tables derived from the lead records, `inbox_lead_assessments` and
  // `inbox_merge_suggestions`.
  // T12ES03 adds the ten tables of sign-in by company and the directory feed (sso_domains,
  // sso_connections, sso_identities, sso_link_codes, sso_replay, scim_tokens, directory_users,
  // directory_groups, directory_group_members, directory_group_map) as `keep`.
  // T12FS01 adds the network allow-list `network_policy` as `keep` (same reason as `signin_policy`).
  // T13D's two conversation tables are keep too (T13DS01).
  // T09FS05 adds the scheduled imports, `import_schedules`, as `restore`.
  // TINB2S01 adds two keep tables (inbox_widget_sessions, inbox_wa_templates).
  // TINB4S04 adds the keep table `inbox_identity_confirmations`, kept as the identities it names.
  // TWS5 adds `knowledge_profile` and `knowledge_images` as `restore` (TWS5S03).
  // TKNW2S02 adds TKNW2's `knowledge_playbook_overrides` (tenant configuration, `restore`).
  // TAS9S01 adds `assistant_files` as `keep`: read results of one day that may hold personal data.
  // T09AS01 adds `api_keys` as `keep` (a credential: a restore must never revive a revoked key or
  // remove a live one).
  // TSCH2S01 adds `schedule_calendars` and `schedule_offers` as `keep`.
  // T09ES01 adds the two webhook tables as `keep`: sealed signing secrets, and evidence of calls
  // made outside the database.
  // TAB1S03 adds the three tables of tests with real visitors or cases as `keep`: a test and who saw
  // which version are a record of what happened outside. TAB2S02b adds their figures, `keep` too.
  // T20DS01 adds the public links, `portal_links`, as `keep` (a credential: a restore must not bring
  // back a revoked link).
  // TAB3S02a adds `experiment_applies` as `keep`: what a test put into use is not forgotten.
  // T13BS01 adds T13B's proposals, `ai_proposals`, as `keep`.
  // TAS1S01b: the assistant's turns, `assistant_turns`, are `transient`: what a user typed is kept
  // for a day and never in the export of a tenant.
  // T15KS02 adds the three tax tables: `tax_entity_settings` and `tax_registrations` are `restore`
  // (they describe the legal entities, which go back too), `tax_vat_checks` is `keep` (evidence).
  // T15D adds `period_locks` as `keep` (T15DS01): a restore must never open a closed period.
  // T15DS02 adds the three invoice tables and `document_renders` as `guard`.
  // TAS3S02 adds the kept voice recordings, `voice_recordings`, as `keep`: one its speaker removed
  // must not come back, one made after the snapshot must stay listed for the sweep.
  // TAS8S02 adds the users' `assistant_settings` as `keep` (a restore must never switch a user's
  // "ask before saving" off again).
  // TIMPCS02 adds the set-up of an import project, `intake_setup`, as `restore`: it never says that
  // something was made which the restore took back.
  // TAS5S01 adds the two `keep` tables of shared screens: a share that was taken back, or a mail that
  // was sent, must not come back with a restore.
  // T15IS02a adds the invoicing settings of the legal entities, `invoicing_settings` (`restore`).
  // T15IS02b adds the payments of invoices, `invoicing_payments` (`guard`).
  // T06AS01: the change log is evidence of what changed, a feed epoch never goes back.
  // TS10A's move tables at its merge of main (docs/DECISIONS.md, "Final build, track TS10A"): two
  // guard, one transient.
  // TS9BS01: the definitions of stored totals are `keep` (a staff decision is not rewound); their
  // rows and members are `transient` (derived, rebuilt from the restored records).
  // TSI1S04 adds `automation_units` as `keep`: evidence of what each version did.
  // TUP5S02 adds `personal_users` as `restore`: it goes back with the personal rows it speaks of.
  // TUP1S05 adds `personal_layouts` as `restore`: how a user arranged the app, with that row.
  // TUP3S02 adds `personal_pages` as `restore`: the pages users made for themselves.
  // TWS1S02 adds the websites: six keep tables and the transient `site_previews`.
  // TWS3S02 adds consent and visits of websites: five keep tables (a restore must never bring back
  // what a person had taken back) and the transient `site_beacons`, rows of at most 25 hours.
  const FEED_KEEP = ['change_log', 'change_feed_epoch'];
  // TWS9S02b: money that moved at the provider is never rewound.
  const PAYMENTS_KEEP = ['payments', 'payment_events', 'payment_refunds'];
  it('keeps the three payment tables (TWS9)', () => {
    expect(PAYMENTS_KEEP.map((t) => TENANT_TABLES[t]?.restore)).toEqual(
      PAYMENTS_KEEP.map(() => 'keep'),
    );
  });

  it('keeps the change log and the feed epoch, 93 keep in all (T06A, T11A, T19A, T20A, T20D, T05, T12F, T13D, TINB2, TAS9, T09A, TSCH2, T12E, T09E, TINB4, TS9B, TAB1, T13B, T15K, TAS3, TAB2, TWS9, T15D, TAS8, TAS5, TSI1, TADY, TAB3, TWS1, TWS3)', () => {
    expect(FEED_KEEP.map((t) => TENANT_TABLES[t]?.restore)).toEqual(['keep', 'keep']);
    expect(of('keep')).toHaveLength(93);
  });

  it('has 72 restore, 88 keep, two counters, twelve transient and eight guard', () => {
    expect(of('restore')).toHaveLength(72);
    expect(TENANT_TABLES.invoicing_settings?.restore).toBe('restore');
    expect(TENANT_TABLES.personal_users).toEqual({ restore: 'restore' });
    expect(TENANT_TABLES.personal_layouts).toEqual({ restore: 'restore' });
    expect(TENANT_TABLES.personal_pages).toEqual({ restore: 'restore' });
    // T06A's two tables and TWS9's three are counted by the cases before this one.
    const others = [...FEED_KEEP, ...PAYMENTS_KEEP];
    expect(of('keep').filter((t) => !others.includes(t))).toHaveLength(88);
    expect(TENANT_TABLES.signin_policy?.restore).toBe('keep');
    expect(TENANT_TABLES.network_policy?.restore).toBe('keep');
    expect(TENANT_TABLES.ai_conversations?.restore).toBe('keep');
    expect(TENANT_TABLES.ai_messages?.restore).toBe('keep');
    expect(TENANT_TABLES.ai_proposals?.restore).toBe('keep');
    for (const t of [
      'sso_domains',
      'sso_connections',
      'sso_identities',
      'sso_link_codes',
      'sso_replay',
      'scim_tokens',
      'directory_users',
      'directory_groups',
      'directory_group_members',
      'directory_group_map',
    ]) {
      expect(TENANT_TABLES[t]?.restore, t).toBe('keep');
    }
    expect(TENANT_TABLES.integration_oauth?.restore).toBe('keep');
    expect(
      ['ads_funds', 'ads_charges', 'ads_funding', 'ads_refunds'].map(
        (t) => TENANT_TABLES[t]?.restore,
      ),
    ).toEqual(['keep', 'keep', 'keep', 'keep']);
    expect(TENANT_TABLES.api_keys?.restore).toBe('keep');
    expect(TENANT_TABLES.portal_links?.restore).toBe('keep');
    expect(TENANT_TABLES.script_invocations?.restore).toBe('keep');
    expect(TENANT_TABLES.design_settings?.restore).toBe('keep');
    expect(TENANT_TABLES.inbox_ai_turns?.restore).toBe('keep');
    expect(TENANT_TABLES.inbox_lead_assessments?.restore).toBe('restore');
    expect(TENANT_TABLES.inbox_merge_suggestions?.restore).toBe('restore');
    expect(TENANT_TABLES.inbox_identity_confirmations?.restore).toBe('keep');
    expect(TENANT_TABLES.automation_units?.restore).toBe('keep');
    expect(TENANT_TABLES.experiment_applies?.restore).toBe('keep');
    expect(TENANT_TABLES.inbox_widget_sessions?.restore).toBe('keep');
    expect(TENANT_TABLES.inbox_wa_templates?.restore).toBe('keep');
    expect(TENANT_TABLES.period_locks?.restore).toBe('keep');
    expect(TENANT_TABLES.voice_recordings?.restore).toBe('keep');
    expect(TENANT_TABLES.assistant_settings?.restore).toBe('keep');
    expect(TENANT_TABLES.shared_screens?.restore).toBe('keep');
    expect(TENANT_TABLES.shared_screen_opens?.restore).toBe('keep');
    expect(TENANT_TABLES.imports?.restore).toBe('restore');
    expect(TENANT_TABLES.import_chunks?.restore).toBe('restore');
    expect(TENANT_TABLES.import_schedules?.restore).toBe('restore');
    expect(TENANT_TABLES.webhook_endpoints?.restore).toBe('keep');
    expect(TENANT_TABLES.webhook_deliveries?.restore).toBe('keep');
    expect(of('counter')).toEqual(['record_counters', 'record_counter_scopes']);
    expect(TENANT_TABLES.record_counters?.columns).toEqual(['next_value']);
    expect(TENANT_TABLES.record_counter_scopes?.columns).toEqual(['next_value']);
    expect(of('transient')).toEqual(TRANSIENT);
    expect(TENANT_TABLES.totals_rollups?.restore).toBe('keep');
    // The projects, runs, files, links and ledger of an import go back with the records it wrote.
    expect(
      ['intake_projects', 'intake_runs', 'intake_sources', 'intake_links', 'intake_writes'].map(
        (t) => TENANT_TABLES[t]?.restore,
      ),
    ).toEqual(['restore', 'restore', 'restore', 'restore', 'restore']);
    expect(TENANT_TABLES.intake_setup).toEqual({ restore: 'restore', pageRows: 3 });
    // TS10A: where a type's records live is guarded like the record layout (design part-33 3.2).
    expect(of('guard')).toEqual([
      'storage_state',
      'record_type_placements',
      'record_type_columns',
      'rt_invoice',
      'rt_invoice_line',
      'rt_invoice_tax',
      'document_renders',
      'invoicing_payments',
    ]);
    expect(TENANT_TABLES.files?.pageRows).toBe(20);
    expect(
      ['audit_log', 'outbox', 'jobs_done', 'staff_access', 'audit_log_v2', 'outbox_v2'].map(
        (t) => TENANT_TABLES[t]?.restore,
      ),
    ).toEqual(['keep', 'keep', 'keep', 'keep', 'keep', 'keep']);
    // Both record tables and both index tables of the split layout go back together.
    expect(
      ['records', 'records_v2', 'record_index', 'record_index_v2'].map(
        (t) => TENANT_TABLES[t]?.restore,
      ),
    ).toEqual(['restore', 'restore', 'restore', 'restore']);
    // A workflow's runs go back with the records they act on; its hook secrets, the receipts that
    // refuse a replayed call and the usage the limits count are never rewound.
    expect(
      [
        'workflow_definitions',
        'workflow_runs',
        'workflow_step_runs',
        'workflow_approvals',
        'workflow_approval_assignees',
        'workflow_schedules',
      ].map((t) => TENANT_TABLES[t]?.restore),
    ).toEqual(['restore', 'restore', 'restore', 'restore', 'restore', 'restore']);
    expect(
      ['workflow_hooks', 'workflow_hook_receipts', 'workflow_usage'].map(
        (t) => TENANT_TABLES[t]?.restore,
      ),
    ).toEqual(['keep', 'keep', 'keep']);
    // The state of the stored computed fields and the rollup links go back with the records and
    // the configuration they are derived from.
    expect(['computed_fields', 'formula_links'].map((t) => TENANT_TABLES[t]?.restore)).toEqual([
      'restore',
      'restore',
    ]);
    // The schedule's rules and binding and the holds of the booking records go back with the
    // records; the live Calendly route and its sealed signing key are never rewound.
    expect(
      ['schedule_settings', 'schedule_holds', 'schedule_calendly'].map(
        (t) => TENANT_TABLES[t]?.restore,
      ),
    ).toEqual(['restore', 'restore', 'keep']);
    // A test, who saw which version of it and its events are what happened outside.
    expect(
      ['experiments', 'experiment_units', 'experiment_events', 'experiment_totals'].map(
        (t) => TENANT_TABLES[t]?.restore,
      ),
    ).toEqual(['keep', 'keep', 'keep', 'keep']);
  });
});
