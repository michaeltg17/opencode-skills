---
name: github-cli-ops
description: "Clean up and inspect GitHub resources through the gh CLI: issues, deployments, packages and package versions, workflow-run history, and auth token scopes. WHEN: 'close issues', 'delete deployments', 'delete packages', 'remove old packages', 'clear workflow runs', 'delete run history', 'gh auth scopes', 'missing scope error'. DO NOT USE FOR: project boards, board cards, columns, board fields, sub-issues (github-projects skill), git operations, PR reviews, PR creation."
version: 2
---

# GitHub CLI Operations

Operate on GitHub resources through the `gh` CLI: issues, deployments, packages, CI/CD run
history, and the auth scopes those commands need.

Board work is not here — list cards, move cards between columns, board fields, sub-issues and
other GitHub Projects (v2) work belong to the `github-projects` skill.

## Routing

| User Intent | Section |
|-------------|---------|
| List / close / check issues | [GitHub Issues](#github-issues---managing-issues) |
| Delete deployments | [GitHub Deployments](#github-deployments---managing-deployments) |
| List / delete packages or versions | [GitHub Packages](#github-packages---managing-packages) |
| List / delete workflow runs | [GitHub Workflow Runs](#github-workflow-runs---managing-cicd-history) |
| Check or grant a token scope | [Auth & Scopes](#auth--scopes) |
| Fix an auth / flag error | [Troubleshooting](#troubleshooting) |
| Bulk cleanup recipes | [Quick Reference: Full Workflows](#quick-reference-full-workflows) |

## When NOT to Use This Skill

- **Project boards, cards, columns, board fields, sub-issues** — use the `github-projects` skill
- **PR reviews, code search, or commit inspection** — use the GitHub MCP tools instead
- **VCS operations** (clone, branch, commit, push) — use `git`
- **CI/CD pipeline authoring** — this skill only manages run history, not workflow files

## Key Points

- **PowerShell does NOT support `&&`** — use `;` for command chaining
- **`package_type` must be a query param, not a flag** — use `"user/packages?package_type=container"`, never `-f package_type=`
- **Active deployments cannot be deleted** — first mark them inactive by posting a non-success status
- **Issues cannot be deleted via CLI** — they can only be closed
- **Deleting run history is irreversible** — run logs are the audit trail for releases; list before deleting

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

## Troubleshooting

| Error | Solution |
|-------|----------|
| `missing required scopes [...]` | Run `gh auth refresh --scopes <scope>` — see [Auth & Scopes](#auth--scopes) |
| `invalid_scope` | That scope name does not exist (e.g. `write:project` is not valid — Projects use the combined `project` scope) |
| `TLS handshake timeout` | Network issue, retry `gh auth refresh` |
| PowerShell `&&` not valid | Use `;` for command chaining in PowerShell |
| `package_type parameter is required` for packages | Use query string in URL: `"user/packages?package_type=container"` |
| `unknown flag: --package_type` | `package_type` must be a query param, not a flag: `"user/packages?package_type=container"` |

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

