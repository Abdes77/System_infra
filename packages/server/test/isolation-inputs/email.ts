// Isolation inputs of `emailDomains.*`: the sending domain is derived from the subdomain of the
// tenant whose ids are given, as `domains.ts` does. `check` and `remove` swap B's subdomain in:
// the name under B's subdomain is no domain of A (nor of B, which adds none), so the answer is a
// plain NOT_FOUND. `add` has no swap case: it would succeed and echo the name. `prepare` makes
// A's own domain exist for the calls that need one (a repeat answers 409, which is fine).
import type { PrepareCall, ProcedureEntry, ProcedureInputs, TenantIds } from './types.ts';

const sendingDomain = (t: TenantIds): string => `mail.${t.subdomain}.example.test`;

const domain: ProcedureEntry = {
  input: (t) => ({ domain: sendingDomain(t) }),
  swap: { subdomain: 'subdomain' },
  prepare: async (call, t) => {
    await call('emailDomains.add', { domain: sendingDomain(t) });
  },
};

// `emailSenders.*` and `emailSettings.*` (T09CS16). The id of the calls on an existing sender is
// `spareRecordId`, an id of the tenant's own that the registry already knows, so the swap puts
// tenant B's id there: B holds no such sender and the answer is a plain NOT_FOUND. `create` has no
// swap case (it would succeed and echo the id). The valid calls need a verified domain of A:
// `prepare` adds `mail.<subdomain>.example.test`, lists it in EMAIL_FAKE_VERIFIED (the world's
// subdomains are random per run, so the test process adds the name to the variable `.env.test`
// starts with), checks it and creates the sender.
const verifiedDomain = (t: TenantIds): string => `mail.${t.subdomain}.example.test`;

const withVerifiedDomain = async (call: PrepareCall, t: TenantIds): Promise<void> => {
  const name = verifiedDomain(t);
  const listed = (process.env.EMAIL_FAKE_VERIFIED ?? '').split(',').filter((d) => d.trim() !== '');
  if (!listed.includes(name)) process.env.EMAIL_FAKE_VERIFIED = [...listed, name].join(',');
  await call('emailDomains.add', { domain: name });
  await call('emailDomains.check', { domain: name });
};

const sender = (t: TenantIds, id: string, localPart: string) => ({
  id,
  localPart,
  domain: verifiedDomain(t),
  displayName: 'Invoices',
  isDefault: false,
});

/** A verified domain and the sender of `spareRecordId` (a repeat answers the same id). */
const prepareSender = async (call: PrepareCall, t: TenantIds): Promise<void> => {
  await withVerifiedDomain(call, t);
  await call('emailSenders.create', sender(t, t.spareRecordId, 'invoices'));
};

function senderProcedures(): ProcedureInputs {
  return {
    'emailSenders.list': { input: () => undefined, swap: {} },
    'emailSenders.create': {
      input: (t) => sender(t, t.recordId, 'billing'),
      swap: {},
      prepare: withVerifiedDomain,
    },
    'emailSenders.update': {
      input: (t) => ({ id: t.spareRecordId, displayName: 'Invoices team', isDefault: true }),
      swap: { spareRecordId: 'spareRecordId' },
      prepare: prepareSender,
    },
    'emailSenders.remove': {
      input: (t) => ({ id: t.spareRecordId }),
      swap: { spareRecordId: 'spareRecordId' },
      prepare: prepareSender,
    },
    'emailSettings.get': { input: () => undefined, swap: {} },
    // Version 0 is right while A has no settings row, which holds for the one valid call.
    'emailSettings.set': {
      input: () => ({ replyTo: 'reply@example.test', alertEmail: null, expectedVersion: 0 }),
      swap: {},
    },
    'emailSettings.sendTest': {
      input: (t) => ({ senderId: t.spareRecordId }),
      swap: { spareRecordId: 'spareRecordId' },
      prepare: prepareSender,
    },
  };
}

// `emailLog.list` and `emailSuppressions.*` (T09CS08): nothing in the input names another
// tenant's row (the log is read by the tenant of the session, an address is fingerprinted with
// the tenant's id), so no swap case exists. No API call suppresses an address, so the valid
// `remove` of A answers `ok: false` (nothing suppressed, nothing written) and `check` answers
// `suppressed: false`.
const suppressedAddress = (t: TenantIds): string => `blocked@${t.subdomain}.example.test`;

function logProcedures(): ProcedureInputs {
  return {
    'emailLog.list': { input: () => ({ limit: 10 }), swap: {} },
    'emailSuppressions.check': {
      input: (t) => ({ address: suppressedAddress(t) }),
      swap: {},
    },
    'emailSuppressions.remove': {
      input: (t) => ({ address: suppressedAddress(t) }),
      swap: {},
    },
  };
}

export const procedures: ProcedureInputs = {
  ...senderProcedures(),
  ...logProcedures(),
  'emailDomains.list': { input: () => undefined, swap: {} },
  // The valid call adds a pending domain; it needs no prepared state.
  'emailDomains.add': { input: domain.input, swap: {} },
  'emailDomains.check': domain,
  'emailDomains.remove': domain,
};
