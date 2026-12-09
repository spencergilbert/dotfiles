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
  `defaultModel`. Keep `synthetic/**` and `gufo/**`, and drop
  providers that no longer exist. The settings file is merged into
  `~/.config/pi/settings.json`, so run `mise dot apply` after editing it.

`gufo` on `desktop:8080` is a local OpenAI-compatible server; it serves
whatever checkpoint is loaded (`qwen4-35b-a3b-uncensored` today), and its
model id carries no provider suffix. Deployments are swapped often: an old id
vanishing alongside a new one is a retirement plus an addition, so drop the
old entry rather than repointing it. While it loads a checkpoint the endpoint
answers 503 with a `Loading model` error, which the script sees as
unreachable: wait for it to finish instead of choosing `--outage`.

## Sources

- **Synthetic** — `https://api.synthetic.new/openai/v1/models`
  ([reference](https://dev.synthetic.new/docs/openai/models)). Public; the
  script sends `SYNTHETIC_API_KEY` only when it is set. Returns `syn:*` aliases,
  `infinite:*` aliases, and concrete `hf:` models with pricing, context, input
  modalities, and reasoning efforts.
- **gufo** — `http://desktop:8080/v1/models`. Local, no key. The current
  deployment lists only the id, owner, slot window, and input modalities;
  earlier ones also reported `reasoning`, `supported_reasoning_levels`, and
  `limits.max_output_tokens`. Chat completions only, no `/v1/responses`.
  `adaptGufo` maps the effort levels; costs are zero. It is a plain
  OpenAI-compatible endpoint: [upstream](https://rocm.github.io/hrx-system/loom/serving/workflows/connect-model-clients/)
  states Pi needs no compatibility flags, request-body overrides, or client
  plugin for it, and the live server confirms that, so gufo carries **no
  `compat` block**.

Everything the endpoint returns is included; there is no skip list.
`infinite:*` is populated like any other alias (using it may still need
Infinite mode). `pi update --models` is unrelated: it refreshes Pi's bundled
catalog, not this file.

gufo is `optional`; Synthetic is not. When a local server is
unreachable **or answers with an empty listing** (up but nothing loaded),
`diff`, `generate`, and `list` stop with the endpoint and no decision: a
stopped server looks the same whether it is rebooting or retired. A
*different* server answering on the old port is a retirement plus an addition,
not a rename: drop the old entry instead of repointing it. **Ask the user
which happened**, then re-run with one of:

- `--outage` — a temporary outage. The provider's existing block in
  `pi/models.json` is kept as-is while the rest refreshes. This fails when
  there is no existing block to keep, so restore it from git (or wait for the
  server) rather than letting the provider silently disappear.
- `--retired` — the provider is retired. It is left out of the generated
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

`diff`, `generate`, and `list` accept `--outage` or `--retired` for a stopped
local provider (see above). `diff` prints a
git diff against the generated file. `show` accepts either the bare id or
`provider/id` and skips an unreachable local provider instead of failing.

## Conventions

- **Order.** Existing order is kept; new models append in catalog order. This
  keeps refresh diffs small.
- **Synthetic names.** `syn:*` becomes `Large Text`/`Small Vision`; `infinite:*`
  becomes `Infinite Small Vision`; `hf:owner/Model-Name` uses the last segment
  with hyphens as spaces. Overrides cover `GPT-OSS 120B`, `Qwen 3.8 27B`, and
  dropping DeepSeek's `-1017` suffix.
- **gufo names.** Split on hyphens, capitalize each word, and join
  with spaces (`inkling-2-mini` → `Inkling 2 Mini`). Overrides cover the units
  `title()` cannot capitalize after a digit (`qwen4-35b-a3b-uncensored` →
  `Qwen4 35B A3B Uncensored`).
  Add one only for a non-conventional name or a value the conventions cannot
  express.
- **Synthetic fields.** `input_modalities` → `input`, pricing per token →
  dollars per million (`$0.0000006` → `0.6`), `context_length` →
  `contextWindow`, `max_output_length` → `maxTokens`, `supported_features`
  containing `reasoning` → `reasoning: true`.
- **Thinking map.** Map each catalog effort to itself, map `none` to `off`, and
  pin every unlisted level from `off` through `high` to `null`. Include `xhigh`
  and `max` only when the catalog (or the model's own docs) lists them; they are
  opt-in. Synthetic accepts levels it does not list, so this only trims the
  `/thinking` cycle. gufo's documented levels are `off`, `low`, `high`, and
  `xhigh`: it also accepts `minimal`, `medium`, and `max`, but quietly clamps
  them onto a neighbor, so hide those instead of offering a duplicate.
- **gufo fields.** Costs are zero because the server is local and free;
  `reasoning` and the thinking map come from the listing instead of being
  pinned: `none` becomes `off`, and only the levels gufo lists are offered.
  When the listing omits `reasoning` and `supported_reasoning_levels` for a
  deployment, probe it the way the no-knob check below describes. If the
  levels change the output, override the model with an explicit
  `thinkingLevelMap` (`qwen4-35b-a3b-uncensored` does) instead of advertising
  no thinking at all; if nothing changes, override `reasoning: false`.
  `maxTokens` stays at the provider default of 16384 because input has to fit in
  the rest of the slot window.
- **gufo sampling.** When upstream documents recommended sampling, put the
  thinking-mode set in `samplingParams` and the non-thinking set under
  `samplingParamsByThinkingLevel.off`. Only `qwen4-35b-a3b-uncensored` sets them
  today, in its override; they are model facts, so they do not go in
  `defaults`.
- **No-knob models.** An entry that publishes `reasoning: true` with
  `supported_reasoning_levels: null` is not "unknown" but "no knob", so
  override it to `reasoning: false` and Pi stops offering a `/thinking` cycle
  the server ignores. Verify before deciding either way: some models document
  `low`/`medium`/`high`/`xhigh` upstream while the server wires no level
  policies for the id, so the field is accepted and silently discarded. Send
  two identical requests that differ only in `reasoning_effort`; byte-identical
  output means no knob, and output that changes means the levels work and
  should be mapped even though the listing omits them. There is no override of
  this shape today; add one for the id that publishes it, and drop it once
  gufo reports levels.
- **Provider `compat`** stays with the provider definition. It describes the
  endpoint, not a model, and it is only for *verified* deviations from the
  standard OpenAI request shape. gufo has none, so it has no `compat` block;
  adding one there is an invented option, not a fix.

## Refresh

1. Run `node scripts/catalog.mjs diff` and read the diff. If a local provider
   is unreachable it exits with the outage/retired choice: ask the user before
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
jq -r '.providers | to_entries[] | .key as $p | .value.models[].id | "\($p)/\(.)"' pi/models.json | sort | uniq -d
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
  neither as such. Keep the provider default rather than inventing a per-model
  value.
- Do not copy gufo's `context_length` (the whole slot window) into `maxTokens`;
  input plus output share that window, so keep the 16384 reserve. Upstream's
  connection snippet copies the window figure into `maxTokens`, which leaves
  nothing for input.
- Do not give `gufo` a `compat` block. Pi's defaults work against it as-is
  (`reasoning_effort` selects the model's prompt policies; `strict` on tools
  only passes through to the model program and never constrains generation).
