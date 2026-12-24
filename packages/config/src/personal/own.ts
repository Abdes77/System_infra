// What of the app is the user's own (docs/design/part-47.md, section 6): the own fields and pages a
// layout may name beside what the role's app holds. The loader of the server builds it from what the
// parts `fields` and `pages` answer and hands it to the part `layout`. Types only.

export interface PersonalOwn {
  /** The user's own fields, each with the record type it was made for. */
  fields: { id: string; typeId: string }[];
  /** The user's own pages. */
  pages: { id: string }[];
}
