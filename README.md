# opencode-skills

Skill folders served to OpenCode over HTTP. One repo, one edit, and each repo opts in to
the groups it wants by listing that group's URL in its `opencode.json`.

## Layout

```
skills/
  <group>/              <- the catalog root: this path is what a repo points at
    index.json          <- generated; lists every skill in the group
    <skill-id>/
      SKILL.md
      ...               <- any supporting files (queries/, references/, scripts/)
scripts/
  build-index.mjs       <- generates and validates index.json (content-hashed versions)
```

A **group** is the opt-in unit. A repo that lists `.../skills/github-projects/` gets every
entry in that group's `index.json`; it never sees a group it did not list. Size groups by what
travels together and what a repo would actually use — a skill that is loaded but never used
still costs prompt space, so split subjects apart (`github-projects` vs `github-cli`) rather
than collecting all GitHub things in one URL.

## Use it from a repo

Add to that repo's `opencode.json` (nothing else is needed - no folders to copy):

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "skills": ["https://raw.githubusercontent.com/michaeltg17/opencode-skills/main/skills/github-projects/"]
}
```

Pinned instead of floating - use a tag, and the group stops moving until the tag is raised:

```jsonc
"skills": ["https://raw.githubusercontent.com/michaeltg17/opencode-skills/v2/skills/github-projects/"]
```

OpenCode downloads the group into a shared cache at `~/.cache/opencode/skills/<url-hash>/`,
so N repos referencing one URL means one copy on disk. The pull happens on config load
(startup, `opencode reload`, a config change) - not on a timer, so a change lands on the
next session. A failed pull is only a warning in the log and the skill is simply absent,
which makes this a soft network dependency on a fresh machine.

Each distinct URL is its own cache directory, so changing a group's name or tag leaves the old
directory behind in `~/.cache/opencode/skills/`. Nothing prunes it - delete it by hand once no
config references the old URL.

To stop one skill inside a group from reaching a repo - e.g. a repo that wants the board
skill but not the rest of a larger group - use a permission rule (rules are ordered, last
match wins):

```jsonc
"permissions": [
  { "action": "skill", "resource": "github-cli", "effect": "deny" }
]
```

Splitting the group is usually better: a URL the repo never lists cannot be advertised at all.

## Adding or changing a skill

1. Create `skills/<group>/<skill-id>/SKILL.md` with frontmatter `name`, `description`
   (the description is what the model sees - without it the skill is not advertised), and
   your own `version` for human tracking.
2. `node scripts/build-index.mjs` - regenerates every group index.
3. Commit both. The version in `index.json` **must** change, because OpenCode refreshes
   its cache only when it differs; that is why it is a hash of the files and not something
   to hand-edit. CI fails when the index is stale.

The skill id is the **directory name** (and the index entry's `name`), not the frontmatter
`name`, which is only a display label. Keep it lowercase kebab-case. Renaming a skill id is a
breaking change for every repo that names it in `AGENTS.md` - change those references in the
same pass.

A group whose subject is one skill names that skill after the group, so the path doubles:
`skills/github-projects/github-projects/`. That is intended - the URL and the id say the same
thing, and a second skill in that group simply gets its own name beside it.

## Current groups

| Group | Skills | Floating URL |
|---|---|---|
| `github-projects` | `github-projects` (GitHub Projects v2 boards via `gh` + GraphQL: IDs, listing cards with column/assignee, moving cards, assigning, commenting, sub-issues, wiping or closing a board) | `https://raw.githubusercontent.com/michaeltg17/opencode-skills/main/skills/github-projects/` |
| `github-cli` | `github-cli` (issues, deployments, packages, workflow-run history, auth scopes - no board work) | `https://raw.githubusercontent.com/michaeltg17/opencode-skills/main/skills/github-cli/` |

`github-cli` is published but currently consumed by no repo: it is available to any repo that
lists its URL, and CI keeps its index valid. Board work and CLI housekeeping are deliberately
split so one intent has one skill - board/card/column/sub-issue requests belong to
`github-projects`, issue/deployment/package/run-history/scope requests to `github-cli`.

## Notes on the served URLs

`raw.githubusercontent.com/<owner>/<repo>/<ref>/<path>` works for a branch, a tag or a
commit sha - that is how pinning works here. The repo has to be public, since the
puller sends no credentials. `.gitattributes` pins LF endings so bytes, and therefore the
generated versions, do not shift between machines.
