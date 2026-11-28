# DONA’S TIKKA mobile MVP

Customer entry: `/tikka/`. Team entry: `/tikka/manage`. Both use the existing application deployment and API proxy. Install as a PWA from Safari Share → Add to Home Screen or Android browser → Install. Native store distribution, payment acquiring, delivery, push notifications and cross-device customer accounts are outside this MVP.

## Preopening configuration

Ordering starts **OFF**. Six products are private drafts based on Product Bible target prices/portions; they are not approved production specifications. No invented address, phone or opening schedule is published. Review descriptions, real prices, options, allergens and portion claims before publishing each product. Add real pickup address, phone and weekly Tashkent hours in Point settings, then explicitly enable ordering when ready. Out-of-hours checkout is rejected server-side even if a browser has an old catalog open.

The public catalog is independent from `donas_menu_items` and R&D versions. Editing it does not update recipes or COGS. Recipe, ingredient, inventory, sales and finance modules retain their existing routes and calculations. An issued mobile order is not an accounting sale: record any operational sale in the existing modules using the normal business process.

## Data and security boundary

Migration `backend/migrations/20261128_donas_mobile.sql` adds only nine `donas_mobile_*` tables, three immutable snapshot/audit triggers and a namespaced trigger function. Apply explicitly with `node backend/scripts/ensure-donas-mobile.js`; it is deliberately absent from backend prestart. The owner can load missing draft products without overwriting edits. The release validation helper compares fingerprints of all preexisting `donas_*` objects before and after migration.

Existing provider accounts authenticate using the existing login endpoint. Actual `providers.is_admin` / `is_moderator` flags confer owner access; JWT flag claims alone do not. A client JWT is rejected even when its ID equals a provider ID. Owners may assign manager or kitchen permissions to existing provider accounts in `donas_mobile_staff`; global provider roles remain unchanged. Assignments/revocations create immutable audit entries. Every staff API request rechecks current database access. Managers handle orders and public menu; kitchen sees order contents and may advance accepted → preparing → ready, without customer phone access. Only owners configure the point/team and open business links; those linked modules still enforce their existing permissions.

Guest access uses a random bearer secret stored only on the device, with SHA-256 hashes and 90-day expiry in the database. Knowing an order ID or number does not grant access. Clearing browser storage can lose local history. Contact data is used to fulfill pickup orders and is visible only to the guest and authorized team. API responses are no-store. Generic activity tracking excludes Tikka; order events provide scoped auditing. The service worker caches only static assets and a contact-free offline page within `/tikka/`, never API responses or offline submissions. A retention/deletion process should be agreed before opening; there is no automated customer data deletion job in this MVP.

## Checkout and order lifecycle

The server validates product revision, publication, availability, choice rules and integer sum prices. It ignores submitted totals. Transactions lock settings/products and capture immutable item prices/options plus pickup details at checkout. Later menu/settings changes do not rewrite an order. A guest-scoped UUID request key and payload hash make retries return the original order; reusing a key for different contents returns 409. A pending request is temporarily held in tab session storage, then removed after confirmation. No payment or inventory side effect occurs.

Allowed transitions: new → accepted → preparing → ready → completed; team cancellation requires a public reason. Customers can cancel only new orders. Expected revisions prevent stale transitions and accept/cancel races. The queue and customer order screens refresh while visible. Historical orders use pagination. No external notifications are sent by this module.

## Verification

`DONAS_TEST_PGLITE=1 node --test backend/tests/donasKnowledge.test.js backend/tests/donasRd.test.js backend/tests/donasMobile.test.js` (PGlite supplied through test NODE_PATH) validates migration repeatability, read-only operational tables, roles, client/provider ID collisions, preopening closure, Tashkent hours, server prices, version conflicts, idempotency, guest isolation/expiry, immutable snapshots and status transitions. Browser harness `validation/mobile-e2e.cjs` is maintained in the implementation workspace: actual API/router against an isolated PGlite database, owner login, product editing, test-only opening, flavor/sauce checkout, team completion, mobile/desktop screenshots, service-worker/offline checks. Production smoke checks must keep ordering disabled and create no live orders.

## Business modules inside the installed app

Owner entry: `/tikka/manage/business`. Business Concept, Product Bible, Product Lab (R&D), Ingredients, operational menu recipes/builder, Inventory and all Finance tabs are nested routes below this entry. Internal links use React Router and remain inside the `/tikka/` PWA scope. Cold starts and direct deep links are included in the generated SPA route list. Existing `/admin/donas-dosas/*` URLs remain available with their existing authentication and navigation.

The app reuses existing business components and endpoints. No database migration, copies of financial data, recipe edits, price changes, automatic COGS recalculation, synchronization, inventory movement or sale creation occurs when entering these routes. Operational changes require the existing explicit form actions. On the mobile builder screen, public menu management links to the in-app customer menu editor; legacy HTML/PDF/QR publication controls remain on the original web builder.

The staff shell verifies the database-backed owner role before mounting any business screen. Manager/kitchen direct links are rejected in the app. Existing business APIs retain their server-side authorization. Shared API requests and authenticated CSV exports use `tikka.staff.v1` only while on business app routes, respecting the Tikka sign-out flag; unrelated web/client sessions are not overwritten. Existing web routes continue using their original tokens. The Bible/R&D editors also warn before discarding unsaved edits through app shell links.

Verification: production frontend build; 528 existing backend tests; isolated browser checks for all 16 business screens, real Bible revision save/reload and Bible → R&D links against PGlite, old web route compatibility, stale global token isolation, role rejection before business API requests, responsive tables, authenticated CSV export and no unexpected writes. Financial/inventory browser responses use API contract fixtures; their components and calculation logic are reused. The seven operational fixture tables remain unchanged. The existing mobile customer/order and iPhone safe-area regression suite also passes. Production validation is read-only; no real orders or financial records are created by the release checks.

## Phone forms and record cards

Below 1024 px, the 24 business tables render the same rows as labelled cards: stock, purchases, purchase lines, movements, finance months/audit/sales, margins, OPEX/CAPEX, recipes/COGS, ingredients, investor metrics and Bible tables. Field and action cells span the card width; notes wrap rather than truncate. At desktop widths the normal table rows remain. Explicit table/header/cell roles preserve semantics when CSS changes display layout.

Phone forms use one column, full-width 16 px fields and larger touch controls. Existing stock controls have accessible labels and in-app Russian action labels. Financial months have an explicit mobile edit button that calls the existing editor. Stock dialogs scroll vertically, keep action buttons visible and use visualViewport height when the available screen shrinks. This was tested using reduced viewport height; no physical-device keyboard test is claimed.

No schema or financial logic changes are part of this adaptation. A structural comparison verifies all 99 existing API calls and their arguments across the 15 business components are unchanged. Backend unit tests: 528 passed. The isolated browser suite checks 320/390/430/844 px layouts for internal horizontal overflow, long purchase/ledger notes, stock receipt submission, month edits restricted to loan_paid/notes, sale request payloads, save/reload and desktop tables. Three explicitly submitted operations are handled by test-only API contract fixtures; no production records are created. Real Bible/R&D SQL paths and previous authorization/navigation checks remain covered. Release smoke checks are read-only.
