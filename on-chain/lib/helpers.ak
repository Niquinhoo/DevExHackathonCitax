use cardano/address.{Address, Credential, Script, VerificationKey, from_script, from_verification_key}
use cardano/assets.{AssetName, PolicyId, add, from_lovelace}
use cardano/transaction.{
  InlineDatum, Input, NoDatum, Output, OutputReference, Transaction,
}
use contracts_library/settings/types.{SettingsDatum}
use contracts_library/smart_wallet/types.{WalletDatum} as sw_types
use protocol_settings.{ProtocolSettings}

pub const test_wallet_hash: ByteArray =
  #"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"

pub const test_wallet_token_name: AssetName = "vault"

pub const test_guard_hash: ByteArray =
  #"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"

pub const test_settings_policy: PolicyId =
  #"11111111111111111111111111111111111111111111111111111111"

pub const test_settings_token_name: AssetName = "settings"

pub const test_fee_collector_vkh: ByteArray =
  #"22222222222222222222222222222222222222222222222222222222"

pub const test_payer_vkh: ByteArray =
  #"33333333333333333333333333333333333333333333333333333333"

pub const test_payee_vkh: ByteArray =
  #"44444444444444444444444444444444444444444444444444444444"

pub const test_arbiter_vkh: ByteArray =
  #"55555555555555555555555555555555555555555555555555555555"

pub const test_stranger_vkh: ByteArray =
  #"66666666666666666666666666666666666666666666666666666666"

pub const test_tx_hash: ByteArray =
  #"0000000000000000000000000000000000000000000000000000000000000000"

pub fn test_wallet_cred() -> Credential {
  Script(test_wallet_hash)
}

pub fn test_fee_collector_addr() -> Address {
  from_verification_key(test_fee_collector_vkh)
}

pub fn test_payee_addr() -> Address {
  from_verification_key(test_payee_vkh)
}

pub fn mock_output_reference(index: Int) -> OutputReference {
  OutputReference { transaction_id: test_tx_hash, output_index: index }
}

pub fn default_protocol_settings(paused: Bool, fee_bps: Int) -> ProtocolSettings {
  ProtocolSettings {
    pause_protocol: paused,
    fee_bps,
    min_fee_lovelace: 1_500_000,
    fee_collector: test_fee_collector_addr(),
  }
}

pub fn with_protocol_settings(
  tx: Transaction,
  settings: ProtocolSettings,
) -> Transaction {
  with_settings_under(tx, settings, test_settings_policy, test_settings_token_name)
}

/// Prepend a Settings-shaped reference input whose NFT is `policy.token_name`.
/// With the genuine `(test_settings_policy, test_settings_token_name)` it is the
/// authentic Settings UTxO; with any other pair it models an attacker-minted
/// forgery carrying attacker-chosen `ProtocolSettings`.
pub fn with_settings_under(
  tx: Transaction,
  settings: ProtocolSettings,
  policy: PolicyId,
  token_name: AssetName,
) -> Transaction {
  let settings_data: Data = settings
  let datum =
    SettingsDatum { current: settings_data, next: None, next_apply: None }
  let ref_input =
    Input {
      output_reference: mock_output_reference(99),
      output: Output {
        address: from_script(policy),
        value: from_lovelace(2_000_000) |> add(policy, token_name, 1),
        datum: InlineDatum(datum),
        reference_script: None,
      },
    }
  Transaction { ..tx, reference_inputs: [ref_input, ..tx.reference_inputs] }
}

pub fn mock_wallet_output(lovelace: Int, spenders: Pairs<ByteArray, Data>) -> Output {
  mock_named_wallet_output(test_wallet_token_name, lovelace, spenders)
}

/// Wallet UTxO identified by `(test_wallet_hash, token_name)`: lets a test put
/// two distinct Smart Wallets in one transaction.
pub fn mock_named_wallet_output(
  token_name: AssetName,
  lovelace: Int,
  spenders: Pairs<ByteArray, Data>,
) -> Output {
  let wallet_datum = WalletDatum { spenders, depositors: [] }
  Output {
    address: from_script(test_wallet_hash),
    value: from_lovelace(lovelace) |> add(test_wallet_hash, token_name, 1),
    datum: InlineDatum(wallet_datum),
    reference_script: None,
  }
}

pub fn mock_wallet_input(
  index: Int,
  lovelace: Int,
  spenders: Pairs<ByteArray, Data>,
) -> Input {
  Input {
    output_reference: mock_output_reference(index),
    output: mock_wallet_output(lovelace, spenders),
  }
}

pub fn mock_plain_output(address: Address, lovelace: Int) -> Output {
  Output {
    address,
    value: from_lovelace(lovelace),
    datum: NoDatum,
    reference_script: None,
  }
}

pub fn mock_tagged_output(address: Address, lovelace: Int, tag: Data) -> Output {
  Output {
    address,
    value: from_lovelace(lovelace),
    datum: InlineDatum(tag),
    reference_script: None,
  }
}

pub fn test_payer_cred() -> Credential {
  VerificationKey(test_payer_vkh)
}

pub fn test_arbiter_cred() -> Credential {
  VerificationKey(test_arbiter_vkh)
}
