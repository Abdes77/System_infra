// Stand-ins and hand-made data for tests and calibration: no model, no network.

export {
  STAND_IN_JUDGE_MODEL,
  standInJudgeModel,
} from '../grade/stand-in-judge.ts';
export {
  STAND_IN_CUSTOMER_MODEL,
  standInCustomerModel,
  standInMove,
} from '../simulate/stand-in-customer.ts';
export { DEMO_PERSONA, DEMO_PROFILE, DEMO_SUITE, demoScenario } from './demo.ts';
export { type ScriptedReply, type ScriptedTurn, scriptedBot, scriptedModel } from './models.ts';
export { rowWith } from './rows.ts';
export { type BotOptions, botSays, customerSays, transcriptOf } from './transcripts.ts';
export { fakeJudgeModel, type VerdictSpec, verdictInput, verdictResponse } from './verdicts.ts';
