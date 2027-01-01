// The entry `./condition/words`: conditions in words without the editor. It never reaches
// `react-querybuilder`, Puck, the store or an API client (test/condition/entries.test.ts).
export { ConditionWords, type ConditionWordsProps } from './ConditionWords.tsx';
// The names of the variables, which the words ask for (`ConditionNames.variables`).
export { roleVariables } from './model.ts';
export type * from './types.ts';
export { idsIn, mayReachAll, sentenceOf, treeOf, treeOfLines } from './words.ts';
