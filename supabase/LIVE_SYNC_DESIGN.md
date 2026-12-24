# Phase 2 — Live Sync Design (Audit, 2026-12-25)

## Current implementation facts

- The app's canonical working state is one JavaScript object loaded from localStorage.
- `save()` synchronously writes that whole object to localStorage and updates the status line. It does not contact Supabase.
- `cloud/cloud-sync.js` reads one row from `public.arena_snapshots` and writes the whole state through `arena_save_snapshot(expected_revision, new_payload)`.
- The database RPC uses an owner-scoped advisory lock and compare-and-swap revision check. This prevents a stale full-snapshot write from silently replacing a newer cloud revision.
- The current UI blocks manual upload/recovery while either snapshot contains active sessions.
- The current tests cover adapter sanitization/revision checks and fingerprint comparison. There are no live subscription, concurrent-client, active-session, token-refresh, or realtime integration tests.
- The sign-in handler currently stores the access token and expiry but does not retain the refresh token. Long-running live sync must add safe refresh-token rotation before a persistent connection can be reliable.
- The safety workflow runs on pushes to `main` and pull requests targeting `main`; the deployment workflow only deploys from `main`. Development branch work therefore remains off the live website until merged.
- A first isolated read-only receiver exists at `cloud/live-sync.js`; it rejects wrong-owner, malformed, duplicate, and out-of-order events, refuses to replace local pending edits, and preserves the local PIN/printer settings when applying a validated snapshot.
- A separate experimental transport exists at `cloud/realtime-transport.js`. It opens a Supabase Realtime v2 WebSocket, joins a filtered `arena_snapshots` Postgres Changes subscription for the authenticated owner, sends heartbeats, accepts refreshed access tokens, normalizes incoming row records for the receiver, and retries unexpected disconnects. It now distinguishes a successful channel join from confirmed Postgres subscription and replication readiness, and handles Postgres extension errors without unnecessarily dropping the channel. It is intentionally not wired to the main app or production Supabase project yet.
- An in-memory Auth helper exists at `cloud/auth-session.js`. It refreshes through Supabase Auth's `grant_type=refresh_token` endpoint, replaces both access and refresh tokens after successful rotation, schedules the next refresh, exposes token changes to a callback, and clears its tokens/timer on stop. It does not persist credentials.
- The main sign-in flow now requires the refresh token, creates and starts the in-memory Auth helper, uses its current access token for manual cloud operations, sends refreshed tokens to the Realtime channel, and stops the helper on sign-out.
- The app now starts the read-only Realtime receiver only after a known cloud baseline has been established by upload, Sync Safely, or recovery. It applies only validated newer owner-scoped snapshots, protects local edits, preserves local PIN/printer settings, saves a local pre-apply safety copy, and stops the channel on sign-out. This does not add automatic cloud writes.
- Dependency-free tests now exist for the guarded receiver, transport, and Auth helper (`tests/live-sync.test.cjs`, `tests/realtime-transport.test.cjs`, and `tests/auth-session.test.cjs`). An early run exposed a test-fixture setup issue, which was corrected. The safety workflow then passed on commit `373350e49a8b55734d84ea8ac3626517c7b32e57` (run `51680828952`), including JavaScript syntax checks and the complete existing test suite.
- The printer bridge is local and must remain local. Printer URL/token and owner PIN are excluded from cloud snapshots.

## Current Stage A boundary

- The app can now receive cloud snapshot changes after establishing a baseline, but it does not automatically upload local edits.
- The existing manual upload and recovery guards still reject active-session snapshots. Therefore this Stage A work does **not yet** deliver the requested iPhone-started active-session display on the PC. That requires the next carefully designed single-writer commit/outbox stage and disposable-project validation.

## Critical safety finding

Do not simply call the current full-snapshot upload from every `save()` and do not remove the active-session guard. A device may have a stale snapshot, and an automatic whole-state write could erase another device's newer bills, sales, adjustments, or session transitions. Revision checks reject stale writes, but the current UI has no automatic conflict recovery or safe replay mechanism.

## Recommended staged architecture

### Stage A — Read-only live updates
1. Keep localStorage as the local recovery/cache layer.
2. Add authenticated Supabase Realtime subscription to `arena_snapshots`, filtered by the signed-in owner.
3. Wire `cloud/auth-session.js` to sign-in, keep the rotating refresh token in memory only, and update the active Realtime channel with each refreshed access token.
4. On a remote update, compare the incoming revision with the last accepted revision.
5. If the local state has no pending local edits, validate and apply the remote snapshot while preserving local-only PIN and printer settings; then render.
6. If local edits are pending, do not replace local state. Show a conflict/pending status and preserve both copies.
7. This stage is read-only: no automatic writes from `save()`.

### Stage B — Serialized single-writer snapshot commits
1. Add a durable local outbox/dirty marker and a single serialized upload queue.
2. Each commit uses the exact last accepted cloud revision. A revision conflict pauses the queue and never overwrites either side.
3. Apply a remote snapshot only when there are no uncommitted local edits.
4. Add explicit UI states: Connected, Syncing, Synced, Offline/Pending, Conflict.
5. Keep a recoverable local copy before any remote replacement.
6. Enable this first with one active operator device; the other device receives live read-only updates. Provide a deliberate writer handoff so the operator can switch which device is allowed to make cloud commits.

### Stage C — Safe simultaneous multi-writer
Before allowing both devices to edit simultaneously, implement a server-enforced command/transaction model (or equivalent row-level transactional model) for station occupancy, session lifecycle, bills, sales, adjustments, and idempotency. A whole-JSON snapshot is not sufficient to safely merge simultaneous business operations. Until this stage exists, do not advertise both devices as simultaneous writers.

## Required database and test work

- Verify `arena_snapshots` is in the Supabase Realtime publication on a disposable test project; add it idempotently in a reviewed migration only after the test project is confirmed.
- Confirm RLS and owner filtering for realtime delivery.
- Add tests for remote update delivery, duplicate/reordered events, disconnect/reconnect, token refresh, stale revision rejection, pending local edits, active-session propagation, and printer-secret/PIN preservation.
- Run tests against a separate Supabase test project/account and disposable browser profiles before production.
- Do not run test writes against the owner's production snapshot.
- Do not deploy this branch to GitHub Pages or merge it into `main` until the owner approves and the full test plan passes.

## Production safety rules

- Do not clear, restore, or upload the current production snapshot as part of implementation.
- Keep the existing manual backup/recovery controls until the new path is fully tested.
- Keep printing on the Windows PC through the existing local bridge. Never expose the bridge to the internet.
- If a conflict occurs, preserve local and cloud copies and stop automatic writes; never auto-merge financial records.
