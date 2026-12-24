// The entry `./condition`: everything of the condition editor's folder. No component imports the
// builder, its store, Puck or an API client.
export { fromLines, roleVariables, toLines } from './model.ts';
export type * from './types.ts';
export { idsIn, mayReachAll, sentenceOf, treeOf, treeOfLines } from './words.ts';
