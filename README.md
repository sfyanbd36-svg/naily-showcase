# Naily — salon & cashier operations platform

Production system used daily by a salon: bookings, cashier, shifts, staff attendance, receipts and money reports — running Arabic-first RTL, offline-capable, with no external SaaS in the loop.

**This repository is a curated showcase, not the full source.** It contains the parts that show how the system is designed and defended, with no customer data, no credentials and no deployment configuration. The full application lives in a private repo.

**Live:** https://naily-salon.vercel.app
**Author:** Sufyan · sfyanbd36@gmail.com · [Portfolio](https://sufyan-portfolio-nu.vercel.app) · [GitHub](https://github.com/sfyanbd36-svg)

![Login screen](docs/screens/01-login.png)

---

## The problem it solves

A salon that runs on paper and WhatsApp has three failure points: double-booked chairs, cash that doesn't reconcile at close, and staff who can't be trusted with full admin access. Naily is built around those three, in that order.

| Area | What it does |
|---|---|
| **Bookings** | Walk-ins and appointments, employee assignment, conflict detection, status lifecycle `new → confirmed → arrived → completed / cancelled` |
| **Cashier** | Open a booking, take partial payments (cash / card / transfer), issue a receipt, close the shift |
| **Shifts** | Numbered shifts, opening float, per-shift totals, expenses/withdrawals, close-out report |
| **Reports** | Date-range and per-shift money reports, per-employee performance, CSV export |
| **Staff** | Attendance clock-in/out, PIN login on a shared tablet, granular permissions per user |
| **Audit** | Every mutating action is logged with actor, entity and details |

## Stack

| Layer | Choice | Why |
|---|---|---|
| Framework | Next.js 16 (App Router), React 19, TypeScript strict | One deploy target for UI + API; server components keep money logic off the client |
| Data | SQLite via `@libsql/client` (local file or Turso) | Zero-ops, works with no internet, single file to back up |
| Auth | Opaque session token + scrypt password hashing + hashed PIN | HttpOnly, SameSite=Lax, 30-day session, revocable server-side |
| Styling | Tailwind v4 | RTL-first, no component library fighting the direction |
| State | Zustand (auth/session only) | Server is the source of truth for everything financial |

**Size:** 78 TypeScript files · ~11,000 lines · 25 API route handlers · 21 pages · 13 components · 12 tables.

---

## Engineering decisions worth reading

### 1. Prices are never trusted from the client

`app/api/bookings/route.ts` accepts line items, then **re-resolves every price from the database** before writing the booking:

```ts
const items = await resolveLineItemPrices(normalizeLineItems(body.services));
```

`resolveLineItemPrices` (`lib/data.ts`) looks up each `service_id` / `product_id` and overwrites `name` and `price` with the stored values. A request with a tampered body cannot create a $0 booking or a $1,000 service. The client sends *what* was sold, never *for how much*.

### 2. Double-booking is a database question, not a UI question

`findBookingConflict` (`lib/data.ts`) checks `employee_id + date + time` against bookings that are not `cancelled` or `completed`. The UI warns, but the API is what refuses. An override is possible (`force`) because real salons do overbook on purpose — but it has to be explicit, and it is written to the audit log.

### 3. Roles are coarse; permissions are the real boundary

`lib/types.ts` defines four roles (`admin`, `manager`, `accountant`, `employee`) **and** six permissions:

```
bookings_manage · bookings_delete · payments_manage
services_manage · products_manage · reports_view
```

A user carries `role + permissions[]`. Every route checks the permission, not the role:

```ts
if (user.role !== "employee" && !hasPermission(user, "bookings_manage"))
  return NextResponse.json({ error: "ليس لديك صلاحية" }, { status: 403 });
```

So an accountant can see reports without touching bookings, and a senior stylist can take payments without seeing revenue totals.

### 4. Money reporting is derived, never stored twice

`app/api/reports/route.ts` computes shift and range reports on read from `payments`, `product_sales`, `service_sales`, `shift_expenses` and `bookings.amount_received`. There is no "total" column to drift out of sync. The tradeoff is a slightly slower report query; the payoff is that a refund, a correction or a re-opened shift can never leave a stale total behind.

### 5. Sessions are opaque tokens with a server-side revocation list

`lib/session.ts` issues 32 random bytes, stores only the token in `sessions`, and deletes the row on logout. There is no stateless JWT to leak or to keep valid after a user is disabled. Cookie flags are `HttpOnly; SameSite=Lax; Secure` in production.

### 6. Login is rate-limited at the edge of the handler

`lib/rate-limit.ts` keeps a bounded (10k) in-memory bucket per IP and returns `retryAfter` in seconds. Not a replacement for a WAF, but it stops the trivial PIN brute-force on a shared tablet, and it is the reason the PIN can be four digits at all.

### 7. Thermal receipts are a layout problem, solved in one place

`lib/print.ts` generates the 80mm receipt as a print-only document: no external print library, no PDF worker, works on the cheap thermal printer the salon actually owns. Amounts are formatted through one function so the receipt, the shift report and the CSV can never disagree on rounding.

---

## What is in this repo

These are excerpts from the private codebase, not a runnable project — imports point at modules that are not included, and there is intentionally no build step. Read them as code review samples.

```
app/api/bookings/route.ts   Booking creation + ownership rules + conflict handling
app/api/reports/route.ts    Shift / range / employee reports, JSON + CSV
lib/db.ts                   Schema (12 tables + indexes) and the query layer
lib/types.ts                Roles, permissions, authorization helpers
lib/session.ts              Session issue / verify / revoke
lib/rate-limit.ts           Bounded in-memory limiter
lib/print.ts                80mm thermal receipt + print views
components/PinPad.tsx       Shared-tablet PIN entry (the actual login UX)
docs/screens/               Screenshot of the live login screen
```

## What is deliberately not here

- The database file and any customer data
- `.env`, Turso tokens, deployment config
- Business-specific screens (pricing rules, staff rosters)
- The remaining ~9,000 lines of UI

That's not caution theatre: the full code is available on request, and I'm happy to walk through it live in an interview or share the private repo for a time-boxed review.

## Licence

Source-available for evaluation. © 2026 Sufyan — all rights reserved. Not for redistribution or commercial use.
