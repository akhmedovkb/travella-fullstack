# Author tours: B2B and B2C sales

The existing Marketplace editor remains the authoring entry point at `/dashboard/services/marketplace?category=author_tour`. Programme, supplier NET, margin, moderation and departure creation remain in that editor. Existing services, drafts and provider bookings are retained.

## Buyer journey

- Discovery uses the existing Marketplace and its Author tours category.
- Managed cards open `/:lang/author-tours/:serviceId?departure=<uuid>&guests=2`. This URL can also be shared from the organiser workspace. Each page uses the departure snapshot for photos, optional HTTPS video, itinerary, terms and pricing. A closed departure never silently switches to a different date.
- The signed-in buyer selects a quantity and provides the names, contact details and acceptance of terms. The public page exposes only retail. The server checks the agency type again when saving an order. Agent commission is the difference between retail and NET. There is no separate commission payout.
- For managed tours both date ranges must match one departure. The return date is start plus the programme length minus one. A reservation locks its departure and rechecks availability. The two channels share a single capacity.
- B2B orders appear in the existing provider incoming/outgoing booking workspace. B2C orders appear in the existing client dashboard booking tab. Organisers also retain the embedded editor workspace.
- Both channels share departure inventory. Requested bookings hold places for 24 hours. Organiser confirmation opens a 30 minute payment window. Bank payment requires organiser verification; Payme uses the existing merchant callbacks and returns to the existing booking workspace.
- Buyers see only their own orders. Explicit client tokens never acquire the identity of a provider with the same numeric ID. Tour booking statuses refresh every 15 seconds without saving editor drafts.
- Legacy separate catalog/order URLs redirect to the existing Marketplace or booking workspace. The public link is a detail page within Marketplace.

## Publication requirements

Public discovery includes only active, future departures within their sales deadline and backed by a published, approved service. Opening a departure requires the current published project revision, confirmed supplier availability, cancellation conditions, an explicit UZS conversion rate and a configured payment route. The sale price is fixed in the departure snapshot. Supplier NET and organiser margin are not exposed in the public catalog.

The India tour must remain unavailable for paid sales until its real supplier prices and commercial conditions have been confirmed. Tests use an isolated database and fictitious dates, suppliers and payment references; no live charge or supplier reservation is made.

## Optional departure rules

- Sell by person by default. Pair mode requires an even capacity, even minimum and even number of named travelers.
- The first payment defaults to 100%. For deposits specify a percentage and a balance deadline after sales close, no later than departure. Balance is due by the end of that date in Tashkent. Both instalments use the same method. A late balance keeps the paid places reserved. The organiser can grant another 24 hours or arrange a refund. Release places only after a complete refund.
- A nonzero minimum counts travelers with a verified payment, including a deposit. The guarantee is a commitment and remains after later refunds. The paid voucher and daily programme can be printed or saved as PDF. They do not issue airline tickets or visas.
- The minute job records buyer notices for confirmation, deadlines, payments, guarantee and pre-trip reminders. The account retains notices without a linked Telegram bot. Telegram delivery is attempted once per event, with status and message ID when acknowledged. Review failed or unconfirmed sends manually. Buyer notifications currently use Russian.

## Migration and verification

`20261203_author_tour_b2c.sql` adds nullable `buyer_client_id`, preserves `agent_id` on existing bookings, enforces exactly one buyer identity, and adds client request idempotency. It runs through the existing idempotent sales schema initialization. No service or draft is deleted or rewritten.

The server also loads `20261217_tour_departure_terms.sql` to backfill paid amounts, store the guarantee time and enforce unique notices. Deploy the API with the migrations before the frontend. Existing departures default to single places, full payment, retail pricing and no automatic guarantee.

## Private rehearsal on a deployed instance

A separate draft copy with a separate departure can be provisioned only by a database operator. Set rehearsal_buyers to an explicit text array of role-qualified account IDs and rehearsal_until to a short expiration time. Neither field is accepted by web forms. Only the invited identities can search and request this draft. Confirmation and cancellation work, while Payme, bank transfers and external messages are disabled. Close the test departure after the run. Never provision a rehearsal against an actual sale.

## Isolated India exercise

Use a disposable local checkout with installed project dependencies and a current production frontend build. From the backend directory run the following in PowerShell. Replace the browser path if necessary.

```powershell
npm install --no-save --package-lock=false @electric-sql/pglite@0.3.14 playwright@1.58.2
$env:AUTHOR_TOUR_TEST_DB='1'
$env:BOOKING_FLOW_TEST='1'
$env:TOUR_BROWSER_EXE='C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'
$checks=(Get-ChildItem tests/authorTour*.test.js,tests/marketplace*.test.js).FullName
node --test --test-concurrency=3 $checks
```

The fixture models 11–15 February 2027 in Delhi and Agra with seven couples. It uses a simplified programme and invented prices, with a 30% deposit and a five-couple threshold. After the test window it moves to a future year. Browser checks cover search, a reload of the public page, submission, account persistence and paid vouchers. HTTP checks cover confirmation, both instalments, overbooking, duplicate callbacks and refunds. Tests run against PGlite with local accounts and simulated moderation, banking, Payme and Telegram. No live suppliers or payment systems are contacted.
