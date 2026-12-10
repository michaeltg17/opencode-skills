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

That URL is all any repo needs, and every repo here uses `main`: nothing is pinned, so a repo
picks up the current skill on its next config load and nobody has to bump anything. The pull
happens on config load (startup, `opencode reload`, a config change) - not on a timer and not
mid-session. What triggers a re-download is the content hash in `index.json`: it changes, and
OpenCode replaces the files in the shared cache at `~/.cache/opencode/skills/<url-hash>/`, so
N repos referencing one URL means one copy on disk. Because the URL never changes, there is
exactly one cache directory per group - nothing accumulates to prune. A failed pull is only a
warning in the log and the skill is simply absent, which makes this a soft network dependency
on a fresh machine.

### The two rules that replace pinning

Floating buys "always current, nothing to remember" and pays for it with two obligations:

1. **Rename an id in the consumers first.** A consumer's `AGENTS.md` names the skill id, and
   under a floating URL a rename in this repo lands in every consumer at once. So change
   `keepassxc-mcp/AGENTS.md` and `DockerUI/AGENTS.md` to the new id *before* pushing the
   rename here; the reverse order leaves those instructions pointing at an id that does not
   resolve, with no error anywhere. If a rename cannot be sequenced that way, publish the old
   id as a second index entry pointing at the same files for one release, then drop it.
2. **Do not edit the catalog while a dev cycle is running.** A mid-cycle change replaces the
   instructions the cycle is following between steps, and nothing in the consumer repo records
   it. Board state lives in GitHub, not in the skill, so the damage is confusion rather than
   corruption - but it is the one thing pinning used to guarantee, and now it is a habit.

There are **no tags**: nothing pins to one, and a skill's history is read from the commits that
touch it — `git log --oneline -- skills/github-projects/`, or
`git show <sha>:skills/github-projects/github-projects/SKILL.md` to read an older version. If
pinning ever comes back, cut a tag at the moment it is needed rather than keeping stale ones.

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
4. Push. That hash is the whole delivery mechanism: every repo on the `main` URL picks the
   change up at its next config load, with nothing to bump. Not while a dev cycle is running
   (rule 2).

The skill id is the **directory name** (and the index entry's `name`), not the frontmatter
`name`, which is only a display label. Keep it lowercase kebab-case. Renaming a skill id is a
breaking change for every repo that names it in `AGENTS.md`, and with a floating URL the
rename arrives in all of them at once - follow rule 1 above and edit the consumers first.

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

`raw.githubusercontent.com/<owner>/<repo>/<ref>/<path>` accepts a branch, a tag or a commit
sha, but every consumer here uses `main` - the ref is never part of a decision anyone has to
remember. The repo has to be public, since the puller sends no credentials. `.gitattributes`
pins LF endings so bytes, and therefore the generated versions, do not shift between machines.
