# Admin API additions

Admin calls require a valid Supabase user whose trusted `app_metadata.role` is
`admin`. Flutter sends `Authorization: Bearer <access-token>`; the existing web
Admin may also use its Supabase auth cookie. Service-role credentials remain
server-only. Errors use `{ "error": "..." }`.

## Customers

`GET /api/admin/customers` returns `{ "customers": [...] }`; each customer now
includes `isBlocked`.

`PATCH /api/admin/customers`

```json
{ "customerId": "uuid", "action": "block" }
```

Use `"unblock"` to restore access. Success returns
`{ "customer": { "id": "uuid", "isBlocked": true } }`. Invalid input is `400`,
missing accounts are `404`, role conflicts are `409`, and Auth/storage failures
are `500`. Blocking sets a server-side Auth ban and trusted app metadata;
protected customer APIs reject blocked accounts.

## Delivery area

`GET /api/admin/delivery-area` returns
`{ "deliveryArea": { "hub": { "latitude": 22.7, "longitude": 75.9 }, "radiusKm": 12 } }`.

`PATCH /api/admin/delivery-area` accepts either or both fields:

```json
{
  "hub": { "latitude": 22.7, "longitude": 75.9 },
  "radiusKm": 12
}
```

Coordinates must be within geographic bounds and radius must be 1–50 km.
Successful updates return the full `deliveryArea`; invalid input is `400` and
storage failures are `500`. The public `/api/settings` response includes
`deliveryRadiusKm`; checkout and `POST /api/orders` enforce the same saved hub
and radius. Out-of-area order requests return `422`.

## Support

Support routes use the additive `support_tickets` migration, applied to the
currently connected Supabase project on 2026-12-18.

- Customer `GET /api/support` → `{ "tickets": [...] }`.
- Customer `GET /api/support?ticketId=<uuid>` → `{ "ticket": {...}, "messages": [...] }`.
- Customer `POST /api/support` creates a ticket:
  `{ "subject": "2–120 characters", "body": "1–2000 characters", "orderId": "uuid (optional)" }`
  → `201 { "ticket": {...} }`.
- Customer `POST /api/support` replies:
  `{ "ticketId": "uuid", "body": "1–2000 characters" }`
  → `{ "message": {...} }`.
- Admin `GET /api/admin/support?status=all|open|in_progress|resolved|closed`
  → `{ "tickets": [...] }`.
- Admin `GET /api/admin/support?ticketId=<uuid>` →
  `{ "ticket": {...}, "messages": [...] }`.
- Admin `POST /api/admin/support` accepts `{ "ticketId": "uuid", "body": "..." }`
  and returns `{ "message": {...} }`.
- Admin `PATCH /api/admin/support` accepts `ticketId` and one or more of
  `status`, `priority` (`low`, `normal`, `high`, `urgent`), and `assignedTo`
  (an admin UUID or `null`); success returns `{ "ticket": {...} }`.

Invalid input returns `400`, inaccessible or absent tickets return `404`,
and database failures return explicit `500` errors. Ticket creation and message
insertion are atomic database RPCs.

## Existing Admin routes exposed through Flutter `NightersService`

- Staff: `GET|POST|PATCH|DELETE /api/admin/staff`.
- Notification schedules and broadcasts: `GET|PATCH|POST /api/admin/notifications`.

These endpoints already existed on the backend; the Flutter service now has
typed wrappers for their existing request and response shapes.
