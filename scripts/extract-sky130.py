#!/usr/bin/env python3
"""
Extract a minimal, continuous-bin, Apache-2.0 SKY130 1.8 V BSIM4 model bundle
(tt / ss / ff corners for nfet_01v8 and pfet_01v8) directly from the official
google/skywater-pdk-libs-sky130_fd_pr repository.

Each device & corner gets a seamless 2 (W) x 5 (L) = 10-bin BSIM4 grid covering
W = 0.35um..1000um and L = 0.145um..100um with zero bin-lookup gaps and zero
unresolved {...} parameter expressions.
"""

from __future__ import annotations

import os
import re
import urllib.request
from pathlib import Path

BASE_URL = (
    "https://raw.githubusercontent.com/google/skywater-pdk-libs-sky130_fd_pr/main/cells"
)
OUT_DIR = Path(__file__).resolve().parent.parent / "packages" / "spice-worker" / "src" / "pdk"

# Target seamless 2 W x 5 L grid.
# Each entry: (source_wmin, out_wmin, out_wmax)
W_BANDS = [
    (1.68e-6, 3.5e-7, 3.0e-6),
    (7.0e-6, 3.0e-6, 1.0e-3),
]
# Each entry: (source_lmin, out_lmin, out_lmax)
L_BANDS = [
    (1.5e-7, 1.45e-7, 2.5e-7),
    (2.5e-7, 2.5e-7, 5.0e-7),
    (5.0e-7, 5.0e-7, 1.0e-6),
    (1.0e-6, 1.0e-6, 2.0e-6),
    (2.0e-6, 2.0e-6, 1.0e-4),
]

# Official SkyWater nominal LOD/stress diff constants (from sky130_fd_pr models/parameters)
NOMINAL_PARAMS = {
    "sky130_fd_pr__nfet_01v8__toxe_slope_spectre": 0.0,
    "sky130_fd_pr__nfet_01v8__vth0_slope_spectre": 0.0,
    "sky130_fd_pr__nfet_01v8__voff_slope_spectre": 0.0,
    "sky130_fd_pr__nfet_01v8__nfactor_slope_spectre": 0.0,
    "sky130_fd_pr__nfet_01v8__toxe_slope": 0.0,
    "sky130_fd_pr__nfet_01v8__vth0_slope": 0.0,
    "sky130_fd_pr__nfet_01v8__vth0_slope1": 0.0,
    "sky130_fd_pr__nfet_01v8__voff_slope": 0.0,
    "sky130_fd_pr__nfet_01v8__voff_slope1": 0.0,
    "sky130_fd_pr__nfet_01v8__nfactor_slope": 0.0,
    "sky130_fd_pr__nfet_01v8__nfactor_slope1": 0.0,
    "sky130_fd_pr__pfet_01v8__toxe_slope_spectre": 0.0,
    "sky130_fd_pr__pfet_01v8__vth0_slope_spectre": 0.0,
    "sky130_fd_pr__pfet_01v8__voff_slope_spectre": 0.0,
    "sky130_fd_pr__pfet_01v8__nfactor_slope_spectre": 0.0,
    "sky130_fd_pr__pfet_01v8__toxe_slope": 0.0,
    "sky130_fd_pr__pfet_01v8__vth0_slope": 0.0,
    "sky130_fd_pr__pfet_01v8__vth0_slope1": 0.0,
    "sky130_fd_pr__pfet_01v8__voff_slope": 0.0,
    "sky130_fd_pr__pfet_01v8__voff_slope1": 0.0,
    "sky130_fd_pr__pfet_01v8__nfactor_slope": 0.0,
    "sky130_fd_pr__pfet_01v8__nfactor_slope1": 0.0,
    "sky130_fd_pr__pfet_01v8__wlod_diff": 0.0,
    "sky130_fd_pr__pfet_01v8__kvth0_diff": 3.29e-8,
    "sky130_fd_pr__pfet_01v8__lkvth0_diff": 0.0,
    "sky130_fd_pr__pfet_01v8__wkvth0_diff": 2.0e-7,
    "sky130_fd_pr__pfet_01v8__ku0_diff": 4.5e-8,
    "sky130_fd_pr__pfet_01v8__lku0_diff": 0.0,
    "sky130_fd_pr__pfet_01v8__wku0_diff": 2.5e-7,
    "sky130_fd_pr__pfet_01v8__kvsat_diff": 0.5,
    "sky130_fd_pr__nfet_01v8__wlod_diff": 0.0,
    "sky130_fd_pr__nfet_01v8__kvth0_diff": 0.0,
    "sky130_fd_pr__nfet_01v8__lkvth0_diff": 0.0,
    "sky130_fd_pr__nfet_01v8__wkvth0_diff": 0.0,
    "sky130_fd_pr__nfet_01v8__ku0_diff": 0.0,
    "sky130_fd_pr__nfet_01v8__lku0_diff": 0.0,
    "sky130_fd_pr__nfet_01v8__wku0_diff": 0.0,
    "sky130_fd_pr__nfet_01v8__kvsat_diff": 0.0,
    # Safe dummy geometry so any slope term multiplied by 0 evaluates cleanly
    "l": 1e-6,
    "w": 1e-6,
    "mult": 1.0,
}

# Remove mismatch-only or verbose redundant parameters if needed while keeping full BSIM4 physics.
# Keep all BSIM4 physical parameters; just compact formatting cleanly.
DROP_PARAMS: set[str] = set()


def fetch(url: str) -> str:
    print(f"Fetching {url} ...")
    with urllib.request.urlopen(url, timeout=30) as resp:
        return resp.read().decode("utf-8")


def parse_bins(spice_text: str) -> list[dict[str, str]]:
    pattern = re.compile(
        r"\.model\s+(\S+)\s+(\w+)\s*\n(.*?)(?=\n\.model\b|\n\.ends\b|\Z)",
        re.DOTALL | re.IGNORECASE,
    )
    bins: list[dict[str, str]] = []
    for _name, _mtype, body in pattern.findall(spice_text):
        params: dict[str, str] = {}
        for raw_line in body.splitlines():
            line = raw_line.strip()
            if not line or line.startswith("*"):
                continue
            if line.startswith("+"):
                line = line[1:]
            # Strip inline comments if any
            line = re.sub(r"\$.*$", "", line)
            for key, val in re.findall(r"([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(\{[^}]+\}|\S+)", line):
                params[key.lower()] = val
        if "lmin" in params and "wmin" in params:
            bins.append(params)
    return bins


def resolve_expr(val: str) -> str:
    if not (val.startswith("{") and val.endswith("}")):
        return val
    expr = val[1:-1].strip()
    # Replace known sky130 params with numeric literals
    # Sort longest-first so substrings never collide
    for k in sorted(NOMINAL_PARAMS, key=len, reverse=True):
        expr = re.sub(rf"\b{re.escape(k)}\b", repr(NOMINAL_PARAMS[k]), expr)
    # Any remaining mismatch slope magnitude term multiplies slope_spectre=0
    expr = re.sub(r"\bsky130_fd_pr__[a-z0-9_]+__[a-z0-9_]+_slope\d*\b", "0.0", expr)
    # Handle sqrt safely
    import math

    result = eval(expr, {"__builtins__": {}}, {"sqrt": math.sqrt})  # noqa: S307
    if not isinstance(result, (int, float)):
        raise ValueError(f"Expression did not evaluate to number: {val} -> {result!r}")
    return format_num(float(result))


def format_num(x: float) -> str:
    if x == 0.0:
        return "0"
    s = f"{x:.7g}"
    return s


def pick_bin(bins: list[dict[str, str]], target_wmin: float, target_lmin: float) -> dict[str, str]:
    # Try exact tolerance match first
    for b in bins:
        bw = float(b["wmin"])
        bl = float(b["lmin"])
        if abs(bw - target_wmin) / target_wmin < 0.02 and abs(bl - target_lmin) / target_lmin < 0.02:
            return dict(b)
    # Fallback for narrow band: 1.0e-6
    if abs(target_wmin - 1.68e-6) / 1.68e-6 < 0.05:
        for b in bins:
            bw = float(b["wmin"])
            bl = float(b["lmin"])
            if abs(bw - 1.0e-6) / 1.0e-6 < 0.02 and abs(bl - target_lmin) / target_lmin < 0.02:
                return dict(b)
    raise RuntimeError(f"Could not find SKY130 bin for wmin={target_wmin}, lmin={target_lmin}")


def compact_val(v: str) -> str:
    resolved = resolve_expr(v)
    try:
        num = float(resolved)
        return format_num(num)
    except ValueError:
        return resolved


def emit_model_card(
    model_name: str, mos_type: str, params: dict[str, str], wmin: float, wmax: float, lmin: float, lmax: float
) -> str:
    out_params: dict[str, str] = {}
    for k, v in params.items():
        if k in DROP_PARAMS:
            continue
        out_params[k] = compact_val(v)

    out_params["wmin"] = format_num(wmin)
    out_params["wmax"] = format_num(wmax)
    out_params["lmin"] = format_num(lmin)
    out_params["lmax"] = format_num(lmax)
    out_params["level"] = "54"
    out_params["version"] = "4.5"

    # Guarantee zero unresolved braces
    for k, v in out_params.items():
        if "{" in v or "}" in v:
            raise RuntimeError(f"Unresolved expression in {model_name} param {k}={v}")

    # Emit compact key=value pairs wrapped to <= 120 chars per line
    ordered_keys = ["level", "version", "lmin", "lmax", "wmin", "wmax"]
    remaining = sorted(k for k in out_params if k not in ordered_keys)
    pairs = [f"{k}={out_params[k]}" for k in ordered_keys + remaining]

    lines = [f".model {model_name} {mos_type}"]
    cur = "+"
    for p in pairs:
        if len(cur) + 1 + len(p) > 120:
            lines.append(cur)
            cur = f"+ {p}"
        else:
            cur = f"{cur} {p}"
    if cur != "+":
        lines.append(cur)
    return "\n".join(lines)


def build_device_corner(dev: str, mos_type: str, model_base: str, corner: str) -> str:
    url = f"{BASE_URL}/{dev}/sky130_fd_pr__{dev}__{corner}.pm3.spice"
    raw = fetch(url)
    bins = parse_bins(raw)
    print(f"  Parsed {len(bins)} bins from {dev}__{corner}")

    cards: list[str] = []
    idx = 0
    for src_w, out_wmin, out_wmax in W_BANDS:
        for src_l, out_lmin, out_lmax in L_BANDS:
            chosen = pick_bin(bins, src_w, src_l)
            card = emit_model_card(
                f"{model_base}.{idx}",
                mos_type,
                chosen,
                out_wmin,
                out_wmax,
                out_lmin,
                out_lmax,
            )
            cards.append(card)
            idx += 1

    header = (
        f"* SKY130 {dev} ({corner.upper()} corner) — Stripped 2x5 continuous BSIM4.5 bin grid\n"
        "* Derived from google/skywater-pdk-libs-sky130_fd_pr (Apache License 2.0)\n"
        "* Modifications: selected 10 seamless bins covering W=0.35u..1000u, L=0.145u..100u,\n"
        "* resolved mismatch/LOD expressions at nominal values, compacted formatting.\n"
    )
    text = header + "\n".join(cards) + "\n"
    assert "{" not in text and "}" not in text, f"Found stray braces in {dev}/{corner}"
    return text


def write_ts_module(corner: str, nmos_text: str, pmos_text: str) -> Path:
    c_up = corner.upper()
    out_path = OUT_DIR / f"sky130_{corner}.ts"
    content = (
        f"// Auto-generated by scripts/extract-sky130.py — Apache-2.0 derived work\n"
        f"// Copyright 2020 The SkyWater PDK Authors (https://github.com/google/skywater-pdk-libs-sky130_fd_pr)\n"
        f"export const SKY130_NMOS_{c_up} = `\n{nmos_text}`;\n\n"
        f"export const SKY130_PMOS_{c_up} = `\n{pmos_text}`;\n"
    )
    out_path.write_text(content, encoding="utf-8")
    return out_path


def write_index() -> Path:
    out_path = OUT_DIR / "index.ts"
    content = '''import type { ProcessCorner } from "../types.js";
import { SKY130_NMOS_TT, SKY130_PMOS_TT } from "./sky130_tt.js";
import { SKY130_NMOS_SS, SKY130_PMOS_SS } from "./sky130_ss.js";
import { SKY130_NMOS_FF, SKY130_PMOS_FF } from "./sky130_ff.js";

export {
  SKY130_NMOS_TT,
  SKY130_PMOS_TT,
  SKY130_NMOS_SS,
  SKY130_PMOS_SS,
  SKY130_NMOS_FF,
  SKY130_PMOS_FF,
};

/**
 * Compatibility subcircuit wrappers so both direct M-cards (sky130_nfet_01v8)
 * and official SKY130 X-cards (sky130_fd_pr__nfet_01v8) work seamlessly.
 * Units are standard SI meters (no .option scale=1u required).
 */
export const SKY130_SUBCKTS = `
* SKY130 compatibility subcircuits (SI meter units)
.subckt sky130_fd_pr__nfet_01v8 d g s b w=1u l=0.5u nf=1 m=1 ad=0 as=0 pd=0 ps=0
.param _ad={ad>0 ? ad : w*0.5u}
.param _as={as>0 ? as : w*0.5u}
.param _pd={pd>0 ? pd : 2*(w+0.5u)}
.param _ps={ps>0 ? ps : 2*(w+0.5u)}
M1 d g s b sky130_nfet_01v8 w={w} l={l} nf={nf} m={m} ad={_ad} as={_as} pd={_pd} ps={_ps}
.ends sky130_fd_pr__nfet_01v8

.subckt sky130_fd_pr__pfet_01v8 d g s b w=1u l=0.5u nf=1 m=1 ad=0 as=0 pd=0 ps=0
.param _ad={ad>0 ? ad : w*0.5u}
.param _as={as>0 ? as : w*0.5u}
.param _pd={pd>0 ? pd : 2*(w+0.5u)}
.param _ps={ps>0 ? ps : 2*(w+0.5u)}
M1 d g s b sky130_pfet_01v8 w={w} l={l} nf={nf} m={m} ad={_ad} as={_as} pd={_pd} ps={_ps}
.ends sky130_fd_pr__pfet_01v8
`;

/**
 * Returns the stripped SKY130 BSIM4 corner model cards (NMOS + PMOS + subckt wrappers).
 * Standard semiconductor corner convention:
 * - sf = Slow NMOS / Fast PMOS
 * - fs = Fast NMOS / Slow PMOS
 */
export function getSky130CornerModels(corner: ProcessCorner = "tt"): string {
  switch (corner) {
    case "tt":
      return `${SKY130_NMOS_TT}\\n${SKY130_PMOS_TT}\\n${SKY130_SUBCKTS}`;
    case "ss":
      return `${SKY130_NMOS_SS}\\n${SKY130_PMOS_SS}\\n${SKY130_SUBCKTS}`;
    case "ff":
      return `${SKY130_NMOS_FF}\\n${SKY130_PMOS_FF}\\n${SKY130_SUBCKTS}`;
    case "sf":
      return `${SKY130_NMOS_SS}\\n${SKY130_PMOS_FF}\\n${SKY130_SUBCKTS}`;
    case "fs":
      return `${SKY130_NMOS_FF}\\n${SKY130_PMOS_SS}\\n${SKY130_SUBCKTS}`;
  }
}

export const SKY130_PDK_META = {
  name: "SKY130 (stripped 1.8V BSIM4.5)",
  license: "Apache-2.0",
  wRangeMeters: [3.5e-7, 1.0e-3] as const,
  lRangeMeters: [1.45e-7, 1.0e-4] as const,
  binsPerDevice: 10,
  totalBytes:
    SKY130_NMOS_TT.length +
    SKY130_PMOS_TT.length +
    SKY130_NMOS_SS.length +
    SKY130_PMOS_SS.length +
    SKY130_NMOS_FF.length +
    SKY130_PMOS_FF.length,
};
'''
    out_path.write_text(content, encoding="utf-8")
    return out_path


def main() -> None:
    os.makedirs(OUT_DIR, exist_ok=True)
    total = 0
    for corner in ("tt", "ss", "ff"):
        nmos = build_device_corner("nfet_01v8", "nmos", "sky130_nfet_01v8", corner)
        pmos = build_device_corner("pfet_01v8", "pmos", "sky130_pfet_01v8", corner)
        p = write_ts_module(corner, nmos, pmos)
        sz = p.stat().st_size
        total += sz
        print(f"Wrote {p} ({sz:,} bytes)")
    idx = write_index()
    print(f"Wrote {idx} ({idx.stat().st_size:,} bytes)")
    print(f"Total SKY130 corner model bundle: {total:,} bytes ({total / 1024:.1f} KB)")


if __name__ == "__main__":
    main()
