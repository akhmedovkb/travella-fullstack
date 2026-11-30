# India tour sales — release and operating requirements

## Supported path

1. Open Services → Marketplace → Author tour. The author-tour form contains Calculation (step 4), Departures (step 6), and Bookings and payments (step 7) for the current card. All work stays on the Marketplace form. Author-tour sales are not part of Tour Builder. On Calculation: enter supplier NET first, explicitly select per person or per group, then enter fixed or percentage markup. Selling prices per person and per group update immediately. Expenses and reserve are optional collapsed fields for the whole group. The Save tour price action atomically saves the programme, quote, markup and the same Marketplace draft; no preliminary empty save is needed. Unconfirmed estimates can be saved, but cannot open sales. A confirmed quote requires a supplier, current validity date and conditions. The detailed sourcing section remains available for multiple suppliers. Existing amounts in own expenses move to NET only on an explicit user action.
2. Apply the calculation to the current card and complete the existing moderation process on Preview. Existing hotel details and proof files are preserved; no duplicate service is created. Private sourcing prices and markup are never published.
3. On the same form, Departures: choose the published project, start date, sales deadline, capacity, explicit UZS exchange rate, cancellation/minimum-group/accommodation/meal terms and beneficiary bank instructions. Confirm the price and supplier availability for the actual dates. Prices and terms become immutable departure snapshots.
4. Agent searches country/title/organiser, reads the programme and terms, supplies traveler names and agent contact, accepts terms, and requests places. Available inventory is checked while locking the departure. Duplicate submissions reuse the original request. Requested places are held for 24 hours.
5. On the same form, the organiser sees only this tour’s requests in Bookings and payments, reconfirms the underlying supplier services and records their confirmation reference. Payment then opens for 30 minutes. This is an on-request sale, not direct automatic hotel/transport inventory confirmation.
6. If Payme merchant credentials are configured, the agent opens the existing checkout integration. Authenticated Merchant API callbacks update this tour booking directly; funds never enter the contact-unlock wallet. Amount checks, expiry, duplicate callbacks and refund synchronisation are covered by integration tests.
7. Alternatively, the agent transfers to the departure's beneficiary bank account, including the booking ID, and submits a transfer reference. The booking remains `payment_review`; only the organiser can mark it paid after verifying the full amount against a bank statement. A submitted reference is never treated as proof of receipt.
8. Unpaid cancellation and expired holds release places. Refund requests retain places until a refund is completed. Online refunds are performed in the merchant account and reconciled by callback. Bank refunds require organiser confirmation and a bank reference. Orders retain an audit timeline.

## Required real data before India launch

At the production audit on 2026-11-30 there were zero author-tour projects and no Payme merchant ID/login/key. The user confirmed that supplier prices and conditions are still awaited. No fabricated tariff, bank account or sellable India departure is created by this release.

- Confirmed supplier NET for 11–15 February 2027, seven couples, seven double rooms, and the actual services and dates.
- Hotel selection and availability, meals, transportation, guide language, tickets, photographer/mustard-field access and Bollywood venue arrangements.
- Minimum group, taxes, currency/rate, cancellation/refund and supplier payment deadlines, plus margin.
- Beneficiary bank instructions, or Payme merchant onboarding and runtime variables: `PAYME_MERCHANT_ID` (or `PAYME_CHECKOUT_ID`), `PAYME_MERCHANT_LOGIN` (or `PAYME_LOGIN`), `PAYME_MERCHANT_KEY` (or `PAYME_KEY`). Merchant callback must target the existing `/api/merchant/payme` route. Official provider sandbox acceptance remains necessary before advertising real online payment.

Without an approved card, valid sale deadline, confirmed price/capacity and an available payment method, sales cannot be opened. The UI hides Payme when it is not configured. Checkout redirects do not mark orders paid.

## Validation and rollout

- Additive migrations: `20261130_author_tour_projects.sql`, `20261130_author_tour_sales.sql`.
- Real PostgreSQL-compatible HTTP integration covers manual NET → markup → moderated card → departure → booking → bank review → paid/refunded and real Payme handlers with no external money movement.
- Payme cases include wrong amount/authentication, duplicate perform/cancel, expired booking and no wallet credit.
- Browser scenario: `validation/author-tour-sales-browser.cjs` in the authoring workspace; desktop and mobile screenshots are stored outside the repository.
- Production smoke checks must verify both deployment commits, route chunks and unauthenticated API protection. Production data should not be seeded with test traveler/order/payment fixtures.
