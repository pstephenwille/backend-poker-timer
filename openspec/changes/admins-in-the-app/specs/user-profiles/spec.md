## MODIFIED Requirements

### Requirement: Member list
The system SHALL let any member list all group members, including deactivated ones, with their display name, username (none when unset), avatar, active status and whether they are an admin, so participants can be selected and admins can manage members.

#### Scenario: Listing members
- **WHEN** a member requests the member list
- **THEN** the response includes every group member with display name, username or none when they haven't set one, avatar, whether they are active and whether they are an admin
