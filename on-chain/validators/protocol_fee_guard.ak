use aiken/collection/list
use cardano/address.{Credential, Script}
use cardano/assets.{AssetName, PolicyId, add, from_lovelace, lovelace_of}
use cardano/certificate.{
  Certificate, DelegateBlockProduction, DelegateCredential, RegisterCredential,
  UnregisterCredential,
}
use cardano/transaction.{InlineDatum, Input, Output, Transaction, placeholder}
use contracts_library/smart_wallet/checks.{sum_at_credential}
use contracts_library/smart_wallet/withdrawal.{
  Spender, reference_publish, reference_withdraw, stateless_data_valid,
}
use helpers.{
  default_protocol_settings, mock_output_reference, mock_plain_output,
  mock_tagged_output, mock_wallet_input, mock_wallet_output,
  test_fee_collector_addr, test_guard_hash, test_payee_addr,
  test_settings_policy, test_settings_token_name, test_wallet_cred,
  test_wallet_hash, test_wallet_token_name, with_protocol_settings,
}
use protocol_settings

/// Anti-double-satisfaction datum tag required on the protocol fee output.
/// Binds the fee payment uniquely to `(wallet, wallet_token_name)` so two
/// Smart Wallets spending in the same transaction cannot share a single fee.
pub type FeeTag {
  wallet: Credential,
  wallet_token_name: AssetName,
}

/// Custom Citax Vault `withdraw-0` spender rule for `ContractsLibrary` Smart Wallet.
///
/// Enforces:
/// 1. Global `!pause_protocol` read from the authenticated `ProtocolSettings`
///    reference input.
/// 2. Protocol fee payment (`max(min_fee_lovelace, net_outflow * fee_bps / 10_000)`)
///    to `settings.fee_collector` tagged with `InlineDatum(FeeTag)` whenever
///    `fee_bps > 0` and `net_outflow > 0`.
/// 3. Conway CIP-69 `publish` lifecycle via `contracts_library/smart_wallet/withdrawal.reference_publish`:
///    only allows registration with canonical stateless data (`0`) and only allows
///    unregistration when the script is actually leaving the wallet (`UpdatePermissions` / `Close`).
validator protocol_fee_guard(
  wallet: Credential,
  wallet_token_name: AssetName,
  settings_policy: PolicyId,
  settings_token_name: AssetName,
) {
  withdraw(_redeemer: Data, account: Credential, tx: Transaction) {
    expect Script(own_hash) = account
    reference_withdraw(
      tx,
      wallet,
      wallet_token_name,
      own_hash,
      Spender,
      fn(self) {
        let settings =
          protocol_settings.read(self, settings_policy, settings_token_name)
        expect !settings.pause_protocol

        let input_assets =
          sum_at_credential(
            list.map(self.inputs, fn(i) { i.output }),
            wallet,
            wallet_token_name,
          )
        let output_assets =
          sum_at_credential(self.outputs, wallet, wallet_token_name)

        let net_outflow = lovelace_of(input_assets) - lovelace_of(output_assets)
        let expected_fee = protocol_settings.compute_fee(net_outflow, settings)

        if expected_fee == 0 {
          True
        } else {
          let expected_tag: Data = FeeTag { wallet, wallet_token_name }
          list.any(
            self.outputs,
            fn(out) {
              out.address == settings.fee_collector && lovelace_of(out.value) >= expected_fee && out.datum == InlineDatum(
                expected_tag,
              )
            },
          )
        }
      },
    )
  }

  publish(_redeemer: Data, certificate: Certificate, tx: Transaction) {
    reference_publish(
      certificate,
      tx,
      wallet,
      wallet_token_name,
      Spender,
      stateless_data_valid,
    )
  }

  else(_) {
    fail
  }
}

// --------------------------------- TESTS --------------------------------------

fn stateless_spenders() -> Pairs<ByteArray, Data> {
  let zero: Data = 0
  [Pair(test_guard_hash, zero)]
}

fn spend_tx(
  in_lovelace: Int,
  out_lovelace: Int,
  fee_paid: Int,
  fee_tag: Data,
) -> Transaction {
  let spenders = stateless_spenders()
  let fee_outputs =
    if fee_paid > 0 {
      [mock_tagged_output(test_fee_collector_addr(), fee_paid, fee_tag)]
    } else {
      []
    }
  Transaction {
    ..placeholder,
    inputs: [mock_wallet_input(0, in_lovelace, spenders)],
    outputs: list.concat(
      [
        mock_wallet_output(out_lovelace, spenders),
        mock_plain_output(test_payee_addr(), in_lovelace - out_lovelace),
      ],
      fee_outputs,
    ),
  }
}

fn run_withdraw(tx: Transaction) -> Bool {
  protocol_fee_guard.withdraw(
    test_wallet_cred(),
    test_wallet_token_name,
    test_settings_policy,
    test_settings_token_name,
    0,
    Script(test_guard_hash),
    tx,
  )
}

fn run_publish(cert: Certificate, tx: Transaction) -> Bool {
  protocol_fee_guard.publish(
    test_wallet_cred(),
    test_wallet_token_name,
    test_settings_policy,
    test_settings_token_name,
    0,
    cert,
    tx,
  )
}

test pass_spend_with_exact_percentage_fee() {
  // Net outflow = 500 ADA (500_000_000 lovelace), 50 bps = 0.50% -> 2_500_000 lovelace (> 1_500_000 min)
  let tag: Data =
    FeeTag { wallet: test_wallet_cred(), wallet_token_name: test_wallet_token_name }
  let tx =
    spend_tx(1_000_000_000, 500_000_000, 2_500_000, tag)
      |> with_protocol_settings(default_protocol_settings(False, 50))
  run_withdraw(tx)
}

test pass_spend_with_min_fee_floor() {
  // Net outflow = 50 ADA -> 0.50% is 0.25 ADA, floored to min_fee_lovelace = 1_500_000
  let tag: Data =
    FeeTag { wallet: test_wallet_cred(), wallet_token_name: test_wallet_token_name }
  let tx =
    spend_tx(100_000_000, 50_000_000, 1_500_000, tag)
      |> with_protocol_settings(default_protocol_settings(False, 50))
  run_withdraw(tx)
}

test pass_spend_zero_fee_bps() {
  let tag: Data = 0
  let tx =
    spend_tx(100_000_000, 50_000_000, 0, tag)
      |> with_protocol_settings(default_protocol_settings(False, 0))
  run_withdraw(tx)
}

test fail_spend_when_paused() fail {
  let tag: Data =
    FeeTag { wallet: test_wallet_cred(), wallet_token_name: test_wallet_token_name }
  let tx =
    spend_tx(1_000_000_000, 500_000_000, 2_500_000, tag)
      |> with_protocol_settings(default_protocol_settings(True, 50))
  run_withdraw(tx)
}

test fail_spend_underpaid_fee() fail {
  let tag: Data =
    FeeTag { wallet: test_wallet_cred(), wallet_token_name: test_wallet_token_name }
  // Needs 2_500_000, only pays 2_499_999
  let tx =
    spend_tx(1_000_000_000, 500_000_000, 2_499_999, tag)
      |> with_protocol_settings(default_protocol_settings(False, 50))
  run_withdraw(tx)
}

test fail_spend_double_satisfaction_wrong_tag() fail {
  // Fee output tagged for a DIFFERENT wallet token name -> must be rejected
  let wrong_tag: Data =
    FeeTag { wallet: test_wallet_cred(), wallet_token_name: "other_vault" }
  let tx =
    spend_tx(1_000_000_000, 500_000_000, 2_500_000, wrong_tag)
      |> with_protocol_settings(default_protocol_settings(False, 50))
  run_withdraw(tx)
}

test fail_spend_fake_settings_nft() fail {
  let tag: Data =
    FeeTag { wallet: test_wallet_cred(), wallet_token_name: test_wallet_token_name }
  // No authentic Settings reference input attached
  let tx = spend_tx(1_000_000_000, 500_000_000, 2_500_000, tag)
  run_withdraw(tx)
}

test fail_spend_excessive_fee_bps_cap() fail {
  let tag: Data =
    FeeTag { wallet: test_wallet_cred(), wallet_token_name: test_wallet_token_name }
  // 501 bps exceeds hard on-chain cap of 500 bps (5%)
  let tx =
    spend_tx(1_000_000_000, 500_000_000, 50_000_000, tag)
      |> with_protocol_settings(default_protocol_settings(False, 501))
  run_withdraw(tx)
}

test pass_publish_register_on_mint() {
  let tx =
    Transaction {
      ..placeholder,
      outputs: [mock_wallet_output(5_000_000, stateless_spenders())],
    }
  let cert =
    RegisterCredential {
      credential: Script(test_guard_hash),
      deposit: Never,
    }
  run_publish(cert, tx)
}

test pass_publish_unregister_on_close() {
  // Wallet input present, no wallet continuation output (Close burns NFT)
  let tx =
    Transaction {
      ..placeholder,
      inputs: [mock_wallet_input(0, 5_000_000, stateless_spenders())],
      outputs: [],
    }
  let cert =
    UnregisterCredential {
      credential: Script(test_guard_hash),
      refund: Never,
    }
  run_publish(cert, tx)
}

test fail_publish_unregister_during_spend() fail {
  // Wallet continuation STILL lists test_guard_hash -> must NOT allow unregistration
  let spenders = stateless_spenders()
  let tx =
    Transaction {
      ..placeholder,
      inputs: [mock_wallet_input(0, 5_000_000, spenders)],
      outputs: [mock_wallet_output(3_000_000, spenders)],
    }
  let cert =
    UnregisterCredential {
      credential: Script(test_guard_hash),
      refund: Never,
    }
  run_publish(cert, tx)
}

test fail_publish_delegate_rejected() fail {
  let tx =
    Transaction {
      ..placeholder,
      inputs: [
        Input {
          output_reference: mock_output_reference(0),
          output: Output {
            address: test_payee_addr(),
            value: from_lovelace(2_000_000)
              |> add(test_wallet_hash, test_wallet_token_name, 1),
            datum: InlineDatum(0),
            reference_script: None,
          },
        },
      ],
    }
  let cert =
    DelegateCredential {
      credential: Script(test_guard_hash),
      delegate: DelegateBlockProduction(test_wallet_hash),
    }
  run_publish(cert, tx)
}
