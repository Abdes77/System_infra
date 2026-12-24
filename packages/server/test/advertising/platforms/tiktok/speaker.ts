// The stand-in of TikTok (Q41.1504): the frame and the list of its parts. A part knows its paths,
// what a request on them asks and how TikTok answers. A later step adds a file and a part in newParts.
import type { WireRequest, WireResponse } from '../../../../../ads-wire-tiktok/src/wire.ts';
import { changeParts } from './speaker-change.ts';
import { leadParts, type Recorded } from './speaker-leads.ts';
import { readPart } from './speaker-read.ts';
import { envelopeOf, fail, fieldsOf, type PathRule } from './speaker-request.ts';
import type { Heard, Json, Speaker } from './speaker-types.ts';

/** What a request does not say and TikTok knows. */
export interface SpeakerWorld {
  account(id: string): { currency: string; digits: number; timeZone: string } | null;
  /** Made on the ordinary path, not as Smart+. */
  byHand?(kind: string, id: string): boolean;
  now(): string;
  /** Only for recorded answers, which are cut to a few rows of a page. */
  shortPages?: boolean;
}

/** One request, read strictly: the path below /open_api/v1.3, members of query and body as values. */
export interface Asked {
  method: 'GET' | 'POST';
  path: string;
  fields: Readonly<Record<string, Json>>;
  headers: Readonly<Record<string, string>>;
  /** Of the body as it came. */
  bytes: number;
}

export interface SpeakerPart {
  /** The operations of this part, as the check must find them. */
  operations: readonly string[];
  /** `GET /campaign/get/` -> the members TikTok knows there, their type and whether they are required. */
  paths: Readonly<Record<string, PathRule>>;
  hears(asked: Asked, world: SpeakerWorld): Heard | null;
  says: Readonly<
    Record<
      string,
      (heard: Heard, value: Json, world: SpeakerWorld) => { data: Json } | WireResponse
    >
  >;
  /** operation -> member path -> why the wire takes it and does not send it. */
  unheard: Readonly<Record<string, Readonly<Record<string, string>>>>;
  /** Fixtures that another operation sends in the same words: `<operation>/<file>` -> the operation heard. */
  twins?: Readonly<Record<string, string>>;
  /** For the check: the part as it stood when a recorded request of the wire was made. */
  recorded?(fixture: Recorded): SpeakerPart;
  /** What the part has counted. */
  seen?(): Partial<Seen>;
}

/** For the pace (KAD30) and for "each once": pages of forms, tasks, files and events counted. */
export interface Seen {
  forms: number;
  tasks: number;
  files: number;
  events: number;
}

/** Parts of their own for one simulated platform: they keep its videos, tasks, events and counts. */
export const newParts = (): readonly SpeakerPart[] => [readPart, ...changeParts(), ...leadParts()];

/** What the parts are, for a check that walks over them. */
export const PARTS = newParts();

const ID_OF_KIND: Readonly<Record<string, string>> = {
  campaign: 'campaign_id',
  ad_group: 'adgroup_id',
  ad: 'smart_plus_ad_id',
};

export function createTiktokSpeaker(
  world: SpeakerWorld,
  parts: readonly SpeakerPart[] = newParts(),
): Speaker & { seen(): Seen } {
  const saying = new Map<string, SpeakerPart['says'][string]>();
  for (const part of parts) {
    for (const [operation, say] of Object.entries(part.says)) {
      if (saying.has(operation)) throw new Error(`two parts say ${operation}`);
      saying.set(operation, say);
    }
  }

  function hear(request: WireRequest, at: { asPage: string | null }): Heard {
    const envelope = envelopeOf(request);
    const key = `${envelope.method} ${envelope.path}`;
    const heard: Heard[] = [];
    let refused: unknown;
    let fits = false;
    for (const part of parts) {
      const rule = Object.hasOwn(part.paths, key) ? part.paths[key] : undefined;
      if (!rule) continue;
      let asked: Asked;
      try {
        const fields = fieldsOf(envelope, rule);
        asked = {
          method: envelope.method,
          path: envelope.path,
          fields,
          headers: envelope.headers,
          bytes: new TextEncoder().encode(String(request.body ?? '')).length,
        };
      } catch (error) {
        refused ??= error;
        continue;
      }
      fits = true;
      const one = part.hears(asked, world);
      if (one) heard.push(one);
    }
    if (heard.length > 1) throw new Error(`two parts hear ${key}`);
    const [one] = heard;
    if (one) return Object.assign(one, { asPage: at.asPage });
    if (!fits && refused) throw refused;
    return fail(key, fits ? 'asks for nothing that is known' : 'the path is not known');
  }

  function respond(status: number, type: string, text: string): WireResponse {
    return {
      status,
      headers: { 'content-type': type },
      body: new TextEncoder().encode(text),
    };
  }

  function envelope(code: number, message: string, data: Json): WireResponse {
    const requestId = world.now().replace(/\D/g, '').padEnd(32, '0').slice(0, 32);
    const body = { code, message, request_id: requestId, data };
    return respond(200, 'application/json', JSON.stringify(body));
  }

  function sayError(heard: Heard, code: string): WireResponse {
    if (/^\d+$/.test(code)) return envelope(Number(code), 'The request was refused', {});
    const status = /^http_(\d{3})$/.exec(code)?.[1];
    if (status) return respond(Number(status), 'text/html', '<html>error</html>');
    const input = heard.input as { kind?: string; status?: string };
    const name = ID_OF_KIND[input.kind ?? ''];
    // The budget of an ad group is answered with an error_list too.
    const listed = input.status !== undefined || heard.operation === 'setBudget';
    if (code !== 'error_list' || !listed || !name) {
      throw new Error(`TikTok has no error ${code} for ${heard.operation}`);
    }
    const errorList = heard.objectIds.map((id) => ({
      [name]: id,
      error_message: 'The object cannot be changed',
    }));
    return envelope(0, 'OK', { error_list: errorList });
  }

  return {
    platform: 'tiktok',
    hear,
    seen() {
      const all: Seen = { forms: 0, tasks: 0, files: 0, events: 0 };
      for (const part of parts) {
        for (const [name, count] of Object.entries(part.seen?.() ?? {})) {
          all[name as keyof Seen] += count;
        }
      }
      return all;
    },
    say(heard, result) {
      if (!result.ok) return sayError(heard, result.code);
      const say = saying.get(heard.operation);
      if (!say) throw new Error(`no part says ${heard.operation}`);
      const said = say(heard, result.value, world);
      return 'status' in said ? said : envelope(0, 'OK', said.data);
    },
  };
}
