https://finnmcsherry21.github.io/family-tree/

# Kindred

A family tree you can open in a browser. It draws people top to bottom, puts partners side by side, and hangs their children underneath. Click a person for dates, partnerships, children, and links such as an obituary or a social profile. The page is static: there is no server and no build step.

## View it

The live site is https://finnmcsherry21.github.io/family-tree/. You can also open `index.html` in a browser, including from a `file://` address, or serve the folder with a local static file server.

On a normal page load the app reads `data/family.json`. When you open the file directly, browsers block that fetch, so it loads `data/family.js` instead. If neither file is there, it falls back to the fictional sample in `data/sample.json` (or `data/sample.js` when fetch is blocked).

Click a card for the detail panel. It includes **Relation to me**, computed from the tree relative to whoever is selected in **Viewing as**, a birthplace when one is known, and an ancestry chart based only on the ancestors recorded here. **Map** is a dark chart with a plain dot for each known birthplace. Click a dot for the people born there, then a name to open that person on the tree. **Notable People** lists short bios for ancestors with a recorded story; choosing one opens that person on the tree. Estimated birth years are shown as approximate, such as c. 1460.

## Add and edit people

Use **Add person** or open someone and choose **Edit**. The form has pickers for parents, partners, and children. Former partnerships stay on the person; set the status to divorced, separated, annulled, or ex-partner and they are drawn with a dashed line.

Edits are saved in this browser’s `localStorage`. **Export** downloads a `family.json` of the tree you are looking at. **Reset** throws away the browser copy and loads the file again.

**Show unconfirmed** reveals people marked `confirmed: false`. They stay hidden otherwise. Search still finds them, and choosing one turns the toggle on.

## Import

**Import** accepts:

- JSON in the schema documented in [docs/schema.md](docs/schema.md)
- CSV using the columns in [data/template.csv](data/template.csv)
- GEDCOM 5.5 or 5.5.1 (`INDI` / `FAM`, names, birth and death dates, family links, and URL notes when the file has them)
- A Family Echo HTML download

Choose **Merge** to add and update matching people, or **Replace** to swap the whole tree. People match on id, or on first name, last name, and birth date when the id is new.

To repeat a Family Echo import from the command line:

```bash
node scripts/import-familyecho.mjs path/to/family-echo.html data/family.json
```

That writes `data/family.json`, `data/family.js` (so `index.html` can load it from disk), and `data/unconfirmed.json`.

## Schema

The JSON shape, CSV columns, and GEDCOM mapping are in [docs/schema.md](docs/schema.md). A short fictional example lives in `data/sample.json`.

## Tests

```bash
npm test
```

The tests cover the CSV parser, the GEDCOM parser, the Family Echo converter, and the tree layout. They use made-up names only.

`npm run test:buttonmash` crawls the app with [buttonmash](https://github.com/cj-vana/buttonmash) (seed `kindred-fake-1`). It serves `tests/fixtures/fake-family.json` in place of `/data/family.json` and never reads the real tree. Reset, Delete, and other destructive-looking controls are clicked on that fictional copy (`guardrails.destructive.allow` in `buttonmash.config.json`). The same crawl runs in CI on pushes and pull requests. Do not point buttonmash at the GitHub Pages site.

## Privacy

This repository and the GitHub Pages site are public, by Finn's choice. They include the real family tree in `data/family.json` and `data/family.js`. The fictional sample in `data/sample.json` is only a fallback when those files are missing.
