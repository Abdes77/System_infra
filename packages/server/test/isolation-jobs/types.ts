// The registry of the job cases of the isolation suite (packages/server/test/isolation/jobs.test.ts):
// what the generator cannot derive from the job registry. Every job that `registerServerJobs()`
// or `registerStaffJobs()` registers and that the suite has no case of its own for (the jobs
// `on.<key>` of `outboxHandlers`, the staff jobs `staff.<…>`) needs an entry here, keyed by the
// job's name. The suite loads every file of this folder, so a track adds a file without touching
// the suite; a job without an entry is the failing case
// `tenant job <name>: has an entry in packages/server/test/isolation-jobs`. See README.md.
import type { Json } from '@erp/db';
import type { RunOutcome } from '@erp/jobs';
import type { TenantIds } from '../isolation-inputs/types.ts';

/** Tenant C of the job cases: a tenant with an owner and a pending invitation of its own. */
export interface OtherTenantIds {
  tenantId: string;
  host: string;
  /** The tenant's mark: in its name and in every address of it. */
  subdomain: string;
  ownerId: string;
  invitationId: string;
}

/** The tenants of one job case: A (the job runs for it), B and C (marked; never touched). */
export interface JobCaseIds {
  a: TenantIds;
  b: TenantIds;
  c: OtherTenantIds;
}

/** One event the case writes into tenant A before it runs A's jobs. */
export interface JobCaseEvent {
  topic: string;
  payload: { [key: string]: Json };
}

export interface JobEntry {
  /**
   * Optional: what must exist before the events are written (a row the events name, a capture),
   * called once per case before B's and C's rows are read and before `events`.
   */
  setup?: (ids: JobCaseIds) => Promise<void>;
  /**
   * The events written into tenant A that start the job: at least one valid event built from
   * A's ids, and the same event naming B's and C's ids in place of A's. Staff jobs
   * (`staff.<…>`) are written as the admin role, every other job as the client role.
   */
  events: (ids: JobCaseIds) => JobCaseEvent[];
  /**
   * Optional: brings tenant A into the state in which a run of the job has an effect (a field
   * flagged for the index, say), through A's own rows only. Called after B's and C's rows are
   * read and before the events are written.
   */
  prepare?: (ids: JobCaseIds) => Promise<void>;
  /**
   * What the job produced outside the tenant tables (mail sent, files written), read after the
   * run; it must hold nothing of B or C. Optional: a job that only writes tenant rows has none.
   */
  produced?: (ids: JobCaseIds) => Promise<unknown>;
  /** The outcomes the job's runs may end with (default: `done` only). */
  outcomes?: RunOutcome[];
}

/** The export `jobs` of a file of this folder: job name -> entry. */
export type JobInputs = Record<string, JobEntry>;
