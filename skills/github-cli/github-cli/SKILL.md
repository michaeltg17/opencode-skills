---
name: github-cli
description: "Clean up and inspect GitHub resources through the gh CLI: issues, deployments, packages and package versions, workflow-run history, the follower graph (followers, following, mutual follows), auth token scopes, and moving PR/issue/release text without corrupting it. WHEN: 'close issues', 'delete deployments', 'delete packages', 'remove old packages', 'clear workflow runs', 'delete run history', 'gh auth scopes', 'missing scope error', 'edit the PR description', 'update the release notes', 'add a comment', 'text shows wrong characters', 'mojibake', 'dashes look garbled', 'unfollow who doesn't follow me', 'who doesn't follow me back', 'make follows mutual', 'follow back', 'list my followers'. DO NOT USE FOR: project boards, board cards, columns, board fields, sub-issues (github-projects skill), git operations, reviewing or merging pull requests."
---

# GitHub CLI Operations

Operate on GitHub resources through the `gh` CLI: issues, deployments, packages, CI/CD run
history, the follower graph, and the auth scopes those commands need.

Board work is not here — list cards, move cards between columns, board fields, sub-issues and
other GitHub Projects (v2) work belong to the `github-projects` skill.

## Routing

| User Intent | Section |
|-------------|---------|
| List / close / check issues | [GitHub Issues](#github-issues---managing-issues) |
| Delete deployments | [GitHub Deployments](#github-deployments---managing-deployments) |
| List / delete packages or versions | [GitHub Packages](#github-packages---managing-packages) |
| List / delete workflow runs | [GitHub Workflow Runs](#github-workflow-runs---managing-cicd-history) |
| Make follows mutual, list followers, unfollow non-followers | [GitHub Follows](#github-follows---the-follower-graph) |
| Check or grant a token scope | [Auth & Scopes](#auth--scopes) |
| Send or repair a PR body, comment or release notes | [Text In and Out of gh](#text-in-and-out-of-gh---windows-encoding) |
| Fix an auth / flag error | [Troubleshooting](#troubleshooting) |
| Bulk cleanup recipes | [Quick Reference: Full Workflows](#quick-reference-full-workflows) |

## When NOT to Use This Skill

- **Project boards, cards, columns, board fields, sub-issues** — use the `github-projects` skill
- **Reviewing, approving or merging a pull request**, reading a diff, code search, commit inspection —
  plain `gh` and `git`: `gh pr view` / `gh pr diff` / `gh pr review`, `gh search prs|code|commits`,
  `git log` (this skill covers *writing* a PR body or comment, not the review itself)
- **VCS operations** (clone, branch, commit, push) — use `git`
- **CI/CD pipeline authoring** — this skill only manages run history, not workflow files

## Key Points

- **PowerShell does NOT support `&&`** — use `;` for command chaining
- **`package_type` must be a query param, not a flag** — use `"user/packages?package_type=container"`, never `-f package_type=`
- **Active deployments cannot be deleted** — first mark them inactive by posting a non-success status
- **Issues cannot be deleted via CLI** — they can only be closed
- **Deleting run history is irreversible** — run logs are the audit trail for releases; list before deleting
- **A `204` from `PUT /user/following/<user>` is not a follow** — GitHub answers 2xx and then drops
  the follow when the target is flagged as follow-spam. Re-read the edge with
  `gh api user/following/<user>` and treat that read, not the write status, as the result — see
  [GitHub Follows](#github-follows---the-follower-graph)
- **PR bodies, comments and release notes travel as files, never as PowerShell strings** — PowerShell
  decodes `gh` output as code page 437, so text captured into a variable is already wrong before it
  is written back (`—` becomes `ΓÇö`). Use `--body-file` / `--notes-file` — see
  [Text In and Out of gh](#text-in-and-out-of-gh---windows-encoding)

---

## Text In and Out of gh - Windows encoding

A PR description, an issue body, a comment, release notes: long free text. Move it as a **file**,
never as a captured shell string. GitHub is not the problem — it stores exactly the bytes it is
sent — this happens on the way through the shell.

- PowerShell decodes a native command's output with `[Console]::OutputEncoding`, which in a Windows
  console starts as **code page 437**. UTF-8 is then read one byte at a time, so `—` (`E2 80 94`)
  comes back as the three characters `ΓÇö`.
- Writing that string out again encodes it as UTF-8 a second time, and the double-encoded text is
  what gets stored. It survives quietly: the paragraph reads fine until someone looks at a dash.

```powershell
# Wrong: the body is decoded into a string, then re-encoded on the way back out
$body = gh pr view 69 --json body -q .body; gh pr edit 69 --body $body

# Right: the text goes through a file written directly (write it with a file tool, not with `>`)
gh pr edit 69 --body-file notes.md                      # pr create, issue create, issue comment: --body-file
gh release create v1.0.0 dist/* --notes-file NOTES.md   # gh release edit: --notes-file

# If a string really is required, set the decoder first, in the same command:
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; $body = gh pr view 69 --json body -q .body
```

**Verify after any body update.** A Greek capital Gamma leading a non-ASCII run is the code-page-437
signature, and counting it costs one line:

```powershell
$t = [System.Text.Encoding]::UTF8.GetString([System.IO.File]::ReadAllBytes('body.md'))
"non-ascii: $([regex]::Matches($t,'[^\x00-\x7F]+').Count)  mojibake: $([regex]::Matches($t,'\u0393[\u00C0-\u00FF]').Count)"
```

A non-zero `mojibake` count means the text was round-tripped. Replace the runs back — they all come
from the same mistake (`ΓÇö`=`—`, `ΓåÆ`=`→`, `ΓÇ¬`=`…`) — re-upload with `--body-file`, and check
again.

> **NOTE:** CI does not hit this. A job that builds notes with `gh api … --jq` piped into
> `printf … >> NOTES.md` and uploads `--notes-file` is bash on Linux: bytes in, bytes out, no decode
> step to corrupt them. This is a Windows-shell hazard only.

---

## Auth & Scopes

A `gh` token is one OAuth grant shared by every `gh api` call, so a scope that is missing shows
up as a permission error on whichever command needs it — not as a login problem.

```bash
# What this token can do today
gh auth status

# Add scopes without re-authenticating from scratch (opens a browser)
gh auth refresh --scopes read:packages,actions
```

| Command family | Minimum scope |
|----------------|---------------|
| `gh issue list|close`, `gh api repos/...` | `repo` (granted by default) |
| Deployments (`gh api repos/.../deployments`) | `repo` |
| Packages (`gh api /user/packages`) | `read:packages` + `write:packages` to delete |
| Workflow runs (`gh run list`, `gh api .../actions/runs`) | `repo` (public repos: `public_repo`); `repo` includes `actions:read` |
| Projects (v2) — see `github-projects` | `project` |
| Follows (`gh api users/<USER>/followers`, `user/following/<USER>`) | public reads: none; writes: `user` (granted by default by `gh`). A fine-grained PAT instead: **Followers: Read** for the lists, **Followers: Write** to follow/unfollow |

**Traps:**

- **`project` scope, not `write:project`** — `write:project` is not a valid scope name; the
  combined `project` scope covers read and write
- **Refreshing scopes replaces the grant** — include the scopes you still need, or commands that
  worked before start failing
- **`gh auth refresh` needs an interactive browser** — on a headless machine, re-create the token
  instead (`gh auth login --with-token` with a token that has the scopes)

---

## GitHub Issues - Managing Issues

### List All Issues

```bash
gh issue list --repo <OWNER/REPO> --state all --limit 100 --json number,title
```

**Example:**
```bash
gh issue list --repo owner/repo --state all --limit 100 --json number,title
```

### Close an Issue

```bash
gh issue close <ISSUE_NUMBER> --repo <OWNER/REPO>
```

**Example:**
```bash
gh issue close 42 --repo owner/repo
```

**Batch close (PowerShell):**
```powershell
gh issue close 42 --repo owner/repo; gh issue close 41 --repo owner/repo
```

### Check Open Issues

```bash
gh issue list --repo <OWNER/REPO> --state open
```

> **NOTE:** GitHub issues cannot be permanently deleted via CLI. They can only be closed.

---

## GitHub Deployments - Managing Deployments

### Delete a Deployment

Requires the `repo` or `repo_deployment` scope.

**Constraint:** Active deployments cannot be deleted. You must first mark them as inactive by posting a non-success status, then delete.

```bash
# Step 1: Get all deployment IDs
gh api repos/<OWNER/REPO>/deployments --paginate --jq '[.[] | .id] | .[]'

# Step 2: For each deployment, mark inactive then delete
for ID in $(gh api repos/<OWNER/REPO>/deployments --paginate --jq '.[].id'); do
  # Mark as inactive (succeeds even if already inactive)
  gh api repos/<OWNER/REPO>/deployments/$ID/statuses \
    --method POST \
    -H "Accept: application/vnd.github+json" \
    -H "X-GitHub-Api-Version: 2022-11-28" \
    -f state=error >/dev/null 2>&1

  # Delete the deployment
  gh api repos/<OWNER/REPO>/deployments/$ID \
    --method DELETE \
    -H "Accept: application/vnd.github+json" \
    -H "X-GitHub-Api-Version: 2022-11-28" >/dev/null 2>&1
done
```

**Verify:**
```bash
gh api repos/<OWNER/REPO>/deployments --jq 'length'
```

> **NOTE:** With multiple deployments in a repo, only inactive ones can be deleted. The last remaining deployment can always be deleted regardless of status.

---

## GitHub Packages - Managing Packages

### Authentication

Needs `read:packages`, plus `delete:packages` to delete and `write:packages` to restore a
deleted package — see [Auth & Scopes](#auth--scopes) for how to grant them.

### List Packages

The `package_type` parameter is mandatory. Must pass as query string, not `--flag`.

Package types: `npm`, `maven`, `rubygems`, `docker`, `nuget`, `container`

```bash
# List packages for a specific user and type
gh api "users/<USERNAME>/packages?package_type=<TYPE>" --paginate --jq '.[] | {name: .name, type: .package_type, repo: (.repository.name // "null")}'

# List packages for authenticated user
gh api "user/packages?package_type=container" --paginate --jq '.[] | {name: .name, repo: (.repository.name // "null")}'
```

**Example:**
```bash
gh api "users/michaeltg17/packages?package_type=container" --paginate
```

> **CRITICAL:** The `-f package_type=` syntax does NOT work. The flag is unknown. Use query string in the URL: `"user/packages?package_type=container"`.

### Delete a Package

Deletes the entire package (all versions). Cannot delete if any version has >5,000 downloads.

```bash
gh api users/<USERNAME>/packages/<package_type>/<package_name> --method DELETE
```

**Example:**
```bash
gh api users/michaeltg17/packages/container/shop-api --method DELETE
```

**Verify:**
```bash
gh api "users/michaeltg17/packages?package_type=container" --jq 'length'
```

### Delete All Packages of a Type

```bash
gh api "users/<USERNAME>/packages?package_type=<TYPE>" --paginate --jq '[.[] | .name] | .[]' | while read -r PKG; do
  gh api users/<USERNAME>/packages/<package_type>/$PKG --method DELETE >/dev/null 2>&1
done
```

### Delete Specific Package Version

```bash
# List versions first
gh api users/<USERNAME>/packages/<package_type>/<package_name>/versions --paginate --jq '.[] | {id: .id, name: .name}'

# Delete a specific version
gh api users/<USERNAME>/packages/<package_type>/<package_name>/versions/<VERSION_ID> --method DELETE
```

> **NOTE:** Use `users/<username>/packages` endpoint (not `user/packages`) for programmatic access. Both work with valid auth.

---

## GitHub Workflow Runs - Managing CI/CD History

### List Workflow Runs

```bash
gh api repos/<OWNER/REPO>/actions/runs --jq '.total_count'
gh api repos/<OWNER/REPO>/actions/runs --paginate --jq '.workflow_runs[].id'
```

### Delete All Workflow Runs

Requires the `actions` scope.

```bash
# Delete all workflow runs
gh api repos/<OWNER/REPO>/actions/runs --paginate --jq '.workflow_runs[].id' | while read -r RUN_ID; do
  gh api repos/<OWNER/REPO>/actions/runs/$RUN_ID --method DELETE >/dev/null 2>&1
done
```

**Verify:**
```bash
gh api repos/<OWNER/REPO>/actions/runs --jq '.total_count'
```

> **NOTE:** Large repos may have hundreds of workflow runs. Add `sleep` between deletions if hitting rate limits.

---

## GitHub Follows - The Follower Graph

Who follows whom — and the one write family in this skill whose success code lies.

| Call | What it answers | Status semantics |
|------|-----------------|------------------|
| `gh api user --jq .login` | your own login (writes always act as this account) | `200` needs the `user` scope |
| `gh api "users/<USER>/followers" --paginate --jq '.[].login'` | who follows `<USER>` | `200` + a **bare array** |
| `gh api "users/<USER>/following" --paginate --jq '.[].login'` | who `<USER>` follows | `200` + a bare array |
| `gh api -X PUT user/following/<USER>` | follow | `204` accepted |
| `gh api -X DELETE user/following/<USER>` | unfollow | `204` accepted |
| `gh api -i user/following/<USER>` | do **I** follow them? | `204` yes / `404` no |

`--paginate` is mandatory at any real size, and these two list endpoints return a bare array with
**no `total_count`** — unlike `/actions/runs` above, where `--jq '.total_count'` answers the question
first. `gh --paginate` follows `Link: rel="next"` for you; a hand-rolled loop must end on the missing
header, not on a short page.

### Make the follow graph mutual

Unfollow who does not follow back, follow back who follows. It is a set difference over two lists —
read both, print both, and only then write. Keep the lists in files, not shell strings:

```powershell
# 1. Both lists. This is the whole read; nothing is written yet
gh api "users/<YOU>/following" --paginate --jq '.[].login' | Sort-Object | Set-Content -Encoding utf8NoBOM "$env:TEMP\opencode\following.txt"
gh api "users/<YOU>/followers" --paginate --jq '.[].login'  | Sort-Object | Set-Content -Encoding utf8NoBOM "$env:TEMP\opencode\followers.txt"

# 2. The two directions, assigned and printed before anything changes
$fol  = @(Get-Content "$env:TEMP\opencode\following.txt"); $fans = @(Get-Content "$env:TEMP\opencode\followers.txt")
$unfollow   = @($fol  | Where-Object { $fans -notcontains $_ })
$follow     = @($fans | Where-Object { $fol  -notcontains $_ })
"unfollow ($($unfollow.Count)): $($unfollow -join ' ')"
"follow back ($($follow.Count)): $($follow -join ' ')"

# 3. Write, then verify the EDGE (not the write's status code)
foreach ($u in $unfollow)    { gh api -X DELETE "user/following/$u" }
foreach ($u in $follow)      { gh api -X PUT    "user/following/$u" }
Start-Sleep -Seconds 2
foreach ($u in ($unfollow + $follow)) { gh api -i "user/following/$u" 2>&1 | Select-String '^HTTP/' }
```

Expected proportions (measured 2026-12-22, an account with 162 following / 159 followers): **5**
follows that were not mutual, and 2 followers not followed back — `157` mutual either way. The
asymmetry on a real account is a handful of people; a big number in either direction means the read
is wrong, not that the graph is bad, so re-read before writing.

### The 204 that is not a follow

`PUT /user/following/<user>` answered **`204 No Content`** twice on 2026-12-22 and twice more on
2026-12-23 for two accounts, and `GET /user/following/<user>` returned **`404`** on every attempt
across those hours — the follows never existed. Both targets were follow-spam (0–1 repos, 0 followers,
`PLS FOLLOW BACK!!!` as the display name, created weeks earlier). GitHub drops follows to accounts it
flags as spam **without an error**, so:

- The `GET` re-read is the result; the write's status proves nothing. Re-running cannot make it stick —
  exclude those logins and report them as refused.
- A write that *did* land is not readable for a second or two, so retry the re-check after a short
  sleep. A single immediate read reports real changes as missing.
- A user you have blocked answers `422` with a message — that one is an error, not a silent drop.

> **NOTE:** Reading *another* account's follower graph is public data and needs no scope, but a write
> always acts as the authenticated account — so `--paginate` over someone else's lists plus writes to
> your own graph is not one operation. Fine-grained PATs need **Followers: Read** for the lists and
> **Followers: Write** for the writes; a classic token needs the `user` scope (gh's default grant
> carries it).

---

## Troubleshooting

| Error | Solution |
|-------|----------|
| `missing required scopes [...]` | Run `gh auth refresh --scopes <scope>` — see [Auth & Scopes](#auth--scopes) |
| `invalid_scope` | That scope name does not exist (e.g. `write:project` is not valid — Projects use the combined `project` scope) |
| `TLS handshake timeout` | Network issue, retry `gh auth refresh` |
| PowerShell `&&` not valid | Use `;` for command chaining in PowerShell |
| A PR body, comment or release note shows `ΓÇö`, `ΓåÆ`, `ΓÇ¬` instead of `—`, `→`, `…` | The text was round-tripped through a PowerShell string (output decoded as code page 437, then re-encoded). Repair the runs and re-upload from a file with `--body-file` / `--notes-file` — see [Text In and Out of gh](#text-in-and-out-of-gh---windows-encoding) |
| `package_type parameter is required` for packages | Use query string in URL: `"user/packages?package_type=container"` |
| `unknown flag: --package_type` | `package_type` must be a query param, not a flag: `"user/packages?package_type=container"` |
| `GET user/following/<user>` returns `404` after a `204` from `PUT` | The follow was dropped silently — the target is flagged as follow-spam and no retry changes it. Verify with the `GET`, not the write status — see [GitHub Follows](#github-follows---the-follower-graph) |
| A followers/following list looks short or truncated | Those endpoints return a bare array with **no `total_count`**; paginate by `Link: rel="next"` (`gh api --paginate` does this), never by page length |

---

## Quick Reference: Full Workflows

### Close every open issue in a repo

```powershell
# 1. List open issues
gh issue list --repo <OWNER/REPO> --state open --limit 200 --json number,title

# 2. Close each one, referencing the reason so the audit trail is readable
gh issue close <ISSUE_NUMBER> --repo <OWNER/REPO> --comment "Superseded by <LINK>"

# 3. Verify
gh issue list --repo <OWNER/REPO> --state open
```

### Update a PR description (or release notes) without corrupting it

```powershell
# 1. Write the new text as a file (a file tool, not `>`, which re-encodes too), then upload it
gh pr edit <PR_NUMBER> --repo <OWNER/REPO> --body-file "$env:TEMP\opencode\pr.md"

# 2. Read it back the same way it was written: decoder set first, then compare the counts
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
gh pr view <PR_NUMBER> --repo <OWNER/REPO> --json body -q .body | Set-Content -Encoding utf8NoBOM "$env:TEMP\opencode\pr-check.md"
$Count = { param($p) $t = [System.Text.Encoding]::UTF8.GetString([System.IO.File]::ReadAllBytes($p))
  "non-ascii: $([regex]::Matches($t,'[^\x00-\x7F]+').Count)  mojibake: $([regex]::Matches($t,'\u0393[\u00C0-\u00FF]').Count)" }
& $Count "$env:TEMP\opencode\pr.md"         # what was sent
& $Count "$env:TEMP\opencode\pr-check.md"   # what GitHub holds - the two lines must match
```

> **NOTE:** `mojibake` counts the code-page-437 signature (`Γ` + an accented letter), so a non-zero
> value there is the round-trip bug, always. Equal counts on both lines means the text landed as
> written.

### Clean up CI history and old package versions

```powershell
# 1. Check the token can do both
gh auth refresh --scopes read:packages,write:packages

# 2. See what exists before deleting anything
gh run list --repo <OWNER/REPO> --limit 100 --json databaseId,displayTitle,createdAt,status
gh api "/user/packages?package_type=container" --jq '.[].name'

# 3. Delete the oldest runs, newest last
gh run delete <RUN_ID> --repo <OWNER/REPO>

# 4. Delete package versions (versions, not just packages)
gh api /user/packages/container/<PACKAGE_NAME>/versions --jq '.[].id'
gh api -X DELETE /user/packages/container/<PACKAGE_NAME>/versions/<VERSION_ID>

# 5. Verify
gh run list --repo <OWNER/REPO> --limit 10
gh api "/user/packages?package_type=container" --jq 'length'
```

