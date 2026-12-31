import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { defineConfig } from "vite";
import type { Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const WASM_DATA_URI_RE = /data:application\/wasm;base64,([A-Za-z0-9+/=]+)/g;
const require = createRequire(import.meta.url);

let cachedWasm: Buffer | null = null;

function ensureCachedWasmFromCode(code: string): Buffer | null {
  if (cachedWasm) return cachedWasm;
  const match = /data:application\/wasm;base64,([A-Za-z0-9+/=]+)/.exec(code);
  if (match) {
    cachedWasm = Buffer.from(match[1], "base64");
  }
  return cachedWasm;
}

function ensureCachedWasmFromDisk(): Buffer | null {
  if (cachedWasm) return cachedWasm;
  try {
    const entryPath = require.resolve("eecircuit-engine");
    const source = readFileSync(entryPath, "utf8");
    return ensureCachedWasmFromCode(source);
  } catch {
    return null;
  }
}

/**
 * Extracts eecircuit-engine's duplicated 8.17 MB inline base64 `spice.wasm`
 * strings into a single real binary asset (`assets/spice.wasm` in build,
 * `/spice.wasm` in dev) so the worker JS shrinks from ~20.4 MB to ~4 MB
 * and browsers can stream-compile WebAssembly natively.
 */
function extractNgspiceWasm(): Plugin {
  let isBuild = false;

  return {
    name: "extract-ngspice-wasm",
    configResolved(config) {
      isBuild = config.command === "build";
    },
    transform(code, id) {
      if (!id.includes("eecircuit-engine") || !code.includes("data:application/wasm;base64,")) {
        return null;
      }
      ensureCachedWasmFromCode(code);
      const targetUrl = isBuild ? "./spice.wasm" : "/spice.wasm";
      const rewritten = code.replace(WASM_DATA_URI_RE, targetUrl);
      return { code: rewritten, map: null };
    },
    configureServer(server) {
      server.middlewares.use("/spice.wasm", (_req, res, next) => {
        const wasm = ensureCachedWasmFromDisk();
        if (!wasm) {
          next();
          return;
        }
        res.statusCode = 200;
        res.setHeader("Content-Type", "application/wasm");
        res.setHeader("Cache-Control", "public, max-age=3600");
        res.setHeader("Content-Length", String(wasm.byteLength));
        res.end(wasm);
      });
    },
    generateBundle(_options, bundle) {
      if (!isBuild) return;
      const wasm = cachedWasm ?? ensureCachedWasmFromDisk();
      if (!wasm || bundle["assets/spice.wasm"]) return;
      this.emitFile({
        type: "asset",
        fileName: "assets/spice.wasm",
        source: new Uint8Array(wasm),
      });
    },
  };
}

export default defineConfig({
  base: "./",
  plugins: [react(), tailwindcss(), extractNgspiceWasm()],
  worker: {
    format: "es",
    plugins: () => [extractNgspiceWasm()],
  },
  optimizeDeps: {
    // Prevent esbuild from choking on the ngspice-WASM bundle in dev mode
    exclude: ["eecircuit-engine"],
  },
  server: {
    host: true,
    port: 5173,
    strictPort: true,
    allowedHosts: true,
  },
  build: {
    chunkSizeWarningLimit: 10000,
  },
});
