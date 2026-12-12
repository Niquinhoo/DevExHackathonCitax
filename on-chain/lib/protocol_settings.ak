use aiken/fuzz
use aiken/interval.{Finite, IntervalBound, after, between}
use aiken/math
use cardano/address.{Address, from_verification_key}
use cardano/assets.{AssetName, PolicyId}
use cardano/transaction.{Transaction, ValidityRange}
use contracts_library/settings/utils.{get_settings_datum}

/// Hard on-chain upper bound on protocol fees: 500 bps = 5.00%.
/// Prevents a compromised or misconfigured admin from extracting excessive fees.
pub const max_fee_bps: Int = 500

/// Global Citax Vault protocol settings stored in the contracts-library
/// untyped `settings` UTxO (`SettingsDatum.current`).
pub type ProtocolSettings {
  pause_protocol: Bool,
  /// Basis points charged on net lovelace outflows / milestone approvals (0..500).
  fee_bps: Int,
  /// Minimum fee in lovelace when `fee_bps > 0` (recommended >= 1_500_000 to
  /// satisfy Cardano min-UTxO with an inline anti-double-satisfaction datum).
  min_fee_lovelace: Int,
  /// Protocol treasury address receiving fees.
  fee_collector: Address,
}

/// Read and validate `ProtocolSettings` from the authenticated Settings
/// reference input. `settings_policy` and `settings_token_name` MUST come from
/// compile-time validator parameters, never from a datum or redeemer.
pub fn read(
  tx: Transaction,
  settings_policy: PolicyId,
  settings_token_name: AssetName,
) -> ProtocolSettings {
  let datum = get_settings_datum(tx, settings_policy, settings_token_name)
  expect settings: ProtocolSettings = datum.current
  expect settings.fee_bps >= 0 && settings.fee_bps <= max_fee_bps
  expect settings.min_fee_lovelace >= 0
  settings
}

/// Compute the required protocol fee in lovelace for a positive lovelace amount.
/// Returns 0 if `fee_bps == 0` or `amount_lovelace <= 0`.
pub fn compute_fee(amount_lovelace: Int, settings: ProtocolSettings) -> Int {
  if settings.fee_bps == 0 || amount_lovelace <= 0 {
    0
  } else {
    let raw_fee = amount_lovelace * settings.fee_bps / 10_000
    math.max(settings.min_fee_lovelace, raw_fee)
  }
}

/// Returns `True` iff the transaction validity range's **lower bound** is finite
/// and guaranteed to be `>= target_ms` (POSIX milliseconds).
/// Never checks the upper bound, preventing early-unlock / early-refund attacks.
pub fn is_after_or_at(range: ValidityRange, target_ms: Int) -> Bool {
  when range.lower_bound is {
    IntervalBound { bound_type: Finite(lower), is_inclusive } ->
      if is_inclusive {
        lower >= target_ms
      } else {
        lower + 1 >= target_ms
      }
    _ -> False
  }
}

// ----------------------------- PROPERTY / FUZZ TESTS -------------------------

fn fuzz_settings(fee_bps: Int, min_fee_lovelace: Int) -> ProtocolSettings {
  ProtocolSettings {
    pause_protocol: False,
    fee_bps,
    min_fee_lovelace,
    fee_collector: from_verification_key(
      #"22222222222222222222222222222222222222222222222222222222",
    ),
  }
}

test fuzz_compute_fee_respects_floor_and_bps(
  (amount, fee_bps) via fuzz.both(
    fuzz.int_between(1, 10_000_000_000_000),
    fuzz.int_between(0, max_fee_bps),
  ),
) {
  let min_fee = 1_500_000
  let s = fuzz_settings(fee_bps, min_fee)
  let fee = compute_fee(amount, s)
  if fee_bps == 0 {
    fee == 0
  } else {
    fee >= min_fee && fee >= amount * fee_bps / 10_000
  }
}

test fuzz_compute_fee_monotonic_in_amount(
  ((a, delta), fee_bps) via fuzz.both(
    fuzz.both(
      fuzz.int_between(1, 1_000_000_000),
      fuzz.int_between(0, 1_000_000_000),
    ),
    fuzz.int_between(1, max_fee_bps),
  ),
) {
  let s = fuzz_settings(fee_bps, 1_500_000)
  compute_fee(a, s) <= compute_fee(a + delta, s)
}

test fuzz_compute_fee_zero_or_negative_amount(
  (amount, fee_bps) via fuzz.both(
    fuzz.int_between(-1_000_000, 0),
    fuzz.int_between(0, max_fee_bps),
  ),
) {
  let s = fuzz_settings(fee_bps, 1_500_000)
  compute_fee(amount, s) == 0
}

test fuzz_is_after_or_at_strictly_checks_lower_bound(
  (deadline, offset) via fuzz.both(
    fuzz.int_between(1_000_000, 2_000_000_000_000),
    fuzz.int_between(0, 1_000_000),
  ),
) {
  let valid_after = is_after_or_at(after(deadline + offset), deadline)
  let invalid_spanning =
    !is_after_or_at(between(deadline - offset - 1, deadline + offset + 1000), deadline)
  valid_after && invalid_spanning
}

test unit_compute_fee_enforces_min_fee_floor() {
  // Small outflow (10 ADA * 50 bps = 0.05 ADA) must clamp up to min_fee_lovelace (1.5 ADA).
  let s = fuzz_settings(50, 1_500_000)
  compute_fee(10_000_000, s) == 1_500_000
}
