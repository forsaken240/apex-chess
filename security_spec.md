# Apex Chess — Firestore Security Specification

## 1. Data Invariants
1. **Strict PII Isolation**: Public player profiles (`/users/{userId}`) contain only non-PII leaderboard fields (`uid`, `displayName`, `photoURL`, Elo ratings, W/L/D counters, timestamps). Email addresses reside strictly in `/users/{userId}/private/account`, which is readable and writable only by `request.auth.uid == userId`.
2. **Ownership & Auth Gate**: Every mutation requires `request.auth != null && request.auth.token.email_verified == true` and matching `request.auth.uid == userId`. Path IDs must match `^[a-zA-Z0-9_\-]+$` (1–128 chars).
3. **Elo Anti-Tampering**:
   - New profiles MUST initialize with `elo == 1200`, `eloStandard == 1200`, `eloCustom == 1200`, and all counters (`wins`, `losses`, `draws`, `gamesPlayed`) set to `0`.
   - Profile Elo updates must stay within `[100, 4000]`, shift by at most `±64` per match, increment `gamesPlayed` by exactly `1`, and satisfy `wins + losses + draws == gamesPlayed`.
   - Profile edits (`displayName`, `photoURL`) cannot touch Elo or counter fields.
4. **Immutable Audit Fields & Timestamps**: `uid`, `id`, `ownerId`, and `createdAt` are immutable once written. Every `createdAt`/`updatedAt` write must equal `request.time`.
5. **Append-Only Match History**: `/users/{userId}/matches/{matchId}` records cannot be updated or deleted. Each record enforces `eloAfter - eloBefore == eloDelta` and `|eloDelta| <= 64`.
6. **Bounded Payloads & Query Caps**:
   - Custom piece `imageUrl` capped at `180000` bytes, `abilities` at `100` items, `promptHistory` at `50` items.
   - Leaderboard `list` capped at `limit <= 50`.
   - Private subcollection `list` requires `ownerId == request.auth.uid` and bounded `limit`.
7. **Default Deny**: All unmatched paths are rejected via catch-all `allow read, write: if false;`.

## 2. "Dirty Dozen" Attack Payloads (Must All Be Rejected)
1. Unauthenticated read of `/users/{uid}/private/account` or `/users/{uid}/customPieces`.
2. Unverified account attempting to create a profile or save a custom piece.
3. User A attempting to read or write User B's `/users/{B}/customPieces/{id}` or `/users/{B}/private/account`.
4. Creating a profile with forged starting Elo (`elo: 3000`).
5. Updating profile Elo by `+500` in a single request.
6. Updating `displayName` while sneaking `elo: 2500` in the same payload.
7. Mutating `createdAt` or `ownerId` on an existing custom piece.
8. Client spoofing `updatedAt` with a past/future timestamp instead of `request.time`.
9. Deleting or editing a record in `/users/{uid}/matches/{matchId}`.
10. Logging a match where `eloAfter - eloBefore != eloDelta`.
11. Saving an email field inside public `/users/{uid}`.
12. Unbounded `list` query on `/users` without `limit <= 50`.
