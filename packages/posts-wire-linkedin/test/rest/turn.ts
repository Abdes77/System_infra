// One request at the small LinkedIn: the calls it makes at the pretended network for it, and the fault it
// meets. The shared cases put a fault on a request of the wire; the network behind counts its own, and there
// may be none for one of the wire's or several. So the fault is handed on directly before the one act that
// fits it (`act`), and where there is none the front answers for itself (`delivered`).

import type { WireRequest, WireResponse } from '@erp/posts';
import type { FaultKind, PretendedNetwork } from '@erp/posts/stand-in';
import { broken, Refused, type Said, signedOut, tooMany, translated } from './answers.ts';

const HOST = 'https://linkedin.pretended.invalid';
const PLACEHOLDER = 'Bearer {{secret:oauthAccessToken}}';

export interface Fault {
  kind: FaultKind;
  ms?: number | undefined;
}
export type Delivery = ReturnType<PretendedNetwork['handle']>;
export type Bag = Record<string, unknown>;

type Asked = [method: 'GET' | 'POST' | 'DELETE', path: string, query: object, body?: unknown];

/** Of these nothing is done; of all others it is. */
const UNDONE: readonly FaultKind[] = ['lost_before', 'rate', 'sign_in', 'server_before'];

const responseOf = ({ status, headers = {}, body }: Said): WireResponse => ({
  status,
  headers,
  body: new TextEncoder().encode(body === undefined ? '' : JSON.stringify(body)),
});
/** Half a body, and no header that could name what was made. */
function halfOf({ body }: Said): WireResponse {
  const text = body === undefined ? '{"a":' : JSON.stringify(body);
  const half = body === undefined ? text : text.slice(0, Math.floor(text.length / 2));
  return { status: 200, headers: {}, body: new TextEncoder().encode(half) };
}

/** The request was answered by nobody, or by an answer cut in half whose act no one can read back. */
class Cut extends Error {}

export class Turn {
  readonly now: number;
  readonly #net: PretendedNetwork;
  readonly #token: string | null;
  readonly #fault: Fault | null;
  /** The answers of the network to the act that met the fault; null: no act met it yet. */
  #met: Delivery | null = null;

  constructor(net: PretendedNetwork, now: string, token: string | null, fault: Fault | null) {
    this.now = Date.parse(now);
    this.#net = net;
    this.#token = token;
    this.#fault = fault;
  }

  #send(r: WireRequest): Delivery {
    return this.#net.handle(r, { now: new Date(this.now).toISOString(), token: this.#token });
  }
  #request(...[method, path, query, body]: Asked): WireRequest {
    const text = new URLSearchParams(Object.entries(query)).toString();
    return {
      method,
      url: `${HOST}/${path}${text === '' ? '' : `?${text}`}`,
      headers: {
        authorization: PLACEHOLDER,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      secrets: ['oauthAccessToken'],
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    };
  }
  #read(r: WireRequest, answers: Delivery): Bag {
    const [first] = answers;
    if (first === undefined) throw new Cut();
    const { status, body } = first.response;
    const text = new TextDecoder().decode(body);
    if (status >= 400) {
      const said = JSON.parse(text) as { refused?: string };
      throw translated(status, said.refused ?? '');
    }
    try {
      return JSON.parse(text) as Bag;
    } catch {
      // Half a body. A question may be asked again, to give half of the right answer; an act may not.
      if (r.method !== 'GET') throw new Cut();
      return this.#read(r, this.#send(r));
    }
  }

  /** A call beside the one that counts: no fault meets it. */
  ask(...asked: Asked): Bag {
    const r = this.#request(...asked);
    return this.#read(r, this.#send(r));
  }
  /** The one act of this request, which meets the fault. Every further one is a call beside it. */
  act(...asked: Asked): Bag {
    return this.actWith(this.#request(...asked));
  }
  actWith(r: WireRequest): Bag {
    if (this.#fault === null || this.#met !== null) return this.#read(r, this.#send(r));
    const { kind, ms } = this.#fault;
    this.#net.fault({ kind, ...(ms === undefined ? {} : { ms }) });
    this.#met = this.#send(r);
    return this.#read(r, this.#met);
  }
  /** An act of the front alone, at the instant it takes place; left out where the fault says so. */
  own(act: (at: number) => void): void {
    const { kind = null, ms = 60_000 } = this.#fault ?? {};
    if (kind !== null && UNDONE.includes(kind)) return;
    act(kind === 'acts_late' ? this.now + ms : this.now);
  }

  /** What `run` says, as the fault lets it through. */
  delivered(run: () => Said): Delivery {
    let said: Said;
    try {
      said = run();
    } catch (error) {
      if (error instanceof Refused) said = error.said;
      else if (error instanceof Cut) said = { status: 200 };
      else throw error;
    }
    const whole = (afterMs = 0) => ({ afterMs, response: responseOf(said) });
    if (this.#fault === null) return [whole()];
    const { kind, ms = 20_000 } = this.#fault;
    if (kind === 'unreadable_after') return [{ afterMs: 0, response: halfOf(said) }];
    // `said` is the translation of the first of them; two are two of the same.
    if (this.#met !== null) return this.#met.map(({ afterMs }) => whole(afterMs));
    const instead = (refused: Refused) => [{ afterMs: 0, response: responseOf(refused.said) }];
    switch (kind) {
      case 'lost_before':
      case 'lost_after':
      case 'acts_late':
        return [];
      case 'late':
        return [whole(ms)];
      case 'twice':
        return [whole(), whole()];
      case 'rate':
        return instead(tooMany());
      case 'sign_in':
        return instead(signedOut());
      case 'server_before':
      case 'server_after':
        return instead(broken());
    }
  }
}
