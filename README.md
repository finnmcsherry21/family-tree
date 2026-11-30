# Kindred

A family tree you can open in a browser. It draws people top to bottom, puts partners side by side, and hangs their children underneath. Click a person for dates, partnerships, children, and links such as an obituary or a social profile. The page is static: there is no server and no build step.

## View it

Open `index.html` in a browser. That works offline, including from a `file://` address.

You can also serve the folder with any static file server. GitHub Pages is not enabled in this repo; turn that on yourself if you want a public URL later. There is no Pages workflow here.

While `data/family.json` is absent, the app shows the fictional sample in `data/sample.json`. If that file cannot be fetched, the same sample is bundled in `data/sample.js`.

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

## Privacy

This repository is public. Real family data is not part of the sample.

`data/family.json` and `data/family.js` are listed in `.gitignore`. Keep real names there, on your own computer, or export them from the app. Do not commit them while the repository is public. The sample people are fictional and labeled as examples.
