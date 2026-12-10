use aiken/collection/list
use aiken/interval.{after, before, between}
use cardano/address.{Address, Credential}
use cardano/assets.{AssetName, PolicyId, lovelace_of}
use cardano/transaction.{
  InlineDatum, OutputReference, Transaction, placeholder,
}
use contracts_library/authorization.{is_authorized}
use helpers.{
  default_protocol_settings, mock_output_reference, mock_tagged_output,
  test_arbiter_cred, test_arbiter_vkh, test_fee_collector_addr, test_payee_addr,
  test_payer_cred, test_payer_vkh, test_settings_policy,
  test_settings_token_name, test_stranger_vkh, test_wallet_cred,
  with_protocol_settings,
}
use protocol_settings

/// Milestone-based contractor escrow datum.
/// Uses pluggable `Credential` for `payer` and `arbiter` so an EOA key, a
/// `ContractsLibrary` Smart Wallet, or a DAO can authorize approvals/refunds.
pub type EscrowDatum {
  payer: Credential,
  payee: Address,
  arbiter: Credential,
  amount_lovelace: Int,
  deadline: Int,
  milestone_hash: ByteArray,
}

pub type EscrowRedeemer {
  Approve
  Refund
}

/// Anti-double-satisfaction datum tag binding payout and fee outputs to the
/// exact spent `OutputReference`.
pub type EscrowPayoutTag {
  escrow_ref: OutputReference,
}

/// Citax Vault Milestone Escrow validator.
///
/// - `Approve`: requires `!pause_protocol` (from authenticated `ProtocolSettings`),
///   authorization by `payer` OR `arbiter`, payout to `payee` (`>= amount - fee`)
///   tagged with `EscrowPayoutTag`, and fee payment to `fee_collector` (`>= fee`)
///   tagged with `EscrowPayoutTag`.
/// - `Refund`: requires authorization by `payer` and a finite validity lower bound
///   `>= deadline`. Deliberately bypasses `pause_protocol` so user funds can
///   never be trapped by an admin pause (escape hatch).
validator milestone_escrow(
  settings_policy: PolicyId,
  settings_token_name: AssetName,
) {
  spend(
    datum_opt: Option<EscrowDatum>,
    redeemer: EscrowRedeemer,
    own_ref: OutputReference,
    tx: Transaction,
  ) {
    expect Some(datum) = datum_opt
    expect datum.amount_lovelace > 0

    when redeemer is {
      Approve -> {
        let settings =
          protocol_settings.read(tx, settings_policy, settings_token_name)
        expect !settings.pause_protocol

        let authorized =
          is_authorized(datum.payer, tx.extra_signatories, tx.withdrawals) || is_authorized(
            datum.arbiter,
            tx.extra_signatories,
            tx.withdrawals,
          )
        expect authorized

        let fee = protocol_settings.compute_fee(datum.amount_lovelace, settings)
        let expected_payout = datum.amount_lovelace - fee
        expect expected_payout > 0

        let expected_tag: Data = EscrowPayoutTag { escrow_ref: own_ref }

        let payee_paid =
          list.any(
            tx.outputs,
            fn(out) {
              out.address == datum.payee && lovelace_of(out.value) >= expected_payout && out.datum == InlineDatum(
                expected_tag,
              )
            },
          )

        let fee_paid =
          fee == 0 || list.any(
            tx.outputs,
            fn(out) {
              out.address == settings.fee_collector && lovelace_of(out.value) >= fee && out.datum == InlineDatum(
                expected_tag,
              )
            },
          )

        payee_paid && fee_paid
      }

      Refund ->
        is_authorized(datum.payer, tx.extra_signatories, tx.withdrawals) && protocol_settings.is_after_or_at(
          tx.validity_range,
          datum.deadline,
        )
    }
  }

  else(_) {
    fail
  }
}

// --------------------------------- TESTS --------------------------------------

const test_deadline: Int = 1_797_000_000_000

fn sample_datum(payer: Credential) -> EscrowDatum {
  EscrowDatum {
    payer,
    payee: test_payee_addr(),
    arbiter: test_arbiter_cred(),
    amount_lovelace: 500_000_000,
    deadline: test_deadline,
    milestone_hash: #"deadbeef",
  }
}

fn run_escrow(
  datum: EscrowDatum,
  redeemer: EscrowRedeemer,
  own_ref: OutputReference,
  tx: Transaction,
) -> Bool {
  milestone_escrow.spend(
    test_settings_policy,
    test_settings_token_name,
    Some(datum),
    redeemer,
    own_ref,
    tx,
  )
}

fn approve_tx(
  payout: Int,
  fee: Int,
  tag_ref: OutputReference,
  signers: List<ByteArray>,
) -> Transaction {
  let tag: Data = EscrowPayoutTag { escrow_ref: tag_ref }
  let fee_outputs =
    if fee > 0 {
      [mock_tagged_output(test_fee_collector_addr(), fee, tag)]
    } else {
      []
    }
  Transaction {
    ..placeholder,
    extra_signatories: signers,
    outputs: [mock_tagged_output(test_payee_addr(), payout, tag), ..fee_outputs],
  }
    |> with_protocol_settings(default_protocol_settings(False, 50))
}

test pass_approve_by_payer() {
  let own_ref = mock_output_reference(0)
  // 500 ADA @ 50 bps = 2.5 ADA fee, 497.5 ADA payout
  let tx = approve_tx(497_500_000, 2_500_000, own_ref, [test_payer_vkh])
  run_escrow(sample_datum(test_payer_cred()), Approve, own_ref, tx)
}

test pass_approve_by_arbiter() {
  let own_ref = mock_output_reference(1)
  let tx = approve_tx(497_500_000, 2_500_000, own_ref, [test_arbiter_vkh])
  run_escrow(sample_datum(test_payer_cred()), Approve, own_ref, tx)
}

test pass_approve_by_script_credential_withdraw_zero() {
  // Demonstrates pluggable Credential: a Smart Wallet / DAO script authorizes via withdraw-0
  let own_ref = mock_output_reference(2)
  let base_tx = approve_tx(497_500_000, 2_500_000, own_ref, [])
  let tx =
    Transaction { ..base_tx, withdrawals: [Pair(test_wallet_cred(), 0)] }
  run_escrow(sample_datum(test_wallet_cred()), Approve, own_ref, tx)
}

test fail_approve_by_stranger() fail {
  let own_ref = mock_output_reference(0)
  let tx = approve_tx(497_500_000, 2_500_000, own_ref, [test_stranger_vkh])
  run_escrow(sample_datum(test_payer_cred()), Approve, own_ref, tx)
}

test fail_approve_when_paused() fail {
  let own_ref = mock_output_reference(0)
  let tag: Data = EscrowPayoutTag { escrow_ref: own_ref }
  let tx =
    Transaction {
      ..placeholder,
      extra_signatories: [test_payer_vkh],
      outputs: [
        mock_tagged_output(test_payee_addr(), 497_500_000, tag),
        mock_tagged_output(test_fee_collector_addr(), 2_500_000, tag),
      ],
    }
      |> with_protocol_settings(default_protocol_settings(True, 50))
  run_escrow(sample_datum(test_payer_cred()), Approve, own_ref, tx)
}

test fail_approve_double_satisfaction_wrong_ref() fail {
  let own_ref = mock_output_reference(0)
  let other_ref = mock_output_reference(1)
  let tx = approve_tx(497_500_000, 2_500_000, other_ref, [test_payer_vkh])
  run_escrow(sample_datum(test_payer_cred()), Approve, own_ref, tx)
}

test fail_approve_underpaid_fee() fail {
  let own_ref = mock_output_reference(0)
  let tx = approve_tx(497_500_000, 2_499_999, own_ref, [test_payer_vkh])
  run_escrow(sample_datum(test_payer_cred()), Approve, own_ref, tx)
}

test pass_refund_after_deadline_even_when_paused() {
  // Escape hatch: payer recovers funds after deadline even if protocol is paused
  let own_ref = mock_output_reference(0)
  let tx =
    Transaction {
      ..placeholder,
      extra_signatories: [test_payer_vkh],
      validity_range: after(test_deadline),
    }
      |> with_protocol_settings(default_protocol_settings(True, 50))
  run_escrow(sample_datum(test_payer_cred()), Refund, own_ref, tx)
}

test fail_refund_before_deadline_using_upper_bound() fail {
  // Attack: upper_bound > deadline, but lower_bound < deadline -> must FAIL
  let own_ref = mock_output_reference(0)
  let tx =
    Transaction {
      ..placeholder,
      extra_signatories: [test_payer_vkh],
      validity_range: between(test_deadline - 10_000, test_deadline + 60_000),
    }
  run_escrow(sample_datum(test_payer_cred()), Refund, own_ref, tx)
}

test fail_refund_unbounded_before() fail {
  let own_ref = mock_output_reference(0)
  let tx =
    Transaction {
      ..placeholder,
      extra_signatories: [test_payer_vkh],
      validity_range: before(test_deadline + 60_000),
    }
  run_escrow(sample_datum(test_payer_cred()), Refund, own_ref, tx)
}
