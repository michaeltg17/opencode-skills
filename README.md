# opencode-skills

OpenCode skills served over HTTP: `skills/<group>/` with a generated `index.json`, opted into per repo from `opencode.json`.

See [wiki](https://github.com/michaeltg17/opencode-skills/wiki) for docs.

## Skills vs MCPs

Skills with very low context usage for easy things like gh cli.

MCPs for more complicated or controlled things like browsing, secrets... etc at the cost of much more context usage.

For Local AI where memory is limited, this is very important.

One measured exception, found while building this catalog: a plain HTTP API can be the better **MCP**
when the server can cap the payload for you. SearXNG web search over its raw JSON API costs 16k
tokens if the model forgets to trim what it printed; the same instance through
[mcp-searxng](https://github.com/ihor-sokoliuk/mcp-searxng) with `SEARXNG_LITE_TOOLS` +
`SEARXNG_MAX_RESULTS` + `SEARXNG_MAX_RESULT_CHARS` costs ~150 tokens of schema and returns a
guaranteed small result set. So: an API with an unbounded response is a control problem, not a
context-budget problem.

---

Built with [my AI setup](https://github.com/michaeltg17/my-AI-setup).
