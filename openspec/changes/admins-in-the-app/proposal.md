# Proposal

## Why

Admins are named today by membership of the Cognito `admin` group, read once at sign-in and copied onto the session. Nobody can make an Admin from the app, a new Admin waits for their next sign-in, and the app can't list who its Admins are. The frontend's admin UI (Decisions 59–70 in the frontend repo's `docs/handoff-backend-integration.md`) lets any Admin make any Member an Admin, so the role has to live in the app.

## What Changes

- Admin becomes a flag on the Member in the app's database, checked on every request, so granting or removing it takes effect at once (Decision 60).
- On each stage, the earliest-registered Member becomes the first Admin; on a stage with no Members, the first to Register does (Decision 62).
- Admins can make any Member an Admin, and remove Admin from any other Admin but never from themselves (Decisions 59 and 63).
- Deactivating a Member leaves their Admin flag unchanged (Decision 64).
- `MemberSummary` gains `isAdmin`, in the next minor contracts release after `1.2.0`.
- The Cognito `admin` group and the session's copy of the admin flag are removed.

## Capabilities

### Modified Capabilities

- `user-accounts`: the Admin role comes from the app's database rather than the identity provider; Admins grant and remove it; the first Admin is chosen by registration order.
- `user-profiles`: the member list says which Members are Admins.

## Impact

- A database migration adds the flag to `users`, seeds the earliest Member as Admin, and drops `sessions.is_admin`.
- Two new routes under `/api/admin/users/:id`.
- `sst.config.ts` loses the `AdminGroup` resource and the `adminGroup` link, and the sign-in callback stops reading Cognito groups.
- A minor contracts release; the frontend moves to it for the admin UI's Admin badge and buttons.
