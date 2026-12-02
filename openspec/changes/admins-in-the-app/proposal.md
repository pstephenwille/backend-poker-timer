# Proposal

## Why

Admins are named today by membership of the Cognito `admin` group, read once at sign-in and copied onto the session. Nobody can make an Admin from the app, a new Admin waits for their next sign-in, and the app can't list who its Admins are. The frontend's admin UI (Decisions 59–70 in the frontend repo's `docs/handoff-backend-integration.md`) lets any Admin make any Member an Admin, so the role has to live in the app.

## What Changes

- Admin becomes a flag on the Member in the app's database, checked on every request, so granting or removing it takes effect at once (Decision 60).
- In each group, the earliest-registered active Member becomes the first Admin; in a group with no Members, the first to Register does (Decisions 62 and 87).
- Admins can make any Member an Admin, and remove Admin from any other Admin but never from themselves (Decisions 59 and 63).
- Deactivating a Member leaves their Admin flag unchanged (Decision 64).
- `MemberSummary` gains `isAdmin` and a nullable `username` (frontend Decision 84), in the next minor contracts release after `1.2.0`.
- The Cognito `admin` group and the session's copy of the admin flag are removed.

## Capabilities

### Modified Capabilities

- `user-accounts`: the Admin role comes from the app's database rather than the identity provider; Admins grant and remove it; the first Admin is chosen by registration order.
- `user-profiles`: the member list says which Members are Admins.

## Impact

- A database migration adds the flag to `users`, seeds the earliest active Member as Admin, and stops reading `sessions.is_admin`, which a later migration drops.
- Two new routes under `/api/admin/users/:id`.
- `sst.config.ts` loses the `AdminGroup` resource and the `adminGroup` link, and the sign-in callback stops reading Cognito groups.
- A minor contracts release; the frontend moves to it for the admin UI's Admin badge and buttons.
