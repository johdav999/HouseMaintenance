# Sharing a local household

One installation contains one household. All its members can see all its properties, expenses, attachments, contractor details and conversations. Use separate installations and databases for unrelated households.

## Set up the first owner

1. Start the server on this computer and open [House Maintenance](http://127.0.0.1:3000). An existing workspace keeps its data. A configured installation token still unlocks the unclaimed workspace.
2. Open **Household**. Choose a display name, a unique username and a passphrase of 12–256 characters. Store the passphrase in a password manager. There is no email recovery service.
3. Confirm setup. The owner remains signed in. All earlier installation sessions and the installation token cease to grant access, including on an iPhone. The database now requires individual credentials even on localhost.
4. Add members under **Household**. Give each person their username and a different initial password through a private channel. Have them change it at first sign-in.

The owner is fixed for the life of this household. Usernames are case-insensitive. A role change, removal or administrator password reset invalidates that member’s sessions and device token. Removing a member preserves household history. Open tasks assigned to a removed member become unassigned.

## Permissions

| Action | Viewer | Editor | Owner |
| --- | :---: | :---: | :---: |
| View records, read saved chats, download files and export the calendar | Yes | Yes | Yes |
| Change own password and manage own device token | Yes | Yes | Yes |
| Maintain equipment, rooms, schedules, tasks, expenses and readings | | Yes | Yes |
| Add documents, apply reviewed changes, ask questions and review suggestions | | Yes | Yes |
| Add contacts, draft a request and enter quotes | | Yes | Yes |
| Manage members and properties, retire equipment and remove rooms | | | Yes |
| Remove expenses, documents and conversations, archive contacts | | | Yes |
| Authorize contact, approve terms, confirm a booking, cancel or complete work | | | Yes |

## Connect an iPhone

On your computer open **Household → Personal device token**. Enter your current password and generate one token. Copy it to the iPhone app before leaving the screen. The token grants the permissions of your account and cannot manage membership. Creating a replacement invalidates the previous one. Revoke it here if the device is lost.

The default development and production commands bind to loopback. A phone needs a reachable HTTPS address for the same server. Configure an HTTPS proxy on the local network and set `HOUSEMAINTENANCE_PUBLIC_ORIGIN` to its exact HTTPS origin. Finish owner setup first. Keep the application server private. Do not copy the live database into a shared sync folder or commit it to GitHub.

## Session behavior

Browser sessions use random credentials stored in an HTTP-only, same-site cookie scoped to `/api`. An account can keep up to eight active browser sessions for eight hours each. Sign-out revokes the current session on the server. Changing your own password revokes the other sessions and your device token. The app limits repeated login attempts for five minutes.

Passwords are stored as salted, versioned scrypt records. The parameters follow the [OWASP password storage guidance](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html#scrypt). Session and device tokens are stored as digests. Keep the database and [portable backups](local-database.md) private. Restoring a backup clears browser sessions and personal device tokens. Sign in again and issue new tokens for paired devices. Review credentials after restoring an older backup because it contains accounts as of the backup date.

## API for local clients

- `POST /api/workspace/session` with JSON containing `username` and `password` signs in. `DELETE` signs out. Both return 204 and update the browser cookie.
- Before setup, the session endpoint accepts the installation token as a Bearer credential. After setup native API calls use the individual device token as a Bearer credential.
- `GET /api/workspace` returns the signed-in member under `access`, including `mode`, `userId`, `name`, `role`, visible membership and device status. A 401 response includes `X-Sign-In` set to `account` or `token`.
- `POST /api/household` accepts a JSON action. Use the same-origin browser session. Only the initial owner setup can use open loopback access.

| Action | Fields |
| --- | --- |
| `claim` | `name`, `username`, `password`, `confirmed: true` |
| `addMember` | `name`, `username`, `password`, `role` of editor or viewer |
| `setRole` | `userId`, `role`, `confirmed: true` |
| `removeMember` | `userId`, `confirmed: true` |
| `resetPassword` | `userId`, `password`, `confirmed: true` |
| `changePassword` | `currentPassword`, `password` |
| `issueDevice` | `currentPassword`. The response contains the new `deviceToken` once. |
| `revokeDevice` | No other fields |

## Plans and operational access

Only the owner can change finance assumptions, set or remove budgets, delete projects, register sensors, control ingestion and issue sensor keys. Editors can create renovation projects, link expenses and import readings. A sensor key permits ingestion only. The owner browser session also has [Plans and usage](administration.md). A device token cannot administer members or test subscriptions. Account and plan activity are private.
