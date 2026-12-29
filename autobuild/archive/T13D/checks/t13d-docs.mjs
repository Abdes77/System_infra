// Track T13D, the documents (T13DS09 for THREAT_MODEL, T13DS11 for the rest; Q13.52). Plain node.
// Each document has the track's added section holding the facts a reader acts on, and nothing
// another track wrote was rewritten: every line a document had at the track's start is still
// there, in the same order (added lines only, autobuild/CHAIN.md rule 4).
import { atBase, bad, finish, needs, ok, read, section } from './t13d-lib.mjs';

const only = process.argv.includes('--threat-model');
const docs = only
  ? ['docs/THREAT_MODEL.md']
  : ['docs/ARCHITECTURE.md', 'docs/HOWTO.md', 'docs/RUNBOOK.md', 'docs/THREAT_MODEL.md', 'docs/HUMAN_TODO.md', 'docs/DECISIONS.md'];

for (const file of docs) {
  const before = (atBase(file) ?? '').split('\n');
  const now = read(file).split('\n');
  let at = 0;
  let missing = null;
  for (const line of before) {
    while (at < now.length && now[at] !== line) at++;
    if (at >= now.length) {
      missing = line;
      break;
    }
    at++;
  }
  ok(missing === null, `${file}: a line of the track's start was changed or removed (added lines only): ${JSON.stringify(missing)}`);
}

needs('docs/THREAT_MODEL.md (track T13D)', section('docs/THREAT_MODEL.md', /^## .*\(track T13D\)\s*$/), [
  'access digest', 'grounds', 'withheld', 'markup.ts', 'support session', 'preview', '§5.5', 'show_table',
]);

if (!only) {
  needs('docs/ARCHITECTURE.md (track T13D)', section('docs/ARCHITECTURE.md', /^#+ .*\(track T13D\)\s*$/), [
    'tenant.ai_conversations', 'tenant.ai_messages', 'ai.history', 'ai.converse', 'ai.conversationList',
    'ai.conversationGet', 'ai.conversationRemove', 'accessDigest', 'grounds', 'withheld',
    'ai.conversations.expire', 'ai.conversationDays', 'markup.ts', 'ai/loop.ts', 'show_record',
    'show_table', 'show_chart', 'AnswerPart', '§5.5',
  ]);
  needs('docs/HOWTO.md (Add a component to answers)', section('docs/HOWTO.md', /^## Add a component to answers\s*$/), [
    'AnswerPart', 'packages/api-contract/src/schemas/ai.ts', 'packages/server/src/ai/parts.ts',
    'packages/server/src/ai/loop.ts', 'six', 'UI_DEFERRED.md',
  ]);
  needs('docs/RUNBOOK.md (track T13D)', section('docs/RUNBOOK.md', /^#+ .*\(track T13D\)\s*$/), [
    'ai.conversationDays', 'overrides.setLimit', '3,650', 'ai.conversations.expire', 'ai.history',
  ]);
  needs('docs/HUMAN_TODO.md', read('docs/HUMAN_TODO.md'), [
    'AI conversations are stored per user for 90 days by default (`ai.conversationDays`)',
  ]);
  const decisions = read('docs/DECISIONS.md');
  const reuse = decisions.split('\n').filter((l) => /^- T13D\S*[: ].*reuse existing/.test(l));
  ok(reuse.length >= 4, `docs/DECISIONS.md: ${reuse.length} lines "- T13D…: reuse existing …"; at least 4 expected (markdown parser, schedule, getMany slices, preview and support checks)`);
  needs('docs/DECISIONS.md', decisions, ['## Final build, track T13D']);
}
finish(only ? 't13d threat model' : 't13d documents');
