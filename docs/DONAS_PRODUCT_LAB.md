# DONA’S TIKKA Product Lab: integration MVP, stages 1–4

Implemented against release `d3ad138a` and the verified production schema of
28 November 2026. The production schema migration was explicitly authorized,
rehearsed with a verified full rollback, then applied on 28 November 2026.
All 27 pre-existing Dona objects retained identical row counts and fingerprints.
Release verification records are retained in the task workspace outputs.
No production data was used in the isolated integration tests.

## User flow

1. Open a Product Bible section. Its new links panel shows R&D recipes attached
   to that exact Bible document/revision/section and their directly linked ingredients.
2. Open Product Lab at `/admin/donas-dosas/product-lab` and create a product with
   a unique stable key. Select a Bible revision and section explicitly.
3. Match each component to an existing ingredient ID, an exact child recipe revision,
   or leave it unresolved. Choosing a source type does not choose the first ingredient.
   Unknown quantities and output can be left blank in Draft / R&D.
4. Optionally link an existing menu item for read-only comparison. Its composition
   and latest saved `donas_cogs` value are displayed; no recalculation is triggered.
5. Save an immutable R&D revision. Subsequent changes create a new revision using
   an expected-revision check and transactional head lock.
6. Enter the portion quantity/unit and optional test selling price. Calculate a
   preliminary COGS from the saved revision and current ingredient pack prices.
7. Save the result only after a complete preview. The price/source fingerprint must
   still match; changed ingredient prices require a new preview. Repeated identical
   saves return the same snapshot.

Source links belong to recipe revisions. Editing Bible or a child recipe never
silently retargets an old link. When viewing an old Bible revision, the links panel
shows the newest recipe revision linked to that particular source, even if a newer
recipe revision points to a different Bible revision. A new recipe revision may
explicitly select a new Bible source.

## Data model (new objects only)

| New table | Contents |
| --- | --- |
| `donas_rd_recipes` | Head and stable product key within `donas-dosas`. |
| `donas_rd_recipe_versions` | Immutable title, status, Bible source, optional existing menu-item reference, measured output, author and change note. |
| `donas_rd_recipe_components` | Immutable ingredient-ID or exact child-revision links, quantity and unit; unresolved rows are allowed in unapproved versions. |
| `donas_rd_cogs_previews` | Immutable preliminary calculations with full recipe graph, ingredient price snapshots, portion parameters, formula version and fingerprint. |

Composite foreign keys pin Bible and child-recipe revisions. Ingredient and optional
menu references use the actual existing INTEGER IDs. Existing ingredient deletion
is soft archiving; archiving does not break old snapshot history. Trigger protection
rejects UPDATE and DELETE of recipe versions, components and saved calculations.
Only recipe heads advance. No new triggers are installed on operational tables.

The Bible's section key is inside JSONB and cannot have a conventional section FK;
the service checks that it exists in the selected immutable Bible revision and that
the source document is Product Bible, belongs to `donas-dosas`, and is not Business Concept.

## Calculation rules

- Decimal inputs have at most 6 decimal places. Exact rational arithmetic is used
  internally; presentation is rounded to 6 places only at the end.
- Compatible units: g/kg, ml/l, pcs/pcs. Mass/volume conversions require information
  the current schema does not contain, so they are blocked.
- Ingredient cost = quantity in the ingredient's unit × pack price / pack size.
- Child-recipe cost uses its exact stored revision and the requested amount of its output.
- Batch cost = sum of component costs; unit output cost = batch cost / measured output.
  Portion cost = unit output cost × converted portion quantity. Losses are thus accounted
  for once through output; no extra loss percentage is added.
- Missing component links, missing quantities, unconfirmed or absent output, archived or
  inactive ingredients, zero/missing pack price/size and incompatible units block a
  complete calculation. Incomplete totals are null and cannot be saved as COGS.
- Cycles and excessive nesting are blocked (12 recipe levels, 300 traversed references).
- Saved prices include ingredient IDs, names, units, pack size, pack price and their update time.
  Old calculations do not change when Ingredients changes.
- The optional cost percentage is a ratio to a test price, not net profit or accounting margin.
  No current menu price is overwritten.

For finished dishes, an output expressed in `pcs` is usually the clearest basis for
one complete dish including packaging. For sauces or cooked meat, measured g/ml
outputs allow accurate consumption in a parent R&D recipe. Output values and
confirmations must be supplied by the operator; nothing is inferred from Bible text.

## Status and approval

Statuses are Draft / R&D / Approved. Approval requires complete component links,
quantities, confirmed output, active ingredients, compatible units, approved child
recipes and an approved Bible source revision. An approved recipe must first create
a new Draft before further changes. All earlier revisions stay readable.
Approval does not activate a menu recipe, trigger stock movements or post finances.

## Boundaries

The new service only SELECTs from existing Ingredients, menu items/components,
`donas_cogs` and knowledge versions. All its writes target the four new R&D tables.
It does not call existing recipe replacement, sales COGS recalculation, finance sync,
month resnapshot, purchasing, inventory or production handlers.

`donas_menu_item_recipe`, legacy `donas_recipe_norms` and `donas_cogs_snapshots`
remain unchanged. The read-only comparison deliberately uses `donas_cogs`, the
actual foreign-key target of `donas_sales.cogs_snapshot_id` in the verified schema.
The current sales path still calculates costs from operational components/prices;
this feature does not change that behavior or connect its snapshots to sales.

## API

All routes under `/api/admin/donas/rd` use existing authentication and admin/moderator
authorization. They are separate from legacy recipe/COGS endpoints.

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/sources` | Bible revisions and section choices. |
| GET | `/ingredients` | Read-only ingredient choices for this slug. |
| GET | `/menu-items` | Existing menu choices, read-only. |
| GET | `/menu-items/:id/recipe` | Existing composition and latest saved COGS, read-only. |
| GET | `/recipes` | Latest recipes, or source-filtered links; `before` ID pagination. |
| POST | `/recipes` | Create isolated R&D product and first revision. |
| GET | `/recipes/:id?revision=N` | Current or historical immutable recipe. |
| GET | `/recipes/:id/history` | Version metadata; `before` revision pagination. |
| POST | `/recipes/:id/versions` | Append version using `expectedRevision`. |
| POST | `/recipes/:id/versions/:revision/preview` | Read-only preliminary calculation. |
| POST | `/recipes/:id/versions/:revision/calculations` | Save complete calculation using `expected_fingerprint`. |
| GET | `/recipes/:id/versions/:revision/calculations` | Saved calculations; `before` ID pagination. |

Recipe/history pages are limited to 50 rows and calculations to 30; the UI supports
loading more. The source chooser contains the last 100 Bible revisions; an existing
recipe retains its older exact source even if it is outside that chooser.

## Migration and rollout

Prerequisite: existing knowledge migration and verified Ingredients/menu tables.
Review `backend/migrations/20261128_donas_rd.sql`, then explicitly run from backend:

```text
node scripts/ensure-donas-rd.js
```

The script uses a transaction and advisory migration lock, creates only the new
objects and is safe to rerun. Neither startup nor GET requests run migrations.
Until it is applied, R&D API calls return a useful 503. Deploying or applying the
migration to production requires an explicitly authorized release. That database
step has completed for the release of 28 November 2026; no automatic recipe seeding
or operational-table writes were performed.

## Verification

Run `node --test backend/tests/donasKnowledge.test.js backend/tests/donasRd.test.js`.
Enable the database suites with `DONAS_TEST_PGLITE=1` and PGlite available to Node,
or use `DONAS_TEST_DATABASE_URL` pointing to a fresh disposable database. Never use
an operational database for those tests. Six top-level tests run without skips in
the configured isolated verification environment.

The R&D integration suite grants its application test role SELECT on existing
tables and write access only to the four new tables. It tests source binding,
history, immutable rows, stale-save conflicts, saved price protection, nested
versions, incomplete data, approval rules and access control. Direct attempts to
write operational data are denied by PostgreSQL.

The workspace browser harness `validation/rd-e2e.cjs` uses the production frontend
build, actual new routes/auth middleware and an isolated database. It tests the
Bible → recipe → saved COGS flow, incomplete data, old versions, child recipes and
responsive layouts. It also verifies that all seven operational fixture tables
have identical rows before and after the UI scenario. Screenshots and results are
in the workspace outputs directory.
