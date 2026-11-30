# EventOps — Remaining work

This file lists **unfinished tasks, decisions, and acceptance checks only**. Completed implementation notes and past verification results have been removed. The root [`README.md`](../README.md) remains the project setup guide.

## P0 — Reliability and data safety

- [ ] Install and exercise the desktop app on a clean supported Windows machine. Verify local persistence, schema upgrade, OAuth/deep link, shortcuts, file storage, and backup/restore.
- [ ] Investigate the reported NSIS error: “Error writing temporary file. Make sure your temp folder is valid.” Test both setup EXE and MSI on a clean machine; record Windows version, installer hash, logs, and result. A successful build alone does not resolve this.
- [ ] Resolve the Windows SmartScreen “Unknown publisher” warning. `publisher: "EventOps"` in `src-tauri/tauri.conf.json` is package metadata only; the MSI/EXE need a valid Authenticode signature from a trusted code-signing identity.
  1. Choose the publisher identity that should appear to customers: the legally verified individual name or organization name. A product/trade name such as EventOps is not automatically a verified legal identity.
  2. Obtain a **publicly trusted Windows code-signing certificate** (not an SSL/TLS website certificate and not a self-signed certificate) or a managed signing service. Check identity-verification, region, hardware-key/HSM and renewal requirements with the provider. Microsoft Artifact Signing is one managed option where Public Trust onboarding is available.
  3. Install/configure the certificate for the Windows account that runs the build, following the provider instructions. Keep the private key in the provider/HSM or protected certificate store. Never send it in chat, put it in source control, or paste its password into `tauri.conf.json`.
  4. For a certificate available in the Windows certificate store, the repo now has an opt-in script at `scripts/build-signed-windows.ps1`. In PowerShell on the signing Windows machine, set the provider-issued values for the current session and run it:

     ```powershell
     $env:EVENTOPS_CERT_THUMBPRINT = "PROVIDER_CERTIFICATE_THUMBPRINT"
     $env:EVENTOPS_TIMESTAMP_URL = "PROVIDER_RFC3161_TIMESTAMP_URL"
     npm run tauri:build:signed:windows
     ```

     The script writes a temporary ignored Tauri config, uses SHA-256, builds the app plus MSI and NSIS setup, verifies all three with SignTool and deletes that temporary config. It fails if the certificate/private key, timestamp URL, SignTool, or valid output signatures are missing. Do not paste real secrets or certificate data into chat. The private key should remain protected in the provider/HSM or Windows certificate store.
  5. For a managed signer that does not expose a normal Windows certificate-store thumbprint, adapt the Tauri `signCommand` workflow to the provider's documented integration instead of using the script above unchanged. Test the signed outputs on a clean supported Windows machine. Check that the valid signer displayed is the intended legal publisher before distribution.
  6. Test the signed downloads on a clean supported Windows machine. A valid signature identifies the publisher and protects file integrity, but does not guarantee SmartScreen warnings immediately disappear; [SmartScreen reputation can take time to build](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/smartscreen-reputation).

  References: [Tauri Windows signing](https://v2.tauri.app/distribute/sign/windows/), [Microsoft SignTool](https://learn.microsoft.com/en-us/windows/win32/seccrypto/signtool), and [Microsoft Artifact Signing](https://learn.microsoft.com/en-us/azure/artifact-signing/quickstart).
- [ ] Test full local backup/restore in the installed app with realistic media and Event Files, large workspaces, interrupted operations, low disk space, and other EventOps windows open/closed. Unit tests exercise ZIP extraction round-trip, corrupt archive rejection, unsafe paths, exact file lists, sizes, and checksums; cloud restore tests also cover ID/reference remapping, operational-state resets, duplicate IDs, and broken references. These are not installed-app or hosted-Supabase acceptance tests.
- [ ] Test audience output and display mapping, DPI/scaling, fullscreen positioning, hot-plug, and recovery on real multi-monitor hardware.
- [ ] Validate Supabase Auth, RLS, event membership, cue/schedule RPCs, media and Event Files permissions, and recovery of both PostgreSQL records and Storage objects in a disposable/staging project before relying on cloud workflows. Run `npm run verify:supabase:staging` with the environment variables below; it creates unique disposable rows/files, checks hosted authorization and RPC behavior, and attempts cleanup. Then use the app configured to the same staging project to exercise cloud backup ZIP creation, listing, download/checksum verification, and restore-as-new-draft-copies; confirm no shared event is overwritten. The verifier does not exercise ZIP/restore UI and is not a production test. Cloud backups use the existing private `eventops-media` bucket and its authenticated owner-prefix Storage policies (`<auth.uid()>/cloud-backups/...`); no additional table or policy is required. ZIP parts stay below the bucket's 100 MB per-object limit. Backups are checksummed, not app-encrypted; keep a separate offline copy and decide retention/encryption requirements. The Event Ops production project has the complete setup SQL applied; invitation table/RPC/trigger existence checks returned true, and `invite-team-member` is deployed. This is not staging or end-to-end verification.
- [ ] Publish a tested OS/runtime support matrix. Do not claim native Windows 7 support.

## P1 — Core workflows and collaboration

- [ ] Add versioned single-event export/import and schedule import preview.
- [ ] Add incident attachments and test the incident response workflow end-to-end in staging and on an installed desktop app. Incident assignment, descriptions/notes, reported/updated/resolved timestamps, resolution notes, event filtering, and an update history are implemented; attachment upload is still missing.
- [ ] Verify media availability and format instead of relying only on manually entered asset status.
- [ ] Decide which event lifecycle actions are needed (archive, delete, duplicate, cancel, restore) and define safe child-record behavior.
- [ ] End-to-end test the team invitation flow in staging before inviting real users. The Edge Function `invite-team-member` is deployed to the Event Ops production project, and the invitation database table, RPCs, and Auth trigger were confirmed present there. Verify the hosted Invite user template, SMTP, and `eventops://login-callback` redirect; configure `EVENTOPS_DOWNLOAD_URL` only after a tested Authenticode-signed installer is hosted at a stable public HTTPS URL. Test admin-only authorization, invite/accept/password setup/access, duplicates, existing accounts, expiry, and cross-event isolation in staging. Confirmed existing accounts matching the exact email are added without another Auth invite; unconfirmed accounts must confirm their account first. Retrying a pending invitation does not resend its email and the UI must say so. Do not treat production object-existence checks as staging verification. Invites expire after seven days; resend/revoke workflows are not implemented.
- [ ] Make cloud stale-edit conflicts visible. Decide whether cloud mode stays online-only or needs offline cache/outbox, retries, and conflict resolution.
- [ ] Expand tests for SQLite migrations, cloud authorization/RLS, end-to-end backup/restore across SQLite and IndexedDB, and media/Event Files workflows. ZIP extraction round-trip/corruption and archive entry validation have automated coverage.

## P1 — Live-show safety, security, and release

- [ ] Before cue GO, make acknowledgement for unfinished cues and output/display/media health checks explicit. Define safe behavior for missing media, output closure, display disconnect, and cloud/network loss.
- [ ] Show operators the active display, output status, selected media, and last successful publish; decide whether to add a rehearsal mode that cannot publish to the audience output.
- [ ] Review local authentication. Decide whether local sign-in is a convenience gate or a security boundary requiring a password-specific KDF. Local SQLite and IndexedDB data are not encrypted at rest.
- [ ] Decide whether workspace backups require encryption; define secure retention and handling.
- [ ] Add release CI, checksums/changelog, signing if desired, and update/rollback procedures. No automatic updater is implemented; keep signing private keys outside the repository.
- [ ] Verify installer behavior. The `EventOps` publisher field is metadata, not Authenticode signing.

## P2 — Product and support decisions

- [ ] Decide whether to remove or implement the unused Equipment stub.
- [ ] Decide whether the persisted cue clock should synchronize between operators; it currently resumes on the same device only.
- [ ] Prioritize navigation/search, persistent filters, bulk actions, keyboard cue controls, display map, complete activity audit trail, account recovery, and sanitized support diagnostics with operators.
- [ ] Publish minimum hardware/display requirements and distinguish tested operating systems from theoretically installable ones.

## Supabase deployment — when authorized

The complete EventOps cloud database is defined in the single canonical SQL file [`supabase/eventops_complete_setup.sql`](../supabase/eventops_complete_setup.sql), including team invitations, atomic operations, storage policies, and event files. The Event Ops production project has had this setup SQL applied; the invitation table/RPC/trigger checks returned true. The `invite-team-member` Edge Function is deployed there as well. Production state is not a substitute for staging validation; take a recovery point and review SQL before any further production changes. Builds and tests do not apply SQL. Local SQLite and Supabase are separate, with no automatic migration/synchronization.

When ready to deploy to a new project:

1. Create a Supabase project and keep owner credentials private.
2. As project owner, review and apply the complete setup SQL in the project's SQL Editor.
3. Check for SQL errors. Configure only the project URL and publishable/legacy anon key in `.env.local`; use disposable data for verification.
4. The database SQL is in that one setup file. It also defines the private `eventops-media` bucket and owner-prefix policies used by cloud backup objects; no separate cloud-backup SQL migration is needed. Incremental changes also have migrations; apply pending migrations such as `202611250009_existing_account_team_invitations.sql` to existing projects before deploying the matching Edge Function. Deploy the `invite-team-member` Edge Function and configure its email template separately; these are server-side application files, not database SQL.
5. Verify sign-up, event creation, RLS and event-membership isolation; test `advance_cue` and `swap_schedule_items`; check unauthorized media/Event Files access; test recovery of database records and Storage objects.
6. Use production event data only after staging checks pass and a recovery point exists.

For an existing project, take a backup first and compare the single setup file with the project. Verify its effects in staging before applying it to production; it recreates EventOps policies and functions and should be reviewed even though it preserves existing data. Do not disable RLS. A database backup alone does not include Storage binaries.

### Disposable hosted staging verifier

Create **two disposable Auth users** in a separate Supabase staging project and apply the canonical SQL there first. Never point this verifier at Production or use real event data. It performs inserts/deletes and uploads/removes test objects. The script refuses the known EventOps Production project ref and requires the URL hostname to match the explicitly supplied 20-character staging ref.

In PowerShell, set these for the current session without pasting or committing their values:

```powershell
$env:EVENTOPS_STAGING_URL = "https://YOUR_STAGING_REF.supabase.co"
$env:EVENTOPS_STAGING_PROJECT_REF = "YOUR_STAGING_REF"
$env:EVENTOPS_STAGING_PUBLISHABLE_KEY = "YOUR_STAGING_PUBLISHABLE_KEY"
$env:EVENTOPS_STAGING_OWNER_EMAIL = "disposable-owner@example.test"
$env:EVENTOPS_STAGING_OWNER_PASSWORD = "LOCAL_TEST_PASSWORD"
$env:EVENTOPS_STAGING_OTHER_EMAIL = "disposable-other@example.test"
$env:EVENTOPS_STAGING_OTHER_PASSWORD = "LOCAL_TEST_PASSWORD"
$env:EVENTOPS_STAGING_ALLOW_MUTATIONS = "YES_I_UNDERSTAND_STAGING_DATA_WILL_BE_CREATED_AND_DELETED"
npm run verify:supabase:staging
```

Use actual disposable confirmed test accounts created in that staging project, not the example `.test` addresses. The verifier checks owner event membership, representative row writes, atomic cue/schedule RPCs, private Media Center/Event Files/backup-object paths, backup-folder listing, cross-user read isolation, second-user own-prefix writes, and cleanup. If interrupted or cleanup reports a warning, inspect and remove only rows/objects named with the printed run UUID in the staging project. After it passes, point the app to that same staging URL/key in `.env.local`, restart, confirm Settings shows the staging host, sign in as the test owner, and manually test actual cloud ZIP create/list/download/verify/restore. Do not copy any production data into staging.

Never put Supabase secret/service-role keys, database passwords, OAuth client secrets, or SMTP credentials in the desktop app or `VITE_` variables.
