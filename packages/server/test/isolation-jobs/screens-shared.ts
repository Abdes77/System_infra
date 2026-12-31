// The isolation entries of the jobs of shared screens (packages/server/test/isolation-jobs/README.md).
// `screens.share.send` runs on its queued topic. A's events name A's queued link and A's queued copy
// (the valid events); the others name B's two and C's tenant id in their place: a share is read in A
// only, so nothing of B or C is sent or changed. What a run produced is the mail to the address of
// each of A's shares and the documents the fake renderer kept since: the copy holds A's text and A's
// record, read as A's owner.
// `prepare` gives A's copy the number of its owner's rights as they are now: the case of another job
// published a configuration since the world was built, and a copy asked for under another one is
// not sent.
// The scheduled job `screens.share.expire` runs on its queued topic with an empty payload (a
// schedule gives it none): it reads and changes the shares of the run's tenant only.
import { getTenantDb } from '@erp/db';
import { withConn } from '@erp/db/testing';
import { createAttributeCache, createRoleCache } from '@erp/permissions/server';
import { readFakeInboxSince } from '../../src/adapters/email.ts';
import { readFakePdfs } from '../../src/adapters/pdf.ts';
import { permissionsVersion } from '../../src/context.ts';
import { recipientAccess } from '../../src/notifications/recipient.ts';
import type { TenantIds } from '../isolation-inputs/types.ts';
import type { JobInputs } from './types.ts';

const SEND_TOPIC = 'job.screens.share.send';
const EXPIRE_TOPIC = 'job.screens.share.expire';

/** When the send case wrote its events: the mails and documents from then on are its. */
let sendFrom = 0;

/** Asks for A's queued copy as the owner with the rights of this moment would. */
async function askNow({ tenantId, ownerId, sharedScreenCopyId }: TenantIds): Promise<void> {
  const owner = await recipientAccess(getTenantDb(tenantId), tenantId, ownerId, 'k1-share', null, {
    roles: createRoleCache(),
    attributes: createAttributeCache(),
  });
  if (!owner) throw new Error("screens.share.send: A's owner is no member");
  const { config, configVersion, attributesHash } = owner.access;
  await withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    await c.query(
      `update tenant.shared_screens set permissions_version = $3
        where tenant_id = $1::uuid and id = $2::uuid`,
      [
        tenantId,
        sharedScreenCopyId,
        permissionsVersion(config.heldRoleIds, configVersion, attributesHash),
      ],
    );
    await c.query('commit');
  });
}

export const jobs: JobInputs = {
  'screens.share.send': {
    prepare: ({ a }) => askNow(a),
    events: ({ a, b, c }) => {
      sendFrom = Date.now();
      return [
        a.sharedScreenMailId,
        a.sharedScreenCopyId,
        b.sharedScreenMailId,
        b.sharedScreenCopyId,
        c.tenantId,
      ].map((shareId) => ({ topic: SEND_TOPIC, payload: { shareId } }));
    },
    produced: async ({ a, b }) => {
      const inbox = (kind: string, mark: string) =>
        readFakeInboxSince(`${kind}.${mark}@example.test`, sendFrom);
      const [link, copy] = [await inbox('link', a.subdomain), await inbox('copy', a.subdomain)];
      if (!link.some((mail) => mail.text.includes(`/shared/${a.sharedScreenMailId}`))) {
        throw new Error("screens.share.send mailed no link of A's share");
      }
      if (!copy.some((mail) => mail.attachments.length === 1)) {
        throw new Error("screens.share.send mailed no copy of A's share");
      }
      const made = readFakePdfs().filter((pdf) => Date.parse(pdf.at) >= sendFrom);
      const parts = [`${a.subdomain} mailed copy text`, `${a.subdomain} record`];
      if (!made.some((pdf) => parts.every((part) => pdf.html.includes(part)))) {
        throw new Error("screens.share.send made no document of A's copy");
      }
      const theirs = [await inbox('link', b.subdomain), await inbox('copy', b.subdomain)];
      return { link, copy, made, theirs };
    },
  },
  'screens.share.expire': {
    events: () => [{ topic: EXPIRE_TOPIC, payload: {} }],
  },
};
