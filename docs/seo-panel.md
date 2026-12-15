# SEO operations panel

Admin navigation: Operations → Analytics → SEO (`?tab=seo`).

The panel is admin-authenticated. API observations, dated manual report snapshots and the submission ledger are shown separately. Opening an engine console does not submit a request. Google and Yandex URL states are stored separately. API credentials must be configured and successfully tested before a connection is marked connected.

The initial 29 Google URLs are imported once from the verified 2026-12-15 journal: 11 accepted requests, 2 already indexed, 1 excluded HTTP 404 and 15 awaiting work. Initial global Google counts (200 indexed / 95 not indexed) are the separately observed Search Console overview snapshot, not counts of this queue. Yandex global counts start unknown.

Accepted requests cannot be reset to pending. They can advance to indexed after explicit confirmation. Status confirmations require an admin acknowledgement; accepted requests require confirmation text. Every change, journal import and site check is logged with an actor and timestamp. JSON export preserves evidence and observation dates. Import validates all rows before mutation and does not downgrade accepted/indexed states.

Technical audit reads public travella.uz pages only. It checks robots.txt, sitemap and up to 24 sample pages (including RU/UZ/EN roots), or a selected queue URL plus the three roots. It checks HTTP status, noindex, title, description, H1, canonical, language alternatives and JSON-LD presence. It is not a full-site crawl, schema validity test or search-engine index confirmation. Known excluded URLs are distinguished from unexpected issues. Outbound redirects to other origins are rejected; response sizes, timeouts, sample count and audit frequency are bounded.

Tables `seo_panel_queue`, `seo_panel_events`, `seo_panel_audits`, `seo_panel_settings` are initialized on first admin access. No existing service data or search-engine settings are changed. No requests are automatically sent to Google/Yandex. The existing daily indexing automation still keeps its local JSON/CSV journal; import a new journal to update this panel after later runs. OAuth/API credentials are not collected by this release.

Routes under `/api/admin/seo`: GET `/`, POST `/queue`, `/import`, `/audit`, `/report`. All require authenticated admin/moderation access using the existing site authorization middleware. Reports and exports must not be exposed publicly.

Verification: `NODE_PATH=<backend dependencies> GROUP_SQL_PGLITE_MODULE=<PGlite package> node --test backend/tests/seoPanel.test.js`. Covers URL restrictions, HTML checks, sample limits, redirects, real PostgreSQL-compatible persistence and state transitions, imports, report snapshots, audit history and HTTP authorization. Local preview uses an isolated in-memory database; it never modifies production or submits indexing requests.


## Review improvements

## Automatic API reads

`POST /api/admin/seo/sync` with `{engine:"google"|"yandex"}` reserves a persistent background job. GET dashboard returns connection health, progress, last successful snapshot, next scheduled update and separate `api_status`/`api_reason`/`api_checked_at` on tracked queue rows. The submission journal is never changed by API observations. All routes require the existing admin/moderator authorization.

The backend starts a scheduler after listening: initial check after 10 seconds, due checks every 15 minutes, successful sync every six hours. Set `SEO_AUTO_SYNC_ENABLED=0` to disable scheduled reads. Manual sync is throttled to 15 minutes; API quota failures defer all retries for 24 hours. At most 100 least-recently checked tracked URLs per run, capped locally at 1000 Google inspections per day. Restarted jobs expire after ten minutes. No indexing request or recrawl submission endpoints are called.

Google authorization: enable Search Console API, grant a dedicated service account **restricted access** to `https://travella.uz/`, and store its complete JSON key in Railway backend `GOOGLE_SEARCH_CONSOLE_SERVICE_ACCOUNT_JSON`. Alternative: provide all three `GOOGLE_SEARCH_CONSOLE_CLIENT_ID`, `GOOGLE_SEARCH_CONSOLE_CLIENT_SECRET`, `GOOGLE_SEARCH_CONSOLE_REFRESH_TOKEN` for a previously approved `webmasters.readonly` consent. Optional `GOOGLE_SEARCH_CONSOLE_SITE_URL` accepts only `https://travella.uz/` or `sc-domain:travella.uz`. Tokens remain server-side. Never commit credentials or paste them into chat. No domain-wide delegation or owner access is needed.

Google data: Search Analytics final property totals for the last 28 calendar days ending yesterday (clicks, impressions, CTR, average position), sitemap errors/warnings/download time, URL Inspection existing indexed-version status for tracked URLs. The API has no equivalent of the console's global Page Indexing totals. Historical manually recorded totals remain clearly labeled; API sample counts never replace those totals. An empty performance response is shown as unavailable, not zero. Deprecated sitemap `contents.indexed` is ignored.

### Google server OAuth

For a user-authorized read-only connection, configure a Google **Web application** client with the exact redirect `https://travella-fullstack-production.up.railway.app/api/admin/seo/oauth/google/callback`. Store only its client ID and secret in the Railway variables above. The SEO panel shows **Connect Google** once these and the existing server `JWT_SECRET` are configured. Start is authenticated and strictly admin-only (moderators cannot create credentials). The public callback accepts only a matching, unexpired, single-use 256-bit state and exchanges the code with PKCE S256. The only requested and accepted scope is `webmasters.readonly`; a broader token is rejected.

The refresh token never returns to the browser: it is AES-256-GCM encrypted in `seo_panel_oauth_credentials`, using a purpose-separated key derived from the server `JWT_SECRET`. Authorization codes, client secrets and tokens are absent from API/dashboard responses and audit events. Rotating `JWT_SECRET` requires reconnecting Google. A database refresh token takes precedence over the old unused service-account configuration. The callback starts a read-only sync and redirects back to the localized admin panel without credentials in the URL. Avoid Google testing mode for a permanent connection: testing refresh tokens expire after seven days for this scope. Use a personal/internal administration app as permitted by Google's OAuth policy; no public sign-in flow is added to Travella.

Yandex authorization: a token for the verified Travella owner in backend `YANDEX_WEBMASTER_TOKEN`. **Live verification showed that `webmaster:hostinfo` alone is insufficient**: it allows host listing but returns `ACCESS_FORBIDDEN` for the indexing summary. The provider bundles indexing reads with site addition in `webmaster:verify`. Obtain explicit permission before granting that broader scope. The connector itself enforces GET-only Yandex requests. It discovers the exact HTTPS host through `ascii_host_url`/`unicode_host_url`. Summary provides searchable/excluded counts and SQI; query history adds clicks, impressions, CTR and an impression-weighted position over returned dates (which may be shorter than the requested 28 days). URL observations use bounded in-search and event samples (up to 1000 each); missing URLs stay **unknown**, never automatically excluded. Token expiry or revoked permissions produces a connection error while preserving the previous snapshot. OAuth consent and credential creation require the owner's authorization.

Verification: run both `seoPanel.test.js` and `seoAutoSync.test.js` with the PGlite variable above. Tests cover read-only JWT scope/signature, token reuse, refresh credentials, sanitized auth/quota errors, Google report limitations, Yandex sample uncertainty, background job deduplication, persistent reopening, retry schedule and unchanged submission ledger. A configured variable alone is **not** evidence of a successful connection; production is connected only after a successful real API sync.

Audits now reserve a persistent job and return immediately; the UI polls progress and resumes it after page refresh. The last completed report stays visible if a new job fails. Interrupted jobs are marked failed after five minutes and can be rerun. POST /audit starts a job; GET / includes runningAudit, auditFailed and full queue totals.

Import now has POST /import/preview: no queue rows change until the administrator confirms. It detects duplicate/conflicting rows, rejects future observation dates, skips identical rows, and preserves newer/confirmed results. Manual snapshots reject dates older than the currently saved report.

The UI separates global search-console snapshots from the working URL queue, shows sources and timestamps, warns about snapshots older than 48 hours, and includes a filtered CSV export. Modal errors are visible beside their fields; unsaved edits require confirmation, and keyboard focus stays in the dialog. RU/UZ/EN and desktop/mobile layouts were reviewed.

The technical parser distinguishes an intentional 404 from an unexpected issue, avoids reporting missing meta tags after a failed fetch, parses crawler-specific robots groups, and checks JSON-LD syntax. It still does not validate a full schema or prove indexing.
