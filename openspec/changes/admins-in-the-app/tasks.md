# Tasks

Frontend Decisions 59–70 (`../frontend-poker-timer/docs/handoff-backend-integration.md`) are the design. Each task is one PR; every PR passes `pnpm test`, `pnpm check`, `pnpm typecheck` and `openspec validate admins-in-the-app --strict`.

## 1. Admin in the database

- [x] 1.1 Add `users.is_admin` with a migration that seeds the earliest-registered active home-group Member as Admin, and stops reading `sessions.is_admin` and defaults it to false; read the flag from `users` with each session lookup; make the first Member provisioned into an empty group an Admin; stop reading Cognito groups at sign-in and remove `AdminGroup` and the `adminGroup` link from `sst.config.ts`; verify integration tests that the migration seeds the earliest active Member, a first sign-in to a group with no Members makes an Admin and a second does not, and a flag set in the database applies to the Member's next request without signing in again
- [ ] 1.2 Drop `sessions.is_admin` in a later migration, once 1.1 is live on `prod` (expand/contract)

## 2. Granting and removing Admin

- [x] 2.1 Add `POST /api/admin/users/:id/grant-admin` and `/revoke-admin`, refusing revoke on oneself with `400 cannot_remove_own_admin` and an unknown id with `404 member_not_found`; add `isAdmin` and a nullable `username` (frontend Decision 84) to `MemberSummary`; release the next minor contracts version after `1.2.0` and deploy to `dev`; verify integration tests for granting, revoking, revoking oneself, a non-Admin calling either (403), deactivation leaving the flag unchanged, and the member list's `isAdmin` and `username`
