// `emailOps.*` (design part 9, 4.4 "Staff"): the sending domains of every tenant, the tenants whose
// external mail is paused, and staff pause and resume. Everything is read and written on the admin
// role (`platform.email_domains`, `platform.email_tenant_state`, `platform.tenants`): domain names,
// statuses and tenant names only, never a message, an address or a record. `pause` and `resume`
// each run in one transaction with their `platform.staff_audit` row (the reason is in its detail).
import { authDb } from '@erp/db';
import { lockTenant } from '../tenant-lock.ts';
import { impl } from './base.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DOMAIN_PAGE = 50;
const REASON_MAX = 500;

type Raise = Record<string, (options?: { data?: unknown }) => Error>;

const invalid = (errors: unknown, path: string, code: string): never => {
  throw (errors as Raise).VALIDATION?.({ data: { issues: [{ path, code }] } });
};

const iso = (value: unknown): string | null =>
  value === null || value === undefined ? null : new Date(value as string | Date).toISOString();

/** The characters of a stored domain (`email_domains_domain_check`), at most its 253. */
const CURSOR_TEXT = /^[a-z0-9.-]{1,253}$/;

/** The cursor of a page: base64url of the last domain, which is the order key. */
const encodeCursor = (domain: string): string => Buffer.from(domain, 'utf8').toString('base64url');
function decodeCursor(cursor: string): string | null {
  if (!/^[A-Za-z0-9_-]+$/.test(cursor)) return null;
  const text = Buffer.from(cursor, 'base64url').toString('utf8');
  // Only what a domain can hold: other text (a NUL byte, which the database refuses) is no cursor.
  return CURSOR_TEXT.test(text) && encodeCursor(text) === cursor ? text : null;
}

type DomainRow = {
  domain: string;
  tenant_id: string;
  tenant_name: string;
  status: 'pending' | 'verified' | 'failed';
  dmarc: string | null;
  created_at: Date;
  verified_at: Date | null;
  checked_at: Date | null;
  failed_since: Date | null;
};

export const emailOpsDomains = impl.emailOps.domains.handler(async ({ input, errors }) => {
  let after: string | null = null;
  if (input.cursor !== undefined) {
    after = decodeCursor(input.cursor);
    if (after === null) invalid(errors, 'cursor', 'invalid_cursor');
  }
  const db = authDb('admin');
  const rows = await db.query<DomainRow>(
    `select d.domain, d.tenant_id, t.name as tenant_name, d.status, d.dmarc, d.created_at,
            d.verified_at, d.checked_at, d.failed_since
       from platform.email_domains d
       join platform.tenants t on t.id = d.tenant_id
      where ($1::text is null or d.status = $1)
        and ($2::text is null or d.domain > $2)
      order by d.domain
      limit $3`,
    [input.status ?? null, after, DOMAIN_PAGE + 1],
  );
  const counts = await db.query<{ status: DomainRow['status']; n: string | number }>(
    'select status, count(*) as n from platform.email_domains group by status',
  );
  const byStatus = { pending: 0, verified: 0, failed: 0 };
  for (const c of counts) byStatus[c.status] = Number(c.n);
  const page = rows.slice(0, DOMAIN_PAGE);
  const last = page.at(-1);
  return {
    items: page.map((r) => ({
      domain: r.domain,
      tenantId: r.tenant_id,
      tenantName: r.tenant_name,
      status: r.status,
      dmarc: r.dmarc,
      createdAt: new Date(r.created_at).toISOString(),
      verifiedAt: iso(r.verified_at),
      checkedAt: iso(r.checked_at),
      failedSince: iso(r.failed_since),
    })),
    nextCursor: rows.length > DOMAIN_PAGE && last ? encodeCursor(last.domain) : null,
    total: input.status
      ? byStatus[input.status]
      : byStatus.pending + byStatus.verified + byStatus.failed,
    byStatus,
  };
});

export const emailOpsPaused = impl.emailOps.paused.handler(async () => {
  const rows = await authDb('admin').query<{
    tenant_id: string;
    tenant_name: string;
    paused_at: Date;
    paused_reason: string;
  }>(
    `select s.tenant_id, t.name as tenant_name, s.paused_at, s.paused_reason
       from platform.email_tenant_state s
       join platform.tenants t on t.id = s.tenant_id
      where s.paused_at is not null
      order by s.paused_at, s.tenant_id`,
  );
  return {
    items: rows.map((r) => ({
      tenantId: r.tenant_id,
      tenantName: r.tenant_name,
      pausedAt: new Date(r.paused_at).toISOString(),
      pausedReason: r.paused_reason,
    })),
  };
});

/** Checks the input and answers the reason, trimmed. */
function checkInput(errors: unknown, input: { tenantId: string; reason: string }): string {
  if (!UUID.test(input.tenantId)) invalid(errors, 'tenantId', 'invalid_id');
  const reason = input.reason.trim();
  if (reason === '') invalid(errors, 'reason', 'required');
  if (reason.length > REASON_MAX) invalid(errors, 'reason', 'too_long');
  return reason;
}

export const emailOpsPause = impl.emailOps.pause.handler(async ({ input, context, errors }) => {
  const reason = checkInput(errors, input);
  await authDb('admin').transaction(async (tx) => {
    if (!(await lockTenant(tx, input.tenantId, 'no key update'))) {
      throw (errors as Raise).NOT_FOUND?.();
    }
    // A tenant paused already keeps its first pause and its reason.
    await tx.query(
      `insert into platform.email_tenant_state as s (tenant_id, paused_at, paused_reason, updated_at)
       values ($1::uuid, now(), 'staff', now())
       on conflict (tenant_id) do update
          set paused_at = excluded.paused_at,
              paused_reason = excluded.paused_reason,
              updated_at = excluded.updated_at
        where s.paused_at is null`,
      [input.tenantId],
    );
    // The input summary of the audit row cuts a text at 200 characters: the detail keeps all of it.
    await context.audit.record(tx, { detail: { reason } });
  });
  return { ok: true as const };
});

export const emailOpsResume = impl.emailOps.resume.handler(async ({ input, context, errors }) => {
  const reason = checkInput(errors, input);
  // Typed by one staff member, sent under the session of another (two people, one browser).
  if (input.staffId !== undefined && input.staffId !== context.staff.staffId) {
    throw errors.CONFLICT({ data: { reason: 'other_staff' } });
  }
  await authDb('admin').transaction(async (tx) => {
    if (!(await lockTenant(tx, input.tenantId, 'no key update'))) {
      throw (errors as Raise).NOT_FOUND?.();
    }
    await tx.query(
      `update platform.email_tenant_state
          set paused_at = null, resumed_at = now(), resumed_by = $2::uuid, updated_at = now()
        where tenant_id = $1::uuid and paused_at is not null`,
      [input.tenantId, context.staff.staffId],
    );
    // The input summary of the audit row cuts a text at 200 characters: the detail keeps all of it.
    await context.audit.record(tx, { detail: { reason } });
  });
  return { ok: true as const };
});
