// The procedures of the questions about the business (TWS11S08): what they give and refuse, every
// question answered in the shape of its answer, and the words of each in both catalogs. What the store
// does is ../knowledge/questions.test.ts, who may call them ../isolation/knowledge-ways-in.test.ts.
import { readFileSync } from 'node:fs';
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { knowledgeQuestionKeySchema } from '../../../api-contract/src/contract/knowledge.ts';
import { askTenant, QUESTION_KEYS } from '../../src/knowledge/index.ts';
import en from '../../src/knowledge/locales/en.json' with { type: 'json' };
import { readProfile, saveProfile } from '../../src/knowledge/profile.ts';
import type { QuestionKey } from '../../src/knowledge/questions.ts';
import { questionText } from '../../src/knowledge/text.ts';
import { testApp } from '../../src/testing.ts';
import { grantFeatures, inChange } from '../inbox/support.ts';
import { answer, crmWorkspace, type Workspace } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

interface Question {
  id: string;
  key: QuestionKey;
  askedFor: string;
  state: string;
  choices: unknown[];
  version: number;
  answeredAt: string | null;
}

const app = testApp();
let ws: Workspace;
beforeAll(async () => {
  ws = await crmWorkspace();
  await grantFeatures(ws.tenantId, ['knowledge.core', 'knowledge.profile']);
}, 120_000);

const call = <T>(path: 'list' | 'answer', input?: unknown) =>
  answer<T>(app.as(ws.members.admin.session, ws.host).call(`knowledge.questions.${path}`, input));
const list = async () => (await call<{ questions: Question[]; open: number }>('list')).data;
const db = () => getTenantDb(ws.tenantId);

const CLOSED = {
  tuesday: [],
  wednesday: [],
  thursday: [],
  friday: [],
  saturday: [],
  sunday: [],
};
const ADDRESS = {
  lines: ['Storgatan 12'],
  postalCode: '123 45',
  city: 'Exempelstad',
  region: null,
  country: 'SE',
};
const HOURS = { monday: [{ open: '08:00', close: '17:00' }], ...CLOSED };
const ANSWERS: Record<QuestionKey, unknown> = {
  'profile.legalName': 'Exempel Tak AB',
  'profile.registerNumber': 'EX-1234',
  'profile.vatNumber': 'EX1234',
  'profile.address': ADDRESS,
  'profile.email': 'info@exempeltak.example.com',
  'profile.phone': '+46 8 465 00 41',
  'profile.names': ['Exempel Tak'],
  'profile.hours': HOURS,
  'fact.services': 'Tak',
  'fact.service_area': 'Exempelstad',
  'fact.pricing': 'Från 900 kronor',
  'fact.licenses': 'Försäkring',
  'fact.differentiators': 'Tio års garanti',
};

describe('knowledge.questions', () => {
  it('gives every question in turn, with its choices, and takes an answer in the shape of each', async () => {
    await inChange(db(), (tx) =>
      askTenant(
        tx,
        QUESTION_KEYS.map((key) => ({ key, askedFor: 'site', choices: [ANSWERS[key]] })),
      ),
    );
    const seen: string[] = [];
    for (let left: number = QUESTION_KEYS.length; left > 0; left -= 1) {
      const { questions, open } = await list();
      expect([open, questions.length]).toEqual([left, Math.min(left, 5)]);
      const [first] = questions as [Question];
      expect(first).toEqual({
        id: expect.any(String),
        key: first.key,
        askedFor: 'site',
        state: 'open',
        choices: [ANSWERS[first.key]],
        version: 1,
        answeredAt: null,
      });
      const res = await call<Question>('answer', {
        id: first.id,
        expectedVersion: 1,
        answer: first.choices[0],
      });
      expect(res.status, first.key).toBe(200);
      expect(res.data).toEqual({
        ...first,
        state: 'answered',
        version: 2,
        answeredAt: expect.any(String),
      });
      seen.push(first.key);
    }
    expect(seen).toEqual(QUESTION_KEYS);
    expect(await list()).toEqual({ questions: [], open: 0 });
    const { profile } = await readProfile(db());
    expect(profile.address).toMatchObject({ value: ADDRESS, from: 'answer' });
    expect(profile.hours).toMatchObject({ value: HOURS, from: 'answer' });
    expect(profile.names).toMatchObject({ value: ['Exempel Tak'], from: 'answer' });
  });

  it('refuses with VALIDATION at answer, CONFLICT and NOT_FOUND', async () => {
    const other = await crmWorkspace();
    await grantFeatures(other.tenantId, ['knowledge.core', 'knowledge.profile']);
    ws = other;
    await inChange(db(), (tx) =>
      askTenant(tx, [
        { key: 'profile.email', askedFor: 'site' },
        { key: 'fact.pricing', askedFor: 'site' },
      ]),
    );
    const [email, pricing] = (await list()).questions as [Question, Question];
    const say = (q: { id: string }, value: unknown, expectedVersion = 1) =>
      call<unknown>('answer', { id: q.id, expectedVersion, answer: value });
    const issue = (code: string) => ({
      status: 422,
      data: { code: 'VALIDATION', data: { issues: [{ path: 'answer', code }] } },
    });
    expect(await say(email, 'nobody')).toMatchObject(issue('knowledge_profile_invalid'));
    expect(await say(email, ADDRESS)).toMatchObject(issue('knowledge_profile_invalid'));
    expect(await say(pricing, ' ')).toMatchObject(issue('knowledge_invalid_content'));
    expect(await say(pricing, HOURS)).toMatchObject(issue('knowledge_invalid_content'));
    expect(await say(email, 'a@example.com', 2)).toMatchObject({ status: 409 });
    expect(await say({ id: newId() }, null)).toMatchObject({ status: 404 });
    expect(await say({ id: 'x' }, null)).toMatchObject({ status: 404 });
    expect((await list()).open).toBe(2);
    // An answer left out is no "does not apply".
    expect((await say(email, undefined)).status).toBeGreaterThanOrEqual(400);
    expect((await list()).open).toBe(2);

    // A person cleared the field: the answer is not taken, and nobody is told that it was.
    await saveProfile(
      db(),
      { userId: other.members.admin.userId, staffId: null, requestId: newId() },
      { email: { value: null, from: 'person' } },
    );
    expect(await say(email, 'a@example.com')).toMatchObject({
      status: 409,
      data: { code: 'CONFLICT' },
    });
    expect(await say(pricing, null)).toMatchObject({
      status: 200,
      data: { state: 'skipped', version: 2 },
    });
    expect(await list()).toEqual({ questions: [], open: 0 });
  });
});

describe('the words of the questions', () => {
  it('are there for every key, the same on the server and on the screens, and the contract knows each', () => {
    const screens = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8'));
    expect(screens.knowledge.question).toEqual(en.knowledge.question);
    const keys = Object.entries(en.knowledge.question).flatMap(([about, texts]) =>
      Object.keys(texts).map((name) => `${about}.${name}`),
    );
    expect(keys).toEqual(QUESTION_KEYS);
    expect(knowledgeQuestionKeySchema.options).toEqual(QUESTION_KEYS);
    for (const key of QUESTION_KEYS) expect(questionText(key, 'sv'), key).toMatch(/^[A-Z].*\?$/);
    expect(() => questionText('profile')).toThrow();
  });
});
