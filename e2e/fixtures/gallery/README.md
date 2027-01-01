# Gallery pages

One page per JSON file. `pnpm seed` gives the tenant `gallery` one page for each file here.

- A file holds the body of a page: `title` (language map), `params`, `vars` and `root`, a block
  node. Node ids are made with `newId()`.
- The file name decides the page key: `home.json` becomes the page `x_home`. A name that a field
  of `x_item` already has as its key gets `x_page_`: `email.json` is the page `x_page_email`.
- Every page is a top-level navigation item, except files whose name starts with `admin-`:
  those go into the group "Admin area", which only the role `admin` sees.
- Remove a file and the next `pnpm seed` removes the page and its navigation item.
- Ids of seeded objects do not exist when a file is written: write `"$id:<key>"` for them
  (`"$id:x_item"`, `"$id:x_quantity"`, `"$id:x_list"` for a page). The seed replaces each such
  string with the object's id; a key that names no object stops the seed.

## Opening a page in a window

A button opens a page in a modal window with the action `{ "do": "openModal", "pageId": "$id:x_<key>",
"params": { … } }`, as `openDrawer` opens it in a drawer. `modal.json` and `window.json` are the
pages the window tests use (`e2e/modal.spec.ts`).

## Print templates

A page whose root is `print.document` is a print template; its slots `header`, `body` and `footer`
hold print blocks (`print.text`, `print.fields`, ...), which only the server prints. `document.json`
is one about `x_item` with an optional parameter `id`: without it the page asks for a record. The
item with the quantity 30 ("Item 30") prints more than one page, every other item one.
`document-label.json` is a second one about `x_item`, so that a print button has two to choose from.

`print.json` has that button (`print.button`) for the item of its parameter `item`, with the item's files
under it; a press on a row of its list opens the page with that item. Without one there is only the list.

A page whose root is `email.document` is an e-mail template (`email.json`, about `x_item`): the
page shows the subject, HTML and text of the e-mail for the record, without sending anything.

## Report page

`report.json` (feature `reports.pages`) has a `report.table` of the items by status with a total row and a
calculated column. Its page variables `from` and `to` bound the due date of every block on it; they start
with 16 and 30 January 2030, because the seeded items are due in January 2030.
A `report.params` above it sets the period and the status (`status`, empty: every status), and a
`report.export` under it (feature `reports.export`) makes the PDF and the spreadsheet of what is shown.
