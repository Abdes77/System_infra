# Gallery pages

One page per JSON file. `pnpm seed` gives the tenant `gallery` one page for each file here.

- A file holds the body of a page: `title` (language map), `params`, `vars` and `root`, a block
  node. Node ids are made with `newId()`.
- The file name decides the page key: `home.json` becomes the page `x_home`.
- Every page is a top-level navigation item, except files whose name starts with `admin-`:
  those go into the group "Admin area", which only the role `admin` sees.
- Remove a file and the next `pnpm seed` removes the page and its navigation item.
- Ids of seeded objects do not exist when a file is written: write `"$id:<key>"` for them
  (`"$id:x_item"`, `"$id:x_quantity"`, `"$id:x_list"` for a page). The seed replaces each such
  string with the object's id; a key that names no object stops the seed.
