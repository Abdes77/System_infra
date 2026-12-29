// The errors of the knowledge store (docs/design/part-37.md; autobuild/SPEC.md Q37.4), as the
// inbox's channel store has them: the procedures (TKNWS09) answer `NOT_FOUND` and `CONFLICT`.

/** No fact (or source) of this tenant has the id: `NOT_FOUND`, catalog code `knowledge_not_found`. */
export class KnowledgeNotFoundError extends Error {
  readonly code = 'knowledge_not_found';
  constructor() {
    super('knowledge not found');
    this.name = 'KnowledgeNotFoundError';
  }
}

/** A stale `expectedVersion`: `CONFLICT`. */
export class KnowledgeConflictError extends Error {
  readonly reason = 'version';
  constructor() {
    super('knowledge conflict: version');
    this.name = 'KnowledgeConflictError';
  }
}

/** A reader that is not an object of `readers.ts`: a mistake of the code. Names no input. */
export class UnknownKnowledgeReaderError extends Error {
  readonly code = 'knowledge_unknown_reader';
  constructor() {
    super('knowledge: unknown reader');
    this.name = 'UnknownKnowledgeReaderError';
  }
}
