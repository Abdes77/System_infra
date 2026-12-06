// The hook the billing events call when a signup has paid. Provisioning (step S065) fills it
// with `provision(signupId)`; until then a paid signup stays `paid` and no workspace is made.
// It must be safe to call twice for the same signup.

/** Called once the Checkout session of a signup completed and the signup is marked paid. */
export async function onPaid(_signupId: string): Promise<void> {}
