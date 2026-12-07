# NIGHTERS — Project Workflow and Interaction Report

**Report date:** 2026-12-04
**Project:** Nighters, late-night food delivery in Vijay Nagar, Indore
**Scope:** Current application code, including Phase 1 order workflow, Phase 2 rider dispatch/staff alerts/PWA/kitchen board, Phase 3 order chat/reviews, Phase 4 manual refund/COD settlement/rider payout tracking, Phase 5 admin-managed coupons, and Phase 6 customer order-status push notifications.

> This describes the code currently in the project. The user reports that all five database migration phases have been run, but the live Supabase schema has not been independently verified. Authenticated end-to-end testing is pending, and no production deployment has been made. A successful build does not verify live database behavior.

## 1. Project at a glance

Nighters is a web-only Next.js application. Customers browse a single cafe's menu and place COD or Razorpay orders. Admins manage the menu, staff roles and orders. Kitchen staff prepare orders. Riders receive timed delivery offers, share their location during delivery, and mark deliveries complete.

| Area | Main implementation |
|---|---|
| Web app | Next.js App Router, React |
| Authentication and database | Supabase Auth and Postgres |
| Maps | Leaflet and OpenStreetMap |
| Online payments | Razorpay |
| Staff/customer push alerts | Web Push with VAPID and `web-push` |
| Rider notification | Event-triggered offer when the order becomes ready |
| WhatsApp | Existing server-side WhatsApp Business Cloud API integration |
| PWA | `public/manifest.webmanifest`, `public/sw.js`; no Capacitor/native app |

Order updates are currently refreshed by polling, not Supabase Realtime subscriptions: kitchen/rider order lists and admin orders poll about every eight seconds; customer order views poll more slowly (about 30 seconds). Scheduled dispatch retries are separate from these browser refreshes.

## 2. Pages and entry points

| Page | Purpose |
|---|---|
| `/` | Customer menu and home page |
| `/login?next=...` | Shared customer login screen; returns the user to the allowed destination |
| `/cart` | Cart, profile address selection, delivery details and checkout |
| `/profile` | Customer name, phone, unique username and saved delivery addresses |
| `/account` | Customer order history, status, chat and reviews |
| `/current-order` | Active order status and delivery tracking |
| `/admin` | Admin orders, menu, customers, staff and rider controls |
| `/kitchen` | Kitchen order board and status controls |
| `/rider` | Rider shift, offers, assigned orders, map/location and delivery actions |

The staff pages use the shared `app/staff/staff-panel.jsx` component with a role prop. `/kitchen` and `/rider` are thin page wrappers rather than duplicate panels.

## 3. Authentication and roles

Supabase Auth supplies sessions. The role used for staff authorization is stored in the user's `app_metadata.role`.

| Role | Main access |
|---|---|
| Customer | Own profile and orders; place and track orders |
| Admin | Manage all operational data through admin APIs |
| Kitchen | Kitchen order projection and kitchen status actions |
| Rider | Own shift/presence, offers, assigned deliveries and delivery actions |

Customer login supports Google OAuth, Google One Tap, email/phone plus password, and email sign-in links. Google One Tap requires `NEXT_PUBLIC_GOOGLE_CLIENT_ID` to match the Google client configured in Supabase. The shared login page accepts only the configured return paths (`/`, `/cart`, `/account`, `/current-order`, `/profile`) and sends users back after login. Staff pages have their own sign-in entry and verify the assigned role before showing controls.

The UI role check is not the security boundary: server APIs also use `requireCustomer`, `requireAdmin`, or `requireRole`. APIs that use the Supabase service-role client validate the request role and return role-specific projections. Direct kitchen/rider reads of the full `orders` table are not granted by the customer/admin RLS policies.

## 4. Customer journey

1. **Browse:** The home page loads the menu through `/api/menu`; a built-in menu fallback is used if the live menu cannot be loaded.
2. **Login when needed:** Customer login is centralized at `/login`. A cart/login flow can include `next=/cart` so the user returns to checkout after authenticating.
3. **Profile:** `/profile` and `/api/profile` support editable name, phone, age, unique username and up to eight labeled addresses (Home, Office, College, PG, Hostel or a custom label). Each address has separate optional flat/room and required area/colony/hostel fields; city defaults to Indore and PIN code is not collected. A map pin can be saved during checkout. The profile API is customer-only; username uniqueness is enforced by the database schema.
4. **Build cart:** The cart stores selected item IDs, quantities and supported add-ons in browser local storage. The UI shows the minimum-order shortfall and matching item suggestions.
5. **Checkout validation:** Saved profile addresses are loaded into checkout and can be edited or replaced manually. After a successful order, the selected address and confirmed map pin are saved back to the profile. `POST /api/orders` requires a customer session, name, valid Indian mobile number, delivery address and map pin. The server re-reads active menu prices rather than trusting browser prices. Quote-only items cannot be checked out as normal items; add-ons are validated against the menu item.
6. **Order totals:** Delivery is ₹29 below a ₹199 gross item subtotal and free at or above it; add-ons are ₹19 each, and the minimum total after coupon discount is ₹150. Coupons apply to item subtotal only; one code per order.
7. **Payment:** Customer chooses COD or Razorpay. Razorpay order creation/payment verification is server-side; the Razorpay webhook also updates paid orders. An idempotency key prevents duplicate order creation on retries.
8. **Order receipt and tracking:** `/account` shows orders, workflow status and rejection reason. Tracking uses `/api/orders/[id]/tracking`; the map can show the kitchen-to-delivery route and rider location during delivery. An order chat is available while the order permits it. Customers can review delivered orders once; kitchen/admin replies appear with the review.
9. **Location privacy:** Customer delivery coordinates are collected with the order. The rider's live location is shared only for the assigned delivery while location sharing is active.

Delivery completion no longer uses an OTP. Legacy OTP columns from earlier schema migrations remain in the database but are unused by the application.

## 5. Order lifecycle

The canonical workflow is stored in `orders.workflow_status`; the legacy `orders.status` field remains for compatibility with existing application code and database constraints.

```text
pending_payment ──successful payment──> placed
placed ──kitchen/admin accepts──> accepted ──> preparing ──> ready
placed ──reject with reason──> rejected
ready ──rider confirms pickup──> picked_up ──> out_for_delivery
out_for_delivery ──rider marks delivered──> delivered
```

Admin can also cancel eligible active orders. The server checks valid transitions and uses an optimistic update so concurrent status changes do not silently overwrite each other.

| Transition | Actor | Important rule |
|---|---|---|
| `pending_payment` → `placed` | Razorpay verification/webhook, or COD order path | Payment state is updated server-side |
| `placed` → `accepted` | Kitchen or admin | Order enters the kitchen workflow |
| `placed` → `rejected` | Kitchen or admin | Rejection reason is mandatory |
| `accepted` → `preparing` → `ready` | Kitchen | Ready status immediately starts rider dispatch |
| `ready` → `picked_up` | Assigned rider | Rider must own the assignment |
| `picked_up` → `out_for_delivery` | Assigned rider | Delivery location pin is required |
| `out_for_delivery` → `delivered` | Assigned rider | Rider marks the handoff complete |
| Eligible active state → `cancelled` | Admin | Releases active rider assignment/offers |

If a paid order is rejected or cancelled, the system marks `refund_status` as `pending`. Admin must issue the refund in the payment provider and then record the refund reference (or record a failed attempt); the app does **not** automatically issue a Razorpay refund.

## 6. Admin workflow

1. Admin signs in at `/admin` by password or secure email sign-in link.
2. The page loads orders, menu, staff and customer cards through `/api/admin/orders`, `/api/admin/menu`, `/api/admin/staff` and `/api/admin/customers`.
3. The admin can:
   - See daily order/sales indicators, pending orders, online riders and outstanding COD value in dashboard cards.
   - Change valid order statuses.
   - Reject an order only with a reason.
   - Assign or reassign a rider for accepted/preparing/ready orders. Manual assignment sends a 60-second rider offer; the rider must still accept.
   - Clear a pending assignment to restart automatic dispatch.
   - View rider online state, based on a fresh presence heartbeat.
   - Activate/deactivate menu items and update prices.
   - Assign `admin`, `kitchen` or `rider` roles to an existing account.
   - View customer profile cards.
   - Enable admin Web Push alerts for overdue kitchen acknowledgement and rider assignment issues.
4. Admin can record manual refund outcomes for paid orders flagged for refund.
5. After delivery, admin can confirm COD cash received from the rider, then record kitchen settlement. Online paid orders can also be marked settled to kitchen. These actions store admin ID and timestamps and are guarded against duplicate/concurrent updates.
6. Each completed delivery earns the rider ₹29, including individual orders and each order in a bulk run. Admin records the payout after paying the rider; the rider panel shows delivered-order history, earned total and unpaid total.
7. Admin order data refreshes by polling. The UI also marks orders that appear to be waiting on kitchen/rider action.

Dashboard counts are derived from the latest 100 orders loaded by the admin API, so they are operational indicators rather than complete accounting reports.

The code does not currently implement a full reporting/analytics suite, stock quantity tracking, automatic refund execution, or a live admin map of all customers/riders.

## 7. Kitchen workflow

`/kitchen` renders the shared staff panel in kitchen mode. Kitchen staff sign in with an account whose `app_metadata.role` is `kitchen`.

1. Staff select **Start Shift**. This activates alert sound and requests browser notification permission. Kitchen does not request GPS.
2. The page polls `/api/kitchen/orders` every eight seconds.
3. The board has three columns:
   - **New:** `placed`
   - **Preparing:** `accepted` and `preparing`
   - **Ready:** `ready`
4. Each card displays order number, customer first name, items, notes, and elapsed time since the order was placed.
5. Kitchen actions:
   - Accept a new order.
   - Reject a new order with a required reason.
   - Mark an accepted order as preparing.
   - Mark a preparing order ready; this immediately offers the delivery to an available rider and sends a push alert.
6. A repeating sound runs while unacknowledged new orders remain and the page is visible. A persistent browser notification is shown when permission is granted; dismissing it allows it to be shown again on a subsequent refresh.
7. The service worker can display a Web Push notification while the app is backgrounded. The scheduled cron is disabled on Vercel Hobby, so repeated kitchen/admin overdue alerts are paused.
8. Kitchen staff can open the per-order chat while the order is before pickup, and view/reply to customer reviews.

Kitchen API responses intentionally exclude customer phone number and street address. The kitchen sees only the order information needed to prepare it.

## 8. Rider workflow and assignment

### Start/end shift

1. Rider signs in at `/rider`.
2. **Start Shift** attempts to enable sound and Web Push, requests notification permission, then requests fresh GPS location.
3. `/api/rider/presence` records online/offline state and coordinates. The page watches location and refreshes presence periodically.
4. A presence entry is treated as fresh for two minutes. An offline rider or stale location is excluded from automatic assignment.
5. **End Shift** marks the rider offline. Signing out also clears shared rider-location records and marks the rider offline.

### Automatic assignment

1. When the kitchen or admin marks an order ready, the API immediately calls `dispatch_next_rider` and sends the selected rider a push offer.
2. The database function selects an online rider with a fresh location, no active delivery and no other open offer. Candidates are ordered by distance from the order's delivery pin.
3. A rider gets one offer at a time. Offers expire after 60 seconds. The rider must accept or decline; an accepted offer sets `assigned_rider_id`.
4. The rider must accept the offer in the rider panel. With the Vercel cron disabled, timed-out/offline offers are not automatically retried; admin can manually assign an available rider.
5. Scheduled admin alerts for expired offers or unavailable riders are paused until an external scheduler is configured.
6. Database row locks, advisory locks/trigger logic and unique indexes protect against assigning one rider to multiple active orders or creating multiple active offers for a rider under concurrent requests.

Automatic rider dispatch starts only when the order reaches `ready`. Manual rider assignment remains available for accepted, preparing or ready orders.

### Pickup and delivery

1. The rider sees active assigned orders and pending offers from `/api/rider/orders`. The response excludes customer phone number and item details.
2. On the offer card, the rider can accept or decline. The client polls offers and displays the time remaining.
3. Once accepted and the order is ready, the rider confirms pickup.
4. Rider starts delivery and shares GPS through `/api/rider/location`. The API accepts location only for an assigned order in `out_for_delivery`.
5. Customer tracking can display the rider location while the delivery is active.
6. Rider marks the delivery complete after handoff; the server records the status and rider earnings.
7. Rider has a Contact Admin link. The rider API does not expose customer phone numbers.
8. Rider history lists delivered orders, fixed ₹29 earnings per order, and unpaid/paid totals. Admin records the payout after making it externally; the app does not initiate a transfer.

Batch assignment/routing is not implemented. The ₹29 policy is applied per delivered order; a future bulk run would accrue ₹29 for each order.

## 9. Order chat and reviews

- Customer, kitchen and rider can use the order chat only during their permitted stage: customer/kitchen before pickup; the assigned rider after pickup and before delivery. Admin can read chats but cannot send. Chat closes after delivery, rejection or cancellation.
- `GET/POST /api/orders/[id]/chat` checks role, ownership/assignment and current workflow status on the server. It returns message text and sender role only; it does not return customer phone or address.
- The account and staff panels share one chat component. When expanded, it listens for Supabase Realtime inserts and polls as a fallback; messages are never cached by the service worker.
- Customers may submit one 1–5 star review after delivery. Admin and kitchen can view reviews and save a public reply. Review APIs authorize on the server and expose order number, not customer phone/address, to staff.
- Realtime, role access, and persistence require the Phase 3 schema migration and authenticated testing; these have not been run against the live database.

## 10. Assignment safety and durable retry

Phase 2 database additions in `supabase/schema.sql` include:

- `rider_presence`: online state and current coordinates.
- `rider_order_offers`: per-order/per-rider offer attempts, status, timestamps and 60-second expiry.
- `rider_dispatch_queue`: orders waiting for a rider and retry bookkeeping.
- `staff_push_subscriptions`: role-scoped Web Push subscriptions.
- Order acknowledgement/dispatch alert timestamps.
- Database functions for choosing the next rider, accepting/declining offers, admin assignment, cron processing and alert claiming.
- A trigger and constraints/indexes for assignment concurrency.

The secured retry/alert endpoint `/api/cron/dispatch` remains available and requires `Authorization: Bearer <CRON_SECRET>`, but it is no longer scheduled by Vercel. Rider offers are sent immediately when an order becomes ready. Automatic retries and repeated kitchen/admin overdue alerts remain paused unless an external scheduler is configured.

## 11. PWA, alerts and caching

- The existing `manifest.webmanifest` and `sw.js` now live under `public/`; there are no root duplicates.
- `app/layout.js` links the manifest; `app/app-providers.jsx` registers `/sw.js`.
- The service worker caches only the explicitly listed static icon and manifest. It does not cache page HTML, API requests, auth data, order data or customer data.
- Web Push uses VAPID keys and the `web-push` server package. Staff alerts contain no customer contact details; customer pushes include only order number and status.
- Customers enable order push from their signed-in account page. The authenticated API stores a subscription against that customer; admin, kitchen and rider status transitions attempt a push after saving the status.
- Notification storage or delivery failures are logged and surfaced as a warning, but do not turn a successfully saved order status into a failed update.
- Staff UI warns about network state, notification permission, sound availability and rider location status.
- Screen Wake Lock is requested during an active shift where supported. Unsupported devices get a warning.
- Install prompt is shown where the browser supports it; iOS installation uses **Share → Add to Home Screen**.
- Push, geolocation and service-worker behavior require browser support and HTTPS (localhost is treated as a secure development context).

## 12. Payments, WhatsApp and maps

### Payments

- Payment methods: COD and Razorpay.
- Razorpay order creation and signature verification are server-side; the Razorpay webhook can update payment state.
- Delivery completion no longer uses an OTP.
- Actual refunds are issued manually in the payment provider. Admin records the provider reference or a failed outcome in the admin panel; there is no automatic refund API integration.
- For COD orders, admin records rider cash handover after delivery, then confirms settlement to the kitchen. For paid Razorpay orders, admin can record per-order kitchen settlement after delivery. This is bookkeeping only; no bank transfer is initiated by the app.

### WhatsApp

The project has a server-side WhatsApp Business Cloud API integration configured through environment variables. Restaurant/staff notifications avoid customer name, phone number and address. WhatsApp delivery/retry depends on credentials/template configuration and has not been live-tested in this phase.

### Maps

Customer delivery pins and active rider GPS are used by Leaflet/OpenStreetMap views. The user approved `22.6952336, 75.8658768` as the Bhawarkua reference origin. It is an OpenStreetMap landmark on Bhawarkua Main Road, not a verified cafe entrance/pickup pin. Replace it with the cafe's exact coordinates if the pickup point differs. Map routing/ETA is an estimate, not a delivery guarantee.

## 13. Main API map

| API | Purpose and authorization |
|---|---|
| `GET /api/menu` | Public active menu |
| `GET/PATCH /api/profile` | Customer profile |
| `GET/POST /api/orders` | Customer order list and order creation |
| `GET /api/orders/[id]/tracking` | Customer's own order tracking |
| `POST /api/payments/verify` | Razorpay payment verification |
| `POST /api/webhooks/razorpay` | Razorpay server webhook |
| `GET/PATCH /api/admin/orders` | Admin order listing/status/rider assignment |
| `GET/PATCH /api/admin/menu` | Admin menu and pricing |
| `GET/POST/PATCH /api/admin/coupons` | Admin coupon create/edit/activation |
| `POST /api/coupons` | Cart coupon validation estimate; checkout revalidates server-side |
| `GET/PATCH /api/admin/staff` | Admin staff role assignment and rider presence listing |
| `GET /api/admin/customers` | Admin customer cards |
| `GET/PATCH /api/kitchen/orders` | Kitchen-safe order list and kitchen transitions |
| `GET/PATCH /api/rider/orders` | Rider offers/orders and delivery status transitions |
| `GET/POST /api/orders/[id]/chat` | Stage-limited order chat; customer, kitchen, assigned rider; admin read-only |
| `GET/POST/PATCH /api/reviews` | Customer review create/read; admin/kitchen review list and replies |
| `POST/DELETE /api/rider/location` | Rider location for assigned active delivery |
| `POST /api/rider/presence` | Rider online/offline state and fresh GPS |
| `POST /api/staff/push-subscription` | Save an authenticated staff Web Push subscription |
| `POST/DELETE /api/customer/push-subscription` | Customer-owned Web Push subscription management |
| `GET /api/cron/dispatch` | Secret-protected durable dispatch retry and staff push alerts |
| `GET /api/health` | Basic Supabase/Razorpay/WhatsApp configuration status |

## 14. Coupon management and redemption

- Admin can create, edit, activate or deactivate fixed-amount and percentage coupons, set a minimum item subtotal, and optionally set start/expiry timestamps.
- Coupon codes are normalized to uppercase. A single code can be used per order; discounts apply only to item subtotal, are capped at that subtotal, and the ₹150 order minimum is checked after discount.
- There is no usage-count limit or per-customer restriction. Admin can deactivate a code at any time.
- `/api/coupons` provides an estimate for the cart; `/api/orders` independently validates the code, dates, minimum and discount before storing it and creating any payment.

## 15. Database and migration order

The existing schema contains menu, customer/profile, orders, order status events and rider location data. Phase 1 adds workflow/rejection/refund fields and legacy OTP columns while preserving the old status field. The OTP columns remain unused by the application. Phase 2 adds rider presence, offers, queue, staff push subscriptions, constraints, triggers and RPC functions. Phase 3 adds chat messages and order reviews/replies, with RLS and Realtime publication setup. Phase 4 adds audit fields for manual refunds, per-order COD/kitchen settlement, and rider earnings/payout. Phase 5 adds admin-configured coupons and order discount fields. Phase 6 adds private customer push subscriptions.

For an existing database:

1. Back up the project/database first.
2. Run only the marked additive **Phase 1** migration section of `supabase/schema.sql`.
3. Run the marked additive **Phase 2** section after Phase 1.
4. Run the marked additive **Phase 3** section after Phase 2.
5. Run the marked additive **Phase 4** section after Phase 3.
6. Run the marked additive **Phase 5** section after Phase 4.
7. Run the marked additive **Phase 6** section after Phase 5.
8. Confirm the schema/functions exist, then test with dedicated customer/admin/kitchen/rider accounts.

The SQL additions are written with `IF NOT EXISTS`/`CREATE OR REPLACE` patterns and contain no `DROP` or `TRUNCATE` statements. The user reports running the phases; database-specific execution and rerun behavior still need verification. If legacy orders already contain duplicate active assignments, the unique index creation is conditional; resolve any pre-existing duplicate assignments before relying on that index.

## 16. Environment configuration

`.env.example` lists configuration names only. Do not put secret values in this report or commit `.env.local`.

| Variable(s) | Used for |
|---|---|
| `NEXT_PUBLIC_SITE_URL` | Application origin/redirects |
| `NEXT_PUBLIC_GOOGLE_CLIENT_ID` | Google One Tap Web client ID; same client must be enabled in Supabase Auth |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Browser Supabase Auth/client |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-only API database operations; never expose to browser |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | Razorpay checkout and webhook |
| `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_RECIPIENT_PHONE`, `WHATSAPP_TEMPLATE_NAME`, `WHATSAPP_TEMPLATE_LANGUAGE`, `WHATSAPP_GRAPH_API_VERSION` | WhatsApp Business Cloud API |
| `CRON_SECRET` | Protects scheduled dispatch endpoint; use a strong random value of at least 32 characters |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Staff and customer Web Push |
| `NEXT_PUBLIC_KITCHEN_LATITUDE`, `NEXT_PUBLIC_KITCHEN_LONGITUDE` | Exact cafe map origin instead of approximate fallback |

Web Push has no separate paid push vendor requirement, but VAPID configuration and browser permission are required. The current **Vercel Hobby** plan does not support a one-minute cron. Ready-order rider offers are event-triggered; scheduled retries and repeated overdue alerts are paused.

## 17. What is implemented versus still pending

### Present in code

- Customer login/profile/order/cart/payment/tracking routes.
- Server-validated order state transitions without delivery OTP verification.
- Admin customer/staff/menu/order controls.
- Kitchen role panel, three-column board, timer, accept/reject/prepare/ready actions and alerts.
- Rider online/offline presence, fresh GPS, ready-event rider offer, accept/decline and delivery status updates. Scheduled timeout retries are paused.
- Web Push subscription/storage and staff notifications.
- Customer opt-in push subscriptions and order-status notifications; notification failures no longer fail status updates.
- PWA manifest/service-worker registration, static-only cache, notification click handling and Wake Lock.
- Stage-limited per-order chat for customers/kitchen/riders and admin read-only access.
- Customer reviews after delivery, with kitchen/admin replies.
- Admin-recorded refund outcomes (external manual refund reference/failure note).
- COD cash handover to admin followed by kitchen settlement; online settlements can also be recorded per delivered order.
- Rider earns ₹29 per delivered order; admin records payout and riders see payout/history totals.
- Admin-managed fixed/percentage coupons, optional minimum/start/expiry and server-side checkout validation.
- Additive Phase 1 through Phase 6 SQL sections.

### Not completed or not verified

- Independently verify the reported Phase 1–5 Supabase migrations, apply Phase 6, and run authenticated end-to-end role tests.
- Live concurrency/dispatch/push/chat/review/settlement/payout/coupon tests.
- Verify the latest deploy-hook-triggered Vercel build and production site; the deployment remains unconfirmed.
- Optionally configure an external scheduler if automatic offer retries and repeated kitchen/admin overdue alerts are needed.
- Browser/device testing for install prompts, Web Push, sound, geolocation and Wake Lock.
- Real Razorpay payment/refund test and live WhatsApp delivery/retry verification.
- Legacy delivery OTP database columns remain unused; they were not dropped to avoid destructive data changes.
- Automatic Razorpay refund execution, stock quantity tracking, full reports and admin live map. Menu availability is manually manageable in admin.
- A dedicated automated test runner is not configured in `package.json`.

## 18. Validation performed

- `npm run build` passed after customer order-status push was added.
- `node --check` passed for the customer-push route, admin/kitchen/rider status APIs, and shared push helpers.
- Inline mock checks passed for missing Phase 6 storage and customers with no registered push subscription.
- Inline assertions passed for coupon code normalization, percentage/fixed discounts, minimum subtotal and active-date checks.
- `public/manifest.webmanifest` parsed as valid JSON.
- Static scan of `supabase/schema.sql` found no `DROP` or `TRUNCATE`; Phase 6 remains additive.
- These checks do **not** replace Supabase migration execution, authenticated role testing or browser-based end-to-end testing.

## 19. Key source files

| File | Responsibility |
|---|---|
| `app/home.jsx`, `app/cart/panel.jsx`, `app/account/panel.jsx` | Customer experience |
| `app/login/panel.jsx`, `app/auth/google-login.jsx`, `app/auth/google-one-tap.jsx`, `app/auth/password-login.jsx` | Authentication |
| `app/admin/panel.jsx` | Admin UI |
| `app/kitchen/page.js`, `app/staff/staff-panel.jsx` | Kitchen and rider panels |
| `app/api/orders/route.js`, `app/api/profile/route.js` | Customer order/profile APIs |
| `app/api/admin/*/route.js` | Admin APIs |
| `app/api/admin/coupons/route.js`, `app/api/coupons/route.js`, `lib/coupons.js` | Admin coupon management and server validation |
| `app/api/kitchen/orders/route.js` | Kitchen API |
| `app/api/rider/*/route.js` | Rider presence, location and order APIs |
| `app/api/customer/push-subscription/route.js`, `lib/customer-push.js`, `lib/web-push.js` | Customer push subscriptions and shared Web Push sender |
| `app/chat/order-chat.jsx`, `app/api/orders/[id]/chat/route.js` | Stage-authorized order chat UI/API |
| `app/reviews/order-review.jsx`, `app/reviews/staff-reviews.jsx`, `app/api/reviews/route.js` | Customer review and staff-reply UI/API |
| `app/api/cron/dispatch/route.js` | Optional externally scheduled retries and staff alerts |
| `lib/auth.js`, `lib/order-workflow.js`, `lib/whatsapp.js`, `lib/staff-push.js` | Shared server authorization/workflow/integrations |
| `supabase/schema.sql` | Base schema plus additive Phase 1–6 SQL |
| `app/app-providers.jsx`, `app/layout.js`, `public/manifest.webmanifest`, `public/sw.js` | PWA setup |
| `.env.example` | Configuration template |
