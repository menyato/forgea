# Moving the catalog: export and import

The whole catalog — materials, categories, options with their price rules, and products with
their 3D models and photos — fits in one JSON file. Use it to move what you built locally to the
deployed site, to back the catalog up, or to load a catalog prepared elsewhere.

Orders, customers, stock levels, settings and the team are never in the file.

## From the dashboard

**Dashboard → Import & export** (admins only):

- **Download the catalog** — the export file, named `forgea-catalog-<date>.json`.
- **Import** — choose a file, then what happens to things that already exist:
  - _Keep it; only add what's missing_ (the safe default): nothing you changed is touched.
  - _Replace it with the file's version_: matching entries are overwritten by the file.

Nothing is ever deleted by an import. Every export and import is in the audit log.

## From the command line (large files, or the first load of a new server)

```sh
pnpm build
pnpm --filter @forgea/api catalog:import path/to/forgea-catalog.json            # add missing
pnpm --filter @forgea/api catalog:import path/to/forgea-catalog.json --update   # also replace
```

It imports into the database `DATABASE_URL` points at — on the deployed site, the production
database — through exactly the same code as the dashboard, and records the import in the audit
log.

## How entries are matched

Never by database id, so one file works on any installation:

| Entry        | Matched by                                                     |
| ------------ | -------------------------------------------------------------- |
| Material     | `code` (e.g. `PLA`)                                            |
| Category     | `slug` (its web address)                                       |
| Option group | `name` (e.g. `Colour`)                                         |
| Option value | its `label` inside the group                                   |
| Part         | `name`                                                         |
| Product      | `slug` (what it is made of: a part's name or a product's slug) |

Importing the same file twice changes nothing. Files are stored once: a model or photo whose
bytes are already on the server is reused.

## What is checked

Every entry goes through the same rules as the dashboard's forms (the shared DTOs) and the same
services: prices and multipliers, a default that is offered, at most one option that switches
the material, and so on. Every 3D model and photo goes through the upload quarantine and is
checked from its bytes (STL or GLB for models; PNG, JPEG or WebP for photos).

The first problem stops the import and says where it is, e.g.
`products[3] "twist-vase": grams: …`. Entries before it were imported; fix the file and import it
again (that is safe).

An update from an older file, or one made without the sliced print files (_With the sliced print
files_ on the export page: large), keeps what it doesn't carry: a product's prints, components,
extra costs, print files, text and logo places, the filaments its colours come from and its light
(what glows, customers' own panels and the reels they print from: set on the Light tab, never in the file).

Parts come without their count. Material **stock** is this installation's own: new materials start at 0 g, existing ones keep
theirs.

## The format

```jsonc
{
  "format": "forgea-catalog",
  "version": 1,
  "materials": [
    {
      "code": "PLA",
      "name": "PLA",
      "pricePerGram": "0.035",
      "densityGPerCm3": "1.24",
      "gramsPerHour": "12",
      "active": true,
    },
  ],
  "categories": [
    {
      "slug": "designer",
      "name": "Designer collection",
      "description": null,
      "sortOrder": 0,
      "active": true,
    },
  ],
  "optionGroups": [
    {
      "name": "Colour",
      "kind": "CHOICE",
      "maxLength": null,
      "textExtraPrice": "0",
      "sortOrder": 1,
      "active": true,
      "values": [
        {
          "label": "Sand",
          "swatchHex": "#d8c3a0",
          "gramsMultiplier": "1",
          "hoursMultiplier": "1",
          "extraPrice": "0",
          "material": null,
          "sortOrder": 0,
          "active": true,
        },
      ],
    },
    {
      "name": "Name on it",
      "kind": "TEXT",
      "maxLength": 12,
      "textExtraPrice": "1.00",
      "sortOrder": 4,
      "active": true,
      "values": [],
    },
  ],
  "products": [
    {
      "slug": "twist-vase",
      "name": "Twist vase",
      "description": "…",
      "category": "designer",
      "material": "PLA",
      "grams": "95",
      "printHours": "7",
      "isCustom": false,
      "designer": "Forgea Studio",
      "active": true,
      "model": { "name": "twist-vase.stl", "base64": "…" },
      "images": [],
      "options": [
        {
          "group": "Colour",
          "required": true,
          "values": ["Sand", "Black"],
          "default": "Sand",
        },
      ],
      "size": { "x": "9.0", "y": "9.0", "z": "18.0" },
      "sizes": [
        {
          "label": "Small",
          "size": { "x": "6.8", "y": "6.8", "z": "13.5" },
          "grams": "40.08",
          "printHours": "2.95",
          "default": false,
        },
        {
          "label": "Standard",
          "size": { "x": "9.0", "y": "9.0", "z": "18.0" },
          "grams": "95.00",
          "printHours": "7.00",
          "default": true,
        },
      ],
    },
  ],
}
```

Money and measurements are strings (`"12.50"`), so no rounding happens on the way. `size` is
the printed size in cm (width, depth, height) that `grams` and `printHours` are for; `sizes` are
the real sizes a product is sold in, each with its own measurements, grams and hours (both are
optional, so older files still import). `material`
on an option value is the code of the material it switches to.

Newer files may also carry (all optional, so older files still import):

- `reel` on a material: `{ "price": "22.00", "grams": 1000 }`, the reel the price per gram comes
  from;
- `profit` on a product: `{ "kind": "PERCENT" | "FIXED", "value": "50" }`, its own profit rule;
- `fonts`: `[{ "name", "active", "sortOrder", "file": { "name", "base64" } }]`, matched by name,
  each file read like an upload (it must write English or Arabic);
- `choices` on a part colour: the only colours customers may pick for it, as `["PLA · Beige", …]` (names as in
  `startsAs`); empty or left out = any. `likeness: true` on a product: it can be made like someone, from a photo;
- `shownFor` on a part colour: `{ "option": "Hair style", "values": ["Beanie"] }`, the only choices of that option (by name) that
  have this part; left out = always there;
- `printProfile` on a product: what it takes in every shape and colour (written by Figurine Maker; docs/PRICING.md);
  left out = kept while its model stays the same;
- `looks` on a product: ready-made looks, `[{ "group": "Expression", "name": "Sad", "picks": { "Mouth": "Sad" } }]`,
  the options and values by name (part colours too); left out = kept while its model stays the same;
- `slots` on a product (one that customers may change also lets them draw on the model): places for text and logos on its model, as the dashboard keeps them, with `colour`
  by its label in the part colours and `font` by its name (the first font when it isn't here); customers'
  own logos only, not the studio's; exports leave them out; left out = kept;
- `maxColours` on a product: the most colours one print takes (2 to 16);
- `family` on a product: `{ "name", "group": "…" | null, "label" }`, the styles of one piece
  (a family's group), shown once in the shop and chosen on its page;
- `finish` on a size: `"AS_CHOSEN"` or `"ONE_COLOUR"`, with `finishColour` (a label in the
  product's part colours) for the second; and `printFile`: `{ "name", "base64" }`, the size's own
  sliced file, whose grams and time replace the typed ones;
- `reel` on an option value or a product colour: `{ "material", "colour" }`, the filament it is
  printed from. It is linked only when that filament is on this installation's shelf; an import
  never adds one;
- `text` on a product (personalised): `{ "style": "KEYCHAIN" | "NAME" | "MONOGRAM" | "LETTERS" |
"INITIAL_NAME" | "COUPLE", "maxChars", "letterHeightMm", "letterDepthMm", "baseDepthMm", "maxWidthMm",
"colourGroup" (an option group's name), "extraColourPrice" }`, and optionally `"sizesMm"` (more
  letter heights), `"defaultColour"`, `"defaultBaseColour"`, `"defaultAccentColour"` (labels in the
  colour group) and, for `INITIAL_NAME` (required there), `"decor": "HEARTS" | "FLOWERS" | "STARS" | "CROWN"`.

Files are base64 inside the
JSON; a catalog with many large models can be hundreds of MB, in which case use the command
line.

The development examples (`api/prisma/example-catalog.ts`, loaded by `db:seed`) are written in
this format and loaded through the same importer.
