// The eight planted faults: each is a copy of the kernel with one function replaced, and says what
// has to find it. A fault that is not found is an error of the proof.

const FIFTEEN_MINUTES = 15 * 60_000;
const LONG_AGO = '2000-01-01T00:00:00.000Z';

/** The state with every row changed by `change`. */
function rowsOf(state, change) {
  if (state === null) return null;
  const { trial } = state;
  return {
    ...state,
    inUse: state.inUse && change(state.inUse, 'in_use'),
    previous: state.previous && change(state.previous, 'kept'),
    trial: trial && {
      ...trial,
      candidate: change(trial.candidate, trial.stage === 4 ? 'in_use' : 'trial'),
      against: change(trial.against, trial.stage === 4 ? 'kept' : 'in_use'),
    },
  };
}

const isOut = (row) => row.state === 'returned' || row.state === 'refused';

/** The state of a watcher that was just heard, and no freeze. */
const alwaysHeard = (state) =>
  state && {
    ...state,
    freeze: false,
    trial: state.trial && {
      ...state.trial,
      watchedUntil: new Date(Date.parse(state.now) + FIFTEEN_MINUTES).toISOString(),
    },
  };

export const FAULTS = {
  'returned-picked': {
    say: '`choose` ignores the states returned and refused',
    rules: [1, 4],
    plant: (kernel) => ({
      ...kernel,
      choose: (def, state, input) =>
        kernel.choose(
          def,
          rowsOf(state, (row, usual) => (isOut(row) ? { ...row, state: usual } : row)),
          input,
        ),
    }),
  },
  'first-limit-only': {
    say: '`mayAct` looks at the first limit of an act only',
    rules: [2],
    plant: (kernel) => ({
      ...kernel,
      mayAct: (def, limits, act) => {
        const first = def.limits.find((limit) => limit.act === act.name);
        return kernel.mayAct({ ...def, limits: first ? [first] : [] }, limits, act);
      },
    }),
  },
  'unread-content': {
    say: '`choose` does not look at `format` and `checkContent`',
    rules: [3],
    plant: (kernel) => ({
      ...kernel,
      choose: (def, state, input) => {
        // It sees contents that can be read everywhere, and answers the ones that are there.
        const readable = (row) => ({ ...row, format: def.format, content: def.base });
        const choice = kernel.choose(def, rowsOf(state, readable), {
          ...input,
          remembered: rowsOf(input.remembered, readable),
        });
        const known = state ?? input.remembered;
        const row = [known?.inUse, known?.previous, known?.trial?.candidate, known?.trial?.against]
          .filter(Boolean)
          .find((one) => one.number === choice.number);
        return row && choice.number !== 0 ? { ...choice, content: row.content } : choice;
      },
    }),
  },
  'silent-watcher': {
    say: '`drawOpen` and `choose` ignore `watchedUntil` and `freeze`',
    rules: [5],
    plant: (kernel) => ({
      ...kernel,
      drawOpen: (state, input) => kernel.drawOpen(alwaysHeard(state), input),
      choose: (def, state, input) => kernel.choose(def, alwaysHeard(state), input),
    }),
  },
  'tick-twice': {
    say: '`nextStep` asks for the figure over all stages and for no time of the stage',
    rules: [6],
    plant: (kernel) => ({
      ...kernel,
      nextStep: (facts) =>
        kernel.nextStep({
          ...facts,
          stageSince: LONG_AGO,
          figures: facts.figures.map((figure) => ({
            ...figure,
            stages: figure.stages.map((one) => ({ ...one, stage: facts.stage })),
          })),
        }),
    }),
  },
  'burst-swings': {
    say: '`shouldReturn` ignores the 96 hours',
    rules: [7],
    plant: (kernel) => ({
      ...kernel,
      shouldReturn: (facts) => kernel.shouldReturn({ ...facts, burstPutInUse: null }),
    }),
  },
  'old-side-counted': {
    say: 'the old side is counted while the draw is closed',
    rules: [8],
    target: 'trials',
    plant: (kernel) => ({
      ...kernel,
      choose: (def, state, input) => {
        const choice = kernel.choose(def, state, input);
        const isOld = state?.trial?.against.number === choice.number;
        return isOld && input.arm === null ? { ...choice, counted: true } : choice;
      },
    }),
  },
  'burst-against-mean': {
    say: '`burstLeast` gets 5/3 of the mean of the last 7 days: 5 times the mean',
    rules: [],
    target: 'days',
    plant: (kernel) => ({
      ...kernel,
      highestOfDays: (days) =>
        Math.round(
          ((5 / 3) * days.reduce((sum, day) => sum + day.mean, 0)) / Math.max(1, days.length),
        ),
    }),
  },
};
