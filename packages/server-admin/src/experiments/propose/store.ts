// The platform's home of proposals (track TAB4): `platform.experiment_proposals`, written as the
// admin role by the staff worker. It takes kinds of scope `platform` only, so that a tenant's words
// never get here. A question is claimed once with a lease, after playbooks/store.ts, but it is never
// asked a second time: whoever dies in it leaves it to `closeLost`. Money and row change in one
// transaction. Every change of a row compares what it was decided on and adds 1 to `rev`. All times
// come from the caller (`proposalClock`).
import { authDb, platformApi, type SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import type { TestVersion } from '@erp/experiments';
import { ExperimentError, isTestId, proposalHash } from '@erp/server/experiments';
import {
  answered,
  changed,
  DAY_MS,
  type Held,
  type NewValues,
  ownErrors,
  PROPOSAL_COLUMNS,
  PROPOSAL_KEPT_MS,
  PROPOSAL_LEASE_MS,
  type Proposal,
  type ProposalHome,
  proposalSets,
  requireKindOf,
} from './home.ts';
import {
  costInBooks,
  countedUsage,
  monthOf,
  RESERVED_MICRO_USD,
  reserve,
  type Spent,
  settle,
} from './money.ts';

const SCOPE = 'platform';
const db = () => authDb('admin');
type ProposalRow = Proposal & Record<string, unknown>;

/** The proposals that `rest` (where, order, limit) finds. */
const select = (
  rest: string,
  params: readonly unknown[] = [],
  conn: SqlRunner = db(),
): Promise<Proposal[]> =>
  conn.query<ProposalRow>(
    `select ${PROPOSAL_COLUMNS} from platform.experiment_proposals ${rest}`,
    params,
  );

/** Writes `set` where `where` holds; `params` are those of `where`. Null when no row does. */
async function update(
  conn: SqlRunner,
  set: NewValues,
  where: string,
  params: readonly unknown[],
): Promise<Proposal | null> {
  const { sets, params: values } = proposalSets(set, params.length);
  const [row] = await conn.query<ProposalRow>(
    `update platform.experiment_proposals set ${sets} where ${where} returning ${PROPOSAL_COLUMNS}`,
    [...params, ...values],
  );
  return row ?? null;
}

const ago = (now: Date, ms: number): string => new Date(now.getTime() - ms).toISOString();

/**
 * Runs `work` in one transaction. `work` throws the code `gone` when the row is no longer what it
 * was: then all of it is undone, the money too, and the answer is null.
 */
async function unlessGone<T>(work: (tx: SqlRunner) => Promise<T>): Promise<T | null> {
  try {
    return await ownErrors(() => db().transaction(work));
  } catch (error) {
    if (error instanceof ExperimentError && error.code === 'gone') return null;
    throw error;
  }
}

/** Writes `set` on the row while the holder has its lease, and settles the money of the question. */
const save = (held: Held, set: NewValues, spent: Spent, now: Date): Promise<Proposal | null> =>
  unlessGone(async (tx) => {
    const { id, kind } = held.proposal;
    const usage = countedUsage(spent);
    // The row first: only who still holds it may touch the money. No circle of waits comes of it,
    // because `begin`, which takes the money first, waits for `due` rows only and never for this one.
    const row = await update(
      tx,
      {
        ...set,
        model: spent.model,
        requests: spent.requests,
        inputTokens: usage?.input ?? 0,
        outputTokens: usage?.output ?? 0,
        costMicroUsd: costInBooks(spent),
        holder: null,
        leaseUntil: null,
        updatedAt: now,
      },
      `id = $1::uuid and state = 'asking' and holder = $2::uuid and lease_until > $3::timestamptz`,
      [id, held.holder, now.toISOString()],
    );
    if (!row) throw new ExperimentError('gone');
    await settle(tx, kind, held.month, spent);
    return row;
  });

export function platformHome(): ProposalHome {
  return {
    scope: SCOPE,
    read: { scope: SCOPE, platform: platformApi('admin') },

    async addDue(subjects, now) {
      for (const { kind } of subjects) requireKindOf(SCOPE, kind);
      return ownErrors(async () => {
        // In one order, so that two callers at once wait for each other and never in a circle.
        const rows = await db().query(
          `insert into platform.experiment_proposals (id, kind, subject, state, at, updated_at)
           select id, kind, subject, 'due', $4::timestamptz, $4::timestamptz
             from unnest($1::uuid[], $2::text[], $3::text[]) as new (id, kind, subject)
            order by kind, subject
           on conflict do nothing
           returning id`,
          [
            subjects.map(() => newId()),
            subjects.map((s) => s.kind),
            subjects.map((s) => s.subject),
            now.toISOString(),
          ],
        );
        return rows.length;
      });
    },

    async begin({ kind, subject }, holder, now) {
      requireKindOf(SCOPE, kind);
      const month = monthOf(now);
      const answer = await unlessGone(async (tx): Promise<Held | 'amount_used' | 'off'> => {
        // Asked first, so that a subject without a `due` row does not wait for the money.
        const [due] = await select(
          `where kind = $1 and subject = $2 and state = 'due'`,
          [kind, subject],
          tx,
        );
        if (!due) throw new ExperimentError('gone');
        const room = await reserve(tx, kind, SCOPE, now);
        if (room !== 'ok') return room;
        const proposal = await update(
          tx,
          {
            state: 'asking',
            holder,
            leaseUntil: new Date(now.getTime() + PROPOSAL_LEASE_MS),
            askedAt: now,
            costMicroUsd: RESERVED_MICRO_USD,
            updatedAt: now,
          },
          `id = $1::uuid and state = 'due' and rev = $2::int`,
          [due.id, due.rev],
        );
        if (!proposal) throw new ExperimentError('gone');
        return { proposal, holder, month };
      });
      return answer ?? 'taken';
    },

    async finish(held, saved, now) {
      requireKindOf(SCOPE, held.proposal.kind);
      const set = answered(saved);
      try {
        return await save(held, set, saved.spent, now);
      } catch (error) {
        if (!(error instanceof ExperimentError && error.code === 'tried_before')) throw error;
      }
      // The same version was proposed before, and that transaction is undone with its money.
      const again: NewValues = {
        ...set,
        state: 'refused',
        codes: ['tried_before'],
        sha256: null,
      };
      return save(held, again, saved.spent, now);
    },

    closeLost: (now) =>
      ownErrors(async () => {
        // A row that another process is working on is left to the next pass.
        const lost = await db().query(
          `update platform.experiment_proposals
              set state = 'refused', codes = '{lost}', holder = null, lease_until = null,
                  rev = rev + 1, updated_at = $1::timestamptz
            where id in (select id from platform.experiment_proposals
                          where state = 'asking' and lease_until <= $1::timestamptz
                            for update skip locked)
            returning id`,
          [now.toISOString()],
        );
        await db().query(
          `delete from platform.experiment_proposals
            where id in (select id from platform.experiment_proposals
                          where state = 'due' and at < $1::timestamptz
                            for update skip locked)`,
          [ago(now, DAY_MS)],
        );
        return lost.length;
      }),

    async move(id, rev, change, now, tx = db()) {
      if (!isTestId(id)) return null;
      return ownErrors(async () => {
        const where = 'id = $1::uuid and rev = $2::int';
        const [row] = await select(`where ${where}`, [id, rev], tx);
        // The state cannot change without the rev, so the way was decided on what is replaced.
        return row ? update(tx, changed(row, change, now), where, [id, rev]) : null;
      });
    },

    toEnter: (now, most) =>
      ownErrors(() =>
        select(
          `where state = 'written' and (enter_after is null or enter_after <= $1::timestamptz)
           order by at, id limit $2::int`,
          [now.toISOString(), most],
        ),
      ),

    of: (kind, subject) =>
      ownErrors(() => select('where kind = $1 and subject = $2 order by at, id', [kind, subject])),

    async get(id) {
      if (!isTestId(id)) return null;
      const [row] = await ownErrors(() => select('where id = $1::uuid', [id]));
      return row ?? null;
    },

    async nextDue() {
      const [row] = await ownErrors(() => select(`where state = 'due' order by at, id limit 1`));
      return row ?? null;
    },

    async dropDue(id) {
      if (!isTestId(id)) return false;
      const rows = await ownErrors(() =>
        db().query(
          `delete from platform.experiment_proposals
            where id = $1::uuid and state = 'due' returning id`,
          [id],
        ),
      );
      return rows.length > 0;
    },

    chosenOn: (day) =>
      ownErrors(async () => {
        const from = new Date(`${day}T00:00:00Z`);
        const [row] = await db().query<{ n: number }>(
          `select count(*)::int as n from platform.experiment_proposals
            where at >= $1::timestamptz and at < $2::timestamptz`,
          [from.toISOString(), new Date(from.getTime() + DAY_MS).toISOString()],
        );
        return row?.n ?? 0;
      }),

    testsOf: (kind, subject) =>
      ownErrors(async () => {
        const [row] = await db().query<{ open: boolean; returnedAt: Date | null }>(
          `select coalesce(bool_or(state in ('running', 'waits', 'watching')), false) as open,
                  max(ended_at) filter (where outcome = 'returned') as "returnedAt"
             from platform.experiments where kind = $1 and subject = $2`,
          [kind, subject],
        );
        return { open: row?.open ?? false, returnedAt: row?.returnedAt ?? null };
      }),

    expired: (now, most) =>
      ownErrors(() =>
        // Only a waiting proposal has `waits_since`: its days count from there.
        select(
          `where state in ('written', 'waits') and coalesce(waits_since, at) <= $1::timestamptz
           order by coalesce(waits_since, at), id limit $2::int`,
          [ago(now, PROPOSAL_KEPT_MS), most],
        ),
      ),

    lastAsked: () =>
      ownErrors(async () => {
        const [row] = await db().query<{ at: Date | null }>(
          `select max(asked_at) as at from platform.experiment_proposals
            where not (state = 'refused'
                       and codes && array['amount_used', 'not_asked', 'unavailable'])`,
        );
        return row?.at ?? null;
      }),

    versionsTried: (kind, subject, inUse) =>
      ownErrors(async () => {
        const tests = await db().query<{ versions: readonly TestVersion[] }>(
          'select versions from platform.experiments where kind = $1 and subject = $2',
          [kind, subject],
        );
        const proposals = await db().query<{ sha256: string }>(
          `select sha256 from platform.experiment_proposals
            where kind = $1 and subject = $2 and sha256 is not null`,
          [kind, subject],
        );
        const tested = tests.flatMap((t) => t.versions).filter((v) => v.key !== 'a');
        return [
          ...new Set([
            proposalHash(inUse),
            ...tested.map((v) => proposalHash(v.content)),
            ...proposals.map((p) => p.sha256),
          ]),
        ];
      }),
  };
}
