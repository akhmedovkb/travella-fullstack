# Collaborative author tours

Release prepared on 2026-11-30 for the existing Vercel frontend and Railway backend. Schema changes are additive and idempotent.

## User flow

Open Services → Marketplace → Author tour. Calculation, Departures and Bookings and payments are steps inside this form and are scoped to the current card. The legacy `/ru/dashboard/author-tours` route remains available for compatibility and supplier inbox access.

1. The organiser creates an itinerary with cities and daytime/evening programmes, group size, currency, included/excluded services and HTTPS image URLs.
2. Save the project. Add service requests using provider name search. Requests appear in the assigned supplier's **Requests to me** tab; no email or Telegram messages are sent.
3. Use the same comparison-group key for competing quotes for one service. The supplier provides a group or per-person NET price, expiry, scope, cancellation terms and confirmation.
4. The organiser selects one quote per comparison group. The calculation adds selected supplier quotes, organiser expenses, reserve and percentage or fixed markup.
5. Prepare a Marketplace card. This saves an `author_tour` service as a **draft**, with an explicit public snapshot. Submit through the existing service moderation workflow, including any evidence that workflow requires.
6. Once the card is approved and published, open departure sales from Services → Marketplace → Author tour → My departures. Agents find departures in Marketplace and submit bookings against fixed prices and terms. Tour Builder remains a separate route-building tool.

## Boundaries and privacy

- Only the organiser can see the full project, comparison quotes and cost calculation. Suppliers get an explicit whitelist of their own request fields and its relevant itinerary segment.
- The published tariff is the organiser's B2B selling price per person, not its underlying component NET costs. Marketplace `details.netPrice` is this outward tariff.
- All project quotes use one declared currency. Changing currency, group size or itinerary clears selections and requires fresh supplier responses. Stale responses are rejected using `brief_revision`; organiser edits use optimistic project revisions.
- Selecting competing suppliers is transactional and backed by a partial unique index. Quotes must be confirmed and unexpired.
- Preparing a new card resets the linked service to draft and restarts existing moderation. Editing a project does not silently alter its published snapshot or existing booking prices.
- Archived/deleted/unapproved services and expired published tariffs are excluded from the builder catalog.
- This page covers product creation and sourcing. The companion `/dashboard/tour-sales` workflow now provides fixed departures, agent requests, capacity holds, organiser confirmation and bank/Payme settlement. See `INDIA_BOOKING_READINESS.md` for launch prerequisites and payment boundaries. It does not automatically confirm underlying hotel/transport inventory.
- No automatic FX conversion. Photos are supplied by URL; an upload workflow is not added here. RU and EN copy is provided; other UI languages currently use EN fallback.

## Database / rollout

Migration: `backend/migrations/20261130_author_tour_projects.sql` creates `author_tour_projects` and `author_tour_requests`. The router lazily applies the same idempotent migration on first authenticated access; production DB role must have DDL permission, or apply the migration before rollout. Existing `providers` and `services` tables are prerequisites.

Mount: `/api/author-tour-projects`; all endpoints require a provider account. Catalog is B2B and requires authentication. No new public endpoint exposes sourcing prices.

Endpoints: project list/create/detail/update, provider search, supplier inbox, request create/delete, supplier quote/decline, organiser selection, Marketplace draft and moderated catalog.

## Verification

- Production frontend build passed (existing chunk-size warning remains).
- 45 selected backend checks passed, including a real HTTP lifecycle against an isolated PostgreSQL-compatible PGlite database. No live credentials are used.
- Optional DB integration test: set `AUTHOR_TOUR_TEST_DB=1`, make `express` and `@electric-sql/pglite` (tested with 0.3.14) available via `NODE_PATH`, then run `node --test backend/tests/authorTourProject.test.js`.
- Browser harness is in the workspace's `validation/author-tour-browser.cjs`; it serves compiled frontend assets and real new API routes on loopback with a disposable database and test-only authentication. It blocks all external browser network requests. Its approval step is a fixture DB action, not a test of the existing moderation UI.
- Browser lifecycle passed on desktop and at 390px width without horizontal overflow or JavaScript page errors. Confirmed programme text survives the catalog import, including its daytime/evening sections. Screenshots are in workspace `outputs/author-tour-*.png`.

## Selected-element sourcing

Calculation generates supplier requests from Value selections and the day/evening itinerary, including hotels, transport, entry fees, guides, meals and other services. Dates, cities, guests and briefs are prefilled. Assign suppliers in bulk or per position before NET is available. Comparison keys are automatic; repeating an assignment reuses the request. Changes invalidate old confirmations and update alternative suppliers; removed positions become inactive.

Sourcing requests initially do not affect costing. Choose package NET or component costing explicitly to prevent double charging. The migration adds request context, explicit cost inclusion and project sourcing context. Endpoints: POST /request-plan, POST /sourcing-requests, POST /:id/costing-mode. Verification: 50 backend checks and isolated sourcing and NET-pricing browser flows passed.

## Incomplete drafts

The Author tour form offers Save draft on every step and Continue editing in My services / Drafts. POST /calculation with save_draft=true persists incomplete projects, a private draft_state for unfinished supplier NET inputs, and the resume step on the card. Missing title receives a neutral draft title; price, itinerary, images and confirmation are optional. Draft saves clear the publication snapshot and advertised tariff, never create supplier quotations, and retain existing ownership/revision checks. A normal calculation save clears draft_state. The migration adds draft_state JSONB on author_tour_projects; it is never copied into public service details or supplier views.

Verified incomplete and empty draft saves, same-card updates, revision/ownership rejection, reload restoration of step and partial NET, mobile layout, and the existing pricing / departure flow using isolated browser and database fixtures.

## Autosave and RU / EN / UZ

Author-tour drafts save to the server after a two-second pause. An account- and service-scoped local text checkpoint plus IndexedDB backup preserve newer input and images across reloads or offline page closure. Stable local project IDs prevent a second card when the first server write commits before its response arrives. Late responses update revisions without replacing newer form input. Published cards are not automatically converted to drafts; unchanged ready draft pricing retains its validated snapshot.

Partial NET, markup, current step, supplier assignments and unsent supplier notes remain private and are restored. Request creation and publication remain explicit actions. The UI reports local/server saving and failures, and retries on the browser online event. Explicit creation of a new service discards the previous unsent new-form checkpoint.

Draft controls, calculation, Value taxonomy, sourcing, departures, bookings and supplier inbox support Russian, English and Uzbek. Generated supplier briefs localize system text while preserving original itinerary text and stable comparison keys.

Verified server autosave, immediate reload, offline close/reopen, older writes completing after newer input, page closure before first save response, same-card identity, sourcing-note recovery, ready-price preservation, privacy and RU/EN/UZ mobile controls using isolated fixtures.

## Multilingual author-tour content

Author-tour text fields now retain a canonical entered value plus RU/EN/UZ versions in details.authorTranslations. Authored originals are retained per language. Displaying another language does not mutate itinerary/cost inputs. Texts are translated automatically after a pause through authenticated POST /api/author-tour-projects/translate using the existing server-side OPENAI_API_KEY; optional AUTHOR_TOUR_TRANSLATION_MODEL overrides the existing model default. Only named public text fields are accepted; no NET, margin, traveler or payment data is sent. Requests are bounded, rate-limited and cached. Structured output must retain numeric facts. Errors leave the original text visible with a retry action.

Late translation responses apply only while both the editor identity and exact source field still match. Language switching flushes the account/service local checkpoint before navigation. The language-independent checkpoint and server authorDraftStep restore the same step and partial calculation. Structured programme points survive saving so field identities and translations stay aligned. Cards, departure snapshots and generated supplier briefs use the saved display translations.

Verification: isolated browser clicked the actual RU → EN → UZ → RU controls, edited content in all three languages, preserved NET/markup/canonical itinerary and the current step, rejected a delayed obsolete result, and restored originals/versions after reload. Unit/HTTP tests cover numeric fidelity, unavailable translation, cache/field whitelist and programme structure. A real configured model translated two generic test phrases successfully without creating a live tour or request.

## Protected manual translations

The Author tour form includes a Translation editor with separate RU/EN/UZ controls for every public text field. Editing there stores a per-field/per-language manual version without changing the canonical programme or cost inputs. Main-form edits also protect the entered language. Automatic responses merge against the latest manual flags, including responses already in flight. Manual values (including an intentionally empty value) remain authoritative after source changes; the editor flags an outdated source for review. Restore automatic translation explicitly removes only the selected field/language lock.

Manual versions are part of the existing draft metadata, survive local/server autosave and reload, and have priority in form display, cards, departure snapshots and supplier briefs. Browser checks cover source edits, in-flight generation, autosave/reload, language switching and selective reset; backend checks cover supplier-brief priority and unchanged canonical programme.

## Reviewing source changes

For each manual language version, the editor compares the current canonical source with that version's sourceText baseline. Added text is highlighted in green; removed text is shown in red with a strikethrough. A plain current-source view remains available for copying. Review counts are shown overall and per language, with an optional review-only filter. Mark reviewed advances only that field/language baseline and preserves its manual text and lock; editing a manual translation already uses the current source as its baseline. Both survive existing autosave/recovery. The bounded word diff preserves punctuation, whitespace and Unicode text without rendering input as HTML.

Verified independent EN/UZ baselines through subsequent source edits, highlights, filter/counts, review persistence after reload, retained manual protection and desktop/mobile layouts. Standalone diff tests reconstruct both old and new texts, including changed numerals, multiline text, empty values and long inputs.

## Private content version history

Migration adds author_tour_content_versions. Calculation/draft saves capture public text fields and language metadata as append-only private snapshots, excluding NET, markup, images, traveler/payment data. The first save captures an existing card as a baseline; prior unsaved/pre-feature revisions cannot be reconstructed. Identical content does not create a duplicate. Owner-only field history has pagination and per-language filtering; a global field selector also exposes historical fields removed from the current programme.

The editor can restore one source field or one language translation. It flushes current edits first, detects concurrent editor changes, applies only the selected value, then saves the restored draft. Restored translations are manual/protected and retain their historical source baseline for review. A validated one-use restore marker attributes the new snapshot to the selected older version; later versions remain available. History is never included in published cards or supplier views. Restoring source programme text follows existing quote invalidation and moderation rules.

GET /:id/content-history-fields and GET /:id/content-history?field=...&language=...&before=... require project ownership. Integration checks cover ownership, privacy, no-op deduplication, restoration provenance and pagination. Isolated browser checks cover translation-only/source-only restoration, unsaved text capture before restore, subsequent-version retention, reload/manual protection, deleted programme point restoration and desktop/mobile rendering.
