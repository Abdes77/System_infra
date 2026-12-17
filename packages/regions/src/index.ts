// @erp/regions: signed messages between the control plane and the regions
// (docs/design/part-31.md 2.21). Server-only; Node's crypto and @erp/db/id only.
export { createEnvelope, ENVELOPE_KEYS, isEnvelope, type RegionEnvelope } from './envelope.ts';
export {
  generateKeyPair,
  KEY_ID,
  loadPrivateKey,
  loadPublicKeys,
  RegionKeyError,
  type RegionKeyPair,
  type RegionPrivateKey,
  type RegionPublicKeys,
} from './keys.ts';
export { readLimited } from './read.ts';
export { MemorySeenStore, type SeenStore } from './seen.ts';
export {
  DEFAULT_SEND_TIMEOUT_MS,
  MAX_ANSWER_BYTES,
  MAX_SEND_TIMEOUT_MS,
  type SendReason,
  type SendResult,
  sendEnvelope,
} from './send.ts';
export {
  DEFAULT_MAX_BYTES,
  DEFAULT_MAX_SKEW_SECONDS,
  MAX_SIGNATURE_HEADER,
  REGION_MESSAGE_CODES,
  type RegionMessageCode,
  RegionMessageError,
  SIGNATURE_HEADER,
  SIGNED_PREFIX,
  type SignedEnvelope,
  signEnvelope,
  type VerifyOptions,
  verifyEnvelope,
} from './sign.ts';
