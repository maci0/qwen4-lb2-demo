// Runs the engine off the page thread.
// Page -> worker: load {source}, generate {prompt, maxNew, chat}, stop, clearCache.
// Worker -> page: progress and promptProgress {text, done, total}, ready {info}, text {text}, done {result},
// cleared, error {message}. The page ends the worker to unload a model.

// pkg/ holds the wasm-bindgen output of web/, written by scripts/build_site.py. ?engine=stub loads
// stub.js instead, which only the browser test serves.
const ENGINE = new URL(self.location.href).searchParams.get("engine") === "stub" ? "./stub.js" : "./pkg/lb2_web.js";

let api = null;
let engine = null;

const post = (msg) => self.postMessage(msg);

async function engineModule() {
  if (api === null) {
    let mod;
    try {
      mod = await import(ENGINE);
    } catch {
      throw new Error(
        "The WebAssembly build is missing from this site, so the demo cannot run here. Sites built with scripts/build_site.py include it.",
      );
    }
    await mod.default?.();
    api = mod;
  }
  return api;
}

// Structured-clone-safe copy of engine results (wasm-bindgen may return Maps and Sets).
function plain(value) {
  if (value instanceof Map) return Object.fromEntries([...value].map(([k, v]) => [k, plain(v)]));
  if (value instanceof Set || Array.isArray(value)) return [...value].map(plain);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, plain(v)]));
  return value;
}

function describe(err) {
  if (err instanceof RangeError) {
    return "The browser could not reserve enough memory. Close other tabs or use a 64-bit desktop browser with more memory.";
  }
  return err?.message || String(err);
}

// {phase, done, total} with unit "bytes" on downloads.
function progress(type, p, countUnit) {
  const phase = String(p?.phase ?? "Loading");
  const done = Number(p?.done ?? 0);
  const total = Number(p?.total ?? 0);
  let text = phase;
  if (total > 0 && p?.unit === "bytes") {
    const gb = (n) => (n / 1e9).toFixed(2);
    text = `${phase}: ${gb(done)} of ${gb(total)} GB (${Math.floor((100 * done) / total)}%)`;
  } else if (total > 0 && countUnit) {
    text = `${phase}: ${done} of ${total} ${countUnit}`;
  } else if (total > 0) {
    text = `${phase} (${Math.floor((100 * done) / total)}%)`;
  }
  post({ type, text, done, total });
}

async function generate({ prompt, maxNew, chat }) {
  const result = await engine.generate(prompt, {
    maxNew,
    chat,
    onText: (text) => post({ type: "text", text }),
    onProgress: (p) => progress("promptProgress", p, "prompt tokens"),
  });
  post({ type: "done", result: plain(result) });
}

self.onmessage = async ({ data }) => {
  try {
    switch (data.type) {
      case "load": {
        post({ type: "progress", text: "Loading the engine.", done: 0, total: 0 });
        const { Engine } = await engineModule();
        engine = await Engine.create(data.source, { onProgress: (p) => progress("progress", p) });
        post({ type: "ready", info: plain(engine.info()) });
        break;
      }
      case "generate":
        await generate(data);
        break;
      case "stop":
        engine?.stop();
        break;
      case "clearCache": {
        const { Engine } = await engineModule();
        await Engine.clearCache();
        post({ type: "cleared" });
        break;
      }
      default:
        break;
    }
  } catch (err) {
    post({ type: "error", message: describe(err) });
  }
};
