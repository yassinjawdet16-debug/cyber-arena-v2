# Phase 2 — Live Sync Design (Audit, 2026-12-25)

## Current implementation facts

- The app's canonical working state is one JavaScript object loaded from localStorage.
- `save()` synchronously writes that whole object to localStorage and updates the status line. It does not contact Supabase.
- `cloud/cloud-sync.js` reads one row from `public.arena_snapshots` and writes the whole state through `arena_save_snapshot(expected_revision, new_payload)`.
- The database RPC uses an owner-scoped advisory lock and compare-and-swap revision check. This prevents a stale full-snapshot write from silently replacing a newer cloud revision.
- The current UI blocks manual upload/recovery while either snapshot contains active sessions.
- The current tests cover adapter sanitization/revision checks and fingerprint comparison. There are no live subscription, concurrent-client, active-session, token-refresh, or realtime integration tests.
- The printer bridge is local and must remain local. Printer URL/token and owner PIN are excluded from cloud snapshots.

## Critical safety finding

Do not simply call the current full-snapshot upload from every `save()` and do not remove the active-session guard. A device may have a stale snapshot, and an automatic whole-state write could erase another device's newer bills, sales, adjustments, or session transitions. Revision checks reject stale writes, but the current UI has no automatic conflict recovery or safe replay mechanism.

## Recommended staged architecture

### Stage A — Read-only live updates
1. Keep localStorage as the local recovery/cache layer.
2. Add authenticated Supabase Realtime subscription to `arena_snapshots`, filtered by the signed-in owner.
3. On a remote update, compare the incoming revision with the last accepted revision.
4. If the local state has no pending local edits, validate and apply the remote snapshot while preserving local-only PIN and printer settings; then render.
5. If local edits are pending, do not replace local state. Show a conflict/pending status and preserve both copies.
6. Add heartbeat/reconnect handling and refresh the Auth session before expiry.
7. This stage is read-only: no automatic writes from `save()`.

### Stage B — Serialized single-writer snapshot commits
1. Add a durable local outbox/dirty marker and a single serialized upload queue.
2. Each commit uses the exact last accepted cloud revision. A revision conflict pauses the queue and never overwrites either side.
3. Apply a remote snapshot only when there are no uncommitted local edits.
4. Add explicit UI states: Connected, Syncing, Synced, Offline/Pending, Conflict.
5. Keep a recoverable local copy before any remote replacement.
6. Enable this first with one active operator device; the other device receives live read-only updates.

### Stage C — Safe operator handoff / multi-writer
Before allowing both devices to edit simultaneously, implement a server-enforced command/transaction model (or equivalent row-level transactional model) for station occupancy, session lifecycle, bills, sales, adjustments, and idempotency. A whole-JSON snapshot is not sufficient to safely merge simultaneous business operations.

## Required database and test work

- Verify `arena_snapshots` is in the Supabase Realtime publication; add it idempotently in a reviewed migration if absent.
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
