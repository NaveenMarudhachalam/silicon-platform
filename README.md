# AnalogBench + SiliconKit

Browser-native **SKY130 BSIM4** SPICE simulation & Analog/Mixed-Signal VLSI platform — 100% client-side via `ngspice`-WASM inside an isolated Web Worker ($0 server compute).

## 1-Click Zero-Clone Access & Debugging

- **Live App (GitHub Pages — instant browser + DevTools, no cloning):**
  https://naveenmarudhachalam.github.io/silicon-platform/
- **Cloud VS Code & Live Debugging (GitHub Codespaces — no cloning):**
  https://codespaces.new/NaveenMarudhachalam/silicon-platform
  *(Automatically installs dependencies via `.devcontainer/devcontainer.json` and forwards port `5173` as an in-browser preview.)*

## What Is Built (Phase 0 / Step 1)

- **`@siliconkit/spice-worker`** — `eecircuit-engine@1.9.0` (`ngspice`-WASM) isolated in a dedicated Web Worker with FIFO serialization, an **8-second watchdog** (terminate + respawn), multi-column BSIM4 `show all` parser, and bidirectional **Tian `.stb`** closed-loop stability analysis.
- **Stripped Apache-2.0 SKY130 BSIM4.5 PDK (`223 KB`)** — seamless 2×5 (`10`-bin) continuous grids (`W = 0.35–1000 µm`, `L = 0.145–100 µm`) covering `tt`, `ss`, `ff`, `sf`, and `fs` corners.
- **`@siliconkit/circuit-ui`** — 60 FPS synchronized dual-pane `uPlot` Bode viewer, interactive `SchematicSVG` with live DC node voltages and operating-region badges, and `SliderPanel`.
- **`@analogbench/web`** — interactive **SKY130 2-Stage Miller OTA** (Compensated PM ≈ 67.8° vs. Uncompensated PM ≈ 7.0°) and **Common-Source Stage** workbench.
- **Typed Stubs** — `@siliconkit/xray-math` (Phase 0 / Step 2) and `@siliconkit/spec-grader` (Phase 1).

See [SILICON_PLATFORM_BLUEPRINT.md](./SILICON_PLATFORM_BLUEPRINT.md) for the full A–Z roadmap.

## Local Development

```bash
pnpm install
pnpm dev        # Start AnalogBench Vite dev server on port 5173
pnpm test       # Run Vitest suite (Tian analytic check, SKY130 BSIM4, watchdog)
pnpm typecheck  # Strict TypeScript check across all workspaces
pnpm build      # Production build (apps/analogbench/dist)
```

## License Notes

SKY130 model cards under `packages/spice-worker/src/pdk/` are derived from `google/skywater-pdk-libs-sky130_fd_pr` under the **Apache License 2.0**.
