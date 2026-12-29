// The files of the assistant (track TAS9) as other parts use them: the two functions that give a
// file to a model, and the registry a reader of another kind of file joins.
export { attachmentForModel, type FileForModel, fileForModel } from './for-model.ts';
export { type FileContent, type FileReader, registerFileReader } from './readers.ts';
