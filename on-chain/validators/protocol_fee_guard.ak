use aiken/collection/list
use aiken/fuzz
use cardano/address.{
  Address, Credential, Script, from_verification_key, with_delegation_key,
}
use cardano/assets.{AssetName, PolicyId, add, from_lovelace, lovelace_of}
use cardano/certificate.{
  Certificate, DelegateBlockProduction, DelegateCredential, RegisterCredential,
  UnregisterCredential,
}
use cardano/transaction.{
  Datum, DatumHash, InlineDatum, Input, NoDatum, Output, Transaction,
  placeholder,
}
use contracts_library/smart_wallet/checks.{sum_at_credential}
use contracts_library/smart_wallet/withdrawal.{
  Spender, reference_publish, reference_withdraw, stateless_data_valid,
}
use helpers.{
  default_protocol_settings, mock_named_wallet_output, mock_output_reference,
  mock_plain_output, mock_tagged_output, mock_wallet_input, mock_wallet_output,
  test_fee_collector_addr, test_guard_hash, test_payee_addr,
  test_settings_policy, test_settings_token_name, test_stranger_vkh,
  test_wallet_cred, test_wallet_hash, test_wallet_token_name,
  with_protocol_settings, with_settings_under,
}
use protocol_settings.{ProtocolSettings}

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

// ------------------------- ATTACK TESTS (security hardening) -------------------
// Each attack mutates ONE thing of `valid_spend_tx()`, which itself passes
// (`pass_valid_spend_baseline`), so a `fail` test cannot pass for an unrelated
// reason such as a broken fixture.

const attacker_policy: ByteArray =
  #"77777777777777777777777777777777777777777777777777777777"

fn own_tag() -> Data {
  let tag: Data =
    FeeTag { wallet: test_wallet_cred(), wallet_token_name: test_wallet_token_name }
  tag
}

/// 1000 ADA vault spends 500 ADA at 50 bps -> required fee 2_500_000.
fn valid_spend_tx() -> Transaction {
  spend_tx(1_000_000_000, 500_000_000, 2_500_000, own_tag())
    |> with_protocol_settings(default_protocol_settings(False, 50))
}

/// Replace the last output (the fee output in `spend_tx`) with `fee_out`.
fn with_fee_output(tx: Transaction, fee_outs: List<Output>) -> Transaction {
  let kept = list.take(tx.outputs, 2)
  Transaction { ..tx, outputs: list.concat(kept, fee_outs) }
}

fn fee_output(address: Address, lovelace: Int, datum: Datum) -> Output {
  Output { address, value: from_lovelace(lovelace), datum, reference_script: None }
}

test pass_valid_spend_baseline() {
  run_withdraw(valid_spend_tx())
}

test fail_spend_missing_fee_output() fail {
  run_withdraw(with_fee_output(valid_spend_tx(), []))
}

test fail_spend_fee_paid_to_attacker_address() fail {
  let out =
    fee_output(from_verification_key(test_stranger_vkh), 2_500_000, InlineDatum(own_tag()))
  run_withdraw(with_fee_output(valid_spend_tx(), [out]))
}

test fail_spend_fee_to_collector_key_with_attacker_stake_credential() fail {
  // Same payment key as fee_collector, but the attacker's delegation key:
  // the address differs, so it is not the treasury.
  let addr =
    test_fee_collector_addr() |> with_delegation_key(test_stranger_vkh)
  let out = fee_output(addr, 2_500_000, InlineDatum(own_tag()))
  run_withdraw(with_fee_output(valid_spend_tx(), [out]))
}

test fail_spend_fee_output_without_tag() fail {
  let out = fee_output(test_fee_collector_addr(), 2_500_000, NoDatum)
  run_withdraw(with_fee_output(valid_spend_tx(), [out]))
}

test fail_spend_fee_tag_as_datum_hash_not_inline() fail {
  let out =
    fee_output(test_fee_collector_addr(), 2_500_000, DatumHash(test_wallet_hash))
  run_withdraw(with_fee_output(valid_spend_tx(), [out]))
}

test fail_spend_fee_tag_for_other_wallet_credential() fail {
  let tag: Data =
    FeeTag { wallet: Script(attacker_policy), wallet_token_name: test_wallet_token_name }
  let out = fee_output(test_fee_collector_addr(), 2_500_000, InlineDatum(tag))
  run_withdraw(with_fee_output(valid_spend_tx(), [out]))
}

test fail_spend_fee_split_across_two_tagged_outputs() fail {
  // 2 x 1_250_000 = 2_500_000 in total, but no single output covers the fee.
  let half = fee_output(test_fee_collector_addr(), 1_250_000, InlineDatum(own_tag()))
  run_withdraw(with_fee_output(valid_spend_tx(), [half, half]))
}

test fail_spend_forged_settings_zero_fee_wrong_policy() fail {
  // Attacker mints their own "settings" NFT under another policy with fee 0
  // and attaches it instead of the real Settings UTxO; no fee is paid.
  let tx =
    spend_tx(1_000_000_000, 500_000_000, 0, own_tag())
      |> with_settings_under(
          default_protocol_settings(False, 0),
          attacker_policy,
          test_settings_token_name,
        )
  run_withdraw(tx)
}

test fail_spend_forged_settings_right_policy_wrong_token_name() fail {
  let tx =
    spend_tx(1_000_000_000, 500_000_000, 0, own_tag())
      |> with_settings_under(
          default_protocol_settings(False, 0),
          test_settings_policy,
          "settings2",
        )
  run_withdraw(tx)
}

test fail_spend_forged_settings_listed_first_cannot_override_real() fail {
  // Forged fee-0 Settings placed BEFORE the real 50 bps one; attacker pays no fee.
  let tx =
    spend_tx(1_000_000_000, 500_000_000, 0, own_tag())
      |> with_protocol_settings(default_protocol_settings(False, 50))
      |> with_settings_under(
          default_protocol_settings(False, 0),
          attacker_policy,
          test_settings_token_name,
        )
  run_withdraw(tx)
}

test fail_spend_settings_as_spent_input_not_reference() fail {
  // The real Settings UTxO must be a reference input; spending it is not read.
  let with_ref = valid_spend_tx()
  expect [settings_ref, ..rest] = with_ref.reference_inputs
  let tx =
    Transaction {
      ..with_ref,
      inputs: [settings_ref, ..with_ref.inputs],
      reference_inputs: rest,
    }
  run_withdraw(tx)
}

test fail_spend_negative_fee_bps_settings() fail {
  // A negative fee_bps would make compute_fee negative and waive the fee.
  let tx =
    spend_tx(1_000_000_000, 500_000_000, 0, own_tag())
      |> with_protocol_settings(default_protocol_settings(False, -50))
  run_withdraw(tx)
}

test fail_spend_negative_min_fee_settings() fail {
  let tx =
    spend_tx(1_000_000_000, 500_000_000, 2_500_000, own_tag())
      |> with_protocol_settings(
          ProtocolSettings {
            ..default_protocol_settings(False, 50),
            min_fee_lovelace: -1,
          },
        )
  run_withdraw(tx)
}

test fail_spend_guard_removed_from_continuation_spenders() fail {
  // Attacker drops protocol_fee_guard from the continuation datum during a
  // plain Spend so future spends skip the fee.
  let tx = valid_spend_tx()
  expect [_, ..rest] = tx.outputs
  run_withdraw(Transaction { ..tx, outputs: [mock_wallet_output(500_000_000, []), ..rest] })
}

test fail_spend_guard_state_tampered_in_continuation() fail {
  // Stateless guard data must stay the canonical `0` on both wallet legs.
  let tampered: Data = 1
  let tx = valid_spend_tx()
  expect [_, ..rest] = tx.outputs
  run_withdraw(
    Transaction {
      ..tx,
      outputs: [
        mock_wallet_output(500_000_000, [Pair(test_guard_hash, tampered)]),
        ..rest
      ],
    },
  )
}

test pass_deposit_only_needs_no_fee() {
  // Net outflow < 0 (deposit): no fee required even at 50 bps.
  let spenders = stateless_spenders()
  let tx =
    Transaction {
      ..placeholder,
      inputs: [mock_wallet_input(0, 100_000_000, spenders)],
      outputs: [mock_wallet_output(150_000_000, spenders)],
    }
      |> with_protocol_settings(default_protocol_settings(False, 50))
  run_withdraw(tx)
}

// -- Double satisfaction across two Smart Wallets in ONE transaction ----------

fn run_withdraw_for(token_name: AssetName, tx: Transaction) -> Bool {
  protocol_fee_guard.withdraw(
    test_wallet_cred(),
    token_name,
    test_settings_policy,
    test_settings_token_name,
    0,
    Script(test_guard_hash),
    tx,
  )
}

fn tag_for(token_name: AssetName) -> Data {
  let tag: Data = FeeTag { wallet: test_wallet_cred(), wallet_token_name: token_name }
  tag
}

/// Wallets "vault" and "vault2" each send out 500 ADA (fee 2_500_000 each).
fn two_wallet_tx(fee_outputs: List<Output>) -> Transaction {
  let spenders = stateless_spenders()
  Transaction {
    ..placeholder,
    inputs: [
      Input {
        output_reference: mock_output_reference(0),
        output: mock_named_wallet_output("vault", 1_000_000_000, spenders),
      },
      Input {
        output_reference: mock_output_reference(1),
        output: mock_named_wallet_output("vault2", 1_000_000_000, spenders),
      },
    ],
    outputs: list.concat(
      [
        mock_named_wallet_output("vault", 500_000_000, spenders),
        mock_named_wallet_output("vault2", 500_000_000, spenders),
        mock_plain_output(test_payee_addr(), 1_000_000_000),
      ],
      fee_outputs,
    ),
  }
    |> with_protocol_settings(default_protocol_settings(False, 50))
}

test pass_two_wallets_each_pay_own_tagged_fee() {
  let tx =
    two_wallet_tx(
      [
        mock_tagged_output(test_fee_collector_addr(), 2_500_000, tag_for("vault")),
        mock_tagged_output(test_fee_collector_addr(), 2_500_000, tag_for("vault2")),
      ],
    )
  run_withdraw_for("vault", tx) && run_withdraw_for("vault2", tx)
}

test fail_two_wallets_share_one_fee_output_double_satisfaction() fail {
  // One 5 ADA fee output tagged for "vault" must not also satisfy "vault2".
  let tx =
    two_wallet_tx(
      [mock_tagged_output(test_fee_collector_addr(), 5_000_000, tag_for("vault"))],
    )
  run_withdraw_for("vault2", tx)
}

test known_limitation_payment_to_fee_collector_doubles_as_fee() {
  // DOCUMENTED (not a theft vector): when the vault pays the fee_collector
  // itself, a single FeeTag-tagged output both carries the payment and
  // satisfies the fee check, so the treasury gets `payout` instead of
  // `payout + fee`. Only the protocol (the payee here) is short-changed.
  let spenders = stateless_spenders()
  let tx =
    Transaction {
      ..placeholder,
      inputs: [mock_wallet_input(0, 1_000_000_000, spenders)],
      outputs: [
        mock_wallet_output(900_000_000, spenders),
        mock_tagged_output(test_fee_collector_addr(), 100_000_000, own_tag()),
      ],
    }
      |> with_protocol_settings(default_protocol_settings(False, 50))
  run_withdraw(tx)
}

// ------------------------------- PROPERTY TESTS -------------------------------

test prop_guard_accepts_exact_fee_for_any_outflow_and_bps(
  (outflow, fee_bps) via fuzz.both(
    fuzz.int_between(1, 900_000_000_000),
    fuzz.int_between(0, protocol_settings.max_fee_bps),
  ),
) {
  let settings = default_protocol_settings(False, fee_bps)
  let fee = protocol_settings.compute_fee(outflow, settings)
  let tx =
    spend_tx(1_000_000_000_000, 1_000_000_000_000 - outflow, fee, own_tag())
      |> with_protocol_settings(settings)
  run_withdraw(tx)
}

test prop_guard_rejects_any_fee_shortfall(
  (outflow, fee_bps, short) via fuzz.tuple3(
    fuzz.int_between(1, 900_000_000_000),
    fuzz.int_between(1, protocol_settings.max_fee_bps),
    fuzz.int_between(1, 1_000_000_000_000),
  ),
) {
  let settings = default_protocol_settings(False, fee_bps)
  let fee = protocol_settings.compute_fee(outflow, settings)
  // 1 <= shortfall <= fee: pay anything from 0 up to fee - 1.
  let paid = fee - ( 1 + short % fee )
  let tx =
    spend_tx(1_000_000_000_000, 1_000_000_000_000 - outflow, paid, own_tag())
      |> with_protocol_settings(settings)
  !run_withdraw(tx)
}

// Cross-validator double satisfaction (Threat Model V3):
// An output carrying an EscrowPayoutTag-like datum (Constr(0, [OutputReference]))
// from a milestone_escrow Approve in the same tx must NOT satisfy protocol_fee_guard's FeeTag.
test fail_spend_escrow_payout_tag_cannot_satisfy_vault_fee() fail {
  let escrow_like_tag: Data = mock_output_reference(0)
  let tx =
    spend_tx(1_000_000_000, 500_000_000, 2_500_000, escrow_like_tag)
      |> with_protocol_settings(default_protocol_settings(False, 50))
  run_withdraw(tx)
}

test fail_spend_negative_fee_bps_even_when_min_fee_paid() fail {
  // Mutation test guard (M01): even if min_fee_lovelace is paid, negative fee_bps must fail Settings validation.
  let tx =
    spend_tx(1_000_000_000, 900_000_000, 1_500_000, own_tag())
      |> with_protocol_settings(default_protocol_settings(False, -50))
  run_withdraw(tx)
}
