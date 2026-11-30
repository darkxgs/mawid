# Mawid (موعد)

[![CI](https://github.com/darkxgs/mawid/actions/workflows/ci.yml/badge.svg)](https://github.com/darkxgs/mawid/actions/workflows/ci.yml)

Online booking, WhatsApp reminders and a live schedule for clinics, salons and studios in the Gulf. Arabic first, English one tap away.

**Live demo:** https://mawid-bay.vercel.app
Open the demo clinic from the home page (no sign-up), or book a visit as a patient at `/b/noor-dental` and watch it land on the schedule.

![Mawid landing page](docs/screenshots/landing.jpg)

## What it does

**For patients** (`/b/[slug]`, Arabic RTL by default)
- Pick a service, a person or "first available", then a real free time. A day strip shows how booked each day is.
- The chosen time is held for a few minutes while they type, with a visible countdown, so nobody else can take it.
- Confirmation on WhatsApp (and email if given), an `.ics` file, a Google Calendar link, and a private link to move or cancel within the clinic's policy.

**For the front desk** (`/dashboard`)
- **Today:** every team member side by side on a timeline with a live now-line, day totals, who is up next and visits waiting to be checked out.
- **Bookings:** search by name or phone, filter, export CSV. Phone and walk-in bookings go through the same checks as online ones.
- **Assistant:** quick answers from the live schedule in English or Arabic ("who's free tomorrow afternoon for a check-up?", "مين عنده مواعيد بكرة الصبح؟"), with the next steps as buttons. It books, moves or cancels, and nothing changes until the owner confirms.
- **Messages:** the outbox of everything sent to patients, in their language.
- **Insights:** appointments per day, busiest hours, no-show rate, where bookings came from, how full each person's week was.
- **Services, Team & hours, Settings:** bilingual services, shifts and breaks, time off, booking rules, the booking link with a QR code.
- **Access and Activity:** the owner invites receptionists and doctors, who sign in with their work Microsoft account. Each role sees only its part of the dashboard, and every change (bookings, services, settings, who has access) is logged with who made it.

**Roles**

| | Owner | Reception | Doctor |
|---|:-:|:-:|:-:|
| See the schedule and bookings | ✓ | ✓ | ✓ |
| Mark a visit done or a no-show | ✓ | ✓ | ✓ |
| Book, move and cancel; use the assistant; read messages | ✓ | ✓ | |
| Insights, services, team & hours, settings | ✓ | | |
| Manage access, read the activity log | ✓ | | |

## Screens

| Booking page (Arabic, RTL) | Today, the front desk |
|---|---|
| ![Booking page](docs/screenshots/booking-desktop-ar.jpg) | ![Today](docs/screenshots/dashboard-today.png) |
| **Insights** | **A booking, with its message trail** |
| ![Insights](docs/screenshots/dashboard-insights.png) | ![Booking sheet](docs/screenshots/dashboard-booking-sheet.png) |

## How it's built

| | |
|---|---|
| App | Next.js 16 (App Router, Cache Components, Server Actions), React 19, TypeScript |
| Data | Postgres with Drizzle ORM. PGlite (Postgres compiled to WASM) for local dev and tests |
| UI | Tailwind CSS 4, Schibsted Grotesk + Noto Kufi Arabic, no component library |
| Assistant | Rule-based intent matching in English and Arabic, replies built from live data. No language model, so it is instant, free to run and predictable |
| Sign-in | Email and password for the owner (bcrypt, signed JWT cookie). Microsoft Entra ID for invited staff: OpenID Connect authorization code flow with PKCE, ID tokens checked with jose |
| Messaging | WhatsApp Cloud API and Resend, both optional; without keys messages are recorded as "simulated" |
| Hosting | Vercel (cron for reminders), any Postgres (Supabase, Neon) |

### Decisions worth reading

**Double bookings are impossible, not unlikely.** Each booking stores the time it occupies (appointment plus cleaning gap). A Postgres exclusion constraint rejects any two active rows for the same staff member whose ranges overlap:

```sql
ALTER TABLE bookings ADD CONSTRAINT bookings_no_overlap
  EXCLUDE USING gist (staff_id WITH =, tstzrange(occupied_from, occupied_to, '[)') WITH &&)
  WHERE (status IN ('held', 'confirmed', 'completed'));
```

The application checks availability first for a good error message, but correctness doesn't depend on it. `test/bookings.test.ts` fires five holds at the same slot concurrently and asserts exactly one wins.

**Holds instead of locks.** Picking a time inserts a `held` row with an expiry. Expired holds are deleted only when someone else needs that time, so a slow patient can still confirm if nobody took it. Going back releases the hold immediately.

**Reminders send once.** A sweep claims each reminder with `UPDATE … WHERE reminder_sent_at IS NULL RETURNING` before sending, so overlapping runs can't message a patient twice. It runs from a daily Vercel cron and, throttled through an `app_jobs` row, after normal traffic, which keeps same-day reminders on time without a paid scheduler.

**Time zones.** Instants are stored in UTC; slot grids, working hours and "today" are computed in the business's IANA zone. Calendar days travel as plain `YYYY-MM-DD` strings so nothing shifts on a server in another zone.

**The availability engine is pure.** `src/lib/availability.ts` takes hours, busy ranges and rules and returns slots. It has no database access, which keeps it fast to test.

**The assistant proposes, the owner decides.** Typed questions go through a pure, tested function (`src/lib/assistant/understand.ts`) that picks out the intent, the day ("بكرة", "next Thursday", "29/10"), the part of the day, the service, the team member, and a customer's name or phone. Each reply is computed from live data and offers the follow-ups as buttons. Booking, moving and cancelling always stop at a confirm card, and the write is a separate step that re-checks the time with the same guarded functions as the booking page, so a stale card can't double-book. Steps coming from the browser are validated with Zod and every query is scoped to the signed-in business. The operations sit behind one interface (`src/server/assistant.ts`), so a language model could later replace the matcher without touching the writes.

**Roles are checked on the server, every time.** One table (`src/lib/permissions.ts`) says what each role may do. Every page, server action and API route asks for a permission before it reads or writes, and the role is read from the database on each request rather than trusted from the session cookie, so removing someone or changing their role takes effect on their next click. The navigation hides what a role can't open, but that is a convenience; the server is what refuses.

**Microsoft sign-in can't be used to walk into another clinic.** The app is one multi-tenant Entra registration. Each clinic names the directory (tenant) it trusts, and an invite only works for someone signing in from that directory with the invited email. After the first sign-in the person is matched by their tenant and object ID, which never change, not by email. The ID token's signature, audience, expiry, nonce and issuer (it must name the same tenant as the token's `tid`) are all checked, and personal Microsoft accounts are turned away. `test/entra.test.ts` signs tokens with a local key to check each refusal.

## How it's tested

Every push and pull request runs two jobs on GitHub Actions: typecheck, lint, unit and integration tests and a production build in one, browser tests in the other.

| Layer | What it covers | Where |
|---|---|---|
| Unit | The availability engine (working hours, minimum notice, cleaning gaps, the booking window, picking the least busy person) and the English/Arabic question parser | `src/lib/availability.test.ts`, `test/understand.test.ts` |
| Integration, on a real Postgres engine | Holds, confirmations, moves and cancels against the actual schema and constraints. Five holds fired at one slot at the same moment; exactly one wins. The assistant's writes, reminders that send once, tenant scoping | `test/*.test.ts` (PGlite, in memory) |
| Access | What each role may do; Microsoft ID tokens with the wrong audience, signer, issuer or nonce, expired or from a personal account; invites accepted only from the trusted directory; returning staff matched by object ID; removed staff locked out; every change logged | `src/lib/permissions.test.ts`, `test/entra.test.ts`, `test/team.test.ts` |
| End to end, in Chromium | A patient books and gets a confirmation; the form refuses missing details; the page opens in Arabic, right to left, and switches to English; a new online booking appears on the front desk's list; the owner turns on Microsoft sign-in, invites and withdraws a receptionist, and finds both in the activity log. Each runs on a desktop and a phone-sized screen | `e2e/*.spec.ts` (Playwright) |

The browser tests run the production build against a fresh embedded database seeded with the demo clinic, so they need no external services and each run starts clean. Server code takes "now" as an argument where it matters, so tests with fixed dates keep passing as the calendar moves on.

## Run it locally

```bash
npm install
npm run dev        # http://localhost:3000
```

No database setup needed: without `DATABASE_URL` the app runs an embedded Postgres in `.data/pglite` and seeds the demo clinic (four months of bookings). Sign in with **Open the demo clinic**, or `demo@mawid.app` / `demo1234`.

```bash
npm test           # unit tests, plus integration tests on a real Postgres engine (PGlite, in memory)
npx playwright install chromium   # once
npm run test:e2e   # browser tests: builds the app and drives it in Chromium, desktop and mobile
npm run typecheck
npm run lint
```

## Deploy

1. Import the repo on Vercel.
2. Add a Postgres database (Vercel Storage, Neon or Supabase). `DATABASE_URL` or `POSTGRES_URL` is picked up automatically. Migrations run during the build over the direct connection (`DATABASE_URL_UNPOOLED` or `POSTGRES_URL_NON_POOLING`) with an advisory lock; the app itself uses the pooled one.
3. Set `AUTH_SECRET` (random, 32+ characters) and `CRON_SECRET`.

Two crons come with it (`vercel.json`): the daily reminder sweep, and a nightly reset of the demo clinic at midnight Dubai time, so whatever visitors change in the demo is gone by morning. Accounts people sign up for are never touched.

Optional: `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_TEMPLATE` for real WhatsApp delivery; `RESEND_API_KEY` and `EMAIL_FROM` for email.

### Microsoft sign-in for staff (optional)

1. In the [Microsoft Entra admin center](https://entra.microsoft.com), go to **App registrations → New registration**. Under supported account types pick **Accounts in any organizational directory (multitenant)**. Add a **Web** redirect URI: `https://<your-domain>/api/auth/microsoft/callback`.
2. Under **Certificates & secrets**, create a client secret.
3. Set `MICROSOFT_CLIENT_ID` (the Application (client) ID), `MICROSOFT_CLIENT_SECRET` and `APP_URL` (`https://<your-domain>`, no trailing slash).
4. In the dashboard, the owner opens **Access**, pastes their organisation's **Directory (tenant) ID** (Entra admin center → Overview) and invites people by their work email. They sign in from the login page with **Sign in with Microsoft**.

Without these keys the Microsoft button is hidden and everything else works as before.

Without a database the deployment still works: it falls back to an embedded Postgres in `/tmp`, seeded with the demo, which resets when the instance does.

## Project layout

```
src/
  app/
    b/[slug]/            public booking page
    m/[token]/           patient's manage link
    dashboard/           the front desk (Today, Bookings, Assistant, Access, Activity, ...)
    api/                 booking, availability, Microsoft sign-in and cron routes
  components/booking/    day strip, slot grid, ticket, booking flow
  components/dashboard/  timeline, booking sheet, insights charts, ...
  db/                    schema, SQL migrations, demo seed
  lib/                   availability engine, time zones, message templates, permissions
  lib/assistant/         reading English and Arabic questions into steps
  server/                bookings, notifications, reminders, assistant replies,
                         team access and audit log, Entra ID token checks
test/                    integration tests on PGlite
e2e/                     browser tests (Playwright)
```

## Credits

Designed and built by [Seif Ashraf](https://seifashraf.dev). Photography and the hero film were generated for this project with Higgsfield.
