---
name: github-projects
description: "Manage GitHub Projects (v2) boards via gh CLI: resolve project/field IDs, list tasks with column status and assignees, move cards between columns, assign tasks, comment on tasks, add/remove board items, wipe or close a whole board, chain tasks with sub-issues (parent/child links). WHEN: 'project board', 'task card', 'kanban', 'move card', 'change task status', 'pick a task', 'mark task done', 'project items', 'backlog/ready/done column', 'add task to board', 'clear the board', 'remove all tasks', 'close the project', 'sub-issue', 'parent issue', 'task dependency'. DO NOT USE FOR: issues without a board, deployments, packages, workflow-run history, auth scopes (github-cli-ops skill), git operations."
version: 5
---

# GitHub Projects (v2) Board Management

Manage any GitHub Projects (v2) board (table/kanban) through the `gh` CLI + GraphQL.
Requires the `project` scope — check with `gh auth status`; fix with `gh auth refresh --scopes project`.

## Query files

All GraphQL queries live in `queries/` next to this SKILL.md — one `.graphql` file
per operation (raw GraphQL, no JSON wrapping). Placeholders are bare tokens
(`PROJECT_ID`, `ITEM_ID`, ...) that you replace with real values at call time.

**Where this skill lives is not fixed** — it is served from a catalog, not copied into
the repo. Use the `Base directory for this skill: ...` line that OpenCode prints when it
loads this skill; the paths listed under `<skill_files>` are already absolute. Never
assume a path like `.opencode/skills/...`.

| File | Purpose | Placeholders |
|---|---|---|
| `queries/project-id-user.graphql` | Project node ID, user-owned project (number is in the URL) | `OWNER_LOGIN`, `PROJECT_NUMBER` |
| `queries/project-id-org.graphql` | Project node ID, org-owned project | `ORG_LOGIN`, `PROJECT_NUMBER` |
| `queries/project-fields.graphql` | Field IDs + types + single-select option IDs (columns) | `PROJECT_ID` |
| `queries/user-id.graphql` | User node ID (needed for assignments) | `LOGIN` |
| `queries/list-board.graphql` | Board items with status/assignees + `totalCount` + `pageInfo` | `PROJECT_ID` |
| `queries/update-item-field.graphql` | Move card / set a field value | `PROJECT_ID`, `ITEM_ID`, `FIELD_ID`, `OPTION_ID` |
| `queries/add-assignees.graphql` | Assign an issue/PR | `ISSUE_NODE_ID`, `USER_ID` |
| `queries/add-item.graphql` | Add an issue/PR to the board | `PROJECT_ID`, `CONTENT_ID` |
| `queries/delete-item.graphql` | Remove an item from the board | `PROJECT_ID`, `ITEM_ID` |
| `queries/list-sub-issues.graphql` | An issue's parent, its sub-issues and the progress summary | `PARENT_NODE_ID` |
| `queries/add-sub-issue.graphql` | Make an issue a sub-issue of another (nesting works) | `PARENT_NODE_ID`, `SUB_NODE_ID` |
| `queries/remove-sub-issue.graphql` | Undo one sub-issue link | `PARENT_NODE_ID`, `SUB_NODE_ID` |

## How to run a query (PowerShell)

```powershell
$skillDir = '<the Base directory for this skill that OpenCode reported>'
$q = (Get-Content "$skillDir/queries/user-id.graphql" -Raw).Replace('LOGIN', 'michaeltg17')
@{ query = $q } | ConvertTo-Json -Compress | gh api graphql --input -
```

- Chain `.Replace(...)` calls for multiple placeholders.
- `ConvertTo-Json` escapes the query into a valid JSON body — **never pass the
  query as `-f query="..."`**: PowerShell's native command-line marshaling drops
  the embedded double quotes, so GraphQL string arguments arrive unquoted and
  fail with `invalid value (X). Expected type 'String!'`.
- PowerShell does NOT support `&&` — separate commands with `;`.

## Step 1 — Resolve IDs (once per board/session)

Project node ID. User-owned (number is in the URL, e.g. `github.com/users/LOGIN/projects/3`) —
run `queries/project-id-user.graphql` with `OWNER_LOGIN` + `PROJECT_NUMBER`; org-owned —
run `queries/project-id-org.graphql` with `ORG_LOGIN` + `PROJECT_NUMBER`.

Fields + single-select options (columns) — run `queries/project-fields.graphql` with
`PROJECT_ID`. Note the **status field ID** and the **option ID per column**
(e.g. Backlog / Ready / In progress / Done).

User node IDs (for assignments) — run `queries/user-id.graphql` with `LOGIN`.

If GitHub returns a deprecation warning for an ID, use the `next_global_id` from
`extensions.warnings` (new format, e.g. `U_...` instead of `MDQ6...`).

## Step 2 — List board

Run `queries/list-board.graphql` with `PROJECT_ID`. Returns up to 100 items per
page with their field values and content, plus `totalCount` and `pageInfo`.

Per item:
- `id` — the project item ID (`PVTI_...`) needed for moves
- `fieldValues.nodes` — set values; the single-select node whose `field.name` is
  the status column holds the current column name. Ignore empty `{}` nodes.
- `content` — for issues/PRs: issue `id` (node ID, `I_...` — needed for
  assignments and for the sub-issue queries), `number`, `title`, `state`,
  repository, assignee logins

**System columns are not in `fieldValues`.** The schema has a
`ProjectV2ItemField…Value` type only for single-select, text, number, date, user,
label, iteration, milestone, repository, reviewer and pull-request values — there is
no value type for the **Parent issue** or **Sub-issues progress** columns (nor for
Created/Updated/Closed). Their `__typename` is `ProjectV2Field` in
`queries/project-fields.graphql`, and they never appear as item values, so an empty
read does **not** mean the field is unset. Read those two through
`queries/list-sub-issues.graphql` instead (Step 6).

**Pagination (mandatory on boards with >100 items)**: if `pageInfo.hasNextPage`
is `true`, re-run the query with the previous page's `endCursor` and repeat until
`hasNextPage` is `false`. Without this you silently miss items beyond the first 100
(e.g. whole columns).

```powershell
$q = (Get-Content "$skillDir/queries/list-board.graphql" -Raw).Replace('PROJECT_ID', 'PVT_...')
$q = $q.Replace('items(first: 100)', 'items(first: 100, after: "END_CURSOR")')
@{ query = $q } | ConvertTo-Json -Compress | gh api graphql --input -
```

**Filter a subset** without paging everything: replace `items(first: 100)` with
`items(first: 100, query: "some text")` in the same way.

**Pick eligible tasks**: filter the list client-side (JSON) — e.g. status column
`Ready` + `assignees.nodes` empty + issue `state: OPEN`.

## Step 3 — Move card (change status column)

Run `queries/update-item-field.graphql` with `PROJECT_ID`, `ITEM_ID` (from the
list), `FIELD_ID` (status field), `OPTION_ID` (target column).

Other field types use the same mutation with a different `value` — replace
`singleSelectOptionId: "OPTION_ID"` in the query with: `text: "..."`,
`number: 5`, `date: "2026-01-01"`, `multiSelectOptionIds: ["..."]`,
`iterationId: "..."`.
Assignees/labels/milestone are properties of the issue/PR, not project fields —
use issue mutations instead.

## Step 4 — Assign / unassign

Run `queries/add-assignees.graphql` with `ISSUE_NODE_ID` (`I_...` from the list)
and the `USER_ID` from Step 1.

Unassign: use the same mutation file, replacing `addAssigneesToAssignable` with
`removeAssigneesFromAssignable` (same input shape).
The `Assignable` interface has no `id` field — select `assignees` in the
mutation's payload to confirm the result.

## Step 5 — Comment on a task

There is no project-item comment API — comments live on the underlying issue or PR:

```powershell
gh issue comment ISSUE_NUMBER --repo REPO_OWNER/REPO_NAME --body "What was done and what to review."
gh pr comment PR_NUMBER --repo REPO_OWNER/REPO_NAME --body "..."
```

## Step 6 — Sub-issues (parent / child links)

Use this to chain cards that must be done in order (a guard test before the change it
guards). It is a property of the **issue**, not of the board: the `Parent issue` and
`Sub-issues progress` columns mirror it, and the board never reports it in `fieldValues`.

Take both node IDs (`I_...`) from `content.id` in the **Step 2** listing:

```powershell
$q = (Get-Content "$skillDir/queries/add-sub-issue.graphql" -Raw).Replace('PARENT_NODE_ID','I_...').Replace('SUB_NODE_ID','I_...')
@{ query = $q } | ConvertTo-Json -Compress | gh api graphql --input -
```

Both mutations return the resulting parent/child state, so the response is the
verification; re-read with `queries/list-sub-issues.graphql` (returns `parent`, the
ordered `subIssues` list and `subIssuesSummary { total completed percentCompleted }`).

- **Nesting works**: `#A → #B → #C` is legal, so a strict chain of dependent tasks can
  mirror the dependency order directly. One issue can have several sub-issues; a
  sub-issue has one parent (`replaceParent: true` in the input replaces an existing parent
  instead of failing).
- **Ordering inside a parent**: `ReprioritizeSubIssue` exists in the schema but has no
  query file here — re-run `add-sub-issue` only to create, and use the UI to reorder.
- **Nothing about eligibility changes**: a sub-issue stays a normal board item in its own
  column, still picked up by any "Ready + unassigned" filter. So put the ordering
  instruction in the issue **body** too ("do #X first, it must be merged and green before
  this starts") — the parent link is structure, the body is the instruction.
- REST alternative (needs the issue's numeric **database id**, not the node id — get it
  with `gh api repos/OWNER/REPO/issues/NUMBER --jq .id`):
  `gh api repos/OWNER/REPO/issues/PARENT_NUMBER/sub_issues -X POST -F sub_issue_id=DATABASE_ID`.
  Un-linking has no REST delete here — use `queries/remove-sub-issue.graphql`.

## Maintenance (only when asked)

Add an existing issue/PR to the board: run `queries/add-item.graphql`
(`CONTENT_ID` = issue/PR node ID).

Remove an item from the board (does NOT delete the issue): run
`queries/delete-item.graphql`.

Close the board itself: `gh project close <PROJECT_NUMBER> --owner <OWNER>` (`--owner` is the
login, not the node ID).

### Wipe a board and close its issues

Removing cards never touches the underlying issues, and a removed card's `PVTI_...` ID is gone —
so capture IDs first, then delete, then close issues.

```powershell
# 1. Capture every card ID + its issue number BEFORE deleting anything (Step 2 listing)
#    list-board.graphql returns content.number and the item id (PVTI_...)
# 2. Remove each card: queries/delete-item.graphql per card (PROJECT_ID, ITEM_ID=PVTI_...)
# 3. Issues cannot be deleted, only closed:
gh issue list --repo <OWNER/REPO> --state open --limit 200 --json number,title
gh issue close <ISSUE_NUMBER> --repo <OWNER/REPO> --comment "Removed from the board - superseded by <LINK>"
# 4. Only if the board itself is finished:
gh project close <PROJECT_NUMBER> --owner <OWNER>
# 5. Verify: re-run Step 2 (expect zero items) and gh issue list --state open (expect none)
```

`queries/add-item.graphql` re-adds a card later using the issue's **node ID** (`I_...`), which
survives removing it from the board.

## Verify after every change

Re-run **Step 2** (ideally with the `query:` filter for the item's title) and
confirm the column/assignee changed before proceeding.

## Troubleshooting

| Error | Fix |
|---|---|
| `missing required scopes [read:project]` | `gh auth refresh --scopes project` |
| `Argument ... has an invalid value (X). Expected type 'String!'` | Query was passed via `-f query=` — PowerShell dropped embedded quotes. Use the `ConvertTo-Json` + `--input -` pattern |
| Unknown field/option ID | Re-run **Step 1**; the board may have been recreated or columns renamed |
| `Field 'id' doesn't exist on type 'Assignable'` | Select `assignees` in the mutation's payload instead |
| Deprecation warning on a user ID | Switch to the `next_global_id` from the warning |
| Item not found (`PVTI_...`) | Item was archived/removed — re-run **Step 2** |
| Board looks missing items / a whole column is absent | Board has >100 items — paginate with `after: "END_CURSOR"` (see Step 2) |
| `Parent issue` / `Sub-issues progress` reads back empty in a listing | Expected — those system columns have no `ProjectV2ItemField…Value` type, so they never appear in `fieldValues`. Read them with `queries/list-sub-issues.graphql` (Step 6) |
| Field value of a known type (date, assignee) is missing from a listing | Its `... on ProjectV2ItemField…Value` fragment is absent from `queries/list-board.graphql` — add it; a missing fragment drops that value silently, it is not an unset field |
| `Sub-issue already has a parent` | Pass `replaceParent: true` in `add-sub-issue.graphql`, or run `remove-sub-issue.graphql` first |
