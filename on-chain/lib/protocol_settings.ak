use aiken/interval.{Finite, IntervalBound}
use aiken/math
use cardano/address.{Address}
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
