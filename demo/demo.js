// Page side of the browser demo. The engine runs in worker.js; this file only drives the form.
import { initThemeToggle } from "../theme.js";

const $ = (id) => document.getElementById(id);
const NO_WEBGPU =
  "This browser does not offer WebGPU. Use a browser with WebGPU enabled, for example a current Chrome or Edge on a desktop.";
const NO_ADAPTER =
  "WebGPU is present, but the browser found no usable GPU. Check that hardware acceleration is turned on in the browser settings.";
const LOAD_LABELS = { selfTest: "Run self-test", files: "Load folder", url: "Download 6.0 GB and load" };
// Engine.clearCache() deletes the Cache API caches with this prefix; other sites on the origin keep theirs.
const CACHE_PREFIX = "lb2-";
// The options the engine requests its adapter with, so that the page describes the same GPU.
const ADAPTER_OPTIONS = { powerPreference: "high-performance" };

let worker = null;
let loading = false;
let generating = false;
let clearing = false;
let loaded = false;
let selfTest = false;
// Name of the adapter the page found, shown when the engine cannot name its adapter.
let adapterName = null;
// Counts load() calls and cancellations; a load() that waited for its adapter goes on only if no other began.
let loadTicket = 0;

function setError(message) {
  $("error").textContent = message || "";
  $("error").hidden = !message;
}

// Screen readers read every change of a live region, so the live copy gets only the phase of a status
// ("Downloading weights", not each of its percentages).
function announce(id, text) {
  const phase = text.replace(/(:| \().*$/, "");
  if ($(id).textContent !== phase) {
    $(id).textContent = phase;
  }
}

function setStatus(text) {
  $("status").textContent = text;
  announce("status-live", text);
}

function setGenStatus(text) {
  $("gen-status").textContent = text;
  announce("gen-status-live", text);
}

// done === null hides the bar; total 0 shows it without a value (indeterminate).
function setBar(bar, done, total) {
  if (done === null) {
    bar.hidden = true;
    return;
  }
  bar.hidden = false;
  if (Number.isFinite(total) && total > 0) {
    bar.max = total;
    bar.value = Math.min(done, total);
  } else {
    bar.removeAttribute("value");
  }
}

function refresh() {
  const busy = loading || generating || clearing;
  $("load").disabled = busy || !navigator.gpu;
  $("unload").disabled = generating || clearing || !(loaded || loading);
  $("clear-cache").disabled = busy;
  $("generate").disabled = busy || !loaded;
  $("stop").disabled = !generating;
  for (const el of $("source-form").querySelectorAll("input")) {
    el.disabled = busy;
  }
}

function sourceKind() {
  return document.querySelector('input[name="source"]:checked').value;
}

function showSourceFields() {
  const kind = sourceKind();
  for (const field of document.querySelectorAll(".demo-field")) {
    field.hidden = field.dataset.for !== kind;
  }
  $("load").textContent = LOAD_LABELS[kind];
}

function selectedSource() {
  const kind = sourceKind();
  if (kind === "selfTest") {
    return { selfTest: true };
  }
  if (kind === "files") {
    // The browser lists subfolders too. An export has none, and their files can have the same names.
    const files = [...$("folder").files].filter((file) => file.webkitRelativePath.split("/").length <= 2);
    if (files.length === 0) {
      throw new Error("Pick the folder of an lb2 export first.");
    }
    return { files };
  }
  let url;
  try {
    url = new URL($("url").value.trim());
  } catch {
    throw new Error("Enter the full http or https address of an lb2 export folder.");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error("Enter the full http or https address of an lb2 export folder.");
  }
  if (!url.pathname.endsWith("/")) {
    url.pathname += "/";
  }
  return { url: url.href };
}

async function refreshCacheButton() {
  let cached = false;
  if ("caches" in self) {
    try {
      cached = (await caches.keys()).some((name) => name.startsWith(CACHE_PREFIX));
    } catch {
      cached = false;
    }
  }
  $("clear-cache").hidden = !cached;
}

function formatBytes(n) {
  if (!Number.isFinite(n)) return "unknown";
  return n >= 2 ** 30 ? `${(n / 2 ** 30).toFixed(2)} GiB` : `${(n / 2 ** 20).toFixed(1)} MiB`;
}

// WebGL renderers that name no GPU: the masked name of Chrome and Safari, and Firefox with resistFingerprinting.
const GENERIC_RENDERERS = new Set(["WebKit WebGL", "Mozilla"]);

// Renderer string of a WebGL context. Firefox reports a similar, more common model ending in "or similar".
function webglRenderer() {
  try {
    const gl = document.createElement("canvas").getContext("webgl", ADAPTER_OPTIONS);
    if (!gl) return null;
    let name = gl.getParameter(gl.RENDERER);
    // Firefox returns the same name for both and warns that the extension is deprecated, so it is asked only here.
    if (GENERIC_RENDERERS.has(name)) {
      const debug = gl.getExtension("WEBGL_debug_renderer_info");
      name = debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : null;
    }
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return typeof name === "string" && name && !GENERIC_RENDERERS.has(name) ? name : null;
  } catch {
    return null;
  }
}

// Chrome reports vendor and architecture, and a description only behind a flag. Other browsers, Brave among
// them, can leave every field empty; then only WebGL may still name the GPU.
function describeAdapter(info) {
  const name = info?.description || [info?.vendor, info?.architecture, info?.device].filter(Boolean).join(" ");
  if (name) return name;
  const renderer = webglRenderer();
  return renderer ? `${renderer} (WebGL renderer)` : null;
}

function showInfo(info) {
  const rows = [
    ["GPU adapter", info.adapter || adapterName || "not reported by this browser"],
    ["GPU memory in use", formatBytes(info.gpuBytes)],
    ["Context limit", `${Number(info.maxContext).toLocaleString("en-US")} tokens (prompt and output together)`],
  ];
  const list = $("info");
  list.replaceChildren(
    ...rows.flatMap(([term, value]) => {
      const dt = document.createElement("dt");
      const dd = document.createElement("dd");
      dt.textContent = term;
      dd.textContent = value;
      return [dt, dd];
    }),
  );
  list.hidden = false;
  // Why a model loaded from a URL is not kept in the cache, if it is not.
  $("cache-note").textContent = info.cacheNote ?? "";
  $("cache-note").hidden = !info.cacheNote;
  if (Number.isFinite(info.maxContext)) {
    $("max-new").max = String(info.maxContext);
  }
}

function startWorker() {
  // ?engine=NAME selects another engine module (tests use a stub); see worker.js.
  const url = new URL("worker.js", import.meta.url);
  const engine = new URL(location.href).searchParams.get("engine");
  if (engine) {
    url.searchParams.set("engine", engine);
  }
  const started = new Worker(url, { type: "module" });
  worker = started;
  worker.onmessage = ({ data }) => onWorkerMessage(data);
  // An error outside of a call is a crash of the engine. Its promises never settle after that.
  worker.onerror = (event) => {
    event.preventDefault();
    // Unlike messages, an error can still arrive after terminate().
    if (worker !== started) return;
    loaded = false;
    fail(`The engine stopped with an internal error (${event.message || "no details"}). Load the model again.`);
  };
}

function stopWorker() {
  worker?.terminate();
  worker = null;
  loaded = false;
  $("info").hidden = true;
  $("cache-note").hidden = true;
}

function fail(message) {
  const wasGenerating = generating;
  loading = false;
  generating = false;
  clearing = false;
  setBar($("progress"), null);
  setBar($("gen-progress"), null);
  setError(message);
  if (!loaded) {
    stopWorker();
  }
  setStatus(loaded ? "Ready." : "Nothing loaded.");
  if (wasGenerating) {
    setGenStatus("Generation failed.");
  }
  refreshCacheButton();
  refresh();
}

function onWorkerMessage(msg) {
  switch (msg.type) {
    case "progress":
      setStatus(msg.text);
      setBar($("progress"), msg.done, msg.total);
      break;
    case "ready":
      loading = false;
      loaded = true;
      setBar($("progress"), null);
      setStatus("Ready.");
      setGenStatus(selfTest ? "Self-test model loaded." : "Ready to generate.");
      showInfo(msg.info);
      refreshCacheButton();
      refresh();
      if (selfTest) {
        generate();
      }
      break;
    case "promptProgress":
      setGenStatus(msg.text);
      setBar($("gen-progress"), msg.done, msg.total);
      break;
    case "text":
      if ($("output").textContent === "") {
        setGenStatus("Generating.");
        setBar($("gen-progress"), null);
      }
      $("output").textContent += msg.text;
      break;
    case "done":
      generating = false;
      setBar($("gen-progress"), null);
      showResult(msg.result);
      setGenStatus(msg.result.stopped ? "Stopped." : "Done.");
      refresh();
      break;
    case "cleared":
      clearing = false;
      if (!loaded) {
        stopWorker();
      }
      setStatus(loaded ? "Ready." : "Nothing loaded.");
      refreshCacheButton();
      refresh();
      break;
    case "error":
      fail(msg.message);
      break;
    default:
      break;
  }
}

function showResult(r) {
  const parts = [`${r.tokens} tokens`, `prefill ${r.prefillMs.toFixed(1)} ms`, `decode ${r.decodeMs.toFixed(1)} ms`];
  if (r.tokens > 1 && r.decodeMs > 0) {
    parts.push(`${((1000 * (r.tokens - 1)) / r.decodeMs).toFixed(2)} tokens/s after the first`);
  }
  if (typeof r.parity === "boolean") {
    parts.push(r.parity ? "same tokens as the CPU reference" : "tokens differ from the CPU reference");
  }
  if (r.stopped) {
    parts.push("stopped early");
  }
  const where = selfTest ? "Self-test model with random weights" : "Measured in this browser";
  $("stats").textContent = `${where}: ${parts.join(", ")}.`;
}

async function load(event) {
  event.preventDefault();
  if (loading || generating || clearing) return;
  setError("");
  const ticket = ++loadTicket;
  // Set before the first await, so that no other button acts on the model this load replaces.
  loading = true;
  refresh();
  let source;
  try {
    source = selectedSource();
    const adapter = await navigator.gpu.requestAdapter(ADAPTER_OPTIONS);
    if (ticket !== loadTicket) return;
    if (!adapter) {
      throw new Error(NO_ADAPTER);
    }
    // WebGPU in Chrome leaves the adapter description, the only name the engine reads, empty.
    adapterName = describeAdapter(adapter.info);
  } catch (err) {
    loading = false;
    setError(err.message);
    refresh();
    return;
  }
  stopWorker();
  selfTest = Boolean(source.selfTest);
  $("output").textContent = "";
  $("stats").textContent = "";
  setStatus("Starting.");
  setGenStatus("Load weights first.");
  setBar($("progress"), 0, 0);
  refresh();
  startWorker();
  worker.postMessage({ type: "load", source });
}

function unload() {
  if (generating || clearing) return;
  loadTicket += 1;
  loading = false;
  // Ends a download and releases the GPU memory. Pieces already kept in the cache stay valid.
  stopWorker();
  setBar($("progress"), null);
  setStatus("Nothing loaded.");
  setGenStatus("Load weights first.");
  refreshCacheButton();
  refresh();
}

function clearCache() {
  if (loading || generating || clearing) return;
  setError("");
  clearing = true;
  setStatus("Clearing cached weights.");
  refresh();
  if (worker === null) {
    startWorker();
  }
  worker.postMessage({ type: "clearCache" });
}

function generate(event) {
  event?.preventDefault();
  if (!loaded || loading || generating || clearing) return;
  const maxNew = Math.max(1, Math.floor(Number($("max-new").value) || 1));
  setError("");
  generating = true;
  $("output").textContent = "";
  $("stats").textContent = "";
  setGenStatus("Reading the prompt.");
  setBar($("gen-progress"), 0, 0);
  refresh();
  worker.postMessage({ type: "generate", prompt: $("prompt").value, maxNew, chat: $("chat").checked });
}

function stop() {
  if (!generating) return;
  worker.postMessage({ type: "stop" });
  setGenStatus("Stopping after the current token.");
}

function init() {
  initThemeToggle();
  if (!navigator.gpu) {
    $("support").textContent = NO_WEBGPU;
    $("support").hidden = false;
  }
  for (const radio of document.querySelectorAll('input[name="source"]')) {
    radio.addEventListener("change", showSourceFields);
  }
  showSourceFields();
  $("source-form").addEventListener("submit", load);
  $("unload").addEventListener("click", unload);
  $("clear-cache").addEventListener("click", clearCache);
  $("generate-form").addEventListener("submit", generate);
  $("stop").addEventListener("click", stop);
  $("prompt").addEventListener("keydown", (event) => {
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      generate(event);
    }
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && generating) {
      stop();
    }
  });
  refreshCacheButton();
  refresh();
}

init();
