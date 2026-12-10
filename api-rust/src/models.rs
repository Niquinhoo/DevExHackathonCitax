use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum VaultKind {
    Treasury,
    SmartAccount,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VaultMember {
    pub alias: String,
    pub key_hash: String,
    #[serde(default)]
    pub role: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct VaultRules {
    #[serde(default)]
    pub per_tx_limit_lovelace: Option<u64>,
    #[serde(default)]
    pub period_limit_lovelace: Option<u64>,
    #[serde(default)]
    pub period_ms: Option<u64>,
    #[serde(default)]
    pub cooldown_ms: Option<u64>,
    #[serde(default)]
    pub allow_list: Vec<String>,
    #[serde(default)]
    pub fee_cap_lovelace: Option<u64>,
    #[serde(default)]
    pub protocol_fee_bps: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Vault {
    pub id: String,
    pub name: String,
    pub kind: VaultKind,
    pub network: String,
    pub wallet_address: String,
    pub wallet_policy: String,
    #[serde(default)]
    pub wallet_token_name: String,
    pub settings_policy: String,
    #[serde(default)]
    pub admin_key_hash: String,
    pub threshold: usize,
    pub members: Vec<VaultMember>,
    #[serde(default)]
    pub rules: VaultRules,
    #[serde(default)]
    pub tx_hash: Option<String>,
    pub created_at_ms: i64,
}

#[derive(Debug, Deserialize)]
pub struct CreateVaultRequest {
    pub id: Option<String>,
    pub name: String,
    pub kind: VaultKind,
    pub network: Option<String>,
    pub wallet_address: String,
    pub wallet_policy: String,
    #[serde(default)]
    pub wallet_token_name: String,
    pub settings_policy: String,
    #[serde(default)]
    pub admin_key_hash: String,
    pub threshold: usize,
    pub members: Vec<VaultMember>,
    #[serde(default)]
    pub rules: VaultRules,
    #[serde(default)]
    pub tx_hash: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ProposalKind {
    Spend,
    Payroll,
    Escrow,
    UpdateRules,
    Close,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ProposalStatus {
    Pending,
    Ready,
    Submitted,
    Expired,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum BatchRecipientKind {
    Direct,
    Payroll,
    Escrow,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BatchRecipient {
    pub address: String,
    #[serde(default)]
    pub alias: String,
    pub amount_lovelace: u64,
    pub kind: BatchRecipientKind,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Proposal {
    pub id: String,
    pub vault_id: String,
    pub kind: ProposalKind,
    pub description: String,
    pub recipient: String,
    pub amount_lovelace: u64,
    #[serde(default)]
    pub fee_lovelace: u64,
    /// Optional breakdown for atomic multi-recipient batch proposals (up to 25).
    #[serde(default)]
    pub recipients: Vec<BatchRecipient>,
    pub tx_cbor: String,
    #[serde(default)]
    pub tx_hash: Option<String>,
    pub threshold: usize,
    pub signed_by: Vec<String>,
    #[serde(default)]
    pub created_by: String,
    pub expires_at_ms: i64,
    pub status: ProposalStatus,
    pub created_at_ms: i64,
    pub updated_at_ms: i64,
}

#[derive(Debug, Deserialize)]
pub struct CreateProposalRequest {
    pub kind: ProposalKind,
    pub description: String,
    pub recipient: String,
    pub amount_lovelace: u64,
    #[serde(default)]
    pub fee_lovelace: u64,
    #[serde(default)]
    pub recipients: Vec<BatchRecipient>,
    pub tx_cbor: String,
    #[serde(default)]
    pub signer_key_hash: Option<String>,
    #[serde(default)]
    pub created_by: String,
    /// Optional explicit expiry in POSIX ms; defaults to now + 30 minutes.
    #[serde(default)]
    pub expires_at_ms: Option<i64>,
}

#[derive(Debug, Deserialize)]
pub struct SignProposalRequest {
    pub signer_key_hash: String,
    pub tx_cbor: String,
}

#[derive(Debug, Deserialize)]
pub struct SubmitProposalRequest {
    pub tx_hash: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum StreamStatus {
    Active,
    Claimed,
    Cancelled,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PayrollStream {
    pub id: String,
    pub vault_id: String,
    pub beneficiary_alias: String,
    pub beneficiary_address: String,
    pub beneficiary_key_hash: String,
    #[serde(default)]
    pub locker_key_hash: String,
    pub total_lovelace: u64,
    pub start_time_ms: i64,
    pub end_time_ms: i64,
    pub recovery_time_ms: i64,
    pub tx_hash: String,
    #[serde(default)]
    pub output_index: u32,
    pub status: StreamStatus,
    pub created_at_ms: i64,
}

#[derive(Debug, Deserialize)]
pub struct CreateStreamRequest {
    pub vault_id: String,
    pub beneficiary_alias: String,
    pub beneficiary_address: String,
    pub beneficiary_key_hash: String,
    #[serde(default)]
    pub locker_key_hash: String,
    pub total_lovelace: u64,
    pub start_time_ms: i64,
    pub end_time_ms: i64,
    pub recovery_time_ms: i64,
    pub tx_hash: String,
    #[serde(default)]
    pub output_index: u32,
}

#[derive(Debug, Deserialize)]
pub struct UpdateStreamRequest {
    pub status: StreamStatus,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum EscrowStatus {
    Locked,
    Approved,
    Refunded,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MilestoneEscrow {
    pub id: String,
    pub vault_id: String,
    pub title: String,
    pub milestone_hash: String,
    pub payer: String,
    pub payee_alias: String,
    pub payee_address: String,
    pub arbiter: String,
    pub amount_lovelace: u64,
    pub deadline_ms: i64,
    pub tx_hash: String,
    #[serde(default)]
    pub output_index: u32,
    pub status: EscrowStatus,
    #[serde(default)]
    pub settle_tx_hash: Option<String>,
    pub created_at_ms: i64,
}

#[derive(Debug, Deserialize)]
pub struct CreateEscrowRequest {
    pub vault_id: String,
    pub title: String,
    pub milestone_hash: String,
    pub payer: String,
    pub payee_alias: String,
    pub payee_address: String,
    pub arbiter: String,
    pub amount_lovelace: u64,
    pub deadline_ms: i64,
    pub tx_hash: String,
    #[serde(default)]
    pub output_index: u32,
}

#[derive(Debug, Deserialize)]
pub struct UpdateEscrowRequest {
    pub status: EscrowStatus,
    #[serde(default)]
    pub settle_tx_hash: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct AuditSummary {
    pub total_proposals: usize,
    pub pending_proposals: usize,
    pub ready_proposals: usize,
    pub submitted_proposals: usize,
    pub expired_proposals: usize,
    pub active_streams: usize,
    pub active_escrows: usize,
    pub total_payroll_lovelace: u64,
    pub total_escrow_lovelace: u64,
}

#[derive(Debug, Serialize)]
pub struct AuditResponse {
    pub vault: Vault,
    pub summary: AuditSummary,
    pub proposals: Vec<Proposal>,
    pub streams: Vec<PayrollStream>,
    pub escrows: Vec<MilestoneEscrow>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PushKeys {
    pub p256dh: String,
    pub auth: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PushSubscription {
    pub id: String,
    pub vault_id: String,
    #[serde(default)]
    pub key_hash: String,
    pub endpoint: String,
    pub keys: PushKeys,
    pub created_at_ms: i64,
}

#[derive(Debug, Deserialize)]
pub struct CreatePushSubscriptionRequest {
    pub vault_id: String,
    #[serde(default)]
    pub key_hash: String,
    pub endpoint: String,
    pub keys: PushKeys,
}

#[derive(Debug, Deserialize)]
pub struct DeletePushSubscriptionRequest {
    pub endpoint: String,
}

#[derive(Debug, Deserialize)]
pub struct AgentSimulateRequest {
    pub recipient: String,
    pub amount_lovelace: u64,
    #[serde(default)]
    pub estimated_network_fee_lovelace: Option<u64>,
    #[serde(default)]
    pub simulated_spent_in_period_lovelace: Option<u64>,
    #[serde(default)]
    pub simulated_last_spend_at_ms: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PolicyCheckResult {
    pub rule: String,
    pub passed: bool,
    pub detail: String,
}

#[derive(Debug, Serialize)]
pub struct AgentSimulateResponse {
    pub vault_id: String,
    pub allowed: bool,
    pub summary: String,
    pub requested_lovelace: u64,
    pub protocol_fee_lovelace: u64,
    pub total_outflow_lovelace: u64,
    pub checks: Vec<PolicyCheckResult>,
}
