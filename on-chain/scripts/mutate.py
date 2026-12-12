#!/usr/bin/env python3
"""
Mutation testing runner for Citax Vault Aiken Plutus V3 validators.

Runs every mutant inside an isolated temporary copy of `on-chain/` (reusing
`build/packages` so Aiken stays offline and fast). Workspace `.ak` source files
and `blueprint/plutus.json` are NEVER modified.

Exit code:
  0  if 100% of mutants compile cleanly and are killed by `aiken check`
  1  if any mutant survives or fails to compile
"""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor, as_completed
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from dataclasses import dataclass
from pathlib import Path


@dataclass(frozen=True)
class Mutant:
    id: str
    rel_path: str
    module_filter: str | None
    old: str
    new: str
    description: str
    equivalent_reason: str = ""


MUTANTS: list[Mutant] = [
    # --- lib/protocol_settings.ak (7 mutants) ---
    Mutant(
        "M01",
        "lib/protocol_settings.ak",
        None,
        "expect settings.fee_bps >= 0 && settings.fee_bps <= max_fee_bps",
        "expect settings.fee_bps <= max_fee_bps",
        "Allow negative fee_bps in ProtocolSettings",
    ),
    Mutant(
        "M02",
        "lib/protocol_settings.ak",
        None,
        "expect settings.fee_bps >= 0 && settings.fee_bps <= max_fee_bps",
        "expect settings.fee_bps >= 0",
        "Bypass 500 bps hard fee ceiling (max_fee_bps)",
    ),
    Mutant(
        "M03",
        "lib/protocol_settings.ak",
        None,
        "expect settings.min_fee_lovelace >= 0",
        "expect True",
        "Allow negative min_fee_lovelace in ProtocolSettings",
    ),
    Mutant(
        "M04",
        "lib/protocol_settings.ak",
        None,
        "if settings.fee_bps == 0 || amount_lovelace <= 0 {",
        "if settings.fee_bps == 0 {",
        "Charge fee on zero/negative lovelace outflow",
    ),
    Mutant(
        "M05",
        "lib/protocol_settings.ak",
        None,
        "math.max(settings.min_fee_lovelace, raw_fee)",
        "raw_fee",
        "Drop min_fee_lovelace floor in compute_fee",
    ),
    Mutant(
        "M06",
        "lib/protocol_settings.ak",
        None,
        "math.max(settings.min_fee_lovelace, raw_fee)",
        "settings.min_fee_lovelace",
        "Drop percentage bps scaling in compute_fee",
    ),
    Mutant(
        "M07",
        "lib/protocol_settings.ak",
        None,
        "lower + 1 >= target_ms",
        "lower >= target_ms",
        "Break exclusive lower-bound deadline boundary (off-by-1 ms)",
    ),
    # --- validators/protocol_fee_guard.ak (6 mutants) ---
    Mutant(
        "M08",
        "validators/protocol_fee_guard.ak",
        "protocol_fee_guard",
        "expect !settings.pause_protocol",
        "expect True",
        "Bypass global pause_protocol in protocol_fee_guard",
    ),
    Mutant(
        "M09",
        "validators/protocol_fee_guard.ak",
        "protocol_fee_guard",
        "if expected_fee == 0 {",
        "if expected_fee >= 0 {",
        "Skip fee enforcement for all vault spends",
    ),
    Mutant(
        "M10",
        "validators/protocol_fee_guard.ak",
        "protocol_fee_guard",
        "out.address == settings.fee_collector && lovelace_of(out.value) >= expected_fee",
        "True && lovelace_of(out.value) >= expected_fee",
        "Allow paying vault fee to arbitrary attacker address",
    ),
    Mutant(
        "M11",
        "validators/protocol_fee_guard.ak",
        "protocol_fee_guard",
        "lovelace_of(out.value) >= expected_fee",
        "lovelace_of(out.value) >= expected_fee - 1",
        "Allow 1-lovelace fee underpayment in protocol_fee_guard",
    ),
    Mutant(
        "M12",
        "validators/protocol_fee_guard.ak",
        "protocol_fee_guard",
        "lovelace_of(out.value) >= expected_fee",
        "lovelace_of(out.value) > 0",
        "Accept 1 lovelace instead of full vault protocol fee",
    ),
    Mutant(
        "M13",
        "validators/protocol_fee_guard.ak",
        "protocol_fee_guard",
        "out.datum == InlineDatum(\n                expected_tag,\n              )",
        "True",
        "Drop anti-double-satisfaction InlineDatum(FeeTag) check",
    ),
    # --- validators/milestone_escrow.ak (15 mutants) ---
    Mutant(
        "M14",
        "validators/milestone_escrow.ak",
        "milestone_escrow",
        "expect datum.amount_lovelace > 0",
        "expect True",
        "Allow zero/negative escrow amount in Approve",
        equivalent_reason="Defense-in-depth: `expected_payout = amount - fee; expect expected_payout > 0` already rejects amount <= 0",
    ),
    Mutant(
        "M15",
        "validators/milestone_escrow.ak",
        "milestone_escrow",
        "expect own_input.output.value == from_lovelace(datum.amount_lovelace)",
        "expect True",
        "Allow surplus ADA or foreign tokens to be swept in Approve (L2)",
    ),
    Mutant(
        "M16",
        "validators/milestone_escrow.ak",
        "milestone_escrow",
        "expect !settings.pause_protocol",
        "expect True",
        "Allow escrow Approve while protocol is paused",
    ),
    Mutant(
        "M17",
        "validators/milestone_escrow.ak",
        "milestone_escrow",
        "expect authorized",
        "expect True",
        "Allow unauthorized stranger to Approve escrow",
    ),
    Mutant(
        "M18",
        "validators/milestone_escrow.ak",
        "milestone_escrow",
        "expect expected_payout > 0",
        "expect True",
        "Allow zero/negative net contractor payout",
    ),
    Mutant(
        "M19",
        "validators/milestone_escrow.ak",
        "milestone_escrow",
        "total_tagged >= datum.amount_lovelace",
        "total_tagged >= expected_payout",
        "Re-open self-double-satisfaction when payee == fee_collector (L1)",
    ),
    Mutant(
        "M20",
        "validators/milestone_escrow.ak",
        "milestone_escrow",
        "out.address == datum.payee && lovelace_of(out.value) >= expected_payout",
        "True && lovelace_of(out.value) >= expected_payout",
        "Allow redirecting contractor payout to attacker address",
    ),
    Mutant(
        "M21",
        "validators/milestone_escrow.ak",
        "milestone_escrow",
        "lovelace_of(out.value) >= expected_payout",
        "lovelace_of(out.value) >= expected_payout - 1",
        "Allow 1-lovelace contractor payout shortfall",
    ),
    Mutant(
        "M22",
        "validators/milestone_escrow.ak",
        "milestone_escrow",
        "lovelace_of(out.value) >= expected_payout && out.datum == InlineDatum(\n                  expected_tag,\n                )",
        "lovelace_of(out.value) >= expected_payout && True",
        "Drop EscrowPayoutTag anti-double-satisfaction on payee output",
    ),
    Mutant(
        "M23",
        "validators/milestone_escrow.ak",
        "milestone_escrow",
        "out.address == settings.fee_collector && lovelace_of(out.value) >= fee",
        "True && lovelace_of(out.value) >= fee",
        "Allow redirecting escrow protocol fee to attacker address",
    ),
    Mutant(
        "M24",
        "validators/milestone_escrow.ak",
        "milestone_escrow",
        "lovelace_of(out.value) >= fee",
        "lovelace_of(out.value) >= fee - 1",
        "Allow 1-lovelace escrow protocol fee underpayment",
    ),
    Mutant(
        "M25",
        "validators/milestone_escrow.ak",
        "milestone_escrow",
        "lovelace_of(out.value) >= fee && out.datum == InlineDatum(\n                  expected_tag,\n                )",
        "lovelace_of(out.value) >= fee && True",
        "Drop EscrowPayoutTag anti-double-satisfaction on fee output",
    ),
    Mutant(
        "M26",
        "validators/milestone_escrow.ak",
        "milestone_escrow",
        "payee_paid && fee_paid",
        "payee_paid",
        "Skip escrow protocol fee check completely",
    ),
    Mutant(
        "M27",
        "validators/milestone_escrow.ak",
        "milestone_escrow",
        "is_authorized(datum.payer, tx.extra_signatories, tx.withdrawals) && protocol_settings.is_after_or_at(",
        "True && protocol_settings.is_after_or_at(",
        "Allow stranger to trigger escrow Refund after deadline",
    ),
    Mutant(
        "M28",
        "validators/milestone_escrow.ak",
        "milestone_escrow",
        "&& protocol_settings.is_after_or_at(\n          tx.validity_range,\n          datum.deadline,\n        )",
        "&& True",
        "Allow early escrow Refund before deadline",
    ),
]


def setup_sandbox(on_chain_dir: Path, sandbox_dir: Path) -> None:
    shutil.copy2(on_chain_dir / "aiken.toml", sandbox_dir / "aiken.toml")
    shutil.copytree(on_chain_dir / "lib", sandbox_dir / "lib")
    shutil.copytree(on_chain_dir / "validators", sandbox_dir / "validators")
    packages_src = on_chain_dir / "build" / "packages"
    if packages_src.exists():
        (sandbox_dir / "build").mkdir(parents=True, exist_ok=True)
        shutil.copytree(packages_src, sandbox_dir / "build" / "packages")


def run_aiken(sandbox_dir: Path) -> tuple[int, str]:
    # Run the full 95-test suite (no -m filter, since Aiken's -m matches test names, not modules).
    cmd = ["aiken", "check", "--seed", "1"]
    proc = subprocess.run(
        cmd,
        cwd=sandbox_dir,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        check=False,
    )
    return proc.returncode, proc.stdout


def main() -> int:
    on_chain_dir = Path(__file__).resolve().parent.parent
    start = time.monotonic()
    workers = min(4, max(1, os.cpu_count() or 2))

    print("=== Citax Vault · Aiken Mutation Testing (Isolated Parallel Sandbox) ===", flush=True)
    print(f"Source: {on_chain_dir} (read-only; workspace files are untouched; workers={workers})\n", flush=True)

    killed = 0
    equivalent: list[Mutant] = []
    survived: list[Mutant] = []
    compile_errors: list[tuple[Mutant, str]] = []

    with tempfile.TemporaryDirectory(prefix="citax-mutate-") as tmp:
        # Build one clean master sandbox on fast local tmpfs/ext4, verify baseline, then clone per worker.
        master = Path(tmp) / "master"
        master.mkdir()
        setup_sandbox(on_chain_dir, master)

        base_rc, base_out = run_aiken(master)
        if base_rc != 0:
            print("ERROR: Baseline `aiken check` failed before mutations!", flush=True)
            print(base_out, flush=True)
            return 1

        worker_dirs = [Path(tmp) / f"w{i}" for i in range(workers)]
        for wd in worker_dirs:
            shutil.copytree(master, wd)

        pool_lock = threading.Lock()
        available = list(worker_dirs)

        def eval_mutant(m: Mutant) -> tuple[Mutant, str, str]:
            with pool_lock:
                wd = available.pop()
            try:
                target = wd / m.rel_path
                original = target.read_text(encoding="utf-8")
                normalized = original.replace("\r\n", "\n")
                count = normalized.count(m.old)
                if count != 1:
                    return (m, "ERR", f"pattern matched {count} times (expected 1)")
                mutated = normalized.replace(m.old, m.new, 1)
                target.write_text(mutated, encoding="utf-8")
                try:
                    rc, out = run_aiken(wd)
                finally:
                    target.write_text(original, encoding="utf-8")

                reached_tests = "Testing ..." in out or "Summary" in out
                if rc != 0 and reached_tests:
                    return (m, "KILLED", "")
                if rc == 0:
                    return (m, "SURVIV", "")
                return (m, "ERR", out.strip()[-400:])
            finally:
                with pool_lock:
                    available.append(wd)

        results: dict[str, tuple[Mutant, str, str]] = {}
        with ThreadPoolExecutor(max_workers=workers) as ex:
            futs = [ex.submit(eval_mutant, m) for m in MUTANTS]
            for fut in as_completed(futs):
                m, status, detail = fut.result()
                results[m.id] = (m, status, detail)
                print(f"[{status:<6}] {m.id} · {m.description}", flush=True)

        for m in MUTANTS:
            _, status, detail = results[m.id]
            if status == "KILLED":
                killed += 1
            elif status == "SURVIV" and m.equivalent_reason:
                equivalent.append(m)
            elif status == "SURVIV":
                survived.append(m)
            else:
                compile_errors.append((m, detail))

    elapsed = time.monotonic() - start
    total = len(MUTANTS)
    non_eq = total - len(equivalent)
    pct = (killed / non_eq * 100.0) if non_eq else 0.0
    print(
        f"\nSummary: {killed}/{non_eq} non-equivalent mutants killed ({pct:.1f}%) "
        f"+ {len(equivalent)} equivalent defense-in-depth in {elapsed:.1f}s",
        flush=True,
    )
    if equivalent:
        print("\nEQUIVALENT (DEFENSE-IN-DEPTH) MUTANTS:", flush=True)
        for m in equivalent:
            print(f"  - {m.id} ({m.rel_path}): {m.equivalent_reason}", flush=True)

    if survived:
        print("\nSURVIVING MUTANTS:", flush=True)
        for m in survived:
            print(f"  - {m.id} ({m.rel_path}): {m.description}", flush=True)
    if compile_errors:
        print("\nMUTANTS WITH COMPILE/MATCH ERRORS:", flush=True)
        for m, err in compile_errors:
            print(f"  - {m.id} ({m.rel_path}): {err}", flush=True)

    return 0 if (killed == non_eq and not survived and not compile_errors) else 1


if __name__ == "__main__":
    sys.exit(main())
