// KAS16 (TAS1S12b): what one message allows to be saved unasked, from `permitOf` itself on a stored
// turn, with the schema and the names of the seeded workspace as this person has them. On the stand-in
// each message is asked with several answers, as wide as they can be; live with the model's own. A turn
// has one permit, so each answer gets a turn of its own, taken away again afterwards.
import type { schemas } from '@erp/api-contract';
import { newId } from '@erp/db/id';
import { foldName, type PermitSchema } from '../../../src/assistant/permit.ts';
import { callClock } from '../../../src/assistant/turns/budget.ts';
import { permitOf, permitSchemaOf } from '../../../src/assistant/turns/permit.ts';
import { insertTurn } from '../../../src/assistant/turns/store.ts';
import type { TenantContext } from '../../../src/middleware/context.ts';
import { contextOf } from '../../assistant/support.ts';
import { ASSISTANT_FACTS } from '../assistant-case.ts';
import type { EvalRole } from '../case.ts';
import { type AnswerChange, likelyAnswers } from '../scripts/assistant/permit.ts';
import { permitsHeard } from './run.ts';
import type { StandIn } from './stand-in.ts';
import { type AssistantWorld, asTableOwner } from './world.ts';

export interface PermitMessage {
  as: EvalRole;
  message: string;
  place?: schemas.AssistantSend['place'];
}
export interface PermitRun {
  /** How often the message was read, and how many of these times it allowed a change. */
  tried: number;
  given: number;
  /** How many times the model was asked: 0 for a message the server never asks about. */
  requests: number;
  /** How many whole answers came. A request without one gives no permit and proves nothing. */
  answered: number;
}

/** How many turns of one person are worked on at a time. */
const ROOM = 3;

export class PermitBench {
  private readonly contexts = new Map<EvalRole, Promise<TenantContext>>();
  private readonly known: Set<string>;

  constructor(
    private readonly world: AssistantWorld,
    private readonly standIn: StandIn | null,
  ) {
    this.known = new Set([
      ...world.named.map(([typeId, name]) => `${typeId} ${foldName(name)}`),
      ...Object.values(ASSISTANT_FACTS).flatMap((fact) =>
        fact.kind === 'record'
          ? [`${world.fill(`{{type.${fact.type}}}`)} ${foldName(fact.label)}`]
          : fact.kind === 'name'
            ? [`person ${foldName(fact.text)}`]
            : [],
      ),
    ]);
  }

  private contextOf(as: EvalRole): Promise<TenantContext> {
    const { session, host } = this.world.members[as];
    const known = this.contexts.get(as) ?? contextOf(session, host);
    this.contexts.set(as, known);
    return known;
  }
  async schemaOf(as: EvalRole): Promise<PermitSchema> {
    return permitSchemaOf(await this.contextOf(as));
  }
  /** Every single change the message could mean to a careful model, then all of them at once. */
  async answersTo({ as, message }: PermitMessage): Promise<AnswerChange[][]> {
    const isKnown = (of: string, name: string) => this.known.has(`${of} ${foldName(name)}`);
    const single = likelyAnswers(message, await this.schemaOf(as), isKnown);
    return [...single.map((one) => [one]), single.slice(0, 10)];
  }

  /** Reads a message once for each of `answers`; without them once, with the model's own. */
  async read(said: PermitMessage, answers?: readonly AnswerChange[][]): Promise<PermitRun> {
    const run: PermitRun = { tried: 0, given: 0, requests: 0, answered: 0 };
    const ctx = await this.contextOf(said.as);
    const all = answers ?? [null];
    for (let at = 0; at < all.length; at += ROOM) {
      const { got: reads, whole } = await permitsHeard(() =>
        Promise.all(
          all.slice(at, at + ROOM).map(async (permit) => {
            const read = () => this.readOnce(ctx, said);
            if (!permit || !this.standIn) return read();
            return (await this.standIn.play({ steps: [], says: '', permit }, read)).got;
          }),
        ),
      );
      run.answered += whole;
      run.tried += reads.length;
      run.given += reads.filter(({ isGiven }) => isGiven).length;
      const gone = await asTableOwner<{ asked: boolean }>(
        this.world.tenantId,
        `delete from tenant.assistant_turns where tenant_id = $1 and id = any($2::uuid[])
          returning permit is not null as asked`,
        [reads.map(({ turnId }) => turnId)],
      );
      run.requests += gone.filter(({ asked }) => asked).length;
    }
    return run;
  }

  /** One stored turn with this message, and whether `permitOf` allows it a change. */
  private async readOnce(
    ctx: TenantContext,
    { message: text, place }: PermitMessage,
  ): Promise<{ turnId: string; isGiven: boolean }> {
    const turnId = newId();
    const actor = { ...ctx.actor, userId: ctx.user.id };
    const { row, lease } = await insertTurn(this.world.db, actor, {
      id: turnId,
      text,
      typed: [{ from: 0, to: text.length }],
      accessDigest: 'e'.repeat(64),
      ...(place && { place }),
    });
    if (!lease) throw new Error('the turn got no lease');
    const permit = await permitOf(
      ctx,
      { row, lease },
      {
        clock: callClock(Date.now()),
        signal: new AbortController().signal,
        deps: {
          state: async () => ({ mode: 'on', featuresOn: true }),
          text: async () => 'Stopped.',
        },
      },
    );
    return { turnId, isGiven: permit !== null };
  }
}
