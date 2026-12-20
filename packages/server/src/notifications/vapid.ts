// The platform's VAPID key pair (docs/design/part-07.md section 2.7): one pair for every tenant
// host. Push is off unless all three variables are set. The key text is never put into a log
// line or an error: this module returns it to its caller and says nothing else.

export interface VapidConfig {
  publicKey: string;
  privateKey: string;
  subject: string;
}

/** The VAPID configuration from the environment, or null unless all three variables are set. */
export function vapidConfig(): VapidConfig | null {
  const publicKey = process.env.VAPID_PUBLIC_KEY?.trim() ?? '';
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim() ?? '';
  const subject = process.env.VAPID_SUBJECT?.trim() ?? '';
  if (!publicKey || !privateKey || !subject) return null;
  return { publicKey, privateKey, subject };
}
