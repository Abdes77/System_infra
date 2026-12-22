// A software passkey authenticator for the server tests (docs/design/part-05.md sections 5.4 and
// 9.1): one ES256 key pair, attestation `none`. It answers the registration and authentication
// options the library hands out with the JSON a browser would post back, for a given origin, rpID,
// user-verified flag and counter. Each ceremony takes overrides that make the bad responses of the
// takeover matrix: another origin or rpID, no user verification, no user presence, a counter that
// went back, another challenge or ceremony type, a broken signature, another credential id.
// CBOR and the COSE key labels come from @simplewebauthn/server's helpers (MIT); the byte layouts
// are those of WebAuthn Level 3, sections 6.1 (authenticator data), 6.5.4 (attested credential
// data) and 8.7 (the `none` attestation).
import {
  createHash,
  generateKeyPairSync,
  type KeyObject,
  randomBytes,
  sign as signData,
} from 'node:crypto';
import type {
  AuthenticationResponseJSON,
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
  RegistrationResponseJSON,
} from '@simplewebauthn/server';
import { cose, isoCBOR } from '@simplewebauthn/server/helpers';

/** Flag bits of the authenticator data (WebAuthn section 6.1). */
const FLAG_UP = 0x01;
const FLAG_UV = 0x04;
const FLAG_BE = 0x08;
const FLAG_BS = 0x10;
const FLAG_AT = 0x40;

/** What one ceremony answers with; every field defaults to the authenticator's own settings. */
export interface CeremonyOverrides {
  /** `clientDataJSON.origin`. */
  readonly origin?: string;
  /** The rpID whose SHA-256 opens the authenticator data. */
  readonly rpID?: string;
  /** The user-verified bit (UV). */
  readonly userVerified?: boolean;
  /** The user-present bit (UP). */
  readonly userPresent?: boolean;
  /** The signature counter written into the authenticator data, instead of the next one. */
  readonly counter?: number;
  /** `clientDataJSON.challenge`, instead of the one in the options. */
  readonly challenge?: string;
  /** `clientDataJSON.type`, instead of `webauthn.create` / `webauthn.get`. */
  readonly type?: string;
  /** Flip one bit of the signature (authentication only). */
  readonly breakSignature?: boolean;
  /** Answer with another credential id (authentication only). */
  readonly credentialId?: string;
}

export interface SoftwareAuthenticatorOptions {
  /** The origin the browser would report, e.g. `https://app.erp.test`. */
  readonly origin: string;
  /** The relying party id, e.g. `app.erp.test`. */
  readonly rpID: string;
  /** Whether the authenticator verifies its user (UV bit); default true. */
  readonly userVerified?: boolean;
  /** The counter of the registration; each authentication adds one. Default 1. */
  readonly counter?: number;
  /** Backup eligible and backed up (a synced passkey); default false. */
  readonly backedUp?: boolean;
}

const b64url = (bytes: Uint8Array): string => Buffer.from(bytes).toString('base64url');
const sha256 = (bytes: Uint8Array | string): Buffer => createHash('sha256').update(bytes).digest();

function uint32(value: number): Buffer {
  const out = Buffer.alloc(4);
  out.writeUInt32BE(value >>> 0, 0);
  return out;
}

/** A passkey on a software authenticator. */
export class SoftwareAuthenticator {
  /** The credential id, base64url. */
  readonly credentialId: string;
  /** The counter the next authentication would report minus one. */
  counter: number;
  private readonly privateKey: KeyObject;
  private readonly publicKey: KeyObject;
  private readonly settings: Required<Omit<SoftwareAuthenticatorOptions, 'counter'>>;
  private userHandle: string | undefined;

  constructor(options: SoftwareAuthenticatorOptions) {
    const pair = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    this.privateKey = pair.privateKey;
    this.publicKey = pair.publicKey;
    this.credentialId = b64url(randomBytes(32));
    this.counter = options.counter ?? 1;
    this.settings = {
      origin: options.origin,
      rpID: options.rpID,
      userVerified: options.userVerified ?? true,
      backedUp: options.backedUp ?? false,
    };
  }

  /** The COSE_Key of the public key (EC2, P-256, ES256), CBOR-encoded. */
  cosePublicKey(): Uint8Array {
    const jwk = this.publicKey.export({ format: 'jwk' });
    const key = new Map<number, number | Uint8Array>([
      [cose.COSEKEYS.kty, cose.COSEKTY.EC2],
      [cose.COSEKEYS.alg, cose.COSEALG.ES256],
      [cose.COSEKEYS.crv, cose.COSECRV.P256],
      [cose.COSEKEYS.x, Buffer.from(String(jwk.x), 'base64url')],
      [cose.COSEKEYS.y, Buffer.from(String(jwk.y), 'base64url')],
    ]);
    return isoCBOR.encode(key);
  }

  private flags(o: CeremonyOverrides, attested: boolean): number {
    let flags = 0;
    if (o.userPresent ?? true) flags |= FLAG_UP;
    if (o.userVerified ?? this.settings.userVerified) flags |= FLAG_UV;
    if (this.settings.backedUp) flags |= FLAG_BE | FLAG_BS;
    if (attested) flags |= FLAG_AT;
    return flags;
  }

  private clientData(type: string, challenge: string, o: CeremonyOverrides): string {
    return b64url(
      Buffer.from(
        JSON.stringify({
          type: o.type ?? type,
          challenge: o.challenge ?? challenge,
          origin: o.origin ?? this.settings.origin,
          crossOrigin: false,
        }),
      ),
    );
  }

  /** `navigator.credentials.create()` for the given options: attestation `none`. */
  register(
    options: PublicKeyCredentialCreationOptionsJSON,
    overrides: CeremonyOverrides = {},
  ): RegistrationResponseJSON {
    this.userHandle = options.user.id;
    if (overrides.counter !== undefined) this.counter = overrides.counter;
    const credentialId = Buffer.from(this.credentialId, 'base64url');
    const length = Buffer.alloc(2);
    length.writeUInt16BE(credentialId.length, 0);
    const authData = Buffer.concat([
      sha256(overrides.rpID ?? this.settings.rpID),
      Buffer.from([this.flags(overrides, true)]),
      uint32(this.counter),
      Buffer.alloc(16), // AAGUID: zero, as `attestation: 'none'` platforms report.
      length,
      credentialId,
      this.cosePublicKey(),
    ]);
    const attestationObject = isoCBOR.encode(
      new Map<string, string | Uint8Array | Map<string, never>>([
        ['fmt', 'none'],
        ['attStmt', new Map<string, never>()],
        ['authData', authData],
      ]),
    );
    return {
      id: this.credentialId,
      rawId: this.credentialId,
      type: 'public-key',
      response: {
        clientDataJSON: this.clientData('webauthn.create', options.challenge, overrides),
        attestationObject: b64url(attestationObject),
        transports: ['internal', 'hybrid'],
      },
      clientExtensionResults: {},
      authenticatorAttachment: 'platform',
    };
  }

  /** `navigator.credentials.get()` for the given options; the counter moves on by one. */
  authenticate(
    options: PublicKeyCredentialRequestOptionsJSON,
    overrides: CeremonyOverrides = {},
  ): AuthenticationResponseJSON {
    const counter = overrides.counter ?? this.counter + 1;
    if (overrides.counter === undefined) this.counter = counter;
    const authenticatorData = Buffer.concat([
      sha256(overrides.rpID ?? this.settings.rpID),
      Buffer.from([this.flags(overrides, false)]),
      uint32(counter),
    ]);
    const clientDataJSON = this.clientData('webauthn.get', options.challenge, overrides);
    const signed = Buffer.concat([
      authenticatorData,
      sha256(Buffer.from(clientDataJSON, 'base64url')),
    ]);
    const signature = signData('sha256', signed, this.privateKey);
    if (overrides.breakSignature) {
      const last = signature.length - 1;
      signature[last] = (signature[last] as number) ^ 0x01;
    }
    const id = overrides.credentialId ?? this.credentialId;
    return {
      id,
      rawId: id,
      type: 'public-key',
      response: {
        clientDataJSON,
        authenticatorData: b64url(authenticatorData),
        signature: b64url(signature),
        ...(this.userHandle ? { userHandle: this.userHandle } : {}),
      },
      clientExtensionResults: {},
      authenticatorAttachment: 'platform',
    };
  }
}
