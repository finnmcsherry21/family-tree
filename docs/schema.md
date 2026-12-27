# Kindred family tree schema

Version 1. Dates use `YYYY`, `YYYY-MM`, or `YYYY-MM-DD`. Unknown dates are empty strings. Ids are strings you choose; the app generates ids like `p-…` and `m-…` for records created in the browser.

```json
{
  "version": 1,
  "title": "Sample family",
  "focusId": "p-parent",
  "people": [
    {
      "id": "p-parent",
      "firstName": "Sample",
      "lastName": "Parent",
      "displayName": "Sample Parent Person",
      "birthSurname": "",
      "sex": "male",
      "birthDate": "1948-05-20",
      "deathDate": "",
      "confirmed": true,
      "notes": "",
      "links": [
        { "type": "obituary", "label": "Obituary", "url": "https://example.com/obituary" }
      ]
    }
  ],
  "marriages": [
    {
      "id": "m-current",
      "spouses": ["p-parent", "p-spouse"],
      "startDate": "1982-06-12",
      "endDate": "",
      "status": "married"
    }
  ],
  "childLinks": [
    {
      "childId": "p-child",
      "parentIds": ["p-spouse", "p-parent"],
      "parentRoles": ["mother", "father"],
      "marriageId": "m-current"
    }
  ]
}
```

## Top level

| Field | Required | Meaning |
| --- | --- | --- |
| `version` | yes | Always `1`. |
| `title` | no | Name shown under the wordmark. |
| `focusId` | no | Person to center when the whole tree does not fit. |
| `people` | yes | Everyone in the tree, including former partners. |
| `marriages` | yes | Partnerships, including previous ones. A marriage has exactly two spouses. |
| `childLinks` | yes | One record per child. It points at the parents and, when known, the partnership the child belongs to. |

## Person

| Field | Meaning |
| --- | --- |
| `id` | Unique string. |
| `firstName`, `lastName` | Name parts used on the card. |
| `displayName` | Optional full name as it should be read. The panel prefers this when it is set. |
| `birthSurname` | Optional surname at birth, when it differs from `lastName`. |
| `sex` | `male`, `female`, or `unknown`. |
| `birthDate`, `deathDate` | Partial dates are allowed. Leave death empty for a living person. |
| `confirmed` | `true` when this person is tied into the family by blood or partnership. `false` hides them until **Show unconfirmed** is on. Omitted means confirmed. |
| `notes` | Free text. |
| `birthplace` | Place of birth, only when it is known. Empty means unknown. |
| `birthplaceLat`, `birthplaceLon` | Coordinates for that place. `null` when the place is unknown. |
| `birthplacePrecision` | `city`, `county`, `state`, or `country`. County, state, and country are approximate. |
| `links` | External records. Each link has `type`, `label`, and `url`. |
| `proof` | Short summary of how this person was found and tied into the tree. Shown under **Proof & Sources** in the detail panel. |
| `sources` | Evidence behind the proof. Each source has `label`, `type` (for example `WikiTree`, `Find a Grave`, `Family Echo`), and `url`. `url` is empty for offline sources such as the original Family Echo export, which are shown as a badge without a link. |

Link `type` is one of:

`obituary`, `linkedin`, `instagram`, `x`, `facebook`, `findagrave`, `source`, `other`.

Emails are stored as `other` (or a more specific type when the URL is recognized) with a `mailto:` URL. Anything that is not a URL stays in `notes`.

## Marriage

| Field | Meaning |
| --- | --- |
| `id` | Unique string. |
| `spouses` | Two person ids. Order is not meaningful. |
| `startDate`, `endDate` | Optional. |
| `status` | `married`, `partnered`, `divorced`, `separated`, `widowed`, `annulled`, `ex-partner`, or `unknown`. |

`partnered` means the source recorded a couple without saying they were legally married. `ex-partner` is a former couple that was not recorded as a divorce. Former statuses are drawn with a dashed line.

## Child link

| Field | Meaning |
| --- | --- |
| `childId` | The child. A child has at most one link. |
| `parentIds` | One or two parent ids. |
| `parentRoles` | Parallel to `parentIds`: `mother`, `father`, or `parent`. Family Echo’s mother/father slots are kept even when they disagree with `sex`. |
| `marriageId` | The partnership this child belongs to, or `""` when the parents have no partnership record. |

## CSV

`data/template.csv` is the column reference. `recordType` is `person`, `marriage`, `child`, or `link`. Several values in one cell are separated with `|`.

| recordType | Columns used |
| --- | --- |
| `person` | `id`, `firstName`, `lastName`, `sex`, `birthDate`, `deathDate`, `confirmed`, `notes`, `displayName`, `birthSurname` |
| `marriage` | `id`, `spouses`, `startDate`, `endDate`, `status` |
| `child` | `childId`, `parentIds`, `parentRoles`, `marriageId` |
| `link` | `id` (the person), `linkType`, `linkLabel`, `linkUrl` |

The template’s example rows are fictional. Delete them before importing your own table. Quoted fields follow normal CSV rules, so notes can contain commas.

## GEDCOM

The importer reads GEDCOM 5.5 and 5.5.1 `INDI` and `FAM` records:

- `NAME`, `GIVN`, `SURN`, `SEX`
- `BIRT` / `DEAT` with `DATE` and `PLAC`
- `FAMS`, `FAMC`, `HUSB`, `WIFE`, `CHIL`
- `MARR`, `DIV`, `ANUL`
- `OBJE` / `FILE`, `NOTE` URLs, `EMAIL`, `WWW`
- Family Echo’s `_CURRENT` flag (`Y` partner, `N` ex-partner) when there is no marriage or divorce event

`ABT`, `EST`, `BEF`, `AFT`, and similar qualifiers are removed and the calendar date is kept. A date that cannot be read is copied into notes instead of being dropped.

## Family Echo HTML

`scripts/import-familyecho.mjs` reads a Family Echo HTML download (FamilyScript, the embedded GEDCOM, and the embedded CSV). It does not invent dates, marriages, or parents that are not in the file. A couple recorded only as “Partner” becomes `partnered`. `_CURRENT N` and the CSV “Ex-partner” column become `ex-partner`.

Someone is `confirmed: false` when their given name is blank or Family Echo’s `___` placeholder, or when nobody in the file links them by parent, child, or partnership. Those people are also listed in `data/unconfirmed.json`.
