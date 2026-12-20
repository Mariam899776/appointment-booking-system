# Maw3id — appointment booking system for clinics and salons

A complete appointment booking system: customers book from a single page without signing up, and the business owner runs everything from a password-protected admin panel.

Live: https://maw3id-five.vercel.app

![The live site](docs/screenshot.jpg)

## Tech stack

| Layer | Technology |
|---|---|
| Frontend | React 18 + Vite |
| Backend | Node.js + Express (REST API) |
| Database | PostgreSQL (Neon in production) through `pg`, with transactions |
| Security | scrypt password hashing, HMAC session tokens (JWT-style), rate limiting, security headers |
| Tests | node:test — 13 tests (unit + API integration) |

## Features

- **Booking without an account**: the customer picks a service → a specialist → a day → a time, enters a name and phone number, and gets a booking code (MW-XXXXXX).
- **No double booking**: the slot is re-checked inside a transaction, so two people cannot take the same time even if they click at the same moment.
- **Smart availability**: times are generated from each specialist's working hours and the service duration, and exclude booked slots, times already past today, and days off.
- **Customer self-service**: look up and cancel a booking with the booking code and mobile number.
- **Admin panel** (`#/admin`): today's appointments, all bookings with a date filter, confirm/complete/cancel/no-show, service management (name/duration/price), team management with each person's working days and hours, closing days (holidays), last-14-day statistics (count and revenue), business settings (name, phone, WhatsApp, gap between appointments, booking window), and changing the password.
- **WhatsApp**: a button after booking sends the booking details to the venue's WhatsApp number.

## Running it

It needs a Postgres database — set `DATABASE_URL` first:

```bash
npm install
export DATABASE_URL=postgresql://user:pass@host/db
npm run build     # builds the React frontend into dist/
npm start         # serves on http://localhost:3000
```

Tables and demo data are created automatically on first run.

Tests (they need a separate test database, because the tables are dropped):

```bash
TEST_DATABASE_URL=postgresql://user:pass@host/testdb npm test
```

## Admin sign in

- User: `admin`
- The password comes from `ADMIN_PASSWORD` in the environment on first run. If the variable is missing
  and the database is new, the admin panel stays closed until you set it and restart.
- After signing in, change it from the Settings page in the admin panel.

## Environment variables

| Variable | Purpose | Default |
|---|---|---|
| `PORT` | Server port | 3000 |
| `DATABASE_URL` | Postgres connection string (required) | — |
| `APP_SECRET` | Secret that signs session tokens (set it in production) | random on every run |
| `BIZ_TZ` | Business timezone (for "today" and past slots) | Africa/Cairo |

## Deploying to Vercel + Neon

The project is ready to deploy: `api/index.js` is the serverless function behind every `/api/*` route, and `vercel.json` builds the frontend and routes requests. Connect the repo to a Vercel project and set `DATABASE_URL` (the Neon pooled connection string). Data stays in Postgres across deploys.

## Project layout

```
server/src/
  index.js          entry point: Express + serving the built frontend
  db.js             table creation + demo data (seed)
  auth.js           scrypt + HMAC tokens + rate limiter
  slots.js          slot generation and conflict logic (pure, testable functions)
  routes-public.js  public API: services, staff, available slots, booking, lookup, cancel
  routes-admin.js   admin API: login, daily dashboard, bookings, services, staff, days off, settings
client/src/
  App.jsx           hash routing + page shell
  api.js            fetch client for every endpoint
  pages/Book.jsx    the five booking steps
  pages/Manage.jsx  customer lookup and cancellation
  pages/Admin.jsx   admin panel (7 tabs)
tests/
  slots.test.js     unit tests for the slot logic
  api.test.js       integration tests for every API route
```

## Points worth discussing in an interview

- **No double booking**: the check and the insert happen in one Postgres transaction, so with two simultaneous requests only one succeeds.
- **Passwords are never stored in plain text**: scrypt with a random per-user salt, compared with `timingSafeEqual` against timing attacks.
- **Session tokens**: HMAC-SHA256 signed with a server-side secret, with an expiry, and no external libraries — the same idea as JWT.
- **Rate limiting**: protection on sign-in (10 attempts per 10 minutes) and booking creation (20 per 10 minutes) per IP.
- **Logic separated from the framework**: slot generation is pure functions in `slots.js`, tested without a server.
- **Validation twice**: in the frontend (user experience) and in the API (the real security boundary).

## AI booking assistant

A chat widget ("Booking assistant") on the public pages books appointments from plain text, in English
or Egyptian Arabic (for example "a checkup tomorrow afternoon" or «عايزة كشف بكرة بعد العصر»).
It works in two modes through `POST /api/assistant`:

- Without a key: a built-in rule-based parser (no cost, no external calls).
- With `GEMINI_API_KEY` set (free Google AI Studio key): Gemini function calling over the same
  slot and booking functions. Optional `GEMINI_MODEL` (default `gemini-2.5-flash`).

Both modes book only through the same transaction as the website form, so double-booking is impossible.

## Tests

```bash
npm test
```

The suite covers slot generation (working hours, breaks, blocked days, existing bookings) and the API routes end to end against a test database. It needs `TEST_DATABASE_URL`, because the tests wipe the tables they use.

## Architecture

![Architecture](docs/architecture.png)

## How this was built

I chose the idea, wrote the requirements and decided what shipped.
An AI assistant wrote a large part of the code with me, including most of the first drafts.
I reviewed every file, ran the app and the tests, and fixed what broke.
When something did not match what I wanted, I changed it or had it redone.
The limits above are things I ran into while testing, not guesses.
