// Test support of the outgoing webhooks: endpoints written as rows (their procedures are not
// needed to test the jobs) and readers of the delivery rows.
import type { TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { inChange } from '../inbox/support.ts';

export interface EndpointInput {
  name?: string;
  events?: string[];
  /** null (the default): every record type. */
  typeIds?: string[] | null;
  status?: 'active' | 'paused' | 'disabled';
  roleId?: string;
}

/** Writes one endpoint and resolves to its id. */
export async function addEndpoint(db: TenantDb, input: EndpointInput = {}): Promise<string> {
  const id = newId();
  await inChange(db, (tx) =>
    tx.query(
      `insert into tenant.webhook_endpoints
         (tenant_id, id, name, url, host, events, type_ids, role_id, secret_box, status)
       values ($1::uuid, $2::uuid, $3, 'https://hooks.example.test/in', 'hooks.example.test',
         $4::text[], $5::uuid[], $6::uuid, '{}'::jsonb, $7)`,
      [
        tx.tenantId,
        id,
        input.name ?? 'Endpoint',
        input.events ?? ['record.created'],
        input.typeIds ?? null,
        input.roleId ?? newId(),
        input.status ?? 'active',
      ],
    ),
  );
  return id;
}

/** Deletes every endpoint of the tenant; its deliveries stay. */
export const clearEndpoints = (db: TenantDb): Promise<unknown> =>
  inChange(db, (tx) =>
    tx.query('delete from tenant.webhook_endpoints where tenant_id = $1::uuid', [tx.tenantId]),
  );

export interface DeliverySeen {
  id: string;
  endpointId: string;
  eventId: string;
  topic: string;
  typeId: string | null;
  recordId: string | null;
  status: string;
  attempts: number;
  nextAt: Date | null;
  outboxId: string | null;
  createdAt: Date;
}

/** The delivery rows of the tenant, oldest first; of one record when `recordId` is given. */
export const deliveriesOf = (db: TenantDb, recordId?: string): Promise<DeliverySeen[]> =>
  db.read(async (tx) => {
    const rows = await tx.query(
      `select id::text as id, endpoint_id::text as endpoint_id, event_id::text as event_id, topic,
              type_id::text as type_id, record_id::text as record_id, status, attempts, next_at,
              outbox_id::text as outbox_id, created_at
         from tenant.webhook_deliveries
        where tenant_id = $1::uuid and ($2::uuid is null or record_id = $2::uuid)
        order by created_at, id`,
      [tx.tenantId, recordId ?? null],
    );
    return rows.map((r) => ({
      id: r.id as string,
      endpointId: r.endpoint_id as string,
      eventId: r.event_id as string,
      topic: r.topic as string,
      typeId: r.type_id as string | null,
      recordId: r.record_id as string | null,
      status: r.status as string,
      attempts: Number(r.attempts),
      nextAt: r.next_at === null ? null : new Date(r.next_at as string),
      outboxId: r.outbox_id as string | null,
      createdAt: new Date(r.created_at as string),
    }));
  });

/** Takes the tenants' pointers and failures out of the shared queue tables (`afterAll`). */
export const clearQueueOf = (tenantIds: readonly string[]): Promise<void> =>
  withConn('dispatch', 'tenant', async (c) => {
    await c.query('delete from jobs.failures where tenant_id = any($1::uuid[])', [tenantIds]);
    await c.query('delete from jobs.due where tenant_id = any($1::uuid[])', [tenantIds]);
  });
