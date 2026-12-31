# The invented catalogue

A release `2000-01-01.0` with SE, NO, FR, GB and US that is always the same. Nothing in it is real
but the names and middles of the cities. In a test in `packages/<name>/test/` (vitest):

```ts
import { writeInventedCatalogue } from '../../../tools/finder/invented/catalogue.mjs';
const { release, countries, places } = writeInventedCatalogue(dir, { places: 2000 });
```

The files lie under `<dir>/p/finder/places/<release>/<country>/`, the layout of the local file store:
point `FILES_DIR` at `dir`. A test takes about 2,000 places unless it needs the dense city: only with
the full 20,000 (the default) is London cut into squares of zoom 9 and more.
The files say nothing of which release is active; a test that needs that row writes it itself.
`rows.mjs` gives the rows before the rule of `../place.mjs`, and in `expected` those it drops.
