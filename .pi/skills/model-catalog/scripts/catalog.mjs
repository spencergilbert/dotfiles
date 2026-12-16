#!/usr/bin/env node
/**
 * Generate pi/models.json from live OpenAI-compatible catalogs.
 *
 * Usage:
 *   node scripts/catalog.mjs diff      # show what generate would change
 *   node scripts/catalog.mjs generate  # rewrite pi/models.json
 *   node scripts/catalog.mjs list      # generated models, one per line
 *   node scripts/catalog.mjs show <id> # raw catalog entry
 *
 * A stopped local provider needs an explicit choice:
 *   --outage   it is down temporarily; keep its existing entries
 *   --retired  it is gone; leave it out of the catalog
 *
 * Conventions cover the catalog fields; `overrides` below carries the manual
 * choices (names, local context/output limits, thinking maps). Edit those, not
 * pi/models.json.
 *
 * `generate` also writes pi/compaction.linux.json, deriving each props-driven
 * provider's compaction reserve override from the live server ceiling so it
 * tracks deployment swaps without hand edits.
 */

import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";

const SCRIPT_DIR = dirname(realpathSync(fileURLToPath(import.meta.url)));
const SKILL_DIR = resolve(SCRIPT_DIR, "..");
const REPO_ROOT = resolve(SKILL_DIR, "../../..");
const MODELS_JSON = resolve(REPO_ROOT, "pi/models.json");
const COMPACTION_JSON = resolve(REPO_ROOT, "pi/compaction.linux.json");
const SCHEMA = "https://pi.dev/schemas/models.schema.json";

const SYNTHETIC_OVERRIDES = {
  "hf:Qwen/Qwen3.8-27B": { name: "Qwen 3.8 27B" },
  "hf:openai/gpt-oss-120b": { name: "GPT-OSS 120B" },
};

const GUFO_OVERRIDES = {
  // title() cannot capitalize a unit suffix after a digit, so the convention
  // yields "35b a3b"; write it the way the upstream name is published instead.
  //
  // The listing omits reasoning and supported_reasoning_levels. Upstream
  // documents off, low, high, and xhigh, and the live server agrees: probing
  // a reasoning-heavy prompt shows reasoning_tokens scaling with effort
  // (44 at low, 109 at high, 137 at xhigh, 0 at off), while minimal,
  // medium, and max are accepted and quietly clamped onto a neighbor. Hide
  // those instead of offering a duplicate, and take upstream's sampling
  // recommendations for this base model: thinking mode by default, the
  // non-thinking set at off.
  "qwen4-35b-a3b": {
    name: "Qwen4 35B A3B",
    thinkingLevelMap: {
      off: "off",
      minimal: null,
      low: "low",
      medium: null,
      high: "high",
      xhigh: "xhigh",
    },
    samplingParams: {
      temperature: 1.0,
      top_p: 0.95,
      top_k: 20,
      min_p: 0.0,
      presence_penalty: 0.0,
      repetition_penalty: 1.0,
    },
    samplingParamsByThinkingLevel: {
      off: {
        temperature: 0.7,
        top_p: 0.8,
        top_k: 20,
        min_p: 0.0,
        presence_penalty: 1.5,
        repetition_penalty: 1.0,
      },
    },
  },
};

const PROVIDERS = [
  {
    name: "synthetic",
    baseUrl: "https://api.synthetic.new/openai/v1",
    api: "openai-completions",
    catalog: "https://api.synthetic.new/openai/v1/models",
    env: "SYNTHETIC_API_KEY",
    compat: {
      supportsStore: false,
      supportsDeveloperRole: false,
      supportsReasoningEffort: true,
      maxTokensField: "max_completion_tokens",
      supportsStrictMode: true,
    },
    adapt: adaptSynthetic,
    overrides: SYNTHETIC_OVERRIDES,
  },
  {
    name: "gufo",
    // A local server that starts and stops; an outage drops the provider from
    // the generated catalog instead of failing the whole refresh.
    optional: true,
    baseUrl: "http://lab-0.local:8080/v1",
    api: "openai-completions",
    // The endpoint ignores credentials; the dummy key only satisfies Pi's
    // provider shape.
    apiKey: "no-key",
    catalog: "http://lab-0.local:8080/v1/models",
    // The server root also serves a llama.cpp-style /props (not under /v1)
    // reporting the loaded deployment's generation defaults, including the
    // server's own max_tokens (n_predict) output ceiling; the /v1/models
    // listing does not. maxTokens comes from there, never from context_length:
    // input and output share the slot window.
    props: "http://lab-0.local:8080/props",
    // No compat block: the local server is a plain openai-completions endpoint
    // and Pi needs no compatibility flags, request-body overrides, or plugin
    // for it (the loom serving framework's docs are at
    // https://rocm.github.io/hrx-system/loom/serving/workflows/connect-model-clients/).
    // Verified against the live server: reasoning_effort drives the model's
    // prompt policies, tools are accepted with or without `strict` (it only
    // passes through to the model program, never constrains generation), and
    // unknown request fields are accepted as extensions.
    adapt: adaptGufo,
    overrides: GUFO_OVERRIDES,
  },
];

const title = (word) => word[0].toUpperCase() + word.slice(1);

function syntheticName(id) {
  if (id.startsWith("syn:")) {
    const [, size, modality] = id.split(":");
    return `${title(size)} ${title(modality)}`;
  }
  if (id.startsWith("infinite:")) {
    const [, size, modality] = id.split(":");
    return `Infinite ${title(size)} ${title(modality)}`;
  }
  return id.split("/").slice(1).join(" ").replaceAll("-", " ");
}

function gufoName(id) {
  return id.split("-").map(title).join(" ");
}

function perMtok(value) {
  const raw = String(value ?? "0").trim().replace(/^\$/, "");
  return Number((Number(raw) * 1_000_000).toFixed(10));
}

function thinkingMap(efforts) {
  if (!efforts.length) return null;
  const listed = new Set(efforts);
  const map = {};
  for (const level of ["off", "minimal", "low", "medium", "high"]) {
    if (level === "off") {
      map.off = listed.has("none") ? "none" : null;
    } else {
      map[level] = listed.has(level) ? level : null;
    }
  }
  // xhigh and max are opt-in: only offer them when the catalog lists them.
  for (const level of ["xhigh", "max"]) {
    if (listed.has(level)) map[level] = level;
  }
  return map;
}

function adaptSynthetic(model) {
  return {
    name: syntheticName(model.id),
    reasoning: (model.supported_features ?? []).includes("reasoning"),
    input: (model.input_modalities ?? []).filter(
      (modality) => modality === "text" || modality === "image",
    ),
    cost: {
      input: perMtok(model.pricing?.prompt),
      output: perMtok(model.pricing?.completion),
      cacheRead: perMtok(model.pricing?.input_cache_reads),
      cacheWrite: perMtok(model.pricing?.input_cache_writes),
    },
    contextWindow: model.context_length,
    maxTokens: model.max_output_length,
    thinkingLevelMap: thinkingMap(model.reasoning_parameters?.efforts ?? []),
  };
}

/**
 * gufo returns the single loaded model with its slot window and input
 * modalities, plus a reasoning flag and effort levels when the deployment
 * reports them, but no pricing: it is local and free. The effort levels drive
 * the thinking map the way Synthetic's do.
 */
function adaptGufo(model) {
  const input = (
    model.architecture?.input_modalities ??
    model.input_modalities ??
    []
  ).filter((modality) => modality === "text" || modality === "image");
  return {
    name: gufoName(model.id),
    reasoning: model.reasoning ?? true,
    input: input.length ? input : ["text"],
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    contextWindow: model.context_length,
    thinkingLevelMap: thinkingMap(model.supported_reasoning_levels ?? []),
  };
}

async function fetchJson(provider, url) {
  const headers = {
    Accept: "application/json",
    "User-Agent": "pi-model-catalog/1",
  };
  const token = provider.env ? process.env[provider.env] : undefined;
  if (token) headers.Authorization = `Bearer ${token}`;

  let response;
  try {
    response = await fetch(url, {
      headers,
      signal: AbortSignal.timeout(30_000),
    });
  } catch (cause) {
    throw new Error(`${provider.name}: ${url} is unreachable (${cause.message})`);
  }
  if (!response.ok) {
    throw new Error(
      `${provider.name}: ${url} returned ${response.status} ${response.statusText}`,
    );
  }
  return response.json();
}

async function fetchCatalog(provider) {
  const body = await fetchJson(provider, provider.catalog);
  if (!Array.isArray(body.data)) {
    throw new Error(`${provider.name}: response has no data array`);
  }
  return body.data;
}

/**
 * gufo's /props reports the deployment's generation defaults. The server's
 * own max_tokens (n_predict) is the output ceiling: input and output share
 * the slot window, so the ceiling must stay the server's, not the window.
 */
/**
 * The compaction reserve must cover one response's worth of output: compaction
 * only starts when free context drops below it, and input plus output share
 * the slot window. Derive it from the server's own ceiling rather than
 * tracking it by hand: round up to the next 50K, with a step of slack when the
 * ceiling already lands on one.
 */
function compactionReserveTokens(maxTokens) {
  const step = 50_000;
  const reserve = Math.ceil(maxTokens / step) * step;
  return reserve === maxTokens ? reserve + step : reserve;
}

async function fetchPropsMaxTokens(provider) {
  const props = await fetchJson(provider, provider.props);
  const params = props?.default_generation_settings?.params ?? {};
  const maxTokens = params.max_tokens ?? params.n_predict;
  if (!Number.isSafeInteger(maxTokens) || maxTokens <= 0) {
    throw new Error(
      `${provider.name}: ${provider.props} reports no usable default_generation_settings max_tokens`,
    );
  }
  return maxTokens;
}

function orderModels(provider, catalog, existing) {
  const byId = new Map(catalog.map((model) => [model.id, model]));
  const ordered = [];
  const seen = new Set();
  const add = (id) => {
    const model = byId.get(id);
    if (model && !seen.has(id)) {
      seen.add(id);
      ordered.push(model);
    }
  };

  // Keep the order a refresh already had; new ids land at the end in catalog
  // order so the generated diff stays small.
  for (const model of existing?.providers?.[provider.name]?.models ?? []) {
    add(model.id);
  }
  for (const model of catalog) add(model.id);
  return ordered;
}

function buildModel(provider, raw, propsMaxTokens) {
  const merged = {
    ...provider.defaults,
    ...(propsMaxTokens === undefined ? {} : { maxTokens: propsMaxTokens }),
    ...provider.adapt(raw),
    ...(provider.overrides?.[raw.id] ?? {}),
  };
  const model = {
    id: raw.id,
    name: merged.name,
    reasoning: merged.reasoning,
    input: merged.input,
    cost: merged.cost,
    contextWindow: merged.contextWindow,
    maxTokens: merged.maxTokens,
  };
  if (merged.thinkingLevelMap) model.thinkingLevelMap = merged.thinkingLevelMap;
  if (merged.samplingParams) model.samplingParams = merged.samplingParams;
  if (merged.samplingParamsByThinkingLevel) {
    model.samplingParamsByThinkingLevel = merged.samplingParamsByThinkingLevel;
  }

  for (const field of ["name", "input", "cost", "contextWindow", "maxTokens"]) {
    if (model[field] === undefined) {
      throw new Error(`${provider.name}/${raw.id}: missing ${field}`);
    }
  }
  return model;
}

function buildProvider(provider, catalog, existing, propsMaxTokens) {
  const ids = new Set(catalog.map((model) => model.id));
  for (const id of Object.keys(provider.overrides ?? {})) {
    if (!ids.has(id)) {
      console.warn(`${provider.name}: override for ${id} is no longer in the catalog`);
    }
  }

  const document = {
    baseUrl: provider.baseUrl,
    api: provider.api,
  };
  if (provider.apiKey) document.apiKey = provider.apiKey;
  if (provider.compat) document.compat = provider.compat;
  document.models = orderModels(provider, catalog, existing).map((raw) =>
    buildModel(provider, raw, propsMaxTokens),
  );
  return document;
}

async function buildDocument(existing, policy) {
  const providers = {};
  const unavailable = [];
  // Derived compaction overrides, keyed `provider/modelId`. undefined means
  // "leave the generated fragment alone": kept-outage blocks already match
  // the fragment on disk. An object, possibly empty, is what generate writes.
  let compactionOverrides;
  for (const provider of PROVIDERS) {
    let catalog;
    let propsMaxTokens;
    try {
      catalog = await fetchCatalog(provider);
      // An empty local listing is a server with nothing loaded, not a catalog
      // of zero models; treat it like an outage so it can never blank the
      // provider in pi/models.json.
      if (catalog.length === 0) {
        throw new Error(
          `${provider.name}: ${provider.catalog} returned no models (nothing loaded)`,
        );
      }
      // A deployment that answers the listing but not /props is not a usable
      // gufo: without its max_tokens the provider default would be invented.
      if (provider.props) {
        propsMaxTokens = await fetchPropsMaxTokens(provider);
      }
    } catch (error) {
      if (!provider.optional) throw error;
      unavailable.push({ provider, error });
      continue;
    }
    providers[provider.name] = buildProvider(
      provider,
      catalog,
      existing,
      propsMaxTokens,
    );
    if (propsMaxTokens !== undefined) {
      compactionOverrides ??= {};
      for (const model of catalog) {
        compactionOverrides[`${provider.name}/${model.id}`] = {
          reserveTokens: compactionReserveTokens(propsMaxTokens),
        };
      }
    }
  }

  if (unavailable.length && !policy) {
    const details = unavailable.map(({ error }) => error.message).join("; ");
    throw new Error(
      `${details}. Ask whether this is a temporary outage or the provider is retired, then re-run with --outage or --retired.`,
    );
  }

  for (const { provider, error } of unavailable) {
    if (policy === "retired") {
      // The retired provider's overrides go away with it; generate still needs
      // a fragment to write (the mise entry requires the source to exist).
      compactionOverrides ??= {};
      console.warn(`${error.message}; leaving ${provider.name} out (retired)`);
      continue;
    }
    const previous = existing?.providers?.[provider.name];
    if (!previous) {
      throw new Error(
        `${error.message}, and pi/models.json has no ${provider.name} entries to keep. Wait for the server, restore the last-known block, or re-run with --retired if it is gone.`,
      );
    }
    console.warn(
      `${error.message}; keeping ${previous.models.length} existing ${provider.name} models (temporary outage)`,
    );
    providers[provider.name] = previous;
    // The kept block matches the fragment already on disk; leave it be.
    console.warn(
      `pi/compaction.linux.json left as-is to match the kept ${provider.name} block`,
    );
  }

  // Kept blocks are attached after the loop, so order the document by the
  // provider list rather than by which endpoints answered.
  const ordered = {};
  for (const provider of PROVIDERS) {
    if (providers[provider.name]) ordered[provider.name] = providers[provider.name];
  }
  return { document: { $schema: SCHEMA, providers: ordered }, compactionOverrides };
}

function render(document) {
  return `${JSON.stringify(document, null, 2)}\n`;
}

function countModels(document) {
  return Object.values(document.providers).reduce(
    (total, provider) => total + provider.models.length,
    0,
  );
}

function readCurrent() {
  try {
    return JSON.parse(readFileSync(MODELS_JSON, "utf8"));
  } catch {
    return undefined;
  }
}

function showDiff(expected, current) {
  if (current && isDeepStrictEqual(expected, current)) {
    console.log(
      `in sync: ${countModels(expected)} models across ${Object.keys(expected.providers).length} providers`,
    );
    return 0;
  }

  const dir = mkdtempSync(join(tmpdir(), "pi-models-"));
  const generated = join(dir, "models.json");
  writeFileSync(generated, render(expected));
  const result = spawnSync(
    "git",
    ["diff", "--no-color", "--no-index", "--", "pi/models.json", generated],
    { encoding: "utf8", cwd: REPO_ROOT },
  );
  rmSync(dir, { recursive: true, force: true });
  if (result.error) throw result.error;
  const output = (result.stdout ?? "")
    .replaceAll(`b${generated}`, "b/pi/models.json (generated)")
    .replaceAll(generated, "pi/models.json (generated)");
  process.stdout.write(output);
  if (!result.stdout) console.log("pi/models.json is stale; run generate");
  return 1;
}

function generate(document) {
  writeFileSync(MODELS_JSON, render(document));
  console.log(
    `wrote pi/models.json: ${countModels(document)} models across ${Object.keys(document.providers).length} providers`,
  );
}

function list(document) {
  console.log(
    ["provider", "id", "name", "context", "max-out", "input", "$/Mtok", "thinking"].join(
      "\t",
    ),
  );
  for (const [providerName, provider] of Object.entries(document.providers)) {
    for (const model of provider.models) {
      const price =
        model.cost.input === 0
          ? "free"
          : `${model.cost.input}/${model.cost.output}`;
      const thinking = model.thinkingLevelMap
        ? Object.entries(model.thinkingLevelMap)
            .filter(([, value]) => value)
            .map(([level]) => level)
            .join(",")
        : "-";
      console.log(
        [
          providerName,
          model.id,
          model.name,
          model.contextWindow,
          model.maxTokens,
          model.input.join("+"),
          price,
          thinking,
        ].join("\t"),
      );
    }
  }
}

async function show(id) {
  for (const provider of PROVIDERS) {
    let catalog;
    try {
      catalog = await fetchCatalog(provider);
    } catch (error) {
      if (!provider.optional) throw error;
      console.warn(`${error.message}; skipping`);
      continue;
    }
    const model = catalog.find(
      (candidate) =>
        candidate.id === id || `${provider.name}/${candidate.id}` === id,
    );
    if (model) {
      console.log(JSON.stringify(model, null, 2));
      return 0;
    }
  }
  console.error(`${id} is not in any catalog`);
  return 1;
}

function usage() {
  console.log(`Usage: node scripts/catalog.mjs [diff|generate|list] [--outage|--retired]
       node scripts/catalog.mjs show <id>

  diff      show what generate would change (default)
  generate  rewrite pi/models.json from the live catalogs
  list      print the generated catalog
  show <id> print one raw catalog entry

  --outage   the stopped local provider is down temporarily; keep its entries
  --retired  the stopped local provider is gone; leave it out

  A stopped or empty local provider needs one of the two. Ask whether it is
  down temporarily (--outage) or retired (--retired); never guess from the
  failure alone.`);
}

const POLICIES = {
  "--outage": "outage",
  "--retired": "retired",
};

function parseArgs(argv) {
  const args = [];
  let policy;
  for (const arg of argv) {
    const candidate = POLICIES[arg];
    if (!candidate) {
      args.push(arg);
    } else if (policy && policy !== candidate) {
      throw new Error("--outage and --retired are exclusive");
    } else {
      policy = candidate;
    }
  }
  return { args, policy };
}

async function main() {
  const { args: argv, policy } = parseArgs(process.argv.slice(2));
  const [command = "diff", ...args] = argv;
  if (command === "-h" || command === "--help" || command === "help") {
    usage();
    return 0;
  }
  if (command === "show") {
    if (!args[0]) {
      usage();
      return 1;
    }
    return show(args[0]);
  }

  const current = readCurrent();
  const { document, compactionOverrides } = await buildDocument(current, policy);
  switch (command) {
    case "diff":
      return showDiff(document, current);
    case "generate":
      generate(document);
      if (compactionOverrides !== undefined) {
        writeFileSync(
          COMPACTION_JSON,
          render({ compaction: { modelOverrides: compactionOverrides } }),
        );
        console.log(
          `wrote pi/compaction.linux.json: ${Object.keys(compactionOverrides).length} model override(s)`,
        );
      }
      return 0;
    case "list":
      list(document);
      return 0;
    default:
      usage();
      return 1;
  }
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (error) => {
    console.error(error.message ?? error);
    process.exitCode = 1;
  },
);
