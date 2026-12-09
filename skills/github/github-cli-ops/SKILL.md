---
name: github-cli-ops
description: "Manage GitHub via gh CLI: Projects (v2), Issues, Deployments, Packages, Workflow Runs. WHEN: 'gh project', 'delete deployments', 'close issues', 'delete packages', 'clear workflow runs', 'gh auth scopes', 'remove project items'. DO NOT USE FOR: git operations, PR reviews, or MCP-based GitHub tooling."
version: 1
---

# GitHub CLI Operations

Manage GitHub resources through the `gh` CLI — projects, issues, deployments, packages, and CI/CD workflow runs.

## Routing

| User Intent | Section |
|-------------|---------|
| Manage project items (list / delete / close) | [GitHub Projects (v2)](#github-projects-v2---managing-tasks) |
| List / close / check issues | [GitHub Issues](#github-issues---managing-issues) |
| Delete deployments | [GitHub Deployments](#github-deployments---managing-deployments) |
| List / delete packages or versions | [GitHub Packages](#github-packages---managing-packages) |
| List / delete workflow runs | [GitHub Workflow Runs](#github-workflow-runs---managing-cicd-history) |
| Advanced project mutations | [GraphQL API](#graphql-api---alternative-approach) |
| Fix an auth / flag / scope error | [Troubleshooting](#troubleshooting) |
| Wipe a project + close its issues | [Quick Reference: Full Workflow](#quick-reference-full-workflow) |

## When NOT to Use This Skill

- **PR reviews, code search, or commit inspection** — use the GitHub MCP tools instead
- **VCS operations** (clone, branch, commit, push) — use `git`
- **CI/CD pipeline authoring** — this skill only manages run history, not workflow files

## Key Points

- **PowerShell does NOT support `&&`** — use `;` for command chaining
- **`package_type` must be a query param, not a flag** — use `"user/packages?package_type=container"`, never `-f package_type=`
- **Active deployments cannot be deleted** — first mark them inactive by posting a non-success status
- **`project` scope, not `write:project`** — the combined `project` scope covers both read and write
- **Issues cannot be deleted via CLI** — they can only be closed
- **`--id` flag, not `--item`** — for `gh project item-delete`

---

## GitHub Projects (v2) - Managing Tasks

### Authentication

The `gh` CLI token requires the `project` scope to access GitHub Projects.

```bash
# Check current auth status and scopes
gh auth status

# Refresh token with project scope (opens browser for OAuth)
gh auth refresh --scopes project
```

**Required scope:** `project` (includes both read and write for projects)

**Common error:** `your authentication token is missing required scopes [read:project]`

---

### List Project Items

```bash
gh project item-list <PROJECT_NUMBER> --owner <USERNAME>
```

**Example:**
```bash
gh project item-list 1 --owner username
```

**Output columns:** TYPE, TITLE, NUMBER, REPOSITORY, ID

---

### Delete Items from Project

Removes items from a project (does NOT delete the underlying issues).

```bash
gh project item-delete <PROJECT_NUMBER> --owner <USERNAME> --id <ITEM_ID>
```

**Example:**
```bash
gh project item-delete 1 --owner username --id PVTI_exampleItemId123
```

**Batch delete (PowerShell - use semicolons, not `&&`):**
```powershell
gh project item-delete 1 --owner username --id ITEM_ID_1; gh project item-delete 1 --owner username --id ITEM_ID_2
```

---

### Close Project

```bash
gh project close <PROJECT_NUMBER> --owner <USERNAME>
```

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

Requires `read:packages` + `delete:packages` scopes.

```bash
# Check auth has package scopes
gh auth status
```

**Required scopes:** `read:packages`, `delete:packages`, `write:packages` (for restore)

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

## GraphQL API - Alternative Approach

For advanced project management, use the GraphQL API directly:

```bash
# Get project ID and details
echo '{"query":"query { user(login: \"USERNAME\") { projectsV2(first: 5) { nodes { id title number } } } }"}' | gh api graphql --input -

# Delete project item via GraphQL
gh api graphql -f query='mutation { projectV2ItemDelete(input: { projectId: \"PROJECT_ID\", itemId: \"ITEM_ID\" }) { deletedItemId } }'
```

---

## Troubleshooting

| Error | Solution |
|-------|----------|
| `missing required scopes [read:project]` | Run `gh auth refresh --scopes project` |
| `invalid_scope` for `write:project` | Use `project` scope instead (not `write:project`) |
| `TLS handshake timeout` | Network issue, retry `gh auth refresh` |
| PowerShell `&&` not valid | Use `;` for command chaining in PowerShell |
| `--item` flag unknown | Use `--id` flag for item-delete command |
| `package_type parameter is required` for packages | Use query string in URL: `"user/packages?package_type=container"` |
| `unknown flag: --package_type` | `package_type` must be a query param, not a flag: `"user/packages?package_type=container"` |

---

## Quick Reference: Full Workflow

### Delete all tasks from a GitHub Project + close underlying issues:

```powershell
# 1. Ensure auth has project scope
gh auth refresh --scopes project

# 2. List all items in the project
gh project item-list <PROJECT_NUMBER> --owner <USERNAME>

# 3. Delete each item from the project (copy IDs from step 2)
gh project item-delete <PROJECT_NUMBER> --owner <USERNAME> --id ITEM_ID_1
gh project item-delete <PROJECT_NUMBER> --owner <USERNAME> --id ITEM_ID_2
# ... repeat for all items

# 4. List all issues in the repo
gh issue list --repo <OWNER/REPO> --state all --limit 100 --json number,title

# 5. Close each open issue
gh issue close <ISSUE_NUMBER> --repo <OWNER/REPO>
# ... repeat for all issues

# 6. Verify
gh project item-list <PROJECT_NUMBER> --owner <USERNAME>
gh issue list --repo <OWNER/REPO> --state open
```
