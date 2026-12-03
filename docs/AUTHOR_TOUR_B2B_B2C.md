# Author tours: B2B and B2C sales

The existing Marketplace editor remains the authoring entry point at `/dashboard/services/marketplace?category=author_tour`. Programme, supplier NET, margin, moderation and departure creation remain in that editor. Existing services, drafts and provider bookings are retained.

## Buyer journey

- Discovery uses the existing Marketplace and its Author tours category.
- The existing card booking button opens the existing Marketplace booking modal. Managed tours select an available departure, traveler names and conditions inside that modal.
- B2B orders appear in the existing provider incoming/outgoing booking workspace. B2C orders appear in the existing client dashboard booking tab. Organisers also retain the embedded editor workspace.
- Both channels share departure inventory. Requested bookings hold places for 24 hours. Organiser confirmation opens a 30 minute payment window. Bank payment requires organiser verification; Payme uses the existing merchant callbacks and returns to the existing booking workspace.
- Buyers see only their own orders. Explicit client tokens never acquire the identity of a provider with the same numeric ID. Tour booking statuses refresh every 15 seconds without saving editor drafts.
- Legacy separate catalog/order URLs redirect to the existing Marketplace or booking workspace. No additional buyer product or navigation is introduced.

## Publication requirements

Public discovery includes only active, future departures within their sales deadline and backed by a published, approved service. Opening a departure requires the current published project revision, confirmed supplier availability, cancellation conditions, an explicit UZS conversion rate and a configured payment route. The sale price is fixed in the departure snapshot. Supplier NET and organiser margin are not exposed in the public catalog.

The India tour must remain unavailable for paid sales until its real supplier prices and commercial conditions have been confirmed. Tests use an isolated database and fictitious dates, suppliers and payment references; no live charge or supplier reservation is made.

## Migration and verification

`20261203_author_tour_b2c.sql` adds nullable `buyer_client_id`, preserves `agent_id` on existing bookings, enforces exactly one buyer identity, and adds client request idempotency. It runs through the existing idempotent sales schema initialization. No service or draft is deleted or rewritten.

Verified: API lifecycle including B2B/B2C identity collision, idempotency, capacity, bank verification, real Payme callback handlers with test credentials, refunds and expiry; supplier/manual NET and project regression tests; production frontend build; desktop/mobile browser booking for both channels with reload persistence and anonymous login return. The browser moderation step uses a fixture approval, not live moderation.
