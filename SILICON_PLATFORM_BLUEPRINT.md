# Master Blueprint (A–Z): AnalogBench + SiliconKit
### Universal Solo, $0-Capital, Zero-Contact Analog/Mixed-Signal VLSI Platform & Client-Side Infrastructure

> **Single Source of Truth:** This document contains the complete product architecture, target audiences, technical math & file tree, phase-by-phase build order, monetization gates, zero-contact growth playbook, 6 expansion highways, M&A ceilings, and engineering guardrails. Follow it strictly from Phase 0 onward without skipping gates or introducing cold-outreach assumptions.

---

## 1. Non-Negotiable Founder Constraints & Strategic Soul

1. **Solo & Starting From Scratch:** 1 builder, no team, no PhD, no foundry insider access, no existing enterprise network.
2. **Strictly $0 Capital, Laptop-Only:** 100% free, open-source toolchain (`TypeScript`, `React`, `Vite`, `Rust`/`WASM`, `ngspice`-WASM, `SKY130`, `IHP SG13G2`).
   - **Zero cloud compute bills:** All SPICE simulation and matrix math run **100% client-side inside the user's browser via WebAssembly (WASM)** hosted free on Cloudflare Pages.
   - **Zero paid APIs, zero commercial EDA licenses, zero OS code-signing certs** (ship as a zero-install Web App / offline-capable PWA—never unsigned `.exe`/`.dmg` installers).
3. **Strict Zero-Contact Sales Rule (Pull-Demand Only):** Zero cold emails, zero cold LinkedIn DMs, zero sales calls, zero Zoom demos in Stage 1. All early revenue arrives via **100% automated self-serve checkout** driven by Google SEO, viral visual demos, shareable Pareto badges, and `npm`/GitHub developer pull.
4. **"Zero-Loss" Analog VLSI Skill Guarantee:** Building the core physics engine and challenge gauntlet must force elite, interview-proof mastery of **Analog & Mixed-Signal VLSI**—so even in the worst-case startup outcome, the founder walks away with top-1% Analog IC skills worth ₹20L–₹45L+ CTC in India or $150k–$250k+ abroad.
5. **Strict Anti-Scope-Creep Rule:** Do **NOT** build Phase 2/3 expansions (Digital RTL, `npm` SDK publishing, B2B hiring dashboards, university admin portals) during Weeks 1–4. Ship the tight **Analog VLSI wedge** first, prove self-serve cash, then unlock expansions strictly in phase order.

---

## 2. Core Product Vision: Dual-Layer Architecture ("LEGO Bricks + Flagship App")

Build **ONE modular `pnpm` monorepo** so every line of code powers **two synergistic engines** with zero duplicate work:

### Layer 1: `SiliconKit` — Embeddable Client-Side Infrastructure (`/packages`)
*Why this IS real infrastructure at $0 AWS cost:* Backend/cloud SPICE APIs fail for a $0 solo builder (cloud CPU bills hit on Day 1 + foundry NDAs ban uploading TSMC/GF models to public servers). Instead, `SiliconKit` follows the **client-side runtime/SDK infrastructure model** (**AG Grid** — $30M+ ARR solo-founded, **SciChart**, **Mapbox**, **Monaco**, **PSPDFKit**). Other startups' web apps literally run on top of your WASM/WebGL engine inside their own visitors' browsers—so **100 apps can run on your infrastructure while your server bill stays $0!**

Four cleanly separated, publishable TypeScript/WASM packages (`@siliconkit/*`):
1. `@siliconkit/spice-worker`: Non-blocking Web Worker hosting `ngspice`-WASM + stripped Apache-2.0 **SKY130** & **IHP SG13G2** PDK bundles (~200 KB), deterministic timeouts, state resets, and typed JSON output.
2. `@siliconkit/xray-math`: Real-time Modified Nodal Analysis `(G + sC)` matrix engine with matrix-pencil deflation, generalized-eigenvalue Pole/Zero extraction, **exact per-transistor/per-capacitor Culprit Participation Factors (%)**, per-device noise contribution blame, and an offline **Cadence Spectre / HSPICE / LTspice `.op` table importer**.
3. `@siliconkit/spec-grader`: Multi-corner PVT & anti-cheating verification engine (automated DC Gain, UGBW, Tian `.stb` Phase Margin, PSRR, Noise, Slew Rate, Area/Current/Saturation guardrails, Pareto FoM scoring).
4. `@siliconkit/circuit-ui`: 60 FPS Canvas/WebGL waveform viewer (`uPlot` → WebGL upgrade for 10M+ points), clickable s-plane root-locus plot, interactive glowing SVG schematics (live saturation & pole-culprit glow), and a **Single-HTML Offline Interactive Design-Review Exporter**.

### Layer 2: `AnalogBench` — Flagship 3-in-1 Zero-Contact Web Platform (`/apps/analogbench`)
Built directly on top of your own `SiliconKit` packages, uniting **three desperate pull-demand audiences** behind one checkout button:
1. **Tab 1 — Visual Interactive Labs (*Brilliant.org / Three.js Journey* hook):** Replace dry 700-page textbooks with live playable BSIM4 chapters where dragging sliders moves poles, RHP zeros, saturation margins, and waveforms at 60 FPS.
2. **Tab 2 — Live Auto-Graded Interview & Tapeout Arena (*LeetCode* hook):** TI / Qualcomm / Apple / NVIDIA / ADI-grade Analog IC design & debug challenges graded automatically across hidden PVT corners (`TT/SS/FF` × `-40°C/27°C/125°C` × `±10% VDD`), with anti-cheating area/power limits and Pareto leaderboards (Power × Area × Speed/Noise).
3. **Tab 3 — Open 60 FPS Analog X-Ray & Offline Review Sandbox (*Pro Working-Engineer* hook):** Engineers drop any `ngspice` netlist **OR paste a plain-text `.op` small-signal table (`gm, gmb, gds, cgs, cgd, cdb, csb`) exported from Cadence Spectre/HSPICE/LTspice** (completely bypassing encrypted foundry PDK NDAs!) to pinpoint culprit poles/noise 100% offline in their browser, and export a **single self-contained offline `.html` interactive design-review file** to replace dead PowerPoint screenshots at work.

---

## 3. Exact Target Audience Matrix (WHO to Target & IN WHAT ORDER)

> **Critical Rule:** Never build only for price-sensitive Indian college students. Launch globally in clean English from Day 1 with **regional PPP pricing** so US/EU/Taiwan/Japan/Singapore buyers generate high-margin USD cash alongside high-volume India UPI users.

| Priority | Exact Target Group | Acute Pain Driving Uncalled Search/Buying | Where They Hang Out (Zero-Contact) | Budget & Payment Method |
| :--- | :--- | :--- | :--- | :--- |
| **Target #1 (Launch — Day 30)** | **Analog/MS VLSI Job-Seekers & Grad Students** (Final-year B.Tech/M.Tech/M.S./PhD EE + 0–5 yr engineers prepping for TI, Qualcomm, Apple, NVIDIA, ADI, Broadcom, Intel, Infineon, MediaTek, Samsung) | Terrified of failing Analog IC technical rounds (op-amp compensation, LDO stability, bandgap startup, noise); zero interactive SPICE LeetCode exists | Google Search (*"TI analog IC interview"*, *"2-stage op amp RHP zero"*), `r/chipdesign`, `r/ECE`, `r/ElectricalEngineering`, Indian VLSI Discord/Telegram/LinkedIn, YouTube Shorts | Personal UPI/Card: **₹599–₹999/mo** (India) · **$19–$29/mo** (US/EU/Taiwan/SG/JP) |
| **Target #2 (Launch — Day 30, High ARPU)** | **Working Analog, Power (PMIC/LDO) & RF IC Engineers** (2–15 yrs exp at fabless startups, IDMs, design houses) | Waste 4–6 hours staring at unreadable `.pz` numbers when Phase Margin = 18° or noise fails; hate pasting dead PNG screenshots into PowerPoint design reviews | `r/chipdesign`, LinkedIn Analog IC groups, Hacker News, internal company Slack/Teams word-of-mouth from viral 20-sec X-Ray demos | Personal or Team Discretionary Expense Card (no VP PO needed): **$49–$79 one-time** or **$99/yr Pro** |
| **Target #3 (Months 4–6 — `SiliconKit` Infra)** | **Hardware / AI-EDA / Chipmaker Web Developers & EdTech Builders** (AI-chip copilot startups, chipmakers' web/apps teams, hardware bloggers, test-equipment startups) | Need live browser SPICE, interactive schematics, or 60 FPS multi-million-point waveform viewers inside *their* web apps without wasting 6 months on WASM/WebGL plumbing | GitHub, `npm`, Hacker News (`Show HN`), `"Powered by SiliconKit"` links on free embeds | Self-serve Company Card via Paddle: **$499/yr Indie/Startup** · **$1,999/yr Commercial Domain** |
| **Target #4 (Months 9–24 — Inbound B2B Scale)** | **Semiconductor Hiring Managers, University VLSI Professors (India ISM / US & EU CHIPS Act), Chipmaker Marketing Teams & AI-EDA Labs** | Drowning in fake/ChatGPT-cheated VLSI resumes; colleges hate maintaining Linux Cadence farms; chipmakers want live web datasheets; AI labs need un-cheatable RL benchmarks | **Inbound only** — discover you via candidates' LinkedIn Pareto badges, student usage, and high-traffic free X-Ray sandbox | Institutional / Corporate PO or Card: **$3k–$50k+/yr** (recruiting tests, college labs, sponsored models, RL env licenses) |

---

## 4. Complete Monetization Blueprint (Exact Free vs. Paid Gates Across Every Stream)

### Stream 1: `AnalogBench` Self-Serve Subscriptions (First Dollars: Days 30–60)
*Payment Rails: **Razorpay** (India UPI/Cards) + **LemonSqueezy or Paddle** (Global USD/EUR Merchant of Record — auto-handles global VAT/GST for $0 upfront).*

| Tier | India Pricing | Global Pricing (US/EU/Asia) | Exact Included Features & Paywall Gate |
| :--- | :--- | :--- | :--- |
| **Free (Viral Hook)** | ₹0 | $0 | • Challenges **#1–#3** (Common-Source, Cascode Mirror, Broken 2-Stage Miller OTA)<br>• First **2 Interactive Visual Labs**<br>• Basic **60 FPS X-Ray** (up to **8 transistors**, `ngspice` netlist only)<br>• Public Leaderboard viewing |
| **AnalogBench Pro (Monthly)** | **₹799 / mo** | **$24 / mo** | • All **50–100+ Arena Challenges** (LDOs, Bandgaps, Folded-Cascode, Comparators, SAR ADCs, PLLs, IHP 350 GHz SiGe RF LNAs)<br>• Full **Visual Interactive Labs** (all chapters)<br>• Unlimited **60 FPS Pole-Zero & Noise X-Ray** (unlimited transistors)<br>• **Spectre / HSPICE / LTspice `.op` Table Offline Importer** (encrypted-PDK-safe)<br>• **Offline Single-HTML Interactive Design-Review Exporter**<br>• Verified Public **Pareto Skill Profile & LinkedIn Badge** |
| **AnalogBench Pro (Annual / Placement Pass)** | **₹4,999 / yr** *(or ₹1,999 / 3-mo Placement Pass)* | **$99 / yr** | Same as Pro Monthly — captures cash upfront before job-seekers land offers and churn |
| **Pro X-Ray One-Time (Working Engineer Option)** | **₹3,999 one-time** | **$79 one-time** | For working engineers who hate subscriptions: permanent v1.x Offline X-Ray + Spectre/LTspice `.op` Importer + Single-HTML Review Exporter |

### Stream 2: `SiliconKit` Self-Serve Commercial SDK Licenses (Months 4–6)
*Distribution: Open-source free tier on `npm` & GitHub (AGPL-3.0 or mandatory `"Powered by SiliconKit"` clickable badge).*
- **Indie / Startup SDK License ($499/yr):** Removes watermark, commercial usage rights for companies <$1M revenue, includes `spice-worker` + `circuit-ui` 60 FPS waveforms.
- **Commercial Domain / Pro SDK License ($1,999/yr):** Unlimited production domains, includes **`xray-math`** Pole-Zero solver, `.raw`/`.vcd`/`.s2p` WebGL streaming, and behavioral macromodel packer.

### Stream 3: Inbound Institutional & B2B Scaling Streams (Months 9–24+, Zero Cold Outreach)
*Turn on ONLY after `AnalogBench` + `SiliconKit` achieve strong organic pull (5,000+ users / 200+ daily active engineers) so buyers email YOU inbound:*
1. **Live Anti-ChatGPT Silicon Hiring Assessments ($5k–$25k/yr per chip company):** Randomized PDK corners & specs per candidate so LLMs cannot copy-paste solutions; self-serve screening dashboard.
2. **Verified Talent Access / Placement Fee (10–15% per hire or $2k/mo recruiter seat):** Unlock opt-in Top-5% Pareto-ranked Analog/VLSI engineers.
3. **University & CHIPS-Act / India ISM Cloud Labs ($3k–$15k/yr per college):** Zero-install browser VLSI classroom + auto-grader replacing costly Linux Cadence servers.
4. **Automated Practical Silicon Certifications ($149–$299/exam):** Timed, proctored live-SPICE tapeout-grade exams (AWS/Cisco cert model — 100% automated).
5. **Sponsored Interactive Chip Models (`Supplyframe` / `WEBENCH-as-a-Service` evolution — $1k–$5k/mo per chipmaker):** Mid-size analog/PMIC/RF chipmakers sponsor official interactive behavioral models inside your high-traffic sandbox + design-in intent analytics.
6. **Frontier AI-for-Hardware RL Verification Suites ($100k–$500k+/yr):** License private held-out multi-corner anti-gaming verification suites + anonymized human expert trajectories to frontier AI labs & EDA giants.

---

## 5. Exact $0 Tech Stack & Monorepo File Tree

| Layer | Exact Free Tool / Technology | Rationale & Cost |
| :--- | :--- | :--- |
| **Monorepo Manager** | `pnpm` Workspaces | Clean split between `/packages` (SDK) and `/apps` (Flagship site). **$0** |
| **Frontend & UI** | `Vite` + `React` + `TypeScript` + `Tailwind CSS` | Fast SPA/PWA build (zero OS code-signing certs). **$0** |
| **Hosting & CDN** | **Cloudflare Pages** (Free Tier) | Unlimited global bandwidth for static + `.wasm` files. **$0/mo** |
| **Browser SPICE Engine** | **`ngspice` WebAssembly** (`@o.z/ngspice-wasm` or `EEcircuit-engine`) in a **Web Worker** | Real BSIM4.8 & HBT simulation client-side; never blocks UI thread. **$0 compute** |
| **Open Silicon PDKs** | Stripped **SKY130** (`nfet_01v8`, `pfet_01v8`, poly res, MIM cap ~200 KB) + **IHP SG13G2** (350 GHz SiGe HBT + CMOS) | 100% real foundry silicon physics, Apache-2.0, zero NDAs. **$0** |
| **60 FPS X-Ray Math** | **TypeScript** (`ml-matrix` / custom QR/QZ) for MVP → upgrade hot loops to **Rust → WASM** (`faer` / `nalgebra`) | Sub-5ms MNA `(G + sC)` deflation, poles/zeros & culprit %. **$0** |
| **Graphs & Schematics** | **`uPlot`** (60 FPS canvas → WebGL later) + interactive **SVG** schematics | Silky Bode/transient/s-plane + clickable glowing transistors. **$0** |
| **Auth & Database** | **Supabase** (Free Tier) | Google/GitHub Auth + Postgres for saved solutions & Pareto leaderboards. **$0** |
| **Automated Payments** | **Razorpay** (India UPI) + **LemonSqueezy or Paddle** (Global MoR) | Zero-contact checkout + auto-tax handling. **$0 upfront** |
| **SDK Publishing** | **GitHub** + **`npm`** | Self-serve developer installation. **$0** |

```text
silicon-platform/
├── pnpm-workspace.yaml
├── packages/
│   ├── spice-worker/            # @siliconkit/spice-worker
│   │   └── src/
│   │       ├── worker.ts        # Dedicated Web Worker hosting ngspice-WASM + 8s watchdog
│   │       ├── pdk/             # Stripped SKY130 & IHP SG13G2 corner cards (~200 KB)
│   │       ├── runner.ts        # Clean async API: runOp(), runAc(), runStb(), runTran(), runNoise()
│   │       └── parser.ts        # Raw waveform & `show all` .op parser -> typed JSON
│   ├── xray-math/               # @siliconkit/xray-math
│   │   └── src/
│   │       ├── mna.ts           # Stamps (gm, gmb, gds, cgs, cgd, cdb, csb) into G & C
│   │       ├── deflate.ts       # Matrix-pencil reduction (eliminates singular/infinite poles)
│   │       ├── pz-solver.ts     # Generalized eigenvalue poles/zeros + culprit participation %
│   │       ├── noise-blame.ts   # Per-device thermal + 1/f noise transfer contribution ranking
│   │       └── op-importer.ts   # Parses pasted Cadence Spectre / HSPICE / LTspice .op tables
│   ├── spec-grader/             # @siliconkit/spec-grader
│   │   └── src/
│   │       ├── schema.ts        # Challenge spec JSON schema (specs, corners, anti-cheat bounds)
│   │       ├── pvt-runner.ts    # Multi-corner runner (TT/SS/FF x -40C/27C/125C x +/-10% VDD)
│   │       └── metrics.ts       # Gain, UGBW, Tian Phase Margin, PSRR, Slew, Area, Pareto FoM
│   └── circuit-ui/              # @siliconkit/circuit-ui
│       └── src/
│           ├── WaveformPlot.tsx # 60 FPS uPlot/WebGL Bode / Transient / Eye / Noise viewer
│           ├── SPlanePlot.tsx   # Interactive real-time Pole-Zero map (clickable roots)
│           ├── SchematicSVG.tsx # Interactive SVG schematic with live saturation & culprit glow
│           ├── SliderPanel.tsx  # Real-time 60 FPS sliders + "Verify in BSIM4 ngspice" sync
│           └── html-export.ts   # 1-click Single-HTML Offline Interactive Design-Review Exporter
└── apps/
    └── analogbench/             # Flagship 3-in-1 Web App (Cloudflare Pages)
        ├── src/pages/
        │   ├── Labs/            # Tab 1: Interactive visual BSIM4 lessons
        │   ├── Arena/           # Tab 2: Auto-graded challenges + Pareto leaderboards
        │   ├── Sandbox/         # Tab 3: Open X-Ray & Spectre/LTspice .op analyzer
        │   └── SEO/             # Programmatic live-sim topic pages for Google pull traffic
        └── challenges/          # JSON + netlist + SVG definitions for all challenges
```

---

## 6. Deep Technical Specifications (The Hard Engineering Details)

### 6.1 Browser SPICE Runtime (`@siliconkit/spice-worker`)
- **Non-Blocking Isolation & Watchdog:** `ngspice`-WASM MUST run inside a Web Worker behind a promise queue with an **8-second hard timeout** that terminates and respawns the worker on bad/divergent netlists.
- **Global-State Reset Safety:** `ngspice` C code retains global state; ALWAYS execute `reset` / `remcirc` / `destroy all` (or fresh worker init) between runs to prevent memory leaks or cross-run contamination.
- **Closed-Loop Stability (`.stb`):** Never use naive open-loop AC breaks (which ruin DC bias and loading). Automatically insert **Tian's / Middlebrook's bidirectional voltage+current injection loop-gain probe** so Phase Margin and Gain Margin are 100% foundry-accurate on closed-loop Op-Amps and LDOs.

### 6.2 The 60 FPS Analog X-Ray Kernel (`@siliconkit/xray-math`)
1. **Operating-Point Extraction:** Run `.op` once in `ngspice`-WASM (~20 ms) + `show all` to extract every MOSFET's real BSIM4 linearized parameters (`gm`, `gmb`, `gds`, `cgs`, `cgd`, `cdb`, `csb`, `vds`, `vdsat`, `id`).
2. **Exact Small-Signal MNA Matrix:** Stamp all conductances into `G` and all intrinsic + explicit capacitances into `C` for `(G + sC) V(s) = I(s)`.
3. **Matrix-Pencil Deflation (CRITICAL):** Because algebraic nodes and ideal voltage sources make `C` **singular**, naive `eig(G, C)` explodes with spurious `NaN`/`Inf` poles. First run **Schur/SVD algebraic variable elimination** to reduce `(G + sC)` into a clean, invertible state-space matrix `A = -C_red^-1 * G_red` whose finite eigenvalues are the exact circuit poles `p_k`.
4. **Culprit Participation Factors:** For any clicked pole `p_k` (or zero `z_k`), compute exact **left/right eigenvector sensitivity** (`d(p_k)/d(C_ij)` and `d(p_k)/d(gm_i)`) normalized to percentages. Example live readout:
   > *"Pole p2 (34.2 MHz) = 61% M4.cgd (Miller) + 27% M7.cdb + 12% C_load"*
   Immediately highlight `M4` and `M7` red directly on the SVG schematic.
5. **60 FPS Slider Exploration + Nonlinear BSIM4 Verification:** While dragging a slider (`Cc`, `Rz`, `W`, `L`, `Ibias`), update `G`/`C` in memory and re-solve in **<5 ms (60 FPS)** so poles and Bode curves glide smoothly. On release (or clicking **"Verify in Real BSIM4"**), re-run full nonlinear `ngspice` to confirm true silicon accuracy.
6. **Encrypted-PDK Bypass:** `op-importer.ts` accepts pasted plain-text `.op` tables from Cadence Spectre / HSPICE / LTspice so working engineers at TI/Qualcomm/ADI run X-Ray offline with zero NDA risk.

### 6.3 Anti-Cheating Multi-Corner Auto-Grader (`@siliconkit/spec-grader`)
- **Hidden Multi-Corner Matrix:** Grade every submission across 6–9 hidden corners (`TT/27°C`, `SS/125°C`, `SS/-40°C`, `FF/125°C`, `FF/-40°C`, `VDD ±10%`).
- **Hard Physical Guardrails:** Enforce `Total Silicon Area = sum(W * L * M) <= Area_max`, `I_dd <= I_max`, `L >= 0.15u` (SKY130), and **Saturation Margin Check** (`Vds - Vdsat >= 50 mV` across corners for gain devices).
- **Pareto FoM Scoring:** Rank passing designs on multi-objective trade-offs such as `FoM = (UGBW * Cload) / (Power * Area)` or `NEF` (Noise × sqrt(Power)).

---

## 7. Full 10-Challenge Analog VLSI Launch Curriculum

| # | Tier | Challenge Title | Core Silicon Physics & Skills Mastered |
| :--- | :--- | :--- | :--- |
| **1** | Free | **Low-Power Common-Source Stage** | BSIM4 `gm/Id`, saturation headroom (`Vdsat`), DC gain vs. UGBW under 50 µA budget |
| **2** | Free | **Wide-Swing Cascode Current Mirror** | Output impedance `ro`, cascode biasing (`Vb`), headroom across `SS/FF` corners |
| **3** | Free | **Fix the Oscillating 2-Stage Miller OTA** | Dominant/non-dominant poles, killing the **RHP Zero** with `Rz`, Tian `.stb` Phase Margin ≥ 65° |
| **4** | Paid | **Folded-Cascode OTA (High-Swing Load)** | Folding-node pole, slew rate, CMRR, capacitive load compensation across PVT |
| **5** | Paid | **Capless LDO Voltage Regulator** | Pass-FET dropout, ESR/dominant-pole stability across 10 µA → 20 mA load step without ringing |
| **6** | Paid | **Brokaw/CMOS Bandgap Voltage Reference** | PTAT + CTAT cancellation (`<20 ppm/°C` from `-40°C` to `125°C`) + **fixing zero-current startup deadlock** |
| **7** | Paid | **Ultra-Low-Noise Telescopic Instrumentation Stage** | Thermal vs. `1/f` flicker noise optimization (`W*L` sizing, input-referred noise vs. current) |
| **8** | Paid | **High-Speed StrongARM Dynamic Comparator** | Regeneration time, input-referred offset, and **minimizing clock kickback noise** |
| **9** | Paid | **Rail-to-Rail Class-AB Output Buffer** | Constant-`gm` input stage, Monticelli Class-AB quiescent current control, THD |
| **10** | Paid | **24 GHz SiGe LNA (IHP SG13G2 BiCMOS)** | Inductive source/emitter degeneration, `S11`/`S21` matching, Noise Figure (`NF`), `IIP3` |

---

## 8. Exact Build Order: Phase 0 → Phase 3 (What to Build FIRST vs. Later)

### PHASE 0 — Strict MVP Core Engine (Days 1–16)
*Do NOT build Auth, Payments, Supabase, or `npm` publishing yet. Build ONLY the engine & 60 FPS magic:*
- **Week 1 (Days 1–5) — Browser-WASM BSIM4 Foundation:**
  - Scaffold `pnpm` monorepo (`packages/*` + `apps/analogbench`).
  - Wire `ngspice`-WASM in Web Worker + 8s watchdog + stripped SKY130 BSIM4 models (~200 KB).
  - Run `.op`, `show all`, `.ac`, and Tian `.stb` on SKY130 Common-Source & 2-Stage Miller OTA; plot Bode in `uPlot`.
  - **Exit Gate 0A:** Real BSIM4 `.op` + `.ac` + `.stb` runs in Chrome in <1s with zero UI lag.
- **Week 2 (Days 6–13) — Viral 60 FPS Analog X-Ray:**
  - Implement `packages/xray-math` (`mna.ts`, `deflate.ts`, `pz-solver.ts`, `noise-blame.ts`).
  - Build clickable glowing SVG schematic + s-plane plot + 60 FPS sliders (`Cc`, `Rz`, `W_m1`, `I_tail`) + 1-click **"Verify in Real BSIM4"**.
  - **Exit Gate 0B:** Dragging `Rz` visibly slides the RHP zero into the LHP at 60 FPS and agrees with full `ngspice` `.stb` within <3%.
- **Days 14–16 — Encrypted-PDK-Safe `.op` Table Importer:**
  - Add Tab 3 (Sandbox) paste/upload box accepting plain-text Spectre/HSPICE/LTspice `.op` tables for offline working-engineer X-Ray.

### PHASE 1 — Launchable Self-Serve Product & First Dollar (Days 17–30)
- **Week 3 (Days 17–24) — Multi-Corner PVT Auto-Grader + First 6 Challenges & 2 Visual Labs:**
  - Build `packages/spec-grader` (6 hidden PVT corners + area/current/saturation anti-cheat + Pareto FoM).
  - Author & verify Challenges **#1–#6** (3 Free, 3 Paid) + 2 Visual Labs (*Saturation & `gm/Id`*; *Why Op-Amps Oscillate*).
  - **Exit Gate 1A:** Bad designs flag exact failing corners; valid designs pass all 6 corners and compute Pareto rank.
- **Week 4 (Days 25–30) — Auth, Automated Checkout, Offline Exporter & Zero-Contact Launch:**
  - Wire **Supabase** (Auth + submissions + leaderboard + shareable `/u/<username>` Pareto badge).
  - Wire **Razorpay** (India UPI) + **LemonSqueezy/Paddle** (Global MoR) webhooks for automatic Pro unlock.
  - Ship **1-Click Offline Single-HTML Design-Review Exporter** (`html-export.ts`).
  - Deploy to **Cloudflare Pages** ($0/mo) and execute the **Zero-Contact Launch Demo**.

### PHASE 2 — Compounding Organic Pull & `SiliconKit` SDK Extraction (Months 2–6)
- **Months 2–4 (Content + SEO Pull Engine):**
  - Ship **2 new challenges/week** through Challenge #10 (including IHP SG13G2 24 GHz SiGe LNA) and up to 30+ challenges.
  - Publish **10 programmatic SEO Interactive Guide Pages**, each embedding a live playable mini-circuit:
    1. *"Why is my 2-stage op-amp oscillating? (Live Pole-Zero Fixer)"*
    2. *"Killing the Right-Half-Plane Zero in Miller Compensation (Live Sim)"*
    3. *"Capless LDO Stability & ESR Zero Interactive Simulator"*
    4. *"Bandgap Reference Startup Deadlock Live Debugger"*
    5. *"Texas Instruments / Qualcomm Analog IC Interview Live SPICE Practice"*
    6. *"BSIM4 `gm/Id` Live Sizing Explorer (SKY130)"*
    7. *"Folded-Cascode OTA Slew Rate & Folding-Pole Visualizer"*
    8. *"StrongARM Comparator Clock Kickback Simulator"*
    9. *"MOSFET Thermal vs. 1/f Flicker Noise Blame Calculator"*
    10. *"How to Read Cadence Spectre `.op` Tables for Pole-Zero Debugging"*
- **Months 4–6 (`SiliconKit` Infrastructure Launch):**
  - Clean docs & publish `@siliconkit/core` on **GitHub + `npm`** with free watermarked tier (`"Powered by SiliconKit"`) + self-serve Paddle Commercial Licenses ($499/yr Indie · $1,999/yr Commercial Domain).
  - Launch on Hacker News (`Show HN: Embed real BSIM4 SPICE + 60 FPS Pole-Zero X-Ray in React in 10 lines`).

### PHASE 3 — Removing the Ceiling: 6 Uncapped Expansion Highways (Months 9–36+)
*Unlock once AnalogBench + SiliconKit hit ₹2L–₹5L/mo ($2.5k–$6k MRR) solo:*
1. **All-Hardware Arena (`SiliconBench` — 15× Audience):** Plug free WASM engines for Digital RTL/Verilog (`Yosys`/`Verilator`), RF/Microwave (`Xyce` HB + Smith Charts), Power Electronics/EV, SerDes/SI Eye Diagrams, and Embedded RISC-V + Analog Co-Sim (2M–5M+ global engineers).
2. **Universal Engineering WebGL SDK (`SiliconKit Pro`):** Expand beyond SPICE to `.vcd`/`.fst` logic waves, `.s2p` VNA files, oscilloscope captures, and EV/robotics/aerospace telemetry ($1k–$25k/yr commercial SDK licenses — `SciChart`/`AG Grid` playbook).
3. **Hardware Recruiting & Practical Certifications (`CodeSignal` + AWS Cert Playbook):** Anti-ChatGPT live screening tests ($10k–$50k/yr), verified talent marketplace (10–15% hire fee), and $149–$299 automated practical silicon certifications.
4. **University & CHIPS-Act / India ISM Cloud Labs:** Zero-install browser classrooms + auto-graders ($5k–$20k/yr × 200–500 global colleges).
5. **Sponsored Interactive Chip Models (`Supplyframe` $700M Playbook):** Chipmakers (TI, ADI, Infineon, STMicro, NXP, MPS) & distributors (DigiKey/Mouser) sponsor official interactive chip models + design-in intent analytics ($1k–$5k/mo per vendor).
6. **Frontier AI-for-Hardware RL Environments:** License private held-out multi-corner anti-gaming verification suites + anonymized human trajectories to frontier AI labs & EDA giants ($100k–$500k+/yr).

---

## 9. Zero-Contact Distribution Playbook (No Cold Emails)

1. **The 20-Second Launch Video (No Face/Talking Required):** Screen-record dragging `Rz` on a broken 2-Stage Miller OTA at 60 FPS → watch the red RHP zero jump into the green LHP while the glowing culprit capacitor cools from red to green → click **Submit** → watch all 6 PVT corners flip **RED FAIL → GREEN PASS**.
2. **Exact Launch Channels:** Post once authentically on `r/chipdesign`, `r/ECE`, `r/ElectricalEngineering`, Hacker News (`Show HN`), LinkedIn, X, YouTube Shorts, and VLSI student Discord/Telegram groups.
3. **3 Built-In Compounding Loops:**
   - **SEO Loop:** Live playable mini-simulators outrank static PDF blogs on Google forever.
   - **Career Badge Loop:** Students/engineers paste their verified live-SPICE Pareto score badge on LinkedIn & resumes → pulls peers AND inbound recruiters.
   - **SDK Watermark Loop:** Every free `SiliconKit` embed carries a clickable `"Powered by SiliconKit"` link back to your site.

---

## 10. Honest 3-Scenario Money Math, Phase Gates & Acquisition Multiples

### 3 Realistic Solo Outcomes (Probability-Weighted, ~90% Profit Margin)
- **Worst Case (~40% odds):** Product makes **₹0–₹2L ($0–$2.5k)** total. **Zero-Loss Floor:** Your live Browser-WASM BSIM4 engine + 60 FPS Pole-Zero X-Ray + multi-corner Analog IC portfolio unlocks **₹20L–₹45L+ India / $150k–$250k+ global** Analog IC offers.
- **Realistic Middle Case (~45% odds):** Months 3–6: **₹50k–₹1.5L/mo** ($600–$1.8k/mo). Months 12–18: **₹2.5L–₹6L/mo** (**₹30L–₹72L/yr** pure profit, $35k–$85k/yr) from ~300–500 rotating global+India subscribers + 20–40 `SiliconKit` SDK licenses.
- **Big Win Case (~15% odds):** Year 2–3 solo/2-person: **₹1.5 Cr–₹5 Cr/yr** ($180k–$600k ARR). Year 4–5+ with a small team across Phase-3 expansions: **₹25 Cr–₹100 Cr+/yr** ($3M–$12M+ ARR).

### Realistic M&A Valuation Tiers (Real Comps: `AG Grid` $30M ARR, `GrabCAD` $100M, `Supplyframe` $700M, `Altium` $5.9B)

| Exit Tier | Revenue (ARR) | Multiple | Acquisition Price | Likely Acquirers |
| :--- | :--- | :--- | :--- | :--- |
| **Tier 1: Bootstrapped Indie Exit** *(Year 2–3, Solo)* | **$300k–$600k** *(₹2.5–5 Cr/yr)* | **3×–5×** | **$1M–$3M** *(₹8 Cr–₹25 Cr, 100% yours!)* | Micro-PE, EdTech/VLSI upskillers, CodeSignal/HackerRank tuck-in |
| **Tier 2: Strategic Platform Exit** *(Year 4–5, Small Team)* | **$3M–$8M** *(₹25–67 Cr/yr)* | **7×–12×** | **$20M–$80M** *(₹165 Cr–₹670 Cr)* | Cadence, Synopsys, Siemens EDA, Keysight, MathWorks, Renesas/Altium, DigiKey/Mouser |
| **Tier 3: Category-Defining Exit** *(Year 6–8, Full Co.)* | **$15M–$40M+** *(₹125–335 Cr+/yr)* | **10×–18×** | **$150M–$500M+** *(₹1,250 Cr–₹4,200 Cr+)* | Major EDA / Semiconductor / Distributor bidding war |

- **Kill / Pivot Gate:** If <10 paying users after 1,000 targeted engineering visitors in Month 2–3, fix onboarding, 60 FPS visual clarity, and pricing/paywall placement before writing more features.

---

## 11. Skills Roadmap & Critical Engineering Guardrails

### Skills Mastered While Building
- **Track A (Software/Math):** TypeScript/React, `pnpm` monorepos, Web Workers + WASM loading, Modified Nodal Analysis `(G + sC)` + Schur/SVD matrix deflation, `uPlot`/WebGL 60 FPS rendering, SVG data binding.
- **Track B (Elite Analog/MS VLSI):** BSIM4 short-channel `gm/Id`, saturation headroom, Miller/nested-Miller/Ahuja compensation, RHP zero physics, Tian `.stb` closed-loop stability, thermal vs. `1/f` noise optimization, PVT corners, LDOs, Bandgaps, OTAs, Comparators, ADCs, PLLs, and IHP SiGe RF LNAs.

### 8 Non-Negotiable Engineering Pitfalls to Avoid
1. **Never run `ngspice`-WASM on the main browser thread** — always use a Web Worker + 8-second watchdog kill/respawn.
2. **Always reset `ngspice` global C state cleanly** (`reset`/`remcirc`/`destroy all` or fresh worker) between simulations.
3. **Never call naive `eig(G, C)` without Matrix-Pencil Deflation** — singular `C` matrices create `Inf`/`NaN` garbage poles.
4. **Never use naive open-loop AC breaks for Phase Margin** — always use Tian/Middlebrook closed-loop `.stb` probes.
5. **Lock down Challenge Anti-Cheating on Day 1** — enforce max silicon area (`sum(W*L*M)`), max `I_dd`, `L >= L_min`, saturation checks, and hidden PVT corners.
6. **Protect the Analog VLSI Skill Filter** — spend >=60% of effort on real analog physics & circuits, not endless CSS polish.
7. **Always build for Global + India together** — clean English UI with regional PPP pricing (Razorpay INR + Paddle/LemonSqueezy USD/EUR).
8. **Do not jump ahead of Phase 0** — ship a rock-solid 60 FPS X-Ray + 6 verified challenges before touching `npm` SDK publishing or Phase-3 expansions.

---

## 12. Kickoff Prompt for Your Brand-New Conversation

*(Save this file as `SILICON_PLATFORM_BLUEPRINT.md`, attach it to a new chat, and paste this exact prompt:)*

> *"Read `SILICON_PLATFORM_BLUEPRINT.md` completely. Follow the exact build order and do NOT jump ahead to Phase 1/2 features (no auth, no payments, no `npm` publishing yet). Execute **Phase 0 / Step 1** strictly: scaffold the `pnpm` monorepo (`packages/spice-worker`, `packages/xray-math`, `packages/spec-grader`, `packages/circuit-ui`, `apps/analogbench`), integrate `ngspice`-WASM inside a non-blocking Web Worker with an 8-second watchdog and clean state reset, bundle a minimal stripped SKY130 BSIM4 MOSFET model card (~200 KB), and build a working local browser demo simulating a SKY130 2-Stage Miller Op-Amp (`.op` + `show all` parser + `.ac` + Tian `.stb` loop-gain stability) plotted cleanly at 60 FPS in `uPlot`. Verify it builds and runs cleanly locally before moving to Step 2."*
