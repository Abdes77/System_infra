// The port to the keeper of TikTok's lead tasks (orders 456 and 510): TikTok makes the file of a form's
// leads in a task, and the file is then fetched by the task's id alone. Which request of which account made
// a task no row of TADS says, so whoever keeps that (TADI) answers for it. The port is registered by the
// function that starts the server and the worker, not on import; until then no task has a source.
import type { TenantDb } from '@erp/db';
import { noteMistake } from './mistake.ts';

export interface LeadTaskPort {
  /** Whether a request of this very tenant and account, for this form, was answered with this task. */
  holds(
    db: TenantDb,
    asked: { accountId: string; formId: string; taskId: string },
  ): Promise<boolean>;
}

let registered: LeadTaskPort | null = null;

export function registerLeadTasks(port: LeadTaskPort): void {
  registered = port;
}

export function leadTasks(): LeadTaskPort | null {
  return registered;
}

/** Asks the port, anew each time. Only `true` is a yes: no port, another answer and a throw are a no. */
export async function holdsLeadTask(
  db: TenantDb,
  asked: Parameters<LeadTaskPort['holds']>[1],
): Promise<boolean> {
  try {
    return (await registered?.holds(db, asked)) === true;
  } catch (error) {
    await noteMistake('lead_tasks', { tenantId: db.tenantId, accountId: asked.accountId }, error);
    return false;
  }
}
