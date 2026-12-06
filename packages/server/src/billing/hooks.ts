// The hook the billing events call when a signup has paid: it provisions the workspace
// (`provision(signupId)`, step S065). It is safe to call twice for the same signup.
import { provision } from '../provision.ts';

/** Called once the Checkout session of a signup completed and the signup is marked paid. */
export async function onPaid(signupId: string): Promise<void> {
  await provision(signupId);
}
