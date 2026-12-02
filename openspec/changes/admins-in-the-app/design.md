# Design

## Context

The frontend repo designed the admin UI in session 11 (2026-11-30), recorded as Decisions 59–70 in its `docs/handoff-backend-integration.md`. This
change is the backend half. Today `signin-callback.ts` reads the Cognito groups claim, and `sessions.is_admin` carries the answer until the session
ends; `requireAdmin` and `requireEditor` read it from the session.

## Decisions

- **The app's database is the source of truth (Decision 60):** `users.is_admin`, not null, default false. The identity provider answers who someone
  is; the app answers what they may do. Cognito groups span the whole user pool and can't express a role that belongs to the group, which many groups
  (deferred) will need. Calling Cognito's `AdminAddUserToGroup` from the API was rejected: it needs Cognito admin rights in the Lambda, takes effect
  only at the next sign-in, and listing Admins would mean asking Cognito.
- **Checked on every request:** the session lookup reads the Member's `is_admin` with the session, so a change applies to their next request.
  `sessions.is_admin` is no longer read and defaults to false; it is dropped in a later migration, because migrations run before the new
  code deploys (expand/contract).
- **The first Admin (Decision 62):** the migration marks the active Member with the earliest `created_at` in the home group (Decision 87), so a
  deactivated Member, who can't sign in, is never the only Admin. Provisioning a Member into a group with no Members makes them Admin. Both
  apply per group, so a new group needs no hand-run SQL.
- **Removing Admin (Decision 63):** any Admin may remove Admin from another Admin, never from themselves (`400 cannot_remove_own_admin`). Since the
  actor is always a remaining Admin, the group always keeps at least one, without counting.
- **Deactivation leaves Admin alone (Decision 64):** a deactivated Member can't sign in, so the flag gives them nothing; reactivation restores them as
  they were.
- **Routes:** `POST /api/admin/users/:id/grant-admin` and `POST /api/admin/users/:id/revoke-admin`, beside `deactivate` and `reactivate`, each
  returning the updated `MemberSummary`. Granting an Admin, or revoking a non-Admin, succeeds unchanged, like deactivating twice.

  
## Risks

- Dropping the Cognito group before every stage has run the migration would leave a stage with no Admin; the migration seeds the first Admin in the
  same deploy, so they ship together.
- Archive `add-mvp-backend` before this change: its specs don't exist in `openspec/specs/` until then, and archiving refuses MODIFIED requirements
  against a missing spec.
- If the earliest active Member on `prod` or `dev` isn't the intended Admin, they can grant Admin to the right Member and have it removed from themselves.
