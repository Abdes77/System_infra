// Scripted answers of the AI: the server of the suite has no key, so the stand-in of the model
// answers, and it reads this file anew at each turn (AI_STAND_IN_FILE of .env.e2e). The rules are
// in e2e/README.md.
import { mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import type { MockFixture } from '../packages/server/src/adapters/model';

/** The path the server reads: relative to the root of the repository, its working directory. */
function scriptFile(): string {
  const file = process.env.AI_STAND_IN_FILE;
  if (!file) throw new Error('e2e/ai: AI_STAND_IN_FILE is not set (.env.e2e)');
  return resolve(import.meta.dirname, '..', file);
}

/**
 * Makes the AI answer a question that contains a fixture's `match` with its `steps`, instead of what
 * was scripted before. The file is replaced whole, so the server never reads half of one.
 */
export function scriptAnswers(fixtures: readonly MockFixture[]): void {
  const file = scriptFile();
  mkdirSync(dirname(file), { recursive: true });
  const next = `${file}.${process.pid}.tmp`;
  writeFileSync(next, JSON.stringify(fixtures));
  renameSync(next, file);
}

/** Removes the script: the stand-in answers as without one. */
export function clearAnswers(): void {
  rmSync(scriptFile(), { force: true });
}
