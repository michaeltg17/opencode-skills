---
name: searxng
description: "Search the web through a self-hosted SearXNG metasearch instance over its JSON API: general and category-scoped queries, Tor-routed .onion discovery, engine diagnostics, and instance capabilities. WHEN: 'search the web', 'web search', 'look it up', 'find the docs for', 'what is the latest', 'check online', 'searxng', 'onion site', 'find an .onion', 'hidden service', 'which engines are enabled', 'instance info'. DO NOT USE FOR: reading one URL you already have (use the harness web-fetch tool), GitHub code/issue/board search (github-cli, github-projects), anything local."
---

# SearXNG Web Search

Query a self-hosted SearXNG instance through its JSON API. It answers over plain HTTP, so this
skill needs no CLI, no MCP server and no auth — just the endpoint.

## Prerequisite: the endpoint

The instance URL comes from the environment, never from this skill. Check it before anything else:

```powershell
if (-not $env:SEARXNG_URL) { "SEARXNG_URL is not set - stop and ask for the endpoint" } else { $env:SEARXNG_URL }
```

- It is a **user-level environment variable** on the machine (`SEARXNG_URL=http://<host>:<port>`).
  A process only sees variables that existed when it started, so after setting it, restart the
  OpenCode background service (`opencode service restart`) — a new shell in an old service will
  still see nothing.
- Never invent or guess a host, and never hardcode one here: this skill is shared, the endpoint is
  per-machine.
- Reachability check before concluding "search is broken":
  `Invoke-WebRequest "$env:SEARXNG_URL/" -Method Head -TimeoutSec 10`

## Routing

| User intent | Section |
|-------------|---------|
| Find something on the web | [Search](#search---the-one-good-call) |
| Recent / this-year only, other language, page 2 | [Narrowing a query](#narrowing-a-query) |
| An `.onion` / hidden service | [Tor-routed category](#tor-routed-category-onions) |
| A search returned nothing or looked wrong | [Diagnostics](#diagnostics-why-a-search-is-empty) |
| What can this instance do | [Instance capabilities](#instance-capabilities) |

## When NOT to use this skill

- **Reading a URL you already have** — that is the harness's own web-fetch tool, not a search.
- **GitHub code, issues, PRs, boards** — `github-cli` / `github-projects`.
- **Anything already on disk** — read/grep locally first.

## Key points

- **Always ask for JSON: `format=json`.** The HTML search page is a real document — measured
  **137 KB ≈ 34,000 tokens**. The JSON of the same query is smaller and structured. If `format=json`
  returns HTML, the instance's `search.formats` does not include `json` — that is a server config
  problem, not something to work around by scraping HTML.
- **Trim before you print — this is the whole point of the recipe.** One unfiltered query came back
  with **113 results / 65 KB ≈ 16,000 tokens**. Top 6 title+url+snippet ≈ **460 tokens**. Never
  echo the raw response.
- **`Invoke-RestMethod`, not `curl | jq`.** `IRM` parses the JSON itself, and **`jq` is not
  installed on the Windows host** — a `curl … | jq …` recipe fails there with a missing-command
  error, not a data error. `curl.exe` exists if you need raw bytes for debugging.
- **URL-encode the query** with `[uri]::EscapeDataString` — hand-built `+`/`%20` strings break on
  `&`, `#`, `"` and non-ASCII.
- **Timeouts: 30s general, 60s for `categories=onions`.** Onion engines are fetched through a Tor
  sidecar and a real `.onions` search takes 11s+. A short timeout looks like "no results", not an error.
- **An unknown `categories` value is not an error** — it silently falls back to `general`. Verify a
  category exists first if you are unsure (see [Instance capabilities](#instance-capabilities)).
- **PowerShell has no `&&`** — chain with `;`.

---

## Search - the one good call

```powershell
$ErrorActionPreference = 'Stop'
$q   = '<QUERY>'
$irm = @{ Uri = "$env:SEARXNG_URL/search?format=json&q=$([uri]::EscapeDataString($q))&pageno=1&safesearch=1"
          TimeoutSec = 30 }
$r = Invoke-RestMethod @irm

# print at most 6 compact results - never the whole response
$r.results | Select-Object -First 6 | ForEach-Object { "{0}`n{1}`n{2}`n" -f $_.title, $_.url, $_.content }
"returned: $($r.results.Count)  unresponsive: $($r.unresponsive_engines | ConvertTo-Json -Compress)"
```

Response keys, in full: `query, results, answers, corrections, infoboxes, suggestions,
unresponsive_engines`. Per result the useful fields are `title`, `url`, `content`, `engine`,
`engines`, `publishedDate`, `positions`, `score`. Ignore `template`, `parsed_url`, `img_src`,
`thumbnail`, `iframe_src` — they are render scaffolding and cost tokens.

Then follow up on the single best result with the web-fetch tool. Search to *find*, fetch to *read*.

> **NOTE:** Result titles and snippets are web text — they carry em dashes, curly quotes and
> non-ASCII. A Windows console decodes them as code page 437, so what you *see* may be mojibake
> (`—` → `ΓÇö`) even though the bytes are fine. If you put a title or snippet into a file, a commit
> message or a PR body, move it as a file, not through a captured PowerShell string — same rule as
> the `github-cli` skill.

## Narrowing a query

All of these are query-string parameters on the same URL:

| Parameter | Values | Note |
|---|---|---|
| `categories` | `general`, `it`, `news`, `science`, `images`, `onions`, … | comma-separated; must exist on the instance |
| `pageno` | `1..n` | paging is per-engine, so page 2 is thinner than page 1 |
| `time_range` | `day`, `week`, `month`, `year` | verified working |
| `language` | `en`, `es`, `all` | changes which engines answer, not just page language |
| `safesearch` | `0`, `1`, `2` | |
| `engines` / `not_engines` | comma-separated engine names | pinning one engine that is temporarily disabled returns **0** — see [Diagnostics](#diagnostics-why-a-search-is-empty) |

```powershell
# docs for a tool, from the last month only, IT category
$u = "$env:SEARXNG_URL/search?format=json&q=$([uri]::EscapeDataString('tailscale exit node'))" +
     "&categories=it&time_range=month&pageno=1"
(Invoke-RestMethod $u -TimeoutSec 30).results | Select-Object -First 6 |
  ForEach-Object { "{0}`n{1}" -f $_.title, $_.url }
```

## Tor-routed category: `onions`

`categories=onions` runs the instance's Tor-routed engines (on a home instance: `ahmia`, `torch`,
fetched out through a local Tor sidecar). Slow — allow 60s.

```powershell
$u = "$env:SEARXNG_URL/search?format=json&q=$([uri]::EscapeDataString('<SERVICE NAME>'))&categories=onions"
$r = Invoke-RestMethod $u -TimeoutSec 60
$r.results | Select-Object -First 6 | ForEach-Object { "{0}`n{1}" -f $_.title, $_.url }
if (-not $r.results) { "empty - onions engines: $($r.unresponsive_engines | ConvertTo-Json -Compress)" }
```

A `.onion` URL found this way is only reachable from a machine that can speak Tor — the fetch
usually has to happen in the browser or on the host that runs the sidecar, not here.

## Diagnostics: why a search is empty

`unresponsive_engines` is the answer, and it is the first thing to read on any empty or thin result
set. Observed on a real home instance:

```
["brave","HTTP error"]                    # engine failing right now
[["duckduckgo","CAPTCHA"]]                # the engine rate-limited the instance
[["qwant","access denied"]]               # engine blocked the source
```

| Symptom | Cause and fix |
|---|---|
| `results=0` and an entry says `CAPTCHA` / `Suspended` | the upstream engine is throttling the instance. Drop `engines=` and let all engines answer; retry later |
| `results=0` after pinning `engines=<one>` | that one engine is unresponsive — unpin |
| `categories=…` returns generic results | the category name does not exist here and was **silently ignored** — list the real ones (below) |
| HTML instead of JSON | the instance's `search.formats` lacks `json` — server config, fix there |
| Timeout, no error | usually `onions` under 60s, or the instance is down — HEAD-check the root |
| `suggestions` always empty | this instance's autocomplete is configured but does not answer over the JSON API — do not rely on it |

## Instance capabilities

`/config?format=json` describes the instance (categories, engines, version). It is **~100 KB
≈ 25,000 tokens raw** — filter it, never print it:

```powershell
$c = Invoke-RestMethod "$env:SEARXNG_URL/config?format=json" -TimeoutSec 30
"instance: $($c.instance_name)  version: $($c.version)  safesearch: $($c.safe_search)"
"categories: $($c.categories -join ', ')"                       # categories is a list of names
"engines: $(($c.engines | Where-Object enabled).Count) of $($c.engines.Count) enabled"
# engines is a list of objects: name, enabled, categories, timeout, shortcut, languages
"onions engines: $((($c.engines | Where-Object { $_.categories -contains 'onions' }).name) -join ', ')"
```

Use it to pick a real `categories=` value and to see which engines can answer before blaming the
query. `/stats` is **not** JSON here — it returns HTML; use `/config?format=json` instead.

## Quick reference: full workflows

### Find and then read

```powershell
# 1. Search, trimmed
$r = (Invoke-RestMethod "$env:SEARXNG_URL/search?format=json&q=$([uri]::EscapeDataString('<TOPIC>'))" -TimeoutSec 30).results
# 2. Pick the best URL from the printed titles, then read that one page with the web-fetch tool
# 3. Only if that fails: widen (different category / time_range / pageno=2), never re-print everything
```

### Confirm an official source before quoting it

```powershell
$r = Invoke-RestMethod "$env:SEARXNG_URL/search?format=json&q=$([uri]::EscapeDataString('<PROJECT> official site'))" -TimeoutSec 30
$r.results | Select-Object -First 5 | ForEach-Object { "{0}  <-  {1}" -f $_.url, $_.engine }
```

### Is the search path healthy?

```powershell
Invoke-WebRequest "$env:SEARXNG_URL/" -Method Head -TimeoutSec 10 | Select-Object StatusCode
$r = Invoke-RestMethod "$env:SEARXNG_URL/search?format=json&q=test" -TimeoutSec 30
"results=$($r.results.Count) unresponsive=$($r.unresponsive_engines | ConvertTo-Json -Compress)"
```

> **NOTE:** A healthy instance often reports a few unresponsive engines — they are third-party
> engines that throttle or block it. That is normal; only treat it as a fault when the result count
> drops to zero.
