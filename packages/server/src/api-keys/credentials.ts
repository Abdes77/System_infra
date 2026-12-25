// The registry of the bearer credentials of `/api/v1` (docs/design/part-09.md 2.14): the stage
// takes the kind whose prefix the bearer value starts with, and needs no change for a new kind.
// Each kind is defined once by its own file when that loads (`./kind.ts` for API keys), so a clash
// of prefixes stops the start. A kind cannot be replaced, removed or changed once defined.
import { CREDENTIAL_PREFIX } from './format.ts';

/** Who a credential stands for, once it is verified. Holds nothing of the credential itself. */
export interface ApiPrincipal {
  /** The kind of credential (`api_key`). */
  kind: string;
  id: string;
  name: string;
  /** The role of the published configuration it acts with. */
  roleId: string;
  /** When the credential ends (ISO, UTC); null: never. */
  expiresAt: string | null;
  /** The subject its calls are charged to. */
  rate: { kind: 'key'; id: string };
  /** The usage metric its calls count in. */
  meter: string;
  /**
   * What the request id of its calls starts with, so the audit names it. Only `apikey:<uuid>` also
   * tells the `commandId`s of two callers apart (`commandPrincipal` in `packages/db/src/command-log.ts`,
   * records.md §6.14): a kind with another prefix that may write is added there first.
   */
  requestIdPrefix: string;
}

export interface ApiCredentialKind {
  /**
   * What its texts start with: `[a-z0-9]+_`. Of the shape `erp<letter><digit>_` the log scrubber
   * removes a text whole (`SECRET` in `../adapters/scrub.ts`); another shape must be added there.
   */
  prefix: string;
  /** The tenant a text names, or null when it is malformed. Reads nothing. */
  tenantOf(text: string): string | null;
  /** The principal of a text that is valid in this tenant at `now`; null for every refusal. */
  verify(text: string, tenantId: string, now?: Date): Promise<ApiPrincipal | null>;
}

const kinds: ApiCredentialKind[] = [];

/**
 * Defines a kind of credential and freezes it. The same object again changes nothing; a prefix
 * that equals, starts or continues the prefix of another kind throws, and so does one of another
 * shape.
 */
export function defineApiCredentialKind(kind: ApiCredentialKind): void {
  if (kinds.includes(kind)) return;
  const { prefix } = kind;
  for (const known of kinds) {
    if (known.prefix === prefix) {
      throw new Error(`defineApiCredentialKind: the prefix "${prefix}" has a kind already`);
    }
    if (known.prefix.startsWith(prefix) || prefix.startsWith(known.prefix)) {
      throw new Error(
        `defineApiCredentialKind: of the prefixes "${prefix}" and "${known.prefix}" one starts the other`,
      );
    }
  }
  if (!CREDENTIAL_PREFIX.test(prefix)) {
    throw new TypeError(`defineApiCredentialKind: invalid prefix "${prefix}"`);
  }
  kinds.push(Object.freeze(kind));
}

/** Every kind defined in this process, in the order of definition (a copy). */
export function apiCredentialKinds(): readonly ApiCredentialKind[] {
  return [...kinds];
}
