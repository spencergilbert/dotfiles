---
name: model-catalog
description: Generate pi/models.json from the live Synthetic and Lemonade catalogs. Use when a provider adds, drops, renames, or reprices a model, when local Lemonade serving changes, or when /model shows a stale or missing model.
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
  `defaultModel`. Keep `synthetic/**` and `lemonade/*`, and drop providers that
  no longer exist. The settings file is merged into
  `~/.config/pi/settings.json`, so run `mise dot apply` after editing it.

The retired `gufo` provider is not part of the catalog. Lemonade serves its
Qwen3.8 model as `Qwen3.8-27B-Gufo`.

## Sources

- **Synthetic** — `https://api.synthetic.new/openai/v1/models`
  ([reference](https://dev.synthetic.new/docs/openai/models)). Public; the
  script sends `SYNTHETIC_API_KEY` only when it is set. Returns `syn:*` aliases,
  `infinite:*` aliases, and concrete `hf:` models with pricing, context, input
  modalities, and reasoning efforts.
- **Lemonade** — `http://desktop:13305/v1/models`. Local, no key. Returns the
  `user.default` router plus the downloaded models, with loaded context, model
  ceiling, and labels (`vision`, `reasoning`, ...).

Everything the endpoint returns is included; there is no skip list.
`infinite:*` is populated like any other alias (using it may still need
Infinite mode). `pi update --models` is unrelated: it refreshes Pi's bundled
catalog, not this file.

## Commands

Run from the skill directory:

```bash
node scripts/catalog.mjs diff          # current vs generated; exit 1 when stale
node scripts/catalog.mjs generate      # rewrite pi/models.json
node scripts/catalog.mjs list          # generated models, one per line
node scripts/catalog.mjs show <id>     # raw catalog entry
```

`diff` prints a git diff against the generated file. `show` accepts either the
bare id or `provider/id`.

## Conventions

- **Order.** Existing order is kept; new models append in catalog order.
  `first` hoists an id (Lemonade's router). This keeps refresh diffs small.
- **Synthetic names.** `syn:*` becomes `Large Text`/`Small Vision`; `infinite:*`
  becomes `Infinite Small Vision`; `hf:owner/Model-Name` uses the last segment
  with hyphens as spaces. Overrides cover `GPT-OSS 120B`, `Qwen 3.8 27B`, and
  dropping DeepSeek's `-1017` suffix.
- **Lemonade names.** Strip `-GGUF` and turn hyphens into spaces. Overrides
  cover the router and the `Qwen3.6`/`Qwen3.8` labels.
- **Synthetic fields.** `input_modalities` → `input`, pricing per token →
  dollars per million (`$0.0000006` → `0.6`), `context_length` →
  `contextWindow`, `max_output_length` → `maxTokens`, `supported_features`
  containing `reasoning` → `reasoning: true`.
- **Thinking map.** Map each catalog effort to itself, map `none` to `off`, and
  pin every unlisted level from `off` through `high` to `null`. Include `xhigh`
  and `max` only when the catalog lists them; they are opt-in. Synthetic accepts
  levels it does not list, so this only trims the `/thinking` cycle.
- **Lemonade fields.** `vision` label → image input; costs are zero;
  `context_length` is the effective runtime window and the one to use
  (`max_context_window` is only the model's training ceiling). If a model should
  serve more context, change its load options on the Lemonade server and
  regenerate; do not raise `contextWindow` in the script. The endpoint has no
  max-output field, so 16384 is the default. `reasoning` label → thinking
  support, with `thinkingLevelMap` defaulting to `off: none`; Inkling carries the
  full map. Labels are per **recipe**, so the same base model can gain or lose
  `reasoning` between builds: overrides keep `user.default` (a router that can
  serve thinking models) and `Qwen3.6-35B-A3B-MTP-GGUF` (whose rocmfpx sibling
  is labeled) thinking-capable. Trust the checkpoint over the label when they
  disagree, and correct it in an override rather than dropping the label mapping.
- **Provider `compat`** stays with the provider definition. It describes the
  endpoint, not a model.

## Decision models are not in this catalog

Lemonade labels its native decision models (`Julia-1-GGUF`, `Laya-GGUF`, and any
`Kev`/`lev`/`OpenJev` download) with `classification` and `systemone`. They are
not chat models and are **not** part of `pi/models.json`: the file's schema has
no `type` discriminant and its model entries always become chat models, so a
`classifiers` block there is inert (pi issues #12140 and #10791, both closed as
not planned).

The pi-pkg `lemonade-classifiers` extension registers them instead, discovering
`systemone`-labelled models from `GET /v1/models` at extension load and
delegating classification to Pi's `typesafe-system-one` transport. The generator
only keeps them out of the chat provider; it prints a line per skipped model.

Consequences for this skill:

- Nothing to regenerate when a decision model is added, loaded, or unloaded.
- The extension discovers at startup, so restart Pi after changing Lemonade's
  decision models. It registers nothing when Lemonade is unreachable.
- `LFM2.5-Encoder-350M-Prompt-Router-ONNX` carries `classification` without
  `systemone`; `/v1/systemone` rejects it, so it is skipped everywhere.
- `scripts/catalog.mjs show` still works for these ids, since they are in the
  raw Lemonade catalog.

## Refresh

1. Run `node scripts/catalog.mjs diff` and read the diff.
2. If a new or renamed model needs a non-conventional name, local context, or
   output limit, add it to that provider's `overrides` in the script.
3. Run `generate`, then `git diff pi/models.json`. It should contain only the
   expected catalog changes.
4. Confirm settings: `synthetic/**`, `lemonade/*`, no `gufo/*` or other retired
   provider entries. Update `defaultProvider`/`defaultModel` only when the
   default disappeared or you mean to change it.
5. Validate and apply:

```bash
jq -e . pi/models.json >/dev/null
jq -r '.providers[].models[].id' pi/models.json | sort | uniq -d
pi --list-models synthetic
pi --list-models lemonade
mise dot diff
mise dot apply
```

`pi --list-models` shows the context, max output, thinking, and image columns Pi
parsed. After editing this skill, `/reload` picks up the change.

6. Commit with the repo's style, for example
   `[pi] Refresh the model catalog: Lemonade replaces gufo`, naming what moved
   (new/dropped/renamed ids, old → new pricing or context, alias retargets) in
   the body. See the `commit` skill for the rest.

## Do not

- Do not hand-edit `pi/models.json`. Add an override to the script and
  regenerate; the next refresh would erase a direct edit.
- Do not "simplify" `synthetic/**` to `synthetic/*`. `enabledModels` matches
  `provider/modelId` with minimatch and `*` does not cross `/`; it would match
  the `syn:` aliases but silently drop every `synthetic/hf:owner/model` from
  `/model` and Ctrl+P.
- Do not use `max_context_window` for Lemonade's `contextWindow`; the effective
  runtime window is what requests are limited to. Raise the server's load
  options instead.
- Do not re-add `gufo`; Lemonade's `Qwen3.8-27B-Gufo` is the replacement.
