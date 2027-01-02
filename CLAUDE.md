# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

"Hearsay" (Danish: "Rygtet Går") — a digital multiplayer Telephone Pictionary game. Players alternate between drawing a word and guessing what a drawing shows. Chains are revealed at the end.

**Language rule:** All UI text, error messages, buttons, instructions, and tooltips must be in **Danish** (including `error` strings returned by the API, which the frontend shows directly). Codebase (variable names, comments, API fields) is in **English**.

## Commands

```bash
# Full stack (frontend on :8083, backend on :5000)
docker compose up --build

# Backend (from backend/, solution file is Hearsay.slnx)
dotnet build
dotnet run --project Hearsay.Api          # http://localhost:5050 (launchSettings.json)
dotnet test
dotnet test --filter "FullyQualifiedName~AuthEndpointTests"                 # one class
dotnet test --filter "FullyQualifiedName~Register_WithStrongPassword_ReturnsOk"  # one test

# Frontend (from frontend/)
npm ci
npm run dev        # http://localhost:8083, proxies /api to localhost:5050
npm run lint
npm run build      # type-check (tsc -b) + production build

# E2E (from frontend/) — starts backend on :5050 and Vite on :8084, or reuses running ones
npx playwright test
npx playwright test e2e/game-flow.spec.ts
npx playwright test -g "create room and see room code"
```

To run several working copies at the same time, give each its own ports with environment variables: `BACKEND_PORT` (default 5050; also used by the Vite proxy), `FRONTEND_PORT` (`npm run dev`, default 8083) and `E2E_PORT` (Playwright's own Vite, default 8084). They only apply to local development, not Docker. Playwright reuses whatever already runs on its ports, so check that they are free.

The backend requires the .NET 10 SDK; older SDKs fail with `MSB1003` (no `.slnx` support) or `NETSDK1045`.

There are no frontend unit tests. CI (`.github/workflows/ci.yml`) runs backend build and tests, frontend lint and build, the Playwright tests (one job per browser profile, except Chromium, which is divided between three), and both Docker builds. All e2e tests run in Chromium; the mobile profiles only run the specs listed in `playwright.config.ts`. It runs on pull requests, and as part of the deploy workflow on push to `main`.

## News

A change the players can notice needs an entry at the top of `frontend/src/news.json`, in the same change as the feature: in Danish, written for players, without technical terms, and with an `id` one higher than the last. The page `/nyheder` shows the five newest, and the `id` decides who sees the dot in the menu. On pull requests `.github/workflows/news.yml` fails if `frontend/src`, `frontend/index.html` or `frontend/public` changed without a new entry. If the players cannot notice the change, write `Ingen nyhed: <grund>` with a real reason on its own line in a commit message. Run it locally with `node scripts/check-news.mjs`, and its tests with `node --test scripts/check-news.test.mjs`. Changes in `backend` are not checked, so remember those yourself.

## Architecture

Two Docker containers behind Cosmos Server (reverse proxy + SSL):

- **Backend** (`backend/Hearsay.Api`) — .NET 10 Minimal API, DuckDB for state, Azure Blob Storage for drawing PNGs. `Endpoints/` are thin route mappings; `GameService` holds the game logic; `DuckDbService` holds all SQL.
- **Frontend** (`frontend/src`) — React 19 + TypeScript + Vite + Tailwind 4 + Zustand, served by nginx on port 8083, which also proxies `/api/` to `backend:5000`. All API calls go through `api.ts` using same-origin relative URLs. Use `fetchWithTimeout` there, not `fetch`, so a call without an answer cannot lock the page (10s, 30s for drawings).

### Game flow

- **State machine:** LOBBY → ACTIVE → REVEAL → DONE. Pages navigate between `/lobby`, `/play` and `/reveal` by reacting to the polled `roomStatus`, not to the response of their own actions.
- **Rounds:** N players play N + 1 rounds (0..N). Round 0 is `WORD`, odd rounds are `DRAW`, even rounds are `GUESS`.
- **Round assignment:** In rounds 0 and 1 a player works on their own chain (writes a word, then draws it). From round 2, player index `i` works on the chain owned by player `(i + R - 1) % N`. Player order is `joined_at`. The formula appears twice in `GameService.GetPollData` (assignment and auto-submit); keep them in sync.
- **Round advancement** happens in two places: `GameService.Submit`, and `GetPollData`, which auto-submits placeholder entries for inactive players (not seen for 30s) once the round timer + 5s has passed. So `GET .../poll` can write state; there is no background job. Both can run concurrently, so always advance through `DuckDbService.CompleteRound`, which only moves on from the given round once.
- **Placeholder content:** `(intet ord)`, `(tom tegning)` and `(intet gæt)` are stored as entry content. `GetSasUrl` returns null for anything that is not a drawing, so a `DRAW` entry's `content` can be null in API responses and the UI must handle it.
- **Drawing upload is two-step:** `POST /api/drawings/upload` returns a blob URL, then `POST /api/rooms/{id}/submit` records it as the entry's content. Stored URLs are private; pass them through `BlobStorageService.GetSasUrl` before returning them to clients.
- **Timers** are per room, chosen by the host in the lobby and sent with `/start` (defaults 90s draw / 30s guess; `WORD` uses the guess timer). The client submits on expiry.
- **Shared reveal:** `rooms.reveal_step` counts the cards everyone has moved past, across all chains. The client sends the step it is on, and `DuckDbService.AdvanceReveal` only moves on from that step once. Only the host can advance, or anyone in the room when the host has not been seen for 30s (`GameService.CanAdvanceReveal`, polled as `canAdvanceReveal`). Play again is rejected until the last card has been shown.
- **Joining, removing and starting** check that the room is in `LOBBY` under `_writeLock` (`AddPlayer`, `RemovePlayerFromLobby`, `StartRoom`), so every player in a game has a chain. A removed player's row is deleted, and their next poll has `removed: true`.
- **Names are unique in a room:** `AddPlayer` turns a taken name into e.g. "Emil 2" under `_writeLock`, within the 20 characters the name fields allow.
- **Play again** creates a new room and sets `next_room_code` on the old one.

### Polling

No WebSockets. `useRoomPoll` polls `GET /api/rooms/{id}/poll?playerId={id}` every 2s (5s when the tab is hidden, with backoff on errors) and writes the result to `gameStore`. A new polled field must be added to `PollResponse` in both `Models/Dtos.cs` and `types.ts`, and to `gameStore` (`updateFromPoll`, initial state, `clear`).

### DuckDB

- `DuckDbService` is a singleton with one shared connection. Every write must take `_writeLock` (`SemaphoreSlim(1,1)`).
- `GetRoomById` and `GetPlayersByRoom` are cached in memory for 2 seconds. Writes to rooms or players should remove the matching `room:{id}` / `players:{roomId}` key when the change must be visible immediately.
- `last_seen_at` updates are batched and flushed every 5 seconds. `Player.LastSeenAt` can therefore lag behind; use `GetLastSeen` when it must be exact.
- Schema and migrations live in `InitializeAsync`, run at startup. Add columns to existing tables with `ALTER TABLE ... ADD COLUMN IF NOT EXISTS`. It ends with a `CHECKPOINT`, because DuckDB cannot replay these migrations from its log after a crash; run schema changes before it. Room and player queries read columns by position, so update every `SELECT` and reader together.

### Identity, auth and premium

- **Player identity** is ephemeral, stored in `localStorage` (`myPlayerId`, `myRoomId`, `myRoomCode`, `myHostId`). Game endpoints trust the `playerId` in the request and do not use the JWT.
- **User accounts** (JWT) are optional and separate from players. `players.user_id` exists, but nothing sets it yet.
- **Premium** (Stripe subscription, 29 DKK/month) unlocks premium word packs. Access is enforced in `WordPackService`; `usePremium` handles the frontend gating and upsell modal.
- Default word packs are seeded at startup only if the database has none.

See `backend/AUTH.md` and `backend/PAYMENTS.md` for details.

## API Endpoints

```
# Authentication (optional)
POST   /api/auth/register            — Register new user (email, password, displayName)
POST   /api/auth/login               — Login (email, password) → JWT token
GET    /api/auth/me                  — Get current user (requires JWT)

# Payments (requires JWT, except webhook)
POST   /api/payments/create-checkout — Create Stripe checkout session (returns URL)
GET    /api/payments/subscription    — Get user subscription status
POST   /api/payments/portal          — Create customer portal session
POST   /api/payments/webhook         — Stripe webhook handler (public, signature verified)

# Word packs (JWT optional; needed for premium packs)
GET    /api/word-packs                  — List packs
GET    /api/word-packs/{id}             — Single pack
GET    /api/word-packs/{id}/random-word — Random word from pack

# Game
POST   /api/rooms                    — Create room
POST   /api/rooms/{code}/join        — Join room (LOBBY only; a repeated `playerId` returns the same player)
POST   /api/rooms/{code}/rejoin      — Reconnect an existing player
GET    /api/rooms/{code}             — Room state
POST   /api/rooms/{id}/remove-player — Host removes a player (LOBBY only)
POST   /api/rooms/{id}/start         — Host starts game (timers, word pack)
GET    /api/rooms/{id}/poll          — Poll (updates last_seen_at, may auto-advance)
POST   /api/rooms/{id}/submit        — Submit entry (advances round if all submitted)
GET    /api/rooms/{id}/reveal        — Full chain data for reveal
POST   /api/rooms/{id}/reveal/next   — Show the next card to everyone
POST   /api/rooms/{id}/play-again    — Host creates follow-up room
POST   /api/rooms/{id}/done          — Host ends the reveal
POST   /api/drawings/upload          — Upload drawing PNG (max 5 MB)
GET    /api/drawings/gallery         — Random earlier drawings
GET    /api/drawings/{path}          — Serves drawings when using local storage
GET    /health                       — 200 "healthy", or 503 "degraded" if DuckDB or blob storage is down
```

## Environment Variables

| Variable | Description |
|---|---|
| `AZURE_BLOB_CONNECTION_STRING` | Azure Storage connection string. If empty or containing `CHANGEME`, drawings are stored on local disk |
| `AZURE_BLOB_CONTAINER` | Blob container name (`hearsay`) |
| `LOCAL_BLOB_PATH` | Folder for local drawing storage (default: `./uploads`) |
| `DB_PATH` | DuckDB file path (`/data/hearsay.duckdb` in Docker, default `hearsay.duckdb`) |
| `ASPNETCORE_URLS` | Backend listen URL (`http://+:5000` in Docker) |
| `ALLOWED_ORIGINS` | Comma-separated CORS origins |
| `JWT_SECRET` | Secret key for JWT signing, min. 32 characters (required for auth) |
| `JWT_ISSUER` | JWT issuer (default: `hearsay-api`) |
| `JWT_AUDIENCE` | JWT audience (default: `hearsay-app`) |
| `JWT_EXPIRATION_HOURS` | Token expiration in hours (default: `168` = 7 days) |
| `STRIPE_SECRET_KEY` | Stripe API secret key (required for payments) |
| `STRIPE_PRICE_ID` | Stripe Price ID for the subscription |
| `STRIPE_WEBHOOK_SECRET` | Stripe webhook signing secret |
| `SENTRY_DSN` | Sentry DSN for error tracking (optional) |
| `VITE_STRIPE_PUBLISHABLE_KEY` | Stripe publishable key |
| `VITE_PUBLIC_SITE_URL` | Public site URL. Frontend: share links (default: `window.location.origin`). Backend: Stripe return URLs (default: `http://localhost:8083`) |

The frontend's `VITE_*` values (the last two) are baked in at build time as Docker build args, so changing them requires a rebuild.

## Deployment

On every push to `main`, `.github/workflows/deploy.yml` runs the CI jobs and, if they all pass, publishes the images `ghcr.io/kim4848/drawgame-backend` and `drawgame-frontend`. Cosmos Server pulls new images by itself. **Pushing to `main` therefore updates production.** See `DEPLOYMENT.md`.

## Other Documentation

- `rygtet-gar-spec.md` — original game spec (Danish UI strings, data model). The code has since diverged, notably on number of rounds, round assignment and ports; trust the code.
- `UpcomingFeatures/` — prioritized backlog (Danish); some items are already implemented.
- `brand-assets/guidelines/BRAND_GUIDELINES.md` — colors, typography and logo usage.
