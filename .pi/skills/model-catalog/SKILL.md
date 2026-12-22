---
name: model-catalog
description: Hand-maintain pi/models.json and pi/compaction.linux.json for the local Lemonade server. Use when a model is added, dropped, or changed on the server, when /model shows a stale or missing model, or when a compaction reserve needs to change.
---

# Model catalog

`pi/models.json` and `pi/compaction.linux.json` are hand-edited; there is no
generator. The catalog has two providers: `lemonade`, the local
OpenAI-compatible server at `http://lab-0.local:8080/v1` (Lemonade Server),
which serves whatever checkpoint is loaded, and `synthetic`, a hosted
provider at `https://api.synthetic.new/openai/v1` whose access is temporary
and lapses in a couple of weeks. A generator (`catalog.mjs`) used to exist;
it is gone because hand-editing proved simpler. It lives in git history if
churn ever demands it back.

`pi/models.json` is symlinked into `~/.config/pi/models.json`, so opening
`/model` reloads it. `pi/compaction.linux.json` is merged into
`~/.config/pi/settings.json` by the `compaction` entry in `mise.linux.toml`.
Run `mise dot apply` after editing either settings source.

## The server

- `GET /v1/models` lists the loaded models: `id`, `labels` (`chat`,
  `reasoning`, `tool-calling`, `vision`, `mtp`), `context_length`, and
  `max_context_window`. No pricing, no reasoning levels.
- The old llama.cpp-style `/props` is gone; the server root serves the
  Lemonade App HTML. Do not probe for it.
- The official Pi integration shape (base URL, `apiKey: "lemonade"`, compat)
  is at <https://lemonade-server.ai/docs/integrations/pi/>. This catalog
  follows it, plus `supportsReasoningEffort: true`, which the server honors
  for the reasoning knob.

## Synthetic

Synthetic's `GET /v1/models` publishes everything the catalog needs:
`context_length`, `max_output_length`, `reasoning_parameters.efforts`,
`input_modalities`, and per-token `pricing` (multiply by 1e6 for the
catalog's per-million cost). Verify against the listing before editing. The
key lives at `op://Developer/Pi/synthetic`, wired through
`pi/auth.linux.json`. When access lapses, drop the provider block, its auth
entry, and `synthetic/**` from `pi/settings.linux.json` in one commit.

## Invariants

- **`contextWindow` comes from the listing. Never copy the slot window into
  `maxTokens`**: input and output share the window, so `maxTokens` is the
  output ceiling — the server's own choice at load time (393216 today), not
  a listed field. Ask or probe before changing it.
- **The compaction reserve must cover one response's output.** Round the
  ceiling up to the next 50K in `pi/compaction.linux.json`
  (`lemonade/<model id>`) whenever the ceiling changes.
- **Probe before mapping reasoning levels.** Send two identical requests that
  differ only in `reasoning_effort`. Byte-identical output means no knob
  (`reasoning: false`); changing output means the levels work — map the ones
  that do and pin the rest to `null`. The listing never publishes them.
- **Nemochonk (`nemochonk-nano-95b-a7b`) is a dead placeholder.** It left
  with the old gufo deployment and returns with a future Lemonade release.
  When it does, re-list, fix its id and values, and keep its compaction
  override.
- **`enabledModels` keeps the explicit `lemonade/**`**: minimatch `*` does
  not cross `/`, so a shorter pattern would silently drop ids with slashes.

## Update

1. List the server: `curl -s http://lab-0.local:8080/v1/models | jq '.data[] | {id, labels, context_length}'`.
2. Edit `pi/models.json`. Keep the order stable: existing models keep their
   positions, new ones append. Per model: `reasoning` from the `reasoning`
   label, `input` `["text","image"]` with the `vision` label else `["text"]`,
   zero cost (local and free), `contextWindow` from the listing, `maxTokens`
   from the output ceiling.
3. Update `pi/compaction.linux.json` if a ceiling changed.
4. Confirm `pi/settings.linux.json` still carries `lemonade/**` (and
   `synthetic/**` while it lives) in `enabledModels`.
5. Validate and apply:

```bash
jq -e . pi/models.json pi/compaction.linux.json >/dev/null
jq -r '.providers | to_entries[] | .key as $p | .value.models[].id | "\($p)/\(.)"' pi/models.json | sort | uniq -d
pi --list-models lemonade
pi --list-models synthetic
mise dot diff && mise dot apply
```

`pi --list-models` shows the context, max output, thinking, and image columns
Pi parsed. After editing this skill, `/reload` picks up the change.

6. Commit with the repo's style, for example
   `[pi] Retire the gufo provider; the catalog is lemonade-only`, naming what
   moved (added/dropped ids, ceiling or reserve changes) in the body. See the
   `commit` skill for the rest.

## Do not

- Do not invent a per-model output ceiling or price. The price is always
  zero; the ceiling is the server's load-time choice.
- Do not add a compat flag that is not verified against the live server.
- Do not resurrect the generator speculatively. Hand-editing is the design.