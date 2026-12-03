---
name: model-catalog
description: Generate pi/models.json from the live Synthetic and gufo catalogs. Use when a provider adds, drops, renames, or reprices a model, when local gufo serving changes, or when /model shows a stale or missing model.
---

# Model catalog

`pi/models.json` is generated, not hand-edited. `scripts/catalog.mjs` owns the
provider endpoints, the conventions, and the manual overrides; `generate`
writes the whole file. When a value is wrong, change the script and regenerate.

## What to touch

- `pi/skills/model-catalog/scripts/catalog.mjs` — provider definitions,
  conventions, and per-model `overrides`.
- `pi/models.json` — the generated output. It is symlinked into
  `~/.config/pi/models.json`, so opening `/model` reloads it.
- `pi/settings.linux.json` — `enabledModels`, `defaultProvider`, and
  `defaultModel`. Keep `synthetic/**` and `gufo/**`, and drop providers that
  no longer exist. The settings file is merged into
  `~/.config/pi/settings.json`, so run `mise dot apply` after editing it.

`gufo` is the local llama.cpp endpoint on `desktop:8080`. It serves a single
Qwen checkpoint, currently `qwen3.8-flash-next`; its ids carry no `-Gufo`
suffix.

## Sources

- **Synthetic** — `https://api.synthetic.new/openai/v1/models`
  ([reference](https://dev.synthetic.new/docs/openai/models)). Public; the
  script sends `SYNTHETIC_API_KEY` only when it is set. Returns `syn:*` aliases,
  `infinite:*` aliases, and concrete `hf:` models with pricing, context, input
  modalities, and reasoning efforts.
- **gufo** — `http://desktop:8080/v1/models`. Local, no key. A llama.cpp server,
  so it returns only the loaded model, its `context_length` (the server's
  per-slot window), and `architecture.input_modalities`. No pricing, reasoning,
  or output ceiling: `adaptGufo` and the provider `defaults` supply those.

Everything the endpoint returns is included; there is no skip list.
`infinite:*` is populated like any other alias (using it may still need
Infinite mode). `pi update --models` is unrelated: it refreshes Pi's bundled
catalog, not this file.

gufo is `optional`; Synthetic is not. When the local server is unreachable
**or answers with an empty listing** (up but nothing loaded), `diff`,
`generate`, and `list` stop with the endpoint and no decision: a stopped
server looks the same whether it is rebooting or retired. **Ask the user
which it is**, then re-run with one of:

- `--keep-unreachable` — temporary outage. The provider's existing block in
  `pi/models.json` is kept as-is while the rest refreshes. This fails when
  there is no existing block to keep, so restore it from git (or wait for the
  server) rather than letting the provider silently disappear.
- `--drop-unreachable` — provider retired. It is left out of the generated
  file. Remove its `enabledModels` pattern too, and once it is confirmed gone,
  delete its `PROVIDERS` entry and helpers from the script and its section
  from this skill so future refreshes stop asking.

Never pick a flag without asking: the failed or empty listing alone cannot
distinguish an outage from a retirement. A broken Synthetic catalog aborts
regardless and is never dropped.

## Commands

Run from the skill directory:

```bash
node scripts/catalog.mjs diff          # current vs generated; exit 1 when stale
node scripts/catalog.mjs generate      # rewrite pi/models.json
node scripts/catalog.mjs list          # generated models, one per line
node scripts/catalog.mjs show <id>     # raw catalog entry
```

`diff`, `generate`, and `list` accept `--keep-unreachable` or
`--drop-unreachable` for a stopped local provider (see above). `diff` prints a
git diff against the generated file. `show` accepts either the bare id or
`provider/id` and skips an unreachable local provider instead of failing.

## Conventions

- **Order.** Existing order is kept; new models append in catalog order. This
  keeps refresh diffs small.
- **Synthetic names.** `syn:*` becomes `Large Text`/`Small Vision`; `infinite:*`
  becomes `Infinite Small Vision`; `hf:owner/Model-Name` uses the last segment
  with hyphens as spaces. Overrides cover `GPT-OSS 120B`, `Qwen 3.8 27B`, and
  dropping DeepSeek's `-1017` suffix.
- **gufo names.** Split on hyphens, capitalize each word, and join with spaces
  (`qwen3.8-flash-next` → `Qwen3.8 Flash Next`). No overrides needed.
- **Synthetic fields.** `input_modalities` → `input`, pricing per token →
  dollars per million (`$0.0000006` → `0.6`), `context_length` →
  `contextWindow`, `max_output_length` → `maxTokens`, `supported_features`
  containing `reasoning` → `reasoning: true`.
- **Thinking map.** Map each catalog effort to itself, map `none` to `off`, and
  pin every unlisted level from `off` through `high` to `null`. Include `xhigh`
  and `max` only when the catalog lists them; they are opt-in. Synthetic accepts
  levels it does not list, so this only trims the `/thinking` cycle.
- **gufo fields.** Costs are zero and `reasoning` is on, since the Qwen
  checkpoint always thinks. `maxTokens` defaults to 16384 and
  `thinkingLevelMap` hides the levels Qwen's template collapses (`minimal`,
  `high`, `max`), leaving the four that render distinct prompts. The provider
  `compat` states only `supportsStrictMode`; the endpoint otherwise matches
  OpenAI.
- **Provider `compat`** stays with the provider definition. It describes the
  endpoint, not a model.

## Refresh

1. Run `node scripts/catalog.mjs diff` and read the diff. If a local provider
   is unreachable it exits with the keep/drop choice: ask the user before
   going further.
2. If a new or renamed model needs a non-conventional name, local context, or
   output limit, add it to that provider's `overrides` in the script.
3. Run `generate` with the same flag, then `git diff pi/models.json`. It
   should contain only the expected catalog changes.
4. Confirm settings: `synthetic/**` and `gufo/**`. Update
   `defaultProvider`/`defaultModel` only when the default disappeared or you
   mean to change it.
5. Validate and apply:

```bash
jq -e . pi/models.json >/dev/null
jq -r '.providers[].models[].id' pi/models.json | sort | uniq -d
pi --list-models synthetic
pi --list-models gufo
mise dot diff
mise dot apply
```

`pi --list-models` shows the context, max output, thinking, and image columns Pi
parsed. After editing this skill, `/reload` picks up the change.

6. Commit with the repo's style, for example
   `[pi] Refresh the model catalog: Synthetic adds GPT-OSS 120B`, naming what moved
   (new/dropped/renamed ids, old → new pricing or context, alias retargets) in
   the body. See the `commit` skill for the rest.

## Do not

- Do not hand-edit `pi/models.json`. Add an override to the script and
  regenerate; the next refresh would erase a direct edit.
- Do not "simplify" `synthetic/**` to `synthetic/*`. `enabledModels` matches
  `provider/modelId` with minimatch and `*` does not cross `/`; it would match
  the `syn:` aliases but silently drop every `synthetic/hf:owner/model` from
  `/model` and Ctrl+P.
- Do not give `gufo` an output ceiling or price from the endpoint; it reports
  neither. Keep the provider defaults rather than inventing per-model values.
