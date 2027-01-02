// The sum above the threshold (`sites/door/proof.ts`; Q45.1801), through `openDoor`: what a
// challenge is, that a solution passes and counts in its lane, and that everything else is no
// proof. The clock starts at the real time: altcha reads the time from `Date`.
import { randomBytes } from 'node:crypto';
import { newId } from '@erp/db/id';
import { type Challenge, createChallenge } from 'altcha-lib';
import { deriveKey } from 'altcha-lib/algorithms/pbkdf2';
import { describe, expect, it } from 'vitest';
import {
  askProof,
  type DoorDeps,
  type DoorResult,
  type DoorRule,
  openDoor,
  type SiteRef,
} from '../../../src/sites/door/index.ts';
import { doorKeys } from '../../../src/sites/door/keys.ts';
import {
  challenged,
  confirmed,
  encoded,
  env,
  KEY,
  newPlace,
  newRule,
  newSite,
  newStand,
  proofOf,
  type Sending,
  sending,
  ticketOf,
} from './support.ts';

const site = newSite();
const strict = newRule({ proofAfter: 0, perAddress: { window: 600, max: 1_000 } });
function newStandNow() {
  const s = newStand();
  s.clock.at = Date.now();
  return s;
}
const s = newStandNow();
const send = (over: Sending, deps: DoorDeps = s.deps, rule: DoorRule = strict, at = site) =>
  openDoor(sending(at, over), at, rule, deps);
/** A ticket, the challenge the door gave for it and its proof. */
async function solved(deps: DoorDeps = s.deps, at: SiteRef = site, rule: DoorRule = strict) {
  const ticket = ticketOf(at, rule, deps);
  const challenge = challenged(await send({ ticket }, deps, rule, at));
  return { ticket, challenge, proof: await proofOf(challenge) };
}
const read = (proof: string) => JSON.parse(Buffer.from(proof, 'base64').toString());
/** The sending was refused with a challenge of its own. */
function asksAgain(result: DoorResult, before?: Challenge) {
  const { parameters } = challenged(result);
  expect(parameters.nonce).not.toBe(before?.parameters.nonce);
}

describe('a challenge', () => {
  it('names its ticket, its cost and its end, is signed, and tells no secret', async () => {
    const { challenge, proof } = await solved();
    expect(challenge).toEqual({
      parameters: {
        algorithm: 'PBKDF2/SHA-256',
        cost: 5_000,
        data: { t: expect.stringMatching(/^[0-9a-f-]{36}$/) },
        expiresAt: Math.floor(s.clock.at / 1000) + 600,
        keyLength: 32,
        keyPrefix: expect.stringMatching(/^[0-9a-f]{32}$/),
        keySignature: expect.stringMatching(/^[0-9a-f]{64}$/),
        nonce: expect.stringMatching(/^[0-9a-f]{32}$/),
        salt: expect.stringMatching(/^[0-9a-f]{32}$/),
      },
      signature: expect.stringMatching(/^[0-9a-f]{64}$/),
    });
    const { counter } = read(proof).solution;
    expect(counter).toBeGreaterThanOrEqual(100);
    expect(counter).toBeLessThanOrEqual(300);
    expect(proof.length).toBeLessThan(4096);
    const text = JSON.stringify(challenge);
    const keys = doorKeys(env);
    for (const secret of [KEY, keys?.proof, keys?.proofKey, site.tenantId, site.siteId]) {
      expect(text).not.toContain(secret);
    }
  });

  it('comes with every proof_needed and with nothing else', async () => {
    const rule = newRule({ addressTrust: 1, perAddress: { window: 600, max: 2 } });
    const seen: DoorResult[] = [];
    for (let i = 0; i < 3; i += 1)
      seen.push(await send({ ticket: ticketOf(site, rule, s.deps) }, s.deps, rule));
    seen.push(await send({ place: newPlace() }, s.deps, rule));
    seen.push(await send({ ticket: 'x' }, s.deps, rule));
    seen.push(await send({ headers: { origin: 'https://evil.test' } }, s.deps, rule));
    const codes = seen.map((r) => [r.ok || r.code, 'challenge' in r]);
    expect(codes).toEqual([
      [true, false],
      ['proof_needed', true],
      ['proof_needed', true],
      ['confirm', false],
      ['refused', false],
      ['refused', false],
    ]);
  });

  it('is never given to a plain ticket, with or without a proof', async () => {
    const early = { ...s.deps, now: () => s.clock.at - 5_000 };
    const { proof } = await solved();
    for (const over of [{}, { proof }, { proof: 'x' }]) {
      const ticket = confirmed(await send({ place: newPlace() }, early));
      const result = await send({ ticket, ...over });
      expect(result).toMatchObject({ ok: true, suspect: true });
    }
  });
});

describe('a sum the endpoint asks for', () => {
  it('opens the door with the ticket that came, and the sending says that it was solved', async () => {
    const own = newStandNow();
    const rule = newRule();
    const ticket = ticketOf(site, rule, own.deps);
    const first = await send({ ticket }, own.deps, rule);
    if (!first.ok) throw new Error(first.code);
    expect(first.proven).toBe(false);
    const asked = await askProof(site, first, own.deps);
    expect(asked).toMatchObject({ ok: false, status: 429, code: 'proof_needed' });
    const proof = await proofOf(challenged(asked));
    expect(await send({ ticket, proof }, own.deps, rule)).toMatchObject({
      ok: true,
      suspect: false,
      proven: true,
      ticket: { command: first.ticket.command, digest: first.ticket.digest },
    });
    // For another ticket it is no proof.
    const other = ticketOf(site, rule, own.deps);
    expect(await send({ ticket: other, proof }, own.deps, rule)).toMatchObject({ proven: false });
  });

  it('is only for what the door let through at this site, and none without the key', async () => {
    const rule = newRule();
    const opened = await send({ ticket: ticketOf(site, rule, s.deps) }, s.deps, rule);
    if (!opened.ok) throw new Error(opened.code);
    await expect(askProof(newSite(), opened, s.deps)).rejects.toThrow(TypeError);
    await expect(askProof(site, { ...opened }, s.deps)).rejects.toThrow(TypeError);
    expect(await askProof(site, opened, { ...s.deps, env: {} })).toEqual({
      ok: false,
      status: 403,
      code: 'door_closed',
    });
  });
});

describe('a proof', () => {
  it('passes as not suspect, counts in the script lane only and never reaches the caller', async () => {
    const { ticket, proof } = await solved();
    const before = s.counts.writes.length;
    const result = await send({ ticket, proof, fields: { a: '1' } });
    expect(result).toMatchObject({ ok: true, suspect: false, body: { a: ['1'] } });
    expect(JSON.stringify(result)).not.toContain('_proof');
    const written = s.counts.writes.slice(before);
    // The site's own count takes every sending that is let through; trust is not asked.
    expect(written).toHaveLength(3);
    expect(written.map((key) => key.split(':')[2])).toEqual([
      'script-here',
      'script-everywhere',
      'passed-site',
    ]);
  });

  it('passes with a valid ticket until the lane is full, then too_many without a challenge', async () => {
    const own = newStandNow();
    const rule = newRule({ addressTrust: 1, perAddress: { window: 600, max: 3 } });
    const one = async () => {
      const ticket = ticketOf(site, rule, own.deps);
      const first = await send({ ticket }, own.deps, rule);
      if (first.ok || first.code !== 'proof_needed') return first;
      return send({ ticket, proof: await proofOf(challenged(first)) }, own.deps, rule);
    };
    for (let i = 0; i < 3; i += 1) expect(await one()).toMatchObject({ ok: true, suspect: false });
    const full = { ok: false, status: 429, code: 'too_many' };
    expect(await one()).toEqual(full);
    // Known now: the next browser is not made to solve for nothing, and nothing is written.
    const before = own.counts.writes.length;
    expect(await send({ ticket: ticketOf(site, rule, own.deps) }, own.deps, rule)).toEqual(full);
    expect(own.counts.writes).toHaveLength(before);
  });

  it('passes after 200 unproven sendings from its address, which write nothing once known', async () => {
    const own = newStandNow();
    const rule = newRule();
    let refused = 0;
    let writes = 0;
    for (let i = 0; i < 203; i += 1) {
      const result = await send({ ticket: ticketOf(site, rule, own.deps) }, own.deps, rule);
      if (!result.ok) refused += 1;
      if (i === 3) writes = own.counts.writes.length;
    }
    expect(refused).toBe(200);
    expect(own.counts.writes).toHaveLength(writes);
    const { ticket, proof } = await solved(own.deps, site, rule);
    expect(await send({ ticket, proof }, own.deps, rule)).toMatchObject({
      ok: true,
      suspect: false,
    });
  });

  it('is asked of an address 50 x perAddress.max times in a window, then too_many (TWS18-F1)', async () => {
    const own = newStandNow();
    const rule = newRule({ proofAfter: 0, perAddress: { window: 600, max: 5 } });
    const solving = ticketOf(site, rule, own.deps);
    const proof = await proofOf(challenged(await send({ ticket: solving }, own.deps, rule)));
    const ticket = ticketOf(site, rule, own.deps);
    const seen: Record<string, number> = {};
    // One ticket again and again, at two sites, never solved.
    const other = newSite();
    const there = ticketOf(other, rule, own.deps);
    for (let i = 0; i < 600; i += 1) {
      const result = await (i % 2
        ? send({ ticket: there }, own.deps, rule, other)
        : send({ ticket, proof: 'x' }, own.deps, rule));
      const code = result.ok ? 'passed' : result.code;
      expect('challenge' in result).toBe(code === 'proof_needed');
      seen[code] = (seen[code] ?? 0) + 1;
    }
    expect(seen).toEqual({ proof_needed: 249, too_many: 351 });
    // Kept in the process: a flood of unproven sendings writes nothing.
    expect(own.counts.writes).toHaveLength(0);
    // Who solved a sum before still passes; another address and the next window are asked.
    expect(await send({ ticket: solving, proof }, own.deps, rule)).toMatchObject({
      ok: true,
      suspect: false,
    });
    challenged(await send({ ticket, ip: '198.51.100.20' }, own.deps, rule));
    own.clock.at += 600_001;
    challenged(await send({ ticket }, own.deps, rule));
  });

  it('of another ticket or another site gets a fresh challenge', async () => {
    const mine = await solved();
    const other = await solved();
    asksAgain(await send({ ticket: mine.ticket, proof: other.proof }), other.challenge);
    const there = newSite({ tenantId: site.tenantId });
    const theirs = await solved(s.deps, there);
    asksAgain(await send({ ticket: mine.ticket, proof: theirs.proof }), theirs.challenge);
    // Sent twice it is none.
    const twice = { ticket: mine.ticket, fields: { _proof: [mine.proof, mine.proof] } };
    asksAgain(await send(twice), mine.challenge);
    expect(await send({ ticket: mine.ticket, proof: mine.proof })).toMatchObject({ ok: true });
  });

  it('holds for 10 minutes', async () => {
    const own = newStandNow();
    const { ticket, challenge, proof } = await solved(own.deps);
    own.clock.at += 599_000;
    expect(await send({ ticket, proof }, own.deps)).toMatchObject({ ok: true, suspect: false });
    own.clock.at += 2_000;
    asksAgain(await send({ ticket, proof }, own.deps), challenge);
  });

  it('altered, or signed otherwise, gets a fresh challenge', async () => {
    const { ticket, challenge, proof } = await solved();
    const { solution } = read(proof);
    const { parameters, signature } = challenge;
    const keys = doorKeys(env);
    const sum = {
      algorithm: 'PBKDF2/SHA-256',
      cost: 5_000,
      counter: 100,
      deriveKey,
      data: { t: String(parameters.data?.t) },
      expiresAt: Number(parameters.expiresAt),
    };
    const otherKeys = doorKeys({ SITES_SIGNING_KEY: `${KEY}-next` } as NodeJS.ProcessEnv);
    const forged = await Promise.all([
      createChallenge(sum),
      createChallenge({ ...sum, hmacSignatureSecret: otherKeys?.proof as string }),
      createChallenge({
        ...sum,
        hmacSignatureSecret: otherKeys?.proof as string,
        hmacKeySignatureSecret: otherKeys?.proofKey as string,
      }),
      // The purposes of the two keys swapped.
      createChallenge({
        ...sum,
        hmacSignatureSecret: keys?.proofKey as string,
        hmacKeySignatureSecret: keys?.proof as string,
      }),
    ]);
    const change = (over: object) =>
      encoded({ challenge: { parameters: { ...parameters, ...over }, signature }, solution });
    const bad = [
      ...(await Promise.all(forged.map(proofOf))),
      change({ cost: 1 }),
      change({ cost: 4_999 }),
      change({ keyPrefix: '00' }),
      change({ keyPrefix: '0'.repeat(32) }),
      change({ data: { t: newId() } }),
      change({ data: { ...parameters.data, x: 1 } }),
      change({ data: undefined }),
      change({ expiresAt: Number(parameters.expiresAt) + 1 }),
      change({ expiresAt: undefined }),
      change({ keySignature: undefined }),
      change({ keySignature: '0'.repeat(64) }),
      change({ nonce: '0'.repeat(32) }),
      encoded({ challenge: { parameters }, solution }),
      encoded({ challenge: { parameters, signature: '0'.repeat(64) }, solution }),
      encoded({ challenge, solution: { ...solution, derivedKey: '0'.repeat(64) } }),
      // The part of the key the challenge shows is not the key.
      encoded({
        challenge,
        solution: { ...solution, derivedKey: parameters.keyPrefix.padEnd(64, '0') },
      }),
      encoded({ challenge }),
    ];
    for (const [i, one] of bad.entries()) {
      const result = await send({ ticket, proof: one });
      expect(result.ok, `${i}: ${Buffer.from(one, 'base64')}`).toBe(false);
      asksAgain(result, challenge);
    }
    expect(await send({ ticket, proof })).toMatchObject({ ok: true, suspect: false });
  });

  it('of 100 kinds of garbage is none and no exception', async () => {
    const { ticket, challenge, proof } = await solved();
    const good = read(proof);
    const values = [null, true, 0, -1, 1.5, 1e300, '', 'x', 'é\u0000', [], [[]], {}];
    const objects: unknown[] = [
      ...values,
      ...values.map((challenge) => ({ ...good, challenge })),
      ...values.map((solution) => ({ ...good, solution })),
      ...values.map((parameters) => ({ ...good, challenge: { ...challenge, parameters } })),
      ...values.map((signature) => ({ ...good, challenge: { ...challenge, signature } })),
      ...values.map((derivedKey) => ({ ...good, solution: { ...good.solution, derivedKey } })),
      ...['algorithm', 'keyLength', 'nonce', 'salt', 'keyPrefix', 'data', 'expiresAt'].flatMap(
        (name) =>
          [null, 'zz', ['0'.repeat(32)], { a: 1 }].map((value) => ({
            ...good,
            challenge: { ...challenge, parameters: { ...challenge.parameters, [name]: value } },
          })),
      ),
      { ...good, more: 1 },
      { ...good, challenge: { ...challenge, codeChallenge: { image: 'x' } } },
    ];
    const deep = `${'{"a":'.repeat(500)}1${'}'.repeat(500)}`;
    const json = JSON.stringify(good);
    const texts = [
      '',
      '=',
      '%',
      'null',
      proof.slice(0, -4),
      proof.slice(4),
      `${proof}\n`,
      ` ${proof}`,
      `${proof}====`,
      proof.repeat(8),
      'A'.repeat(4096),
      'A'.repeat(4097),
      Buffer.from(deep).toString('base64'),
      Buffer.from('['.repeat(3_000)).toString('base64'),
      Buffer.from(json.replace('"solution"', '"__proto__"')).toString('base64'),
      Buffer.from(json.replace('"counter":', '"counter":1e999,"x":')).toString('base64'),
      Buffer.from(json).subarray(1).toString('base64'),
      // Good in every way but its length.
      Buffer.from(json + ' '.repeat(4_000)).toString('base64'),
      ...Array.from({ length: 10 }, (_, i) => randomBytes(30 * (i + 1)).toString('base64')),
    ];
    const garbage = [...objects.map(encoded), ...texts];
    expect(new Set(garbage).size).toBeGreaterThanOrEqual(100);
    for (const one of garbage) {
      const result = await send({ ticket, proof: one });
      expect(result, one.slice(0, 200)).toMatchObject({ status: 429, code: 'proof_needed' });
      asksAgain(result, challenge);
    }
    expect(await send({ ticket, proof })).toMatchObject({ ok: true });
  });
});
