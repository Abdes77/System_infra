// A process that runner.test.ts kills: one pass of the runner whose model never answers. It writes
// `saved` when the question has gone out. Its argument is `{ kind, subject, now, cursorPrefix }`.
import { modelHooks } from '@erp/server/adapters';
import { MockLanguageModelV4 } from 'ai/test';
import { runProposalTick } from '../../../src/experiments/index.ts';
import { defineRunnerKind } from './runner-kinds.ts';

const { kind, subject, now, cursorPrefix } = JSON.parse(process.argv[2] ?? '');
defineRunnerKind(kind, [subject]);
modelHooks.languageModel = new MockLanguageModelV4({
  doGenerate: () => {
    console.log('saved');
    return new Promise(() => {});
  },
});
setInterval(() => {}, 60_000);
const done = await runProposalTick({ clock: async () => new Date(now), cursorPrefix });
console.log(`not saved: ${JSON.stringify(done)}`);
