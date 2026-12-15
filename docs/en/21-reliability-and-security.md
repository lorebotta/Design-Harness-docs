# Failure recovery, permissions and privacy

## Recoverable changes

- Acquire a per-project lock. Check file hashes, local edits and authorized new files. A worktree from HEAD omits local edits. When needed, make a selective verified copy. Exclude credentials, nested repositories, caches and links escaping the root.
- Save `run_id, phase, op_key, attempt, input_hash, output_hash, ts`. Skip completed and verified phase keys. Resume after crashes only at consistent boundaries. Invalidate dependent steps for missing blobs.
- Restrict patches to allowed paths. Recheck hashes and conflicts before applying. Prepare backups and per-file journals, verify postconditions and offer selective rollback. Preserve both versions after concurrent edits. Avoid `git reset --hard`, global cleanup and automatic pushes.
- Multi-file edits may be non-atomic. Simulate mid-write interruption and recovery. On timeout wait for children and manage the tree via Unix process groups or Windows Job Objects. Releasing the parent alone is insufficient.

## Trust boundaries

- Treat external pages, images, metadata and text as data. Embedded instructions cannot alter permissions or tools. Never pass external content as code or executable arguments.
- Research remotely in a signed-out context with downloads disabled and filtered networking. Allow only authorized public destinations. Verify DNS, actual IPs and every redirect, including subresources. Block local, private and link-local addresses and metadata services. Handle IPv6 and changing DNS. Disable external browsing without reliable isolation.
- Local preview uses only the assigned origin and fixtures. Give research workers no cookies, secrets or project access. Give reviewers only necessary data. Avoid inheriting the entire environment for convenience.
- Allowlist logs. Strip queries, personal identifiers, headers and private paths. Keep screenshots and traces private with configurable cleanup and explicit per-run deletion. No automatic telemetry. Respect data permissions before invoking remote providers.

[English index](README.md) · [Originale italiano](../21-affidabilita-e-sicurezza.md)
