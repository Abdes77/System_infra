/** Thrown for a list cursor that cannot be one of the list it was given to. */
export class FinderCursorError extends TypeError {
  constructor() {
    super('finder: the cursor is not a cursor of this list');
    this.name = 'FinderCursorError';
  }
}
