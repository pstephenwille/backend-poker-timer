## MODIFIED Requirements

### Requirement: Admin role
The system SHALL treat a user as an admin only when the app's own record of that member says so, read on every request, so granting or removing admin applies to the member's next request without signing in again.

#### Scenario: Non-admin calls an admin action
- **WHEN** a user who isn't an admin calls an admin-only endpoint
- **THEN** the system responds 403

#### Scenario: Admin granted while signed in
- **WHEN** a member is made an admin while already signed in
- **THEN** their next request has admin access

#### Scenario: Admin removed while signed in
- **WHEN** an admin's admin role is removed while they are signed in
- **THEN** their next admin-only request responds 403

## ADDED Requirements

### Requirement: The first admin
The system SHALL make the earliest-registered active member of the group its admin when admin moves into the app, and SHALL make the first member provisioned into a group with no members its admin.

#### Scenario: Existing group
- **GIVEN** a group whose members registered before this change
- **WHEN** the change is applied
- **THEN** the active member who registered first is an admin and no other member is

#### Scenario: Earliest member deactivated
- **GIVEN** a group whose earliest-registered member is deactivated
- **WHEN** the change is applied
- **THEN** the earliest-registered active member is an admin and no other member is

#### Scenario: Empty group
- **WHEN** the first member signs in to a group with no members
- **THEN** they are an admin, and the next member to sign in is not

### Requirement: Granting and removing admin
The system SHALL let an admin make any member an admin, and remove admin from any other admin but not from themselves.

#### Scenario: Granting admin
- **WHEN** an admin makes another member an admin
- **THEN** the system responds with that member's summary showing them as an admin

#### Scenario: Removing another admin
- **WHEN** an admin removes admin from another admin
- **THEN** the system responds with that member's summary showing them as not an admin

#### Scenario: Removing one's own admin
- **WHEN** an admin asks to remove their own admin role
- **THEN** the system responds 400 with `cannot_remove_own_admin` and they remain an admin

#### Scenario: Unknown member
- **WHEN** an admin grants or removes admin for an id that isn't a member of the group
- **THEN** the system responds 404 with `member_not_found`

#### Scenario: Deactivation leaves admin unchanged
- **WHEN** an admin deactivates another admin, and later reactivates them
- **THEN** they are an admin throughout
