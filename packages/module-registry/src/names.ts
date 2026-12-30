// The name of a view or an operation: `<module>.<name>` (design part 60, 4.1). This file imports
// nothing and has its own entry (`@erp/module-registry/names`), so that the check of a page can
// use the pattern without the rest of the package.

/** `<module>.<name>`, each part 1 to 40 characters. A name is permanent once it is in `main`. */
export const PART_NAME_PATTERN = /^[a-z][A-Za-z0-9_]{0,39}\.[a-z][A-Za-z0-9]{0,39}$/;
