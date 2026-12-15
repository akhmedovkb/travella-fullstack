# SEO operations panel

Admin navigation: Operations → Analytics → SEO (`?tab=seo`).

The panel is admin-authenticated. Search engine reports are explicitly dated manual snapshots, not live API connections. Opening an engine console does not submit a request. Google and Yandex URL states are stored separately.

The initial 29 Google URLs are imported once from the verified 2026-12-15 journal: 11 accepted requests, 2 already indexed, 1 excluded HTTP 404 and 15 awaiting work. Initial global Google counts (200 indexed / 95 not indexed) are the separately observed Search Console overview snapshot, not counts of this queue. Yandex global counts start unknown.

Accepted requests cannot be reset to pending. They can advance to indexed after explicit confirmation. Status confirmations require an admin acknowledgement; accepted requests require confirmation text. Every change, journal import and site check is logged with an actor and timestamp. JSON export preserves evidence and observation dates. Import validates all rows before mutation and does not downgrade accepted/indexed states.

Technical audit reads public travella.uz pages only. It checks robots.txt, sitemap and up to 24 sample pages (including RU/UZ/EN roots), or a selected queue URL plus the three roots. It checks HTTP status, noindex, title, description, H1, canonical, language alternatives and JSON-LD presence. It is not a full-site crawl, schema validity test or search-engine index confirmation. Known excluded URLs are distinguished from unexpected issues. Outbound redirects to other origins are rejected; response sizes, timeouts, sample count and audit frequency are bounded.

Tables `seo_panel_queue`, `seo_panel_events`, `seo_panel_audits`, `seo_panel_settings` are initialized on first admin access. No existing service data or search-engine settings are changed. No requests are automatically sent to Google/Yandex. The existing daily indexing automation still keeps its local JSON/CSV journal; import a new journal to update this panel after later runs. OAuth/API credentials are not collected by this release.

Routes under `/api/admin/seo`: GET `/`, POST `/queue`, `/import`, `/audit`, `/report`. All require authenticated admin/moderation access using the existing site authorization middleware. Reports and exports must not be exposed publicly.

Verification: `NODE_PATH=<backend dependencies> GROUP_SQL_PGLITE_MODULE=<PGlite package> node --test backend/tests/seoPanel.test.js`. Covers URL restrictions, HTML checks, sample limits, redirects, real PostgreSQL-compatible persistence and state transitions, imports, report snapshots, audit history and HTTP authorization. Local preview uses an isolated in-memory database; it never modifies production or submits indexing requests.
