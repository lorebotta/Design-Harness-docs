# Explicit memory for each client · A08, first part

[Italiano](../memoria-locale.md)

One project can hold several profiles, each identified by an opaque ID assigned by the program. A profile belongs only to the project's local vault. It does not identify a person or a session on its own: the operator chooses which ID to manage. The program never creates profiles from chats, names, references, sites, notes or past versions.

You can manage the preferences you state from the window or from the terminal. When you ask for new proposals, the preferences saved in the project reach your AI together with the brief and guide the direction. They do not enter previews, exports, research or telemetry. This is not a multi-tenant separation of the whole project. It needs local access to the app's profile and to a registered project; whoever can use the same OS profile and vault can reach it. Do not enter passwords, secrets or real client data while testing.

## In the window

Open a project and press **Your tastes**. Every line is one preference, 12 at most. You can write them, correct them and save; emptying the text deletes the profile. The **I like it** and **Not for me** buttons beside the references you were shown add a line; when the page is full the oldest one leaves.

If another process has saved in the meantime, the window writes nothing and says so: open it again to read the current version. **Cancel** closes without saving. The preferences belong only to the open project.

## From the terminal, on a registered test project

Pass a single JSON object on standard input to `design-harness memory --project-id PROJECT_ID`. Do not put the preferences in the command's arguments. For sensitive data avoid shared history, logs and terminals; this is not a place to store credentials.

| Action | Test request |
|---|---|
| List | `{"action":"list"}` returns `{"profiles":[]}` when empty. Otherwise it shows only ID, revision and number of preferences, not their values. |
| Create | `{"action":"create","preferences":["Use natural paper in the examples"]}` returns the ID and revision 1. An empty list is valid too: the profile exists without suggestions. |
| Read a profile | `{"action":"get","id":"PROFILE_ID"}` is the only operation that explicitly returns the preferences on the local terminal. |
| Correct | `{"action":"replace","id":"PROFILE_ID","expected_revision":1,"preferences":["Tell paper and metal apart"]}` replaces the whole list. |
| Delete | `{"action":"delete","id":"PROFILE_ID","expected_revision":2,"confirm":true}` removes the values and keeps only ID and revision, so that a late request cannot bring it back. |

Use at most 12 entries, not repeated, not empty, without line breaks or control characters, 512 bytes each at most. The receipts never contain the texts, only ID, revision, operation and count. After `STALE_MEMORY_REVISION` read the profile again before retrying, without overwriting blindly. A profile that was deleted or belongs to another project is not available. The private table is added in migration 8 without importing content from the sessions.

**Vault compatibility:** opening with this build also updates an earlier vault without preferences. The earlier build refuses the updated vault with `NEWER_DATABASE`; do not attempt a downgrade in the same profile. The migration keeps the `pre-v7-*.sqlite` backup for the step from v7. To try going back to the earlier build, work on an isolated copy of that backup and of the profile's configuration, leaving the active vault intact. The v7 backup does not contain work done after the migration.

Deletion is local and logical, not forensic: it does not rewrite chats, files, exports, terminal histories, backups or pages left on the device. The preferences leave the device only with a request for proposals that you confirmed. The command does not copy the preferences into Studio dossiers or runs.

## Checks

Dedicated tests with made-up data, without a provider:
`cargo test --locked --offline -p design-harness-store --lib client_memory` and
`cargo test --locked --offline -p design-harness-runtime --lib client_memory`.
