use aiken/collection/list
use aiken/fuzz
use aiken/interval.{
  Finite, Interval, IntervalBound, PositiveInfinity, after, before, between,
}
use cardano/address.{
  Address, Credential, Script, from_script, from_verification_key,
  with_delegation_key,
}
use cardano/assets.{AssetName, PolicyId, add, from_lovelace, lovelace_of}
use cardano/transaction.{
  Datum, DatumHash, InlineDatum, Input, NoDatum, Output, OutputReference,
  Transaction, ValidityRange, find_input, placeholder,
}
use contracts_library/authorization.{is_authorized}
use helpers.{
  default_protocol_settings, mock_output_reference, mock_tagged_output,
  test_arbiter_cred, test_arbiter_vkh, test_fee_collector_addr, test_payee_addr,
  test_payee_vkh, test_payer_cred, test_payer_vkh, test_settings_policy,
  test_settings_token_name, test_stranger_vkh, test_wallet_cred,
  with_protocol_settings, with_settings_under,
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
///   Approve also requires the escrow UTxO to hold exactly `amount_lovelace`
///   and nothing else.
/// - `Refund`: requires authorization by `payer` and a finite validity lower bound
///   `>= deadline`. Deliberately bypasses `pause_protocol` and the amount
///   checks so user funds can never be trapped (escape hatch).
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

    when redeemer is {
      Approve -> {
        expect datum.amount_lovelace > 0
        // Exactly the agreed amount is locked: no surplus or tokens the
        // approver could route elsewhere (an over-funded escrow is refunded).
        expect Some(own_input) = find_input(tx.inputs, own_ref)
        expect own_input.output.value == from_lovelace(datum.amount_lovelace)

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

        if datum.payee == settings.fee_collector {
          // Anti self-double-satisfaction: when payee and fee_collector are the
          // same address, sum all tagged outputs to that address and require
          // at least the full `amount_lovelace` (`expected_payout + fee`).
          let total_tagged =
            list.foldl(
              tx.outputs,
              0,
              fn(out, acc) {
                if out.address == datum.payee && out.datum == InlineDatum(
                  expected_tag,
                ) {
                  acc + lovelace_of(out.value)
                } else {
                  acc
                }
              },
            )
          total_tagged >= datum.amount_lovelace
        } else {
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

fn mock_escrow_input(own_ref: OutputReference, locked_lovelace: Int) -> Input {
  Input {
    output_reference: own_ref,
    output: Output {
      address: from_script(test_settings_policy),
      value: from_lovelace(locked_lovelace),
      datum: NoDatum,
      reference_script: None,
    },
  }
}

fn approve_tx(
  own_ref: OutputReference,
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
    inputs: [mock_escrow_input(own_ref, 500_000_000)],
    extra_signatories: signers,
    outputs: [mock_tagged_output(test_payee_addr(), payout, tag), ..fee_outputs],
  }
    |> with_protocol_settings(default_protocol_settings(False, 50))
}

test pass_approve_by_payer() {
  let own_ref = mock_output_reference(0)
  // 500 ADA @ 50 bps = 2.5 ADA fee, 497.5 ADA payout
  let tx = approve_tx(own_ref, 497_500_000, 2_500_000, own_ref, [test_payer_vkh])
  run_escrow(sample_datum(test_payer_cred()), Approve, own_ref, tx)
}

test pass_approve_by_arbiter() {
  let own_ref = mock_output_reference(1)
  let tx =
    approve_tx(own_ref, 497_500_000, 2_500_000, own_ref, [test_arbiter_vkh])
  run_escrow(sample_datum(test_payer_cred()), Approve, own_ref, tx)
}

test pass_approve_by_script_credential_withdraw_zero() {
  // Demonstrates pluggable Credential: a Smart Wallet / DAO script authorizes via withdraw-0
  let own_ref = mock_output_reference(2)
  let base_tx = approve_tx(own_ref, 497_500_000, 2_500_000, own_ref, [])
  let tx =
    Transaction { ..base_tx, withdrawals: [Pair(test_wallet_cred(), 0)] }
  run_escrow(sample_datum(test_wallet_cred()), Approve, own_ref, tx)
}

test fail_approve_by_stranger() fail {
  let own_ref = mock_output_reference(0)
  let tx =
    approve_tx(own_ref, 497_500_000, 2_500_000, own_ref, [test_stranger_vkh])
  run_escrow(sample_datum(test_payer_cred()), Approve, own_ref, tx)
}

test fail_approve_when_paused() fail {
  let own_ref = mock_output_reference(0)
  let tag: Data = EscrowPayoutTag { escrow_ref: own_ref }
  let tx =
    Transaction {
      ..placeholder,
      inputs: [mock_escrow_input(own_ref, 500_000_000)],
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
  let tx =
    approve_tx(own_ref, 497_500_000, 2_500_000, other_ref, [test_payer_vkh])
  run_escrow(sample_datum(test_payer_cred()), Approve, own_ref, tx)
}

test fail_approve_underpaid_fee() fail {
  let own_ref = mock_output_reference(0)
  let tx =
    approve_tx(own_ref, 497_500_000, 2_499_999, own_ref, [test_payer_vkh])
  run_escrow(sample_datum(test_payer_cred()), Approve, own_ref, tx)
}

test fail_approve_self_double_satisfaction_payee_equals_collector() fail {
  // Attack: payee == fee_collector; attacker tries to pay only 497.5 ADA once
  // to satisfy both payout and fee -> must FAIL (requires full 500 ADA).
  let own_ref = mock_output_reference(0)
  let tag: Data = EscrowPayoutTag { escrow_ref: own_ref }
  let datum =
    EscrowDatum {
      ..sample_datum(test_payer_cred()),
      payee: test_fee_collector_addr(),
    }
  let tx =
    Transaction {
      ..placeholder,
      inputs: [mock_escrow_input(own_ref, 500_000_000)],
      extra_signatories: [test_payer_vkh],
      outputs: [mock_tagged_output(test_fee_collector_addr(), 497_500_000, tag)],
    }
      |> with_protocol_settings(default_protocol_settings(False, 50))
  run_escrow(datum, Approve, own_ref, tx)
}

test pass_approve_payee_equals_collector_full_amount() {
  // When payee == fee_collector, total tagged output >= full amount_lovelace passes.
  let own_ref = mock_output_reference(0)
  let tag: Data = EscrowPayoutTag { escrow_ref: own_ref }
  let datum =
    EscrowDatum {
      ..sample_datum(test_payer_cred()),
      payee: test_fee_collector_addr(),
    }
  let tx =
    Transaction {
      ..placeholder,
      inputs: [mock_escrow_input(own_ref, 500_000_000)],
      extra_signatories: [test_payer_vkh],
      outputs: [mock_tagged_output(test_fee_collector_addr(), 500_000_000, tag)],
    }
      |> with_protocol_settings(default_protocol_settings(False, 50))
  run_escrow(datum, Approve, own_ref, tx)
}

test fail_approve_insufficient_locked_utxo() fail {
  // Spent UTxO carries less lovelace than datum.amount_lovelace -> must FAIL.
  let own_ref = mock_output_reference(0)
  let tag: Data = EscrowPayoutTag { escrow_ref: own_ref }
  let tx =
    Transaction {
      ..placeholder,
      inputs: [mock_escrow_input(own_ref, 100_000_000)],
      extra_signatories: [test_payer_vkh],
      outputs: [
        mock_tagged_output(test_payee_addr(), 497_500_000, tag),
        mock_tagged_output(test_fee_collector_addr(), 2_500_000, tag),
      ],
    }
      |> with_protocol_settings(default_protocol_settings(False, 50))
  run_escrow(sample_datum(test_payer_cred()), Approve, own_ref, tx)
}

test pass_refund_after_deadline_even_when_paused() {
  // Escape hatch: payer recovers funds after deadline even if protocol is paused
  let own_ref = mock_output_reference(0)
  let tx =
    Transaction {
      ..placeholder,
      inputs: [mock_escrow_input(own_ref, 500_000_000)],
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
      inputs: [mock_escrow_input(own_ref, 500_000_000)],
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
      inputs: [mock_escrow_input(own_ref, 500_000_000)],
      extra_signatories: [test_payer_vkh],
      validity_range: before(test_deadline + 60_000),
    }
  run_escrow(sample_datum(test_payer_cred()), Refund, own_ref, tx)
}

// ------------------------- ATTACK TESTS (security hardening) -------------------
// Each attack mutates ONE thing of a transaction that passes on its own
// (`pass_approve_by_payer`, `pass_refund_at_exact_deadline_inclusive`), so a
// `fail` test cannot pass because of a broken fixture.

const attacker_policy: ByteArray =
  #"77777777777777777777777777777777777777777777777777777777"

fn tag_of(r: OutputReference) -> Data {
  let tag: Data = EscrowPayoutTag { escrow_ref: r }
  tag
}

fn out_to(address: Address, lovelace: Int, datum: Datum) -> Output {
  Output { address, value: from_lovelace(lovelace), datum, reference_script: None }
}

/// Valid Approve (payer signs) with explicit outputs and settings.
fn approve_with(
  own_ref: OutputReference,
  outputs: List<Output>,
  settings_tx: fn(Transaction) -> Transaction,
) -> Transaction {
  Transaction {
    ..placeholder,
    inputs: [mock_escrow_input(own_ref, 500_000_000)],
    extra_signatories: [test_payer_vkh],
    outputs: outputs,
  }
    |> settings_tx
}

fn real_settings(tx: Transaction) -> Transaction {
  with_protocol_settings(tx, default_protocol_settings(False, 50))
}

fn refund_tx(signers: List<ByteArray>, range: ValidityRange) -> Transaction {
  Transaction {
    ..placeholder,
    inputs: [mock_escrow_input(mock_output_reference(0), 500_000_000)],
    extra_signatories: signers,
    validity_range: range,
  }
}

fn lower_bound_from(at: Int, inclusive: Bool) -> ValidityRange {
  Interval {
    lower_bound: IntervalBound { bound_type: Finite(at), is_inclusive: inclusive },
    upper_bound: IntervalBound { bound_type: PositiveInfinity, is_inclusive: True },
  }
}

// -- Double satisfaction: two escrows, one payout ------------------------------

/// Two escrows with identical datums (same payee, same amount) in one tx.
fn two_escrow_tx(outputs: List<Output>) -> Transaction {
  Transaction {
    ..placeholder,
    inputs: [
      mock_escrow_input(mock_output_reference(0), 500_000_000),
      mock_escrow_input(mock_output_reference(1), 500_000_000),
    ],
    extra_signatories: [test_payer_vkh],
    outputs: outputs,
  }
    |> real_settings
}

test pass_approve_two_escrows_each_with_own_tagged_outputs() {
  let r0 = mock_output_reference(0)
  let r1 = mock_output_reference(1)
  let tx =
    two_escrow_tx(
      [
        mock_tagged_output(test_payee_addr(), 497_500_000, tag_of(r0)),
        mock_tagged_output(test_fee_collector_addr(), 2_500_000, tag_of(r0)),
        mock_tagged_output(test_payee_addr(), 497_500_000, tag_of(r1)),
        mock_tagged_output(test_fee_collector_addr(), 2_500_000, tag_of(r1)),
      ],
    )
  let datum = sample_datum(test_payer_cred())
  run_escrow(datum, Approve, r0, tx) && run_escrow(datum, Approve, r1, tx)
}

test fail_approve_two_escrows_one_payout_double_satisfaction() fail {
  // Attacker unlocks 1000 ADA but pays the contractor only once (tagged r0);
  // the second escrow (r1) must reject.
  let r0 = mock_output_reference(0)
  let tx =
    two_escrow_tx(
      [
        mock_tagged_output(test_payee_addr(), 497_500_000, tag_of(r0)),
        mock_tagged_output(test_fee_collector_addr(), 2_500_000, tag_of(r0)),
      ],
    )
  run_escrow(sample_datum(test_payer_cred()), Approve, mock_output_reference(1), tx)
}

test fail_approve_two_escrows_untagged_big_output_double_satisfaction() fail {
  // A single 1000 ADA payout without per-escrow tags satisfies neither.
  let tx =
    two_escrow_tx(
      [
        out_to(test_payee_addr(), 1_000_000_000, NoDatum),
        out_to(test_fee_collector_addr(), 5_000_000, NoDatum),
      ],
    )
  run_escrow(sample_datum(test_payer_cred()), Approve, mock_output_reference(0), tx)
}

test fail_approve_payee_equals_collector_two_escrows_share_outputs() fail {
  // payee == fee_collector branch: 500 ADA tagged for r0 must not pay r1 too.
  let r0 = mock_output_reference(0)
  let datum =
    EscrowDatum {
      ..sample_datum(test_payer_cred()),
      payee: test_fee_collector_addr(),
    }
  let tx =
    two_escrow_tx(
      [mock_tagged_output(test_fee_collector_addr(), 500_000_000, tag_of(r0))],
    )
  run_escrow(datum, Approve, mock_output_reference(1), tx)
}

// -- Fake / forged Settings ----------------------------------------------------

fn full_payout_no_fee(own_ref: OutputReference) -> List<Output> {
  [mock_tagged_output(test_payee_addr(), 500_000_000, tag_of(own_ref))]
}

test fail_approve_without_settings_reference_input() fail {
  let own_ref = mock_output_reference(0)
  run_escrow(
    sample_datum(test_payer_cred()),
    Approve,
    own_ref,
    approve_with(own_ref, full_payout_no_fee(own_ref), fn(tx) { tx }),
  )
}

test fail_approve_forged_settings_zero_fee() fail {
  // Attacker-minted "settings" NFT (other policy) declaring fee_bps = 0.
  let own_ref = mock_output_reference(0)
  let forged =
    fn(tx) {
      with_settings_under(
        tx,
        default_protocol_settings(False, 0),
        attacker_policy,
        test_settings_token_name,
      )
    }
  run_escrow(
    sample_datum(test_payer_cred()),
    Approve,
    own_ref,
    approve_with(own_ref, full_payout_no_fee(own_ref), forged),
  )
}

test fail_approve_forged_unpaused_settings_cannot_override_real_pause() fail {
  // Real Settings is paused; a forged unpaused copy is listed first.
  let own_ref = mock_output_reference(0)
  let both =
    fn(tx) {
      tx
        |> with_protocol_settings(default_protocol_settings(True, 50))
        |> with_settings_under(
            default_protocol_settings(False, 50),
            attacker_policy,
            test_settings_token_name,
          )
    }
  let outs =
    [
      mock_tagged_output(test_payee_addr(), 497_500_000, tag_of(own_ref)),
      mock_tagged_output(test_fee_collector_addr(), 2_500_000, tag_of(own_ref)),
    ]
  run_escrow(sample_datum(test_payer_cred()), Approve, own_ref, approve_with(own_ref, outs, both))
}

test fail_approve_excessive_fee_bps_cap() fail {
  // 501 bps > on-chain cap: a compromised admin cannot raise the escrow fee.
  let own_ref = mock_output_reference(0)
  let over =
    fn(tx) { with_protocol_settings(tx, default_protocol_settings(False, 501)) }
  let outs =
    [
      mock_tagged_output(test_payee_addr(), 474_950_000, tag_of(own_ref)),
      mock_tagged_output(test_fee_collector_addr(), 25_050_000, tag_of(own_ref)),
    ]
  run_escrow(sample_datum(test_payer_cred()), Approve, own_ref, approve_with(own_ref, outs, over))
}

// -- Payout / fee output tampering ---------------------------------------------

fn approve_outputs_run(outs: List<Output>) -> Bool {
  let own_ref = mock_output_reference(0)
  run_escrow(
    sample_datum(test_payer_cred()),
    Approve,
    own_ref,
    approve_with(own_ref, outs, real_settings),
  )
}

fn good_fee_out() -> Output {
  mock_tagged_output(test_fee_collector_addr(), 2_500_000, tag_of(mock_output_reference(0)))
}

fn good_payout() -> Output {
  mock_tagged_output(test_payee_addr(), 497_500_000, tag_of(mock_output_reference(0)))
}

test pass_approve_outputs_baseline() {
  approve_outputs_run([good_payout(), good_fee_out()])
}

test fail_approve_missing_fee_output() fail {
  approve_outputs_run([good_payout()])
}

test fail_approve_fee_paid_to_attacker_address() fail {
  let fee =
    mock_tagged_output(
      from_verification_key(test_stranger_vkh),
      2_500_000,
      tag_of(mock_output_reference(0)),
    )
  approve_outputs_run([good_payout(), fee])
}

test fail_approve_payout_redirected_to_attacker_address() fail {
  let payout =
    mock_tagged_output(
      from_verification_key(test_stranger_vkh),
      497_500_000,
      tag_of(mock_output_reference(0)),
    )
  approve_outputs_run([payout, good_fee_out()])
}

test fail_approve_payout_to_payee_key_with_attacker_stake_credential() fail {
  // Same payment key, attacker delegation: a different address, not the payee.
  let addr = test_payee_addr() |> with_delegation_key(test_stranger_vkh)
  let payout =
    mock_tagged_output(addr, 497_500_000, tag_of(mock_output_reference(0)))
  approve_outputs_run([payout, good_fee_out()])
}

test fail_approve_payout_without_tag() fail {
  approve_outputs_run([out_to(test_payee_addr(), 497_500_000, NoDatum), good_fee_out()])
}

test fail_approve_payout_tag_as_datum_hash_not_inline() fail {
  approve_outputs_run(
    [out_to(test_payee_addr(), 497_500_000, DatumHash(#"deadbeef")), good_fee_out()],
  )
}

test fail_approve_payout_split_across_two_tagged_outputs() fail {
  let half =
    mock_tagged_output(test_payee_addr(), 248_750_000, tag_of(mock_output_reference(0)))
  approve_outputs_run([half, half, good_fee_out()])
}

test fail_approve_underpaid_payout_by_one_lovelace() fail {
  let payout =
    mock_tagged_output(test_payee_addr(), 497_499_999, tag_of(mock_output_reference(0)))
  approve_outputs_run([payout, good_fee_out()])
}

test pass_approve_zero_fee_bps_needs_no_fee_output() {
  let own_ref = mock_output_reference(0)
  let zero =
    fn(tx) { with_protocol_settings(tx, default_protocol_settings(False, 0)) }
  run_escrow(
    sample_datum(test_payer_cred()),
    Approve,
    own_ref,
    approve_with(own_ref, full_payout_no_fee(own_ref), zero),
  )
}

// -- Datum tampering / value underflow -----------------------------------------

test fail_spend_without_datum() fail {
  let own_ref = mock_output_reference(0)
  milestone_escrow.spend(
    test_settings_policy,
    test_settings_token_name,
    None,
    Approve,
    own_ref,
    approve_with(own_ref, [good_payout(), good_fee_out()], real_settings),
  )
}

test fail_approve_zero_amount_datum() fail {
  let own_ref = mock_output_reference(0)
  let datum = EscrowDatum { ..sample_datum(test_payer_cred()), amount_lovelace: 0 }
  run_escrow(datum, Approve, own_ref, approve_with(own_ref, [], real_settings))
}

test fail_approve_negative_amount_datum() fail {
  // A negative amount would make every payout check trivially true.
  let own_ref = mock_output_reference(0)
  let datum =
    EscrowDatum { ..sample_datum(test_payer_cred()), amount_lovelace: -500_000_000 }
  run_escrow(datum, Approve, own_ref, approve_with(own_ref, [], real_settings))
}

test fail_approve_amount_not_above_min_fee_underflow() fail {
  // amount == min_fee -> payout would be 0: approval must not send all to fees.
  let own_ref = mock_output_reference(0)
  let datum =
    EscrowDatum { ..sample_datum(test_payer_cred()), amount_lovelace: 1_500_000 }
  let outs =
    [mock_tagged_output(test_fee_collector_addr(), 1_500_000, tag_of(own_ref))]
  run_escrow(datum, Approve, own_ref, approve_with(own_ref, outs, real_settings))
}

test fail_approve_overfunded_escrow_surplus_to_approver() fail {
  // L1 fixed: 600 ADA locked for a 500 ADA datum. The arbiter must not be able
  // to approve and route the 100 ADA surplus to itself.
  let own_ref = mock_output_reference(0)
  let tx =
    Transaction {
      ..placeholder,
      inputs: [mock_escrow_input(own_ref, 600_000_000)],
      extra_signatories: [test_arbiter_vkh],
      outputs: [
        good_payout(),
        good_fee_out(),
        out_to(from_verification_key(test_arbiter_vkh), 100_000_000, NoDatum),
      ],
    }
      |> real_settings
  run_escrow(sample_datum(test_payer_cred()), Approve, own_ref, tx)
}

test fail_approve_escrow_holding_extra_token() fail {
  // L1 fixed: tokens sitting in the escrow UTxO cannot be approved away.
  let own_ref = mock_output_reference(0)
  let escrow_in = mock_escrow_input(own_ref, 500_000_000)
  let with_token =
    Input {
      ..escrow_in,
      output: Output {
        ..escrow_in.output,
        value: escrow_in.output.value |> add(test_settings_policy, "loot", 1),
      },
    }
  let tx =
    Transaction {
      ..placeholder,
      inputs: [with_token],
      extra_signatories: [test_arbiter_vkh],
      outputs: [good_payout(), good_fee_out()],
    }
      |> real_settings
  run_escrow(sample_datum(test_payer_cred()), Approve, own_ref, tx)
}

test pass_refund_overfunded_escrow() {
  // An over-funded escrow is not stuck: the payer refunds it after the deadline.
  let own_ref = mock_output_reference(0)
  let tx =
    Transaction {
      ..refund_tx([test_payer_vkh], after(test_deadline)),
      inputs: [mock_escrow_input(own_ref, 600_000_000)],
    }
  run_escrow(sample_datum(test_payer_cred()), Refund, own_ref, tx)
}

test pass_refund_underfunded_escrow() {
  // L2 fixed: amount > locked value no longer traps the funds; Refund skips
  // the amount checks.
  let own_ref = mock_output_reference(0)
  let tx =
    Transaction {
      ..refund_tx([test_payer_vkh], after(test_deadline)),
      inputs: [mock_escrow_input(own_ref, 100_000_000)],
    }
  run_escrow(sample_datum(test_payer_cred()), Refund, own_ref, tx)
}

test pass_refund_zero_amount_escrow() {
  // L2 fixed: a malformed amount (0) can still be refunded.
  let own_ref = mock_output_reference(0)
  let datum = EscrowDatum { ..sample_datum(test_payer_cred()), amount_lovelace: 0 }
  run_escrow(datum, Refund, own_ref, refund_tx([test_payer_vkh], after(test_deadline)))
}

// -- Wrong redeemer path / authorization ---------------------------------------

test pass_refund_at_exact_deadline_inclusive() {
  run_escrow(
    sample_datum(test_payer_cred()),
    Refund,
    mock_output_reference(0),
    refund_tx([test_payer_vkh], lower_bound_from(test_deadline, True)),
  )
}

test fail_refund_by_arbiter() fail {
  // The arbiter may approve a payout to the payee, but never take a refund.
  run_escrow(
    sample_datum(test_payer_cred()),
    Refund,
    mock_output_reference(0),
    refund_tx([test_arbiter_vkh], after(test_deadline)),
  )
}

test fail_refund_by_payee() fail {
  run_escrow(
    sample_datum(test_payer_cred()),
    Refund,
    mock_output_reference(0),
    refund_tx([test_payee_vkh], after(test_deadline)),
  )
}

test fail_refund_without_any_signature() fail {
  run_escrow(
    sample_datum(test_payer_cred()),
    Refund,
    mock_output_reference(0),
    refund_tx([], after(test_deadline)),
  )
}

test fail_refund_script_payer_without_withdraw_zero() fail {
  // Script payer (Smart Wallet / DAO): its withdraw-0 must run in the tx.
  run_escrow(
    sample_datum(test_wallet_cred()),
    Refund,
    mock_output_reference(0),
    refund_tx([test_payer_vkh], after(test_deadline)),
  )
}

test fail_refund_script_payer_with_other_script_withdrawal() fail {
  let base = refund_tx([], after(test_deadline))
  run_escrow(
    sample_datum(test_wallet_cred()),
    Refund,
    mock_output_reference(0),
    Transaction { ..base, withdrawals: [Pair(Script(attacker_policy), 0)] },
  )
}

test pass_refund_script_payer_with_withdraw_zero() {
  let base = refund_tx([], after(test_deadline))
  run_escrow(
    sample_datum(test_wallet_cred()),
    Refund,
    mock_output_reference(0),
    Transaction { ..base, withdrawals: [Pair(test_wallet_cred(), 0)] },
  )
}

test pass_approve_after_deadline_is_allowed() {
  // Approve is not time-gated: after the deadline both Approve and Refund are
  // valid and whichever lands first wins (documented in spec 4.3).
  let own_ref = mock_output_reference(0)
  let tx =
    Transaction {
      ..approve_with(own_ref, [good_payout(), good_fee_out()], real_settings),
      validity_range: after(test_deadline + 1),
    }
  run_escrow(sample_datum(test_payer_cred()), Approve, own_ref, tx)
}

// -- Validity range edges ------------------------------------------------------

test fail_refund_inclusive_lower_bound_one_ms_before_deadline() fail {
  run_escrow(
    sample_datum(test_payer_cred()),
    Refund,
    mock_output_reference(0),
    refund_tx([test_payer_vkh], lower_bound_from(test_deadline - 1, True)),
  )
}

test pass_refund_exclusive_lower_bound_one_ms_before_deadline() {
  // (deadline - 1, +inf) means t >= deadline in integer milliseconds.
  run_escrow(
    sample_datum(test_payer_cred()),
    Refund,
    mock_output_reference(0),
    refund_tx([test_payer_vkh], lower_bound_from(test_deadline - 1, False)),
  )
}

test fail_refund_exclusive_lower_bound_two_ms_before_deadline() fail {
  run_escrow(
    sample_datum(test_payer_cred()),
    Refund,
    mock_output_reference(0),
    refund_tx([test_payer_vkh], lower_bound_from(test_deadline - 2, False)),
  )
}

// ------------------------------- PROPERTY TESTS -------------------------------

fn fuzz_approve(amount: Int, fee_bps: Int, payout: Int) -> Bool {
  let own_ref = mock_output_reference(0)
  let settings = default_protocol_settings(False, fee_bps)
  let fee = protocol_settings.compute_fee(amount, settings)
  let fee_outs =
    if fee > 0 {
      [mock_tagged_output(test_fee_collector_addr(), fee, tag_of(own_ref))]
    } else {
      []
    }
  let tx =
    Transaction {
      ..placeholder,
      inputs: [mock_escrow_input(own_ref, amount)],
      extra_signatories: [test_payer_vkh],
      outputs: [
        mock_tagged_output(test_payee_addr(), payout, tag_of(own_ref)),
        ..fee_outs
      ],
    }
      |> with_protocol_settings(settings)
  let datum = EscrowDatum { ..sample_datum(test_payer_cred()), amount_lovelace: amount }
  run_escrow(datum, Approve, own_ref, tx)
}

test prop_escrow_accepts_exact_payout_and_fee(
  (amount, fee_bps) via fuzz.both(
    fuzz.int_between(2_000_000, 1_000_000_000_000),
    fuzz.int_between(0, protocol_settings.max_fee_bps),
  ),
) {
  let fee =
    protocol_settings.compute_fee(amount, default_protocol_settings(False, fee_bps))
  fuzz_approve(amount, fee_bps, amount - fee)
}

test prop_escrow_rejects_any_payout_shortfall(
  (amount, fee_bps, short) via fuzz.tuple3(
    fuzz.int_between(2_000_000, 1_000_000_000_000),
    fuzz.int_between(0, protocol_settings.max_fee_bps),
    fuzz.int_between(1, 1_000_000_000_000),
  ),
) {
  let fee =
    protocol_settings.compute_fee(amount, default_protocol_settings(False, fee_bps))
  let payout = amount - fee
  // 1 <= shortfall <= payout
  !fuzz_approve(amount, fee_bps, payout - ( 1 + short % payout ))
}

test prop_escrow_refund_rejects_any_lower_bound_before_deadline(
  (early, late) via fuzz.both(
    fuzz.int_between(1, 1_000_000_000_000),
    fuzz.int_between(0, 1_000_000_000_000),
  ),
) {
  // Any finite lower bound before the deadline fails, however late the
  // upper bound reaches past it.
  !run_escrow(
    sample_datum(test_payer_cred()),
    Refund,
    mock_output_reference(0),
    refund_tx([test_payer_vkh], between(test_deadline - early, test_deadline + late)),
  )
}

test prop_escrow_refund_accepts_any_lower_bound_at_or_after_deadline(
  delay via fuzz.int_between(0, 1_000_000_000_000),
) {
  run_escrow(
    sample_datum(test_payer_cred()),
    Refund,
    mock_output_reference(0),
    refund_tx([test_payer_vkh], after(test_deadline + delay)),
  )
}

// Cross-validator double satisfaction (Threat Model V3):
// A fee output carrying protocol_fee_guard's FeeTag (2 fields: Credential + ByteArray)
// in a combined vault Spend + escrow Approve tx must NOT satisfy milestone_escrow's EscrowPayoutTag.
test fail_approve_vault_fee_tag_cannot_satisfy_escrow_fee() fail {
  let own_ref = mock_output_reference(0)
  let vault_fee_tag: Data = (test_payer_cred(), #"7661756c74")
  let tx =
    Transaction {
      ..placeholder,
      inputs: [mock_escrow_input(own_ref, 500_000_000)],
      extra_signatories: [test_payer_vkh],
      outputs: [
        mock_tagged_output(test_payee_addr(), 497_500_000, tag_of(own_ref)),
        mock_tagged_output(test_fee_collector_addr(), 2_500_000, vault_fee_tag),
      ],
    }
      |> with_protocol_settings(default_protocol_settings(False, 50))
  run_escrow(sample_datum(test_payer_cred()), Approve, own_ref, tx)
}

test fail_approve_zero_net_payout_when_fee_equals_amount() fail {
  // Mutation test guard (M18): when amount_lovelace == min_fee (expected_payout == 0), Approve must fail
  // even if payee receives a tagged dust output and fee_collector receives the full fee.
  let own_ref = mock_output_reference(0)
  let datum =
    EscrowDatum { ..sample_datum(test_payer_cred()), amount_lovelace: 1_500_000 }
  let tx =
    Transaction {
      ..placeholder,
      inputs: [mock_escrow_input(own_ref, 1_500_000)],
      extra_signatories: [test_payer_vkh],
      outputs: [
        mock_tagged_output(test_payee_addr(), 1, tag_of(own_ref)),
        mock_tagged_output(test_fee_collector_addr(), 1_500_000, tag_of(own_ref)),
      ],
    }
      |> with_protocol_settings(default_protocol_settings(False, 50))
  run_escrow(datum, Approve, own_ref, tx)
}
