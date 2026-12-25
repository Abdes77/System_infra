// When a unit may be drawn, and which version a run uses (design part 44, sections 5.4, 5.6 and 5.8;
// Q44.105). The last line before a customer: all times are those of `state.now`.
import { checkContent, isJudged } from './content.ts';
import type {
  AutomationDef,
  AutomationState,
  Choice,
  ChooseInput,
  Content,
  VersionRow,
} from './contract.ts';

type Trial = NonNullable<AutomationState['trial']>;
type DrawInput = Omit<ChooseInput, 'arm'>;

/** In stage 4 the watcher may be silent this much longer than `watchedUntil` (60 minutes in all). */
const STAGE_4_LONGER_MS = 45 * 60_000;

/** Refused or returned. One row that says so is enough, wherever this version stands in `state`. */
function isOut(state: AutomationState, version: VersionRow): boolean {
  const rows = [state.inUse, state.previous, state.trial?.candidate, state.trial?.against];
  return rows.some(
    (row) =>
      row?.number === version.number && (row.state === 'refused' || row.state === 'returned'),
  );
}

/** The trial is one of the version in use; else it is over. */
function fits(state: AutomationState, trial: Trial): boolean {
  const { inUse } = state;
  const expected = trial.stage === 4 ? trial.candidate : trial.against;
  return (
    inUse !== null &&
    inUse.number === expected.number &&
    !isOut(state, inUse) &&
    !isOut(state, trial.against)
  );
}

/** False when the version in use is the text of another build than this process. */
function sameCode(state: AutomationState, input: DrawInput): boolean {
  return !(
    state.inUse?.origin === 'code' &&
    state.inUse.sha256 !== input.baseSha256 &&
    !state.returnedBases.includes(input.baseSha256)
  );
}

/** The watcher is alive. A time that cannot be read is NaN, and nothing is before that. */
function heard(state: AutomationState, trial: Trial): boolean {
  const longer = trial.stage === 4 ? STAGE_4_LONGER_MS : 0;
  return Date.parse(state.now) < Date.parse(trial.watchedUntil) + longer;
}

/** Everything `gives` asks except `heard`. */
function givesWhenHeard(state: AutomationState, trial: Trial, input: DrawInput): boolean {
  const { candidate } = trial;
  const placed = trial.tenants === null || trial.place !== null;
  return (
    input.takesPart &&
    !state.base &&
    fits(state, trial) &&
    sameCode(state, input) &&
    placed &&
    (trial.stage === 4 ||
      (!state.freeze &&
        candidate.state === 'trial' &&
        !isOut(state, candidate) &&
        candidate.limitsRev === input.limitsRev))
  );
}

/** A unit drawn for the new version gets it. The cap is not asked: it stops only the draw. */
function gives(state: AutomationState, trial: Trial, input: DrawInput): boolean {
  return givesWhenHeard(state, trial, input) && heard(state, trial);
}

/**
 * The one question of section 5.4. Asked before a unit is drawn. It has no definition and cannot see
 * that this process cannot read one of the two versions: draw only when
 * `choose(def, state, { ...input, arm: 'new' }).counted` is true as well.
 */
export function drawOpen(state: AutomationState | null, input: Omit<ChooseInput, 'arm'>): boolean {
  const trial = state?.trial;
  if (!state || !trial) return false;
  return gives(state, trial, input) && (trial.stage === 4 || !trial.full);
}

/** The version for this unit, before it is known whether this process may run and can read it. */
function pick(
  state: AutomationState,
  trial: Trial | null,
  input: ChooseInput,
): { version: VersionRow | null; why: Choice['why'] } {
  if (trial === null || !fits(state, trial)) return { version: state.inUse, why: 'in_use' };
  if (trial.stage === 4) {
    if (!heard(state, trial)) return { version: trial.against, why: 'watch_silent' };
    return input.arm === 'old'
      ? { version: trial.against, why: 'old_in_trial' }
      : { version: state.inUse, why: 'in_use' };
  }
  if (input.arm === 'new' && givesWhenHeard(state, trial, input)) {
    return heard(state, trial)
      ? { version: trial.candidate, why: 'candidate' }
      : { version: trial.against, why: 'watch_silent' };
  }
  return { version: trial.against, why: 'old_in_trial' };
}

/** The content of a version this process may run and can read; else null. */
function read(
  def: AutomationDef,
  state: AutomationState,
  version: VersionRow | null,
): Content | null {
  if (version === null || version.format !== def.format || isOut(state, version)) return null;
  // Read once: what is asked about is what is given out, also when a getter answers.
  const { content } = version;
  if (isJudged(def, content)) return content;
  const checked = checkContent(def, content);
  return checked.ok ? checked.content : null;
}

export function choose(
  def: AutomationDef,
  state: AutomationState | null,
  input: ChooseInput,
): Choice {
  const ownBase = (why: 'base' | 'unreadable'): Choice => ({
    number: 0,
    content: def.base,
    why,
    counted: false,
  });
  const known = state ?? input.remembered;
  if (known === null || known.base) return ownBase('base');

  // Of a remembered state only the version in use is taken: never its trial or its previous version.
  const trial = state?.trial ?? null;
  let { version, why } = pick(known, trial, input);
  let content = read(def, known, version);
  // A version the trial gives to this unit's arm alone (the candidate; in stage 4 the old one) that
  // this process cannot read is not given out: the unit gets what a unit without an arm gets, the
  // old version of stage 1 to 3 or the version in use of stage 4 (design 5.4, "every unit gets the
  // old version"). Never the version before the one in use while that one can be read: nothing
  // watches it.
  if (version !== null && content === null && input.arm !== null) {
    ({ version, why } = pick(known, trial, { ...input, arm: null }));
    content = read(def, known, version);
  }
  if (version === null) return ownBase('base');
  if (version.number === known.inUse?.number && !sameCode(known, input)) return ownBase('base');

  if (content !== null) {
    // Either side counts only when the other could have run as well. The version in use is one of the
    // two; its own row is asked too, because that is the one stage 4 answers. With all this true the
    // version answered is always the one of the arm.
    const counted =
      trial !== null &&
      input.arm !== null &&
      gives(known, trial, input) &&
      [trial.candidate, trial.against, known.inUse].every((v) => read(def, known, v) !== null);
    return { number: version.number, content, why, counted };
  }

  const previous = state?.previous ?? null;
  // An older version that is tried again is a candidate, and that never runs by this way.
  const onTrial =
    trial !== null && trial.stage !== 4 && trial.candidate.number === previous?.number;
  const before = onTrial ? null : read(def, known, previous);
  if (previous === null || before === null) return ownBase('unreadable');
  return { number: previous.number, content: before, why: 'previous', counted: false };
}
