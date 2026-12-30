// The knowledge items store (TKNWS04; autobuild/SPEC.md Q37.4): each function, versions and
// conflicts, the cap of 500 active facts under two parallel creates, `edited_by` on a person's
// edit of a website fact, the audience of a fact (TWS5S02), and the audit rows and events every change writes.
import { ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { KnowledgeConflictError, KnowledgeNotFoundError } from '../../src/knowledge/errors.ts';
import {
  activeItemCount,
  archiveItem,
  createItem,
  type KnowledgeItem,
  listItems,
  lockActiveItems,
  MAX_ACTIVE_ITEMS,
  pinItem,
  readItem,
  updateItem,
} from '../../src/knowledge/items.ts';
import {
  asMigrator,
  auditOf,
  eventsOf,
  inChange,
  type KnowledgeTenant,
  knowledgeTenant,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

/** The issues of a `ValidationError`, or a failure. */
async function issuesOf(promise: Promise<unknown>) {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(ValidationError);
  return (error as ValidationError).issues;
}

/** A website fact, as the extraction would store it (plain SQL; the store never writes one). */
async function seedWebsiteItem(
  t: KnowledgeTenant,
  input: { category: string; title: string; position?: number },
): Promise<string> {
  const id = newId();
  await inChange(t.db, (tx) =>
    tx.query(
      `insert into tenant.knowledge_items (tenant_id, id, source_id, origin, category, title,
         content, quote, page_url, key, position)
       values ($1::uuid, $2::uuid, $3::uuid, 'website', $4, $5, 'From the site.',
         'a quote from the page', 'https://example.test/', $6, $7)`,
      [tx.tenantId, id, newId(), input.category, input.title, `key-${id}`, input.position ?? 0],
    ),
  );
  return id;
}

async function itemCount(t: KnowledgeTenant): Promise<number> {
  return t.db.read((tx) => activeItemCount(tx));
}

describe('knowledge items store', () => {
  let t: KnowledgeTenant;

  beforeAll(async () => {
    t = await knowledgeTenant('knit');
  }, 60_000);

  it('createItem adds a manual fact with clean text, the next position, an audit row and an event', async () => {
    const actor = t.actor();
    const first = await createItem(t.db, actor, {
      category: 'hours',
      title: '  Opening\n hours ',
      content: 'Mon–Fri 8–17\r\n\r\n\r\n\r\nSat closed\u0007',
    });
    expect(first).toMatchObject({
      origin: 'manual',
      category: 'hours',
      title: 'Opening hours',
      content: 'Mon–Fri 8–17\n\nSat closed',
      sourceId: null,
      quote: null,
      key: null,
      pinned: false,
      archivedAt: null,
      editedBy: null,
      position: 0,
      version: 1,
      createdBy: t.userId,
      updatedBy: t.userId,
    });
    expect(first).not.toHaveProperty('search');
    const second = await createItem(t.db, actor, {
      category: 'hours',
      title: 'Holidays',
      content: 'Closed on public holidays.',
      pinned: true,
    });
    expect(second).toMatchObject({ position: 1, pinned: true });
    const placed = await createItem(t.db, actor, {
      category: 'hours',
      title: 'Placed',
      content: 'At a given position.',
      position: 40,
    });
    expect(placed.position).toBe(40);

    expect(await auditOf(t, first.id)).toEqual([
      {
        action: 'knowledge.item.create',
        actor_user_id: t.userId,
        detail: { category: 'hours', origin: 'manual', pinned: false },
      },
    ]);
    expect(await eventsOf(t, first.id)).toEqual([{ payload: { id: first.id } }]);
    expect(await readItem(t.db, first.id)).toEqual(first);
  });

  it('refuses invalid input before anything is written', async () => {
    const before = await itemCount(t);
    const issues = await issuesOf(
      createItem(t.db, t.actor(), {
        category: 'gossip' as never,
        title: ' \n ',
        content: 'x'.repeat(4001),
        position: -1,
        pinned: 'yes' as never,
      }),
    );
    expect(issues.map((i) => i.code)).toEqual([
      'knowledge_invalid_category',
      'knowledge_invalid_title',
      'knowledge_invalid_content',
      'knowledge_invalid_flag',
      'knowledge_invalid_position',
    ]);
    expect(
      (
        await issuesOf(
          createItem(t.db, t.actor(), { category: 'faq', title: 't'.repeat(201), content: 'ok' }),
        )
      ).map((i) => i.path),
    ).toEqual(['title']);
    // The longest title and content the table takes, counted in characters.
    const longest = await createItem(t.db, t.actor(), {
      category: 'faq',
      title: 'é'.repeat(200),
      content: '€'.repeat(4000),
    });
    expect(longest.title).toHaveLength(200);
    expect(await itemCount(t)).toBe(before + 1);
    const audits = await asMigrator<{ n: number }>(
      t,
      `select count(*)::int as n from tenant.audit_log
        where tenant_id = $1::uuid and object_kind = 'knowledge_item'`,
    );
    expect(audits[0]?.n).toBe(before + 1);
  });

  it('listItems answers the display order, by category, with or without archived facts', async () => {
    const own = await knowledgeTenant('knls');
    const a = own.actor();
    const faq = await createItem(own.db, a, { category: 'faq', title: 'Q', content: 'A' });
    const web = await seedWebsiteItem(own, { category: 'services', title: 'From site' });
    const svc2 = await createItem(own.db, a, {
      category: 'services',
      title: 'Second',
      content: 'B',
      position: 5,
    });
    const svc1 = await createItem(own.db, a, {
      category: 'services',
      title: 'First',
      content: 'C',
      position: 1,
    });
    const area = await createItem(own.db, a, {
      category: 'service_area',
      title: 'Area',
      content: 'D',
    });
    const gone = await createItem(own.db, a, { category: 'other', title: 'Old', content: 'E' });
    await archiveItem(own.db, a, { id: gone.id, expectedVersion: 1, archived: true });

    const ids = (items: KnowledgeItem[]) => items.map((i) => i.id);
    expect(ids(await listItems(own.db))).toEqual([svc1.id, svc2.id, web, area.id, faq.id]);
    expect(ids(await listItems(own.db, { category: 'services' }))).toEqual([svc1.id, svc2.id, web]);
    expect(ids(await listItems(own.db, { includeArchived: true }))).toEqual([
      svc1.id,
      svc2.id,
      web,
      area.id,
      faq.id,
      gone.id,
    ]);
    expect(ids(await listItems(own.db, { category: 'other' }))).toEqual([]);
    // Another tenant's facts are not there.
    expect(await listItems(t.db, { category: 'service_area' })).toEqual([]);
  }, 30_000);

  it('updateItem changes a fact at its version, marks it edited and audits the changed fields', async () => {
    const item = await createItem(t.db, t.actor(), {
      category: 'pricing',
      title: 'Call-out fee',
      content: '$80',
    });
    const updated = await updateItem(t.db, t.actor(), {
      id: item.id,
      expectedVersion: 1,
      title: ' Call-out  fee ',
      content: '$90 per visit',
      category: 'policies',
      position: 3,
    });
    expect(updated).toMatchObject({
      title: 'Call-out fee',
      content: '$90 per visit',
      category: 'policies',
      position: 3,
      version: 2,
      editedBy: t.userId,
      updatedBy: t.userId,
    });
    expect(updated.updatedAt.getTime()).toBeGreaterThanOrEqual(item.updatedAt.getTime());

    await expect(
      updateItem(t.db, t.actor(), { id: item.id, expectedVersion: 1, content: 'stale' }),
    ).rejects.toBeInstanceOf(KnowledgeConflictError);
    await expect(
      updateItem(t.db, t.actor(), { id: newId(), expectedVersion: 1, content: 'x' }),
    ).rejects.toBeInstanceOf(KnowledgeNotFoundError);
    await expect(
      updateItem(t.db, t.actor(), { id: 'not-an-id', expectedVersion: 1, content: 'x' }),
    ).rejects.toBeInstanceOf(KnowledgeNotFoundError);
    expect(
      (
        await issuesOf(updateItem(t.db, t.actor(), { id: item.id, expectedVersion: 2, title: '' }))
      ).map((i) => i.code),
    ).toEqual(['knowledge_invalid_title']);
    expect((await readItem(t.db, item.id))?.version).toBe(2);

    expect((await auditOf(t, item.id)).map((r) => [r.action, r.detail])).toEqual([
      ['knowledge.item.create', { category: 'pricing', origin: 'manual', pinned: false }],
      ['knowledge.item.update', { changed: ['category', 'content', 'position'] }],
    ]);
    expect(await eventsOf(t, item.id)).toEqual([
      { payload: { id: item.id } },
      { payload: { id: item.id } },
    ]);
  });

  it('createItem stores the audience: public when none is named; the audit row names a given one', async () => {
    const base = { category: 'policies' as const, title: 'Discount', content: 'At most 10%.' };
    const plain = await createItem(t.db, t.actor(), base);
    expect(plain).toMatchObject({ audience: 'public', takenAt: null });
    const internal = await createItem(t.db, t.actor(), { ...base, audience: 'internal' });
    expect(internal).toMatchObject({ audience: 'internal', takenAt: null, editedBy: null });
    const named = await createItem(t.db, t.actor(), { ...base, audience: 'public' });
    expect(await readItem(t.db, internal.id)).toEqual(internal);
    const listed = await listItems(t.db, { category: 'policies' });
    expect(listed.find((i) => i.id === internal.id)?.audience).toBe('internal');

    const detail = { category: 'policies', origin: 'manual', pinned: false };
    expect((await auditOf(t, plain.id)).map((r) => r.detail)).toEqual([detail]);
    expect((await auditOf(t, internal.id)).map((r) => r.detail)).toEqual([
      { ...detail, audience: 'internal' },
    ]);
    expect((await auditOf(t, named.id)).map((r) => r.detail)).toEqual([
      { ...detail, audience: 'public' },
    ]);
  });

  it('updateItem changes the audience as an edit of a person and leaves it when none is named', async () => {
    const id = await seedWebsiteItem(t, { category: 'reviews', title: 'Reviews' });
    expect(await readItem(t.db, id)).toMatchObject({ audience: 'public', editedBy: null });
    const hidden = await updateItem(t.db, t.actor(), {
      id,
      expectedVersion: 1,
      audience: 'internal',
    });
    expect(hidden).toMatchObject({
      audience: 'internal',
      title: 'Reviews',
      content: 'From the site.',
      editedBy: t.userId,
      version: 2,
    });
    // Without an audience it stays, also through a pin and an archive.
    const edited = await updateItem(t.db, t.actor(), { id, expectedVersion: 2, content: 'New.' });
    expect(edited.audience).toBe('internal');
    const same = await updateItem(t.db, t.actor(), {
      id,
      expectedVersion: 3,
      audience: 'internal',
    });
    expect(same.version).toBe(4);
    const pinned = await pinItem(t.db, t.actor(), { id, expectedVersion: 4, pinned: true });
    expect(pinned.audience).toBe('internal');
    const gone = await archiveItem(t.db, t.actor(), { id, expectedVersion: 5, archived: true });
    expect(gone.audience).toBe('internal');

    expect((await auditOf(t, id)).map((r) => r.detail)).toEqual([
      { changed: ['audience'], audience: 'internal' },
      { changed: ['content'] },
      { changed: [], audience: 'internal' },
      { pinned: true },
      { archived: true },
    ]);
  });

  it('refuses an unknown audience before anything is written', async () => {
    const refused = [{ path: 'audience', code: 'knowledge_invalid_audience' }];
    const item = await createItem(t.db, t.actor(), {
      category: 'faq',
      title: 'Parking',
      content: 'Behind the shop.',
    });
    const before = await itemCount(t);
    for (const audience of ['members', '', 'Public', null, ['public']] as never[]) {
      const input = { category: 'faq' as const, title: 'Q', content: 'A', audience };
      expect(await issuesOf(createItem(t.db, t.actor(), input))).toEqual(refused);
      expect(
        await issuesOf(updateItem(t.db, t.actor(), { id: item.id, expectedVersion: 1, audience })),
      ).toEqual(refused);
    }
    expect(await itemCount(t)).toBe(before);
    expect(await readItem(t.db, item.id)).toEqual(item);
    expect(await auditOf(t, item.id)).toHaveLength(1);
  });

  it('a fact of another tenant is not found', async () => {
    const other = await knowledgeTenant('knot');
    const theirs = await createItem(other.db, other.actor(), {
      category: 'team',
      title: 'Owner',
      content: 'Sam',
    });
    await expect(
      updateItem(t.db, t.actor(), { id: theirs.id, expectedVersion: 1, content: 'mine' }),
    ).rejects.toBeInstanceOf(KnowledgeNotFoundError);
    await expect(
      pinItem(t.db, t.actor(), { id: theirs.id, expectedVersion: 1, pinned: true }),
    ).rejects.toBeInstanceOf(KnowledgeNotFoundError);
    expect(await readItem(t.db, theirs.id)).toBeNull();
    expect((await readItem(other.db, theirs.id))?.content).toBe('Sam');
  }, 30_000);

  it("a person's update or archive of a website fact sets edited_by; a pin does not", async () => {
    const webId = await seedWebsiteItem(t, { category: 'warranties', title: 'Warranty' });
    const seeded = await readItem(t.db, webId);
    expect(seeded).toMatchObject({ origin: 'website', editedBy: null, version: 1 });
    const pinned = await pinItem(t.db, t.actor(), { id: webId, expectedVersion: 1, pinned: true });
    expect(pinned).toMatchObject({ pinned: true, editedBy: null, version: 2 });
    const edited = await updateItem(t.db, t.actor(), {
      id: webId,
      expectedVersion: 2,
      content: 'Ten years on every roof.',
    });
    expect(edited).toMatchObject({
      origin: 'website',
      editedBy: t.userId,
      content: 'Ten years on every roof.',
      quote: 'a quote from the page',
      version: 3,
    });

    const otherWeb = await seedWebsiteItem(t, { category: 'brands', title: 'Brands' });
    const archived = await archiveItem(t.db, t.actor(), {
      id: otherWeb,
      expectedVersion: 1,
      archived: true,
    });
    expect(archived.editedBy).toBe(t.userId);
    expect(archived.archivedAt).toBeInstanceOf(Date);
  });

  it('archiveItem archives and restores at the version; pinItem pins and unpins', async () => {
    const item = await createItem(t.db, t.actor(), {
      category: 'financing',
      title: 'Plans',
      content: 'Monthly plans.',
    });
    const archived = await archiveItem(t.db, t.actor(), {
      id: item.id,
      expectedVersion: 1,
      archived: true,
    });
    expect(archived).toMatchObject({ version: 2, editedBy: t.userId });
    expect(archived.archivedAt).toBeInstanceOf(Date);
    expect((await listItems(t.db, { category: 'financing' })).map((i) => i.id)).not.toContain(
      item.id,
    );
    await expect(
      archiveItem(t.db, t.actor(), { id: item.id, expectedVersion: 1, archived: false }),
    ).rejects.toBeInstanceOf(KnowledgeConflictError);
    const restored = await archiveItem(t.db, t.actor(), {
      id: item.id,
      expectedVersion: 2,
      archived: false,
    });
    expect(restored).toMatchObject({ archivedAt: null, version: 3 });

    const pinned = await pinItem(t.db, t.actor(), {
      id: item.id,
      expectedVersion: 3,
      pinned: true,
    });
    expect(pinned).toMatchObject({ pinned: true, version: 4 });
    await expect(
      pinItem(t.db, t.actor(), { id: item.id, expectedVersion: 3, pinned: false }),
    ).rejects.toBeInstanceOf(KnowledgeConflictError);
    const unpinned = await pinItem(t.db, t.actor(), {
      id: item.id,
      expectedVersion: 4,
      pinned: false,
    });
    expect(unpinned).toMatchObject({ pinned: false, version: 5 });
    await expect(
      archiveItem(t.db, t.actor(), { id: newId(), expectedVersion: 1, archived: true }),
    ).rejects.toBeInstanceOf(KnowledgeNotFoundError);

    expect((await auditOf(t, item.id)).map((r) => [r.action, r.detail])).toEqual([
      ['knowledge.item.create', { category: 'financing', origin: 'manual', pinned: false }],
      ['knowledge.item.archive', { archived: true }],
      ['knowledge.item.archive', { archived: false }],
      ['knowledge.item.pin', { pinned: true }],
      ['knowledge.item.pin', { pinned: false }],
    ]);
    expect(await eventsOf(t, item.id)).toHaveLength(5);
  });

  it('holds the cap of 500 active facts under two parallel creates, and on a restore', async () => {
    const own = await knowledgeTenant('kncap');
    const ids = Array.from({ length: MAX_ACTIVE_ITEMS - 1 }, () => newId());
    await inChange(own.db, (tx) =>
      tx.query(
        `insert into tenant.knowledge_items (tenant_id, id, origin, category, title, content,
           position)
         select $1::uuid, u.id, 'manual', 'faq', 'Fact ' || u.n, 'Text ' || u.n, u.n::int
           from unnest($2::uuid[]) with ordinality as u(id, n)`,
        [tx.tenantId, ids],
      ),
    );
    expect(await itemCount(own)).toBe(MAX_ACTIVE_ITEMS - 1);
    // An archived fact does not count.
    const archived = await createItem(own.db, own.actor(), {
      category: 'other',
      title: 'Archived',
      content: 'x',
    });
    await archiveItem(own.db, own.actor(), { id: archived.id, expectedVersion: 1, archived: true });

    const results = await Promise.allSettled(
      ['One', 'Two'].map((title) =>
        createItem(own.db, own.actor(), { category: 'faq', title, content: title }),
      ),
    );
    const won = results.filter((r) => r.status === 'fulfilled');
    const lost = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
    expect(won).toHaveLength(1);
    expect(lost).toHaveLength(1);
    const reason: unknown = lost[0]?.reason;
    expect(reason).toBeInstanceOf(ValidationError);
    expect((reason as ValidationError).issues).toEqual([
      { path: 'items', code: 'knowledge_item_limit' },
    ]);
    expect(await itemCount(own)).toBe(MAX_ACTIVE_ITEMS);

    // A restore past the cap is refused and changes nothing; an edit of an active fact is not.
    expect(
      await issuesOf(
        archiveItem(own.db, own.actor(), { id: archived.id, expectedVersion: 2, archived: false }),
      ),
    ).toEqual([{ path: 'items', code: 'knowledge_item_limit' }]);
    expect(await readItem(own.db, archived.id)).toMatchObject({ version: 2 });
    expect((await readItem(own.db, archived.id))?.archivedAt).toBeInstanceOf(Date);
    const kept = await updateItem(own.db, own.actor(), {
      id: ids[0] as string,
      expectedVersion: 1,
      content: 'Still fine',
    });
    expect(kept.version).toBe(2);

    // Only the winner's create and the two archive changes were audited.
    const audits = await asMigrator<{ action: string; n: number }>(
      own,
      `select action, count(*)::int as n from tenant.audit_log
        where tenant_id = $1::uuid and object_kind = 'knowledge_item'
        group by action order by action`,
    );
    expect(audits).toEqual([
      { action: 'knowledge.item.archive', n: 1 },
      { action: 'knowledge.item.create', n: 2 },
      { action: 'knowledge.item.update', n: 1 },
    ]);
  }, 30_000);

  it('a create waits for a write that holds the knowledge lock and counts what it committed', async () => {
    // Deterministic form of the parallel case: a transaction takes the lock and adds the 500th
    // fact; a create started meanwhile must wait for it and then be refused. Without the lock the
    // create would count 499 (the 500th is not committed yet) and the tenant would hold 501.
    const own = await knowledgeTenant('knwait');
    const ids = Array.from({ length: MAX_ACTIVE_ITEMS - 1 }, () => newId());
    await inChange(own.db, (tx) =>
      tx.query(
        `insert into tenant.knowledge_items (tenant_id, id, origin, category, title, content)
         select $1::uuid, u, 'manual', 'faq', 'Fact', 'Text' from unnest($2::uuid[]) as u`,
        [tx.tenantId, ids],
      ),
    );
    let release = (): void => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let entered = (): void => {};
    const inside = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const holder = inChange(own.db, async (tx) => {
      await lockActiveItems(tx);
      await tx.query(
        `insert into tenant.knowledge_items (tenant_id, id, origin, category, title, content)
         values ($1::uuid, $2::uuid, 'manual', 'faq', 'Last', 'Text')`,
        [tx.tenantId, newId()],
      );
      entered();
      await gate;
    });
    await inside;
    let settled = false;
    const racing = createItem(own.db, own.actor(), {
      category: 'faq',
      title: 'Late',
      content: 'Too many',
    }).then(
      (item) => {
        settled = true;
        return item;
      },
      (error: unknown) => {
        settled = true;
        return error;
      },
    );
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(settled).toBe(false);
    release();
    await holder;
    const outcome = await racing;
    expect(outcome).toBeInstanceOf(ValidationError);
    expect((outcome as ValidationError).issues).toEqual([
      { path: 'items', code: 'knowledge_item_limit' },
    ]);
    expect(await itemCount(own)).toBe(MAX_ACTIVE_ITEMS);
  }, 30_000);

  it('lockActiveItems and activeItemCount work inside a write transaction', async () => {
    const own = await knowledgeTenant('knlock');
    await createItem(own.db, own.actor(), { category: 'faq', title: 'Q', content: 'A' });
    const counted = await inChange(own.db, async (tx) => {
      await lockActiveItems(tx);
      await lockActiveItems(tx);
      return activeItemCount(tx);
    });
    expect(counted).toBe(1);
    // The lock is per tenant: another tenant's write does not wait for it.
    const order: string[] = [];
    await inChange(own.db, async (tx) => {
      await lockActiveItems(tx);
      await createItem(t.db, t.actor(), { category: 'faq', title: 'Elsewhere', content: 'B' });
      order.push('other tenant wrote');
    });
    expect(order).toEqual(['other tenant wrote']);
  }, 30_000);
});
