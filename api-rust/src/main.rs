mod models;
mod store;

use axum::{
    extract::{Path, Query, State},
    http::StatusCode,
    response::{IntoResponse, Response},
    routing::{get, patch, post},
    Json, Router,
};
use models::{
    AgentSimulateRequest, AgentSimulateResponse, AuditResponse, AuditSummary, BatchRecipient,
    CreateEscrowRequest, CreateProposalRequest, CreatePushSubscriptionRequest, CreateStreamRequest,
    CreateVaultRequest, DeletePushSubscriptionRequest, EscrowStatus, MilestoneEscrow,
    PayrollStream, PolicyCheckResult, Proposal, ProposalStatus, PushSubscription,
    SignProposalRequest, StreamStatus, SubmitProposalRequest, UpdateEscrowRequest,
    UpdateStreamRequest, Vault,
};
use serde::{Deserialize, Serialize};
use std::net::SocketAddr;
use std::path::PathBuf;
use std::sync::Arc;
use store::{is_valid_hex, now_ms, refresh_proposal_expiry, AppState};
use tower_http::cors::CorsLayer;

const DEFAULT_PROPOSAL_TTL_MS: i64 = 30 * 60 * 1000; // 30 minutes for M-of-N signing
const MAX_BATCH_RECIPIENTS: usize = 25;
const DEFAULT_PROTOCOL_FEE_BPS: u64 = 50;
const MIN_PROTOCOL_FEE_LOVELACE: u64 = 1_500_000;

#[derive(Serialize)]
struct ErrorBody {
    error: String,
}

struct ApiError {
    status: StatusCode,
    message: String,
}

impl ApiError {
    fn new(status: StatusCode, message: impl Into<String>) -> Self {
        Self {
            status,
            message: message.into(),
        }
    }
    fn bad_request(msg: impl Into<String>) -> Self {
        Self::new(StatusCode::BAD_REQUEST, msg)
    }
    fn not_found(msg: impl Into<String>) -> Self {
        Self::new(StatusCode::NOT_FOUND, msg)
    }
    fn forbidden(msg: impl Into<String>) -> Self {
        Self::new(StatusCode::FORBIDDEN, msg)
    }
    fn conflict(msg: impl Into<String>) -> Self {
        Self::new(StatusCode::CONFLICT, msg)
    }
    fn internal(msg: impl Into<String>) -> Self {
        Self::new(StatusCode::INTERNAL_SERVER_ERROR, msg)
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        (
            self.status,
            Json(ErrorBody {
                error: self.message,
            }),
        )
            .into_response()
    }
}

#[derive(Serialize)]
struct Health {
    status: &'static str,
    network: String,
    vaults_count: usize,
    proposals_count: usize,
    streams_count: usize,
    escrows_count: usize,
    push_subscriptions_count: usize,
}

async fn health(State(state): State<Arc<AppState>>) -> Result<Json<Health>, ApiError> {
    let data = state
        .data
        .read()
        .map_err(|_| ApiError::internal("state lock poisoned"))?;
    Ok(Json(Health {
        status: "ok",
        network: state.network.clone(),
        vaults_count: data.vaults.len(),
        proposals_count: data.proposals.len(),
        streams_count: data.streams.len(),
        escrows_count: data.escrows.len(),
        push_subscriptions_count: data.push_subscriptions.len(),
    }))
}

// --- Vaults ---

async fn list_vaults(State(state): State<Arc<AppState>>) -> Result<Json<Vec<Vault>>, ApiError> {
    let data = state
        .data
        .read()
        .map_err(|_| ApiError::internal("state lock poisoned"))?;
    Ok(Json(data.vaults.clone()))
}

async fn get_vault(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> Result<Json<Vault>, ApiError> {
    let data = state
        .data
        .read()
        .map_err(|_| ApiError::internal("state lock poisoned"))?;
    let vault = data
        .vaults
        .iter()
        .find(|v| v.id == id)
        .cloned()
        .ok_or_else(|| ApiError::not_found(format!("Vault '{id}' no encontrada")))?;
    Ok(Json(vault))
}

async fn create_vault(
    State(state): State<Arc<AppState>>,
    Json(req): Json<CreateVaultRequest>,
) -> Result<(StatusCode, Json<Vault>), ApiError> {
    let name = req.name.trim().to_string();
    if name.is_empty() {
        return Err(ApiError::bad_request("El campo 'name' es obligatorio"));
    }
    if req.wallet_address.trim().is_empty() || req.wallet_policy.trim().is_empty() {
        return Err(ApiError::bad_request(
            "Los campos 'wallet_address' y 'wallet_policy' son obligatorios",
        ));
    }
    if req.members.is_empty() {
        return Err(ApiError::bad_request(
            "La bóveda debe tener al menos un miembro en 'members'",
        ));
    }
    if req.threshold == 0 || req.threshold > req.members.len() {
        return Err(ApiError::bad_request(format!(
            "threshold ({}) debe estar entre 1 y el número de miembros ({})",
            req.threshold,
            req.members.len()
        )));
    }

    let mut data = state
        .data
        .write()
        .map_err(|_| ApiError::internal("state lock poisoned"))?;

    let id = req
        .id
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| state.next_id("vault"));

    if data.vaults.iter().any(|v| v.id == id) {
        return Err(ApiError::conflict(format!("La bóveda '{id}' ya existe")));
    }

    let vault = Vault {
        id,
        name,
        kind: req.kind,
        network: req
            .network
            .filter(|n| !n.trim().is_empty())
            .unwrap_or_else(|| state.network.clone()),
        wallet_address: req.wallet_address.trim().to_string(),
        wallet_policy: req.wallet_policy.trim().to_lowercase(),
        wallet_token_name: req.wallet_token_name.trim().to_lowercase(),
        settings_policy: req.settings_policy.trim().to_lowercase(),
        admin_key_hash: req.admin_key_hash.trim().to_lowercase(),
        threshold: req.threshold,
        members: req
            .members
            .into_iter()
            .map(|mut m| {
                m.alias = m.alias.trim().to_string();
                m.key_hash = m.key_hash.trim().to_lowercase();
                m
            })
            .collect(),
        rules: req.rules,
        tx_hash: req.tx_hash.map(|t| t.trim().to_lowercase()),
        created_at_ms: now_ms(),
    };

    data.vaults.push(vault.clone());
    state.persist(&data).map_err(ApiError::internal)?;
    Ok((StatusCode::CREATED, Json(vault)))
}

// --- Proposals (Multisig PR Queue) ---

async fn list_vault_proposals(
    State(state): State<Arc<AppState>>,
    Path(vault_id): Path<String>,
) -> Result<Json<Vec<Proposal>>, ApiError> {
    let now = now_ms();
    let mut data = state
        .data
        .write()
        .map_err(|_| ApiError::internal("state lock poisoned"))?;

    if !data.vaults.iter().any(|v| v.id == vault_id) {
        return Err(ApiError::not_found(format!(
            "Vault '{vault_id}' no encontrada"
        )));
    }

    let mut dirty = false;
    let mut list = Vec::new();
    for p in data.proposals.iter_mut().filter(|p| p.vault_id == vault_id) {
        if refresh_proposal_expiry(p, now) {
            dirty = true;
        }
        list.push(p.clone());
    }
    if dirty {
        state.persist(&data).map_err(ApiError::internal)?;
    }

    list.sort_by(|a, b| b.created_at_ms.cmp(&a.created_at_ms));
    Ok(Json(list))
}

async fn get_proposal(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> Result<Json<Proposal>, ApiError> {
    let now = now_ms();
    let mut data = state
        .data
        .write()
        .map_err(|_| ApiError::internal("state lock poisoned"))?;

    let idx = data
        .proposals
        .iter()
        .position(|p| p.id == id)
        .ok_or_else(|| ApiError::not_found(format!("Propuesta '{id}' no encontrada")))?;

    let dirty = refresh_proposal_expiry(&mut data.proposals[idx], now);
    let proposal = data.proposals[idx].clone();
    if dirty {
        state.persist(&data).map_err(ApiError::internal)?;
    }
    Ok(Json(proposal))
}

async fn create_proposal(
    State(state): State<Arc<AppState>>,
    Path(vault_id): Path<String>,
    Json(req): Json<CreateProposalRequest>,
) -> Result<(StatusCode, Json<Proposal>), ApiError> {
    if req.description.trim().is_empty() {
        return Err(ApiError::bad_request(
            "El campo 'description' es obligatorio",
        ));
    }
    if !is_valid_hex(&req.tx_cbor) {
        return Err(ApiError::bad_request(
            "El campo 'tx_cbor' debe ser hexadecimal no vacío",
        ));
    }

    let now = now_ms();
    let expires_at_ms = req.expires_at_ms.unwrap_or(now + DEFAULT_PROPOSAL_TTL_MS);
    if expires_at_ms <= now {
        return Err(ApiError::bad_request(
            "'expires_at_ms' debe estar en el futuro",
        ));
    }

    let mut data = state
        .data
        .write()
        .map_err(|_| ApiError::internal("state lock poisoned"))?;

    let vault = data
        .vaults
        .iter()
        .find(|v| v.id == vault_id)
        .cloned()
        .ok_or_else(|| ApiError::not_found(format!("Vault '{vault_id}' no encontrada")))?;

    let mut signed_by = Vec::new();
    if let Some(signer) = req.signer_key_hash {
        let normalized = signer.trim().to_lowercase();
        if !normalized.is_empty() {
            let is_member = vault
                .members
                .iter()
                .any(|m| m.key_hash.eq_ignore_ascii_case(&normalized));
            if !is_member {
                return Err(ApiError::forbidden(format!(
                    "El firmante inicial '{normalized}' no pertenece a los miembros de la bóveda"
                )));
            }
            signed_by.push(normalized);
        }
    }

    let status = if signed_by.len() >= vault.threshold {
        ProposalStatus::Ready
    } else {
        ProposalStatus::Pending
    };

    let mut recipients: Vec<BatchRecipient> = Vec::with_capacity(req.recipients.len());
    if !req.recipients.is_empty() {
        if req.recipients.len() > MAX_BATCH_RECIPIENTS {
            return Err(ApiError::bad_request(format!(
                "Un lote admite como máximo {MAX_BATCH_RECIPIENTS} destinatarios por transacción"
            )));
        }
        let mut sum: u64 = 0;
        for (idx, item) in req.recipients.into_iter().enumerate() {
            let addr = item.address.trim().to_string();
            if addr.is_empty() {
                return Err(ApiError::bad_request(format!(
                    "Destinatario #{} del lote no tiene dirección",
                    idx + 1
                )));
            }
            if item.amount_lovelace == 0 {
                return Err(ApiError::bad_request(format!(
                    "Destinatario #{} del lote debe tener monto > 0",
                    idx + 1
                )));
            }
            sum = sum
                .checked_add(item.amount_lovelace)
                .ok_or_else(|| ApiError::bad_request("Overflow en la suma del lote"))?;
            recipients.push(BatchRecipient {
                address: addr,
                alias: item.alias.trim().to_string(),
                amount_lovelace: item.amount_lovelace,
                kind: item.kind,
            });
        }
        if sum != req.amount_lovelace {
            return Err(ApiError::bad_request(format!(
                "La suma de recipients ({sum}) debe coincidir con amount_lovelace ({})",
                req.amount_lovelace
            )));
        }
    }

    let proposal = Proposal {
        id: state.next_id("prop"),
        vault_id,
        kind: req.kind,
        description: req.description.trim().to_string(),
        recipient: req.recipient.trim().to_string(),
        amount_lovelace: req.amount_lovelace,
        fee_lovelace: req.fee_lovelace,
        recipients,
        tx_cbor: req.tx_cbor.trim().to_lowercase(),
        tx_hash: None,
        threshold: vault.threshold,
        signed_by,
        created_by: req.created_by.trim().to_string(),
        expires_at_ms,
        status,
        created_at_ms: now,
        updated_at_ms: now,
    };

    data.proposals.push(proposal.clone());
    state.persist(&data).map_err(ApiError::internal)?;
    Ok((StatusCode::CREATED, Json(proposal)))
}

async fn sign_proposal(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    Json(req): Json<SignProposalRequest>,
) -> Result<Json<Proposal>, ApiError> {
    let signer = req.signer_key_hash.trim().to_lowercase();
    if signer.is_empty() {
        return Err(ApiError::bad_request(
            "El campo 'signer_key_hash' es obligatorio",
        ));
    }
    if !is_valid_hex(&req.tx_cbor) {
        return Err(ApiError::bad_request(
            "El campo 'tx_cbor' debe ser hexadecimal no vacío",
        ));
    }

    let now = now_ms();
    let mut data = state
        .data
        .write()
        .map_err(|_| ApiError::internal("state lock poisoned"))?;

    let prop_idx = data
        .proposals
        .iter()
        .position(|p| p.id == id)
        .ok_or_else(|| ApiError::not_found(format!("Propuesta '{id}' no encontrada")))?;

    // Check expiration before accepting signature
    if refresh_proposal_expiry(&mut data.proposals[prop_idx], now) {
        state.persist(&data).map_err(ApiError::internal)?;
        return Err(ApiError::conflict(
            "La propuesta expiró antes de completar las firmas",
        ));
    }

    let vault_id = data.proposals[prop_idx].vault_id.clone();
    let vault = data
        .vaults
        .iter()
        .find(|v| v.id == vault_id)
        .cloned()
        .ok_or_else(|| ApiError::not_found(format!("Vault '{vault_id}' no encontrada")))?;

    if data.proposals[prop_idx].status != ProposalStatus::Pending {
        return Err(ApiError::conflict(format!(
            "La propuesta no admite más firmas (estado actual: {:?})",
            data.proposals[prop_idx].status
        )));
    }

    let is_member = vault
        .members
        .iter()
        .any(|m| m.key_hash.eq_ignore_ascii_case(&signer));
    if !is_member {
        return Err(ApiError::forbidden(format!(
            "La clave '{signer}' no es miembro autorizado de la bóveda '{}'",
            vault.name
        )));
    }

    if data.proposals[prop_idx]
        .signed_by
        .iter()
        .any(|s| s.eq_ignore_ascii_case(&signer))
    {
        return Err(ApiError::conflict(format!(
            "La clave '{signer}' ya firmó esta propuesta"
        )));
    }

    let prop = &mut data.proposals[prop_idx];
    prop.tx_cbor = req.tx_cbor.trim().to_lowercase();
    prop.signed_by.push(signer);
    prop.updated_at_ms = now;
    if prop.signed_by.len() >= prop.threshold {
        prop.status = ProposalStatus::Ready;
    }
    let updated = prop.clone();

    state.persist(&data).map_err(ApiError::internal)?;
    Ok(Json(updated))
}

async fn mark_proposal_submitted(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    Json(req): Json<SubmitProposalRequest>,
) -> Result<Json<Proposal>, ApiError> {
    let tx_hash = req.tx_hash.trim().to_lowercase();
    if tx_hash.len() != 64 || !is_valid_hex(&tx_hash) {
        return Err(ApiError::bad_request(
            "El campo 'tx_hash' debe ser un hash hexadecimal de 64 caracteres",
        ));
    }

    let now = now_ms();
    let mut data = state
        .data
        .write()
        .map_err(|_| ApiError::internal("state lock poisoned"))?;

    let prop_idx = data
        .proposals
        .iter()
        .position(|p| p.id == id)
        .ok_or_else(|| ApiError::not_found(format!("Propuesta '{id}' no encontrada")))?;

    if data.proposals[prop_idx].status == ProposalStatus::Submitted {
        return Err(ApiError::conflict("La propuesta ya fue enviada on-chain"));
    }

    let prop = &mut data.proposals[prop_idx];
    prop.tx_hash = Some(tx_hash);
    prop.status = ProposalStatus::Submitted;
    prop.updated_at_ms = now;
    let updated = prop.clone();

    state.persist(&data).map_err(ApiError::internal)?;
    Ok(Json(updated))
}

// --- Streams (Linear Vesting Payroll index) ---

#[derive(Deserialize)]
struct VaultFilterQuery {
    vault_id: Option<String>,
}

async fn list_streams(
    State(state): State<Arc<AppState>>,
    Query(query): Query<VaultFilterQuery>,
) -> Result<Json<Vec<PayrollStream>>, ApiError> {
    let data = state
        .data
        .read()
        .map_err(|_| ApiError::internal("state lock poisoned"))?;
    let list: Vec<PayrollStream> = data
        .streams
        .iter()
        .filter(|s| {
            query
                .vault_id
                .as_ref()
                .map(|vid| &s.vault_id == vid)
                .unwrap_or(true)
        })
        .cloned()
        .collect();
    Ok(Json(list))
}

async fn create_stream(
    State(state): State<Arc<AppState>>,
    Json(req): Json<CreateStreamRequest>,
) -> Result<(StatusCode, Json<PayrollStream>), ApiError> {
    if req.total_lovelace == 0 {
        return Err(ApiError::bad_request("'total_lovelace' debe ser mayor a 0"));
    }
    if !(req.start_time_ms < req.end_time_ms && req.end_time_ms < req.recovery_time_ms) {
        return Err(ApiError::bad_request(
            "Se requiere start_time_ms < end_time_ms < recovery_time_ms",
        ));
    }

    let mut data = state
        .data
        .write()
        .map_err(|_| ApiError::internal("state lock poisoned"))?;

    let stream = PayrollStream {
        id: state.next_id("stream"),
        vault_id: req.vault_id.trim().to_string(),
        beneficiary_alias: req.beneficiary_alias.trim().to_string(),
        beneficiary_address: req.beneficiary_address.trim().to_string(),
        beneficiary_key_hash: req.beneficiary_key_hash.trim().to_lowercase(),
        locker_key_hash: req.locker_key_hash.trim().to_lowercase(),
        total_lovelace: req.total_lovelace,
        start_time_ms: req.start_time_ms,
        end_time_ms: req.end_time_ms,
        recovery_time_ms: req.recovery_time_ms,
        tx_hash: req.tx_hash.trim().to_lowercase(),
        output_index: req.output_index,
        status: StreamStatus::Active,
        created_at_ms: now_ms(),
    };

    data.streams.push(stream.clone());
    state.persist(&data).map_err(ApiError::internal)?;
    Ok((StatusCode::CREATED, Json(stream)))
}

async fn update_stream(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    Json(req): Json<UpdateStreamRequest>,
) -> Result<Json<PayrollStream>, ApiError> {
    let mut data = state
        .data
        .write()
        .map_err(|_| ApiError::internal("state lock poisoned"))?;

    let idx = data
        .streams
        .iter()
        .position(|s| s.id == id)
        .ok_or_else(|| ApiError::not_found(format!("Stream '{id}' no encontrado")))?;

    data.streams[idx].status = req.status;
    let updated = data.streams[idx].clone();
    state.persist(&data).map_err(ApiError::internal)?;
    Ok(Json(updated))
}

// --- Escrows (Milestone Escrow index) ---

async fn list_escrows(
    State(state): State<Arc<AppState>>,
    Query(query): Query<VaultFilterQuery>,
) -> Result<Json<Vec<MilestoneEscrow>>, ApiError> {
    let data = state
        .data
        .read()
        .map_err(|_| ApiError::internal("state lock poisoned"))?;
    let list: Vec<MilestoneEscrow> = data
        .escrows
        .iter()
        .filter(|e| {
            query
                .vault_id
                .as_ref()
                .map(|vid| &e.vault_id == vid)
                .unwrap_or(true)
        })
        .cloned()
        .collect();
    Ok(Json(list))
}

async fn create_escrow(
    State(state): State<Arc<AppState>>,
    Json(req): Json<CreateEscrowRequest>,
) -> Result<(StatusCode, Json<MilestoneEscrow>), ApiError> {
    if req.amount_lovelace == 0 {
        return Err(ApiError::bad_request(
            "'amount_lovelace' debe ser mayor a 0",
        ));
    }
    if req.title.trim().is_empty() {
        return Err(ApiError::bad_request("El campo 'title' es obligatorio"));
    }

    let mut data = state
        .data
        .write()
        .map_err(|_| ApiError::internal("state lock poisoned"))?;

    let escrow = MilestoneEscrow {
        id: state.next_id("escrow"),
        vault_id: req.vault_id.trim().to_string(),
        title: req.title.trim().to_string(),
        milestone_hash: req.milestone_hash.trim().to_lowercase(),
        payer: req.payer.trim().to_lowercase(),
        payee_alias: req.payee_alias.trim().to_string(),
        payee_address: req.payee_address.trim().to_string(),
        arbiter: req.arbiter.trim().to_lowercase(),
        amount_lovelace: req.amount_lovelace,
        deadline_ms: req.deadline_ms,
        tx_hash: req.tx_hash.trim().to_lowercase(),
        output_index: req.output_index,
        status: EscrowStatus::Locked,
        settle_tx_hash: None,
        created_at_ms: now_ms(),
    };

    data.escrows.push(escrow.clone());
    state.persist(&data).map_err(ApiError::internal)?;
    Ok((StatusCode::CREATED, Json(escrow)))
}

async fn update_escrow(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    Json(req): Json<UpdateEscrowRequest>,
) -> Result<Json<MilestoneEscrow>, ApiError> {
    let mut data = state
        .data
        .write()
        .map_err(|_| ApiError::internal("state lock poisoned"))?;

    let idx = data
        .escrows
        .iter()
        .position(|e| e.id == id)
        .ok_or_else(|| ApiError::not_found(format!("Escrow '{id}' no encontrado")))?;

    data.escrows[idx].status = req.status;
    if let Some(txh) = req.settle_tx_hash {
        data.escrows[idx].settle_tx_hash = Some(txh.trim().to_lowercase());
    }
    let updated = data.escrows[idx].clone();
    state.persist(&data).map_err(ApiError::internal)?;
    Ok(Json(updated))
}

// --- Public Transparency Portal (/audit/:vault_id) ---

async fn audit_vault(
    State(state): State<Arc<AppState>>,
    Path(vault_id): Path<String>,
) -> Result<Json<AuditResponse>, ApiError> {
    let now = now_ms();
    let mut data = state
        .data
        .write()
        .map_err(|_| ApiError::internal("state lock poisoned"))?;

    let vault = data
        .vaults
        .iter()
        .find(|v| v.id == vault_id)
        .cloned()
        .ok_or_else(|| ApiError::not_found(format!("Vault '{vault_id}' no encontrada")))?;

    let mut dirty = false;
    let mut proposals = Vec::new();
    for p in data.proposals.iter_mut().filter(|p| p.vault_id == vault_id) {
        if refresh_proposal_expiry(p, now) {
            dirty = true;
        }
        proposals.push(p.clone());
    }
    if dirty {
        state.persist(&data).map_err(ApiError::internal)?;
    }
    proposals.sort_by(|a, b| b.created_at_ms.cmp(&a.created_at_ms));

    let streams: Vec<PayrollStream> = data
        .streams
        .iter()
        .filter(|s| s.vault_id == vault_id)
        .cloned()
        .collect();
    let escrows: Vec<MilestoneEscrow> = data
        .escrows
        .iter()
        .filter(|e| e.vault_id == vault_id)
        .cloned()
        .collect();

    let summary = AuditSummary {
        total_proposals: proposals.len(),
        pending_proposals: proposals
            .iter()
            .filter(|p| p.status == ProposalStatus::Pending)
            .count(),
        ready_proposals: proposals
            .iter()
            .filter(|p| p.status == ProposalStatus::Ready)
            .count(),
        submitted_proposals: proposals
            .iter()
            .filter(|p| p.status == ProposalStatus::Submitted)
            .count(),
        expired_proposals: proposals
            .iter()
            .filter(|p| p.status == ProposalStatus::Expired)
            .count(),
        active_streams: streams
            .iter()
            .filter(|s| s.status == StreamStatus::Active)
            .count(),
        active_escrows: escrows
            .iter()
            .filter(|e| e.status == EscrowStatus::Locked)
            .count(),
        total_payroll_lovelace: streams.iter().map(|s| s.total_lovelace).sum(),
        total_escrow_lovelace: escrows.iter().map(|e| e.amount_lovelace).sum(),
    };

    Ok(Json(AuditResponse {
        vault,
        summary,
        proposals,
        streams,
        escrows,
    }))
}

// --- PWA Web Push Subscriptions ---

async fn list_push_subscriptions(
    State(state): State<Arc<AppState>>,
    Query(query): Query<VaultFilterQuery>,
) -> Result<Json<Vec<PushSubscription>>, ApiError> {
    let data = state
        .data
        .read()
        .map_err(|_| ApiError::internal("state lock poisoned"))?;
    let list: Vec<PushSubscription> = data
        .push_subscriptions
        .iter()
        .filter(|s| {
            query
                .vault_id
                .as_ref()
                .map(|vid| &s.vault_id == vid)
                .unwrap_or(true)
        })
        .cloned()
        .collect();
    Ok(Json(list))
}

async fn subscribe_push(
    State(state): State<Arc<AppState>>,
    Json(req): Json<CreatePushSubscriptionRequest>,
) -> Result<(StatusCode, Json<PushSubscription>), ApiError> {
    let endpoint = req.endpoint.trim().to_string();
    if !endpoint.starts_with("https://") && !endpoint.starts_with("http://") {
        return Err(ApiError::bad_request(
            "El campo 'endpoint' debe ser una URL válida",
        ));
    }
    if req.keys.p256dh.trim().is_empty() || req.keys.auth.trim().is_empty() {
        return Err(ApiError::bad_request(
            "Las claves 'keys.p256dh' y 'keys.auth' son obligatorias",
        ));
    }

    let mut data = state
        .data
        .write()
        .map_err(|_| ApiError::internal("state lock poisoned"))?;

    // Deduplicate by endpoint so re-subscribing refreshes the vault/key binding cleanly
    data.push_subscriptions.retain(|s| s.endpoint != endpoint);

    let sub = PushSubscription {
        id: state.next_id("push"),
        vault_id: req.vault_id.trim().to_string(),
        key_hash: req.key_hash.trim().to_lowercase(),
        endpoint,
        keys: req.keys,
        created_at_ms: now_ms(),
    };
    data.push_subscriptions.push(sub.clone());
    state.persist(&data).map_err(ApiError::internal)?;
    Ok((StatusCode::CREATED, Json(sub)))
}

async fn unsubscribe_push(
    State(state): State<Arc<AppState>>,
    Json(req): Json<DeletePushSubscriptionRequest>,
) -> Result<Json<serde_json::Value>, ApiError> {
    let endpoint = req.endpoint.trim();
    if endpoint.is_empty() {
        return Err(ApiError::bad_request("Falta el campo 'endpoint'"));
    }

    let mut data = state
        .data
        .write()
        .map_err(|_| ApiError::internal("state lock poisoned"))?;
    let before = data.push_subscriptions.len();
    data.push_subscriptions.retain(|s| s.endpoint != endpoint);
    let removed = before.saturating_sub(data.push_subscriptions.len());
    if removed > 0 {
        state.persist(&data).map_err(ApiError::internal)?;
    }
    Ok(Json(serde_json::json!({ "removed": removed })))
}

// --- AI Agent Sandbox (Smart Account Guardrail Simulator) ---

/// Fixed-point protocol fee matching `off-chain/src/vault.ts::vaultFeeFor` and
/// `on-chain/validators/protocol_fee_guard.ak`: fee on `(payout + fee)`.
fn compute_vault_protocol_fee(payout_lovelace: u64, fee_bps: u64) -> u64 {
    if fee_bps == 0 || payout_lovelace == 0 {
        return 0;
    }
    let denom = 10_000u128.saturating_sub(fee_bps as u128).max(1);
    let raw = ((payout_lovelace as u128) * (fee_bps as u128)) / denom;
    let mut fee = (raw as u64).max(MIN_PROTOCOL_FEE_LOVELACE);
    // Ensure `fee * 10_000 >= (payout + fee) * fee_bps` (handles integer division rounding)
    while ((fee as u128) * 10_000) < ((payout_lovelace as u128 + fee as u128) * (fee_bps as u128)) {
        fee += 1;
    }
    fee
}

async fn simulate_agent_spend(
    State(state): State<Arc<AppState>>,
    Path(vault_id): Path<String>,
    Json(req): Json<AgentSimulateRequest>,
) -> Result<Json<AgentSimulateResponse>, ApiError> {
    let recipient = req.recipient.trim().to_string();
    if recipient.is_empty() {
        return Err(ApiError::bad_request("El campo 'recipient' es obligatorio"));
    }
    if req.amount_lovelace == 0 {
        return Err(ApiError::bad_request("amount_lovelace debe ser > 0"));
    }

    let now = now_ms();
    let data = state
        .data
        .read()
        .map_err(|_| ApiError::internal("state lock poisoned"))?;

    let vault = data
        .vaults
        .iter()
        .find(|v| v.id == vault_id)
        .cloned()
        .ok_or_else(|| ApiError::not_found(format!("Vault '{vault_id}' no encontrada")))?;

    let fee_bps = vault
        .rules
        .protocol_fee_bps
        .map(|b| b as u64)
        .unwrap_or(DEFAULT_PROTOCOL_FEE_BPS);
    let protocol_fee_lovelace = compute_vault_protocol_fee(req.amount_lovelace, fee_bps);
    let total_outflow_lovelace = req.amount_lovelace.saturating_add(protocol_fee_lovelace);
    let est_net_fee = req.estimated_network_fee_lovelace.unwrap_or(450_000);

    let mut checks = Vec::new();

    // 1. Per-tx spending limit (strictly below `bound`, matching lovelace_spending_limit_logic.ak)
    if let Some(limit) = vault.rules.per_tx_limit_lovelace {
        let passed = total_outflow_lovelace < limit;
        checks.push(PolicyCheckResult {
            rule: "lovelace_spending_limit".into(),
            passed,
            detail: if passed {
                format!("Outflow {total_outflow_lovelace} < tope por tx {limit} lovelace")
            } else {
                format!("Bloqueado on-chain: outflow {total_outflow_lovelace} >= tope por tx {limit} lovelace")
            },
        });
    }

    // 2. Rolling period limit
    if let Some(period_limit) = vault.rules.period_limit_lovelace {
        let period_ms = vault.rules.period_ms.unwrap_or(86_400_000) as i64;
        let already_spent = req.simulated_spent_in_period_lovelace.unwrap_or_else(|| {
            data.proposals
                .iter()
                .filter(|p| {
                    p.vault_id == vault_id
                        && p.status == ProposalStatus::Submitted
                        && (now - p.updated_at_ms) < period_ms
                })
                .map(|p| p.amount_lovelace.saturating_add(p.fee_lovelace))
                .sum()
        });
        let projected = already_spent.saturating_add(total_outflow_lovelace);
        let passed = projected <= period_limit;
        checks.push(PolicyCheckResult {
            rule: "lovelace_spending_period_limit".into(),
            passed,
            detail: if passed {
                format!("Acumulado en período {projected} <= tope {period_limit} lovelace")
            } else {
                format!("Bloqueado on-chain: acumulado {projected} supera presupuesto del período ({period_limit} lovelace)")
            },
        });
    }

    // 3. Cooldown / spending window
    if let Some(cooldown_ms) = vault.rules.cooldown_ms {
        let last_spend = req.simulated_last_spend_at_ms.or_else(|| {
            data.proposals
                .iter()
                .filter(|p| p.vault_id == vault_id && p.status == ProposalStatus::Submitted)
                .map(|p| p.updated_at_ms)
                .max()
        });
        let passed = match last_spend {
            None => true,
            Some(ts) => now.saturating_sub(ts) >= cooldown_ms as i64,
        };
        checks.push(PolicyCheckResult {
            rule: "spending_window".into(),
            passed,
            detail: if passed {
                format!("Cooldown de {cooldown_ms} ms cumplido")
            } else {
                format!("Bloqueado on-chain: ventana de enfriamiento de {cooldown_ms} ms aún activa (anti-loop)")
            },
        });
    }

    // 4. Recipient allowlist
    if !vault.rules.allow_list.is_empty() {
        let passed = vault.rules.allow_list.iter().any(|a| a == &recipient);
        checks.push(PolicyCheckResult {
            rule: "full_recipient_allow_list".into(),
            passed,
            detail: if passed {
                format!("Proveedor '{recipient}' aprobado en allowlist")
            } else {
                format!("Bloqueado on-chain: '{recipient}' no está en la allowlist de proveedores aprobados")
            },
        });
    }

    // 5. Network fee cap
    if let Some(max_fee) = vault.rules.fee_cap_lovelace {
        let passed = est_net_fee <= max_fee;
        checks.push(PolicyCheckResult {
            rule: "fee_cap".into(),
            passed,
            detail: if passed {
                format!("Fee de red estimado {est_net_fee} <= tope {max_fee} lovelace")
            } else {
                format!(
                    "Bloqueado on-chain: fee de red {est_net_fee} supera tope {max_fee} lovelace"
                )
            },
        });
    }

    // 6. Protocol fee guard (always active on Citax Vault)
    checks.push(PolicyCheckResult {
        rule: "protocol_fee_guard".into(),
        passed: fee_bps <= 500,
        detail: format!(
            "Fee de protocolo {fee_bps} bps -> {protocol_fee_lovelace} lovelace con FeeTag"
        ),
    });

    let allowed = checks.iter().all(|c| c.passed);
    let summary = if allowed {
        format!(
            "Pago de agente IA APROBADO por los {} guardrails on-chain.",
            checks.len()
        )
    } else {
        let failed: Vec<&str> = checks
            .iter()
            .filter(|c| !c.passed)
            .map(|c| c.rule.as_str())
            .collect();
        format!(
            "Pago de agente IA BLOQUEADO on-chain por: {}",
            failed.join(", ")
        )
    };

    Ok(Json(AgentSimulateResponse {
        vault_id,
        allowed,
        summary,
        requested_lovelace: req.amount_lovelace,
        protocol_fee_lovelace,
        total_outflow_lovelace,
        checks,
    }))
}

pub fn build_router(state: Arc<AppState>) -> Router {
    Router::new()
        .route("/health", get(health))
        .route("/vaults", get(list_vaults).post(create_vault))
        .route("/vaults/{id}", get(get_vault))
        .route(
            "/vaults/{id}/proposals",
            get(list_vault_proposals).post(create_proposal),
        )
        .route("/vaults/{id}/agent-simulate", post(simulate_agent_spend))
        .route("/proposals/{id}", get(get_proposal))
        .route("/proposals/{id}/sign", post(sign_proposal))
        .route("/proposals/{id}/submitted", post(mark_proposal_submitted))
        .route("/streams", get(list_streams).post(create_stream))
        .route("/streams/{id}", patch(update_stream))
        .route("/escrows", get(list_escrows).post(create_escrow))
        .route("/escrows/{id}", patch(update_escrow))
        .route("/audit/{vault_id}", get(audit_vault))
        .route("/push/subscriptions", get(list_push_subscriptions))
        .route(
            "/push/subscribe",
            post(subscribe_push).delete(unsubscribe_push),
        )
        .layer(CorsLayer::permissive())
        .with_state(state)
}

#[tokio::main]
async fn main() {
    dotenvy::dotenv().ok();

    let port: u16 = std::env::var("API_PORT")
        .ok()
        .and_then(|p| p.parse().ok())
        .unwrap_or(8080);

    let network = std::env::var("CARDANO_NETWORK").unwrap_or_else(|_| "preprod".into());
    let state_path = std::env::var("API_STATE_PATH")
        .map(PathBuf::from)
        .unwrap_or_else(|_| PathBuf::from("data/state.json"));

    let state = Arc::new(AppState::load_or_new(network, state_path.clone()));
    let app = build_router(state);

    let addr = SocketAddr::from(([0, 0, 0, 0], port));
    println!(
        "api-rust escuchando en http://{addr} (estado: {})",
        state_path.display()
    );
    let listener = tokio::net::TcpListener::bind(addr).await.unwrap();
    axum::serve(listener, app).await.unwrap();
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::body::Body;
    use axum::http::{Method, Request};
    use http_body_util::BodyExt;
    use serde_json::{json, Value};
    use tower::ServiceExt;

    async fn send_json(
        app: &Router,
        method: Method,
        uri: &str,
        body: Option<Value>,
    ) -> (StatusCode, Value) {
        let req = Request::builder()
            .method(method)
            .uri(uri)
            .header("content-type", "application/json")
            .body(match body {
                Some(v) => Body::from(v.to_string()),
                None => Body::empty(),
            })
            .unwrap();
        let resp = app.clone().oneshot(req).await.unwrap();
        let status = resp.status();
        let bytes = resp.into_body().collect().await.unwrap().to_bytes();
        let json: Value = serde_json::from_slice(&bytes).unwrap_or(Value::Null);
        (status, json)
    }

    fn sample_vault_payload() -> Value {
        json!({
            "id": "vault-citax-1",
            "name": "Citax Main Treasury",
            "kind": "treasury",
            "wallet_address": "addr_test1wqexample",
            "wallet_policy": "aa11bb22cc33dd44ee55ff66aa11bb22cc33dd44ee55ff66aa11bb22",
            "wallet_token_name": "7661756c74",
            "settings_policy": "11223344556677889900112233445566778899001122334455667788",
            "admin_key_hash": "aaaa1111",
            "threshold": 2,
            "members": [
                { "alias": "Mati", "key_hash": "aaaa1111", "role": "founder" },
                { "alias": "Valen", "key_hash": "bbbb2222", "role": "founder" },
                { "alias": "Nico", "key_hash": "cccc3333", "role": "founder" }
            ],
            "rules": {
                "per_tx_limit_lovelace": 500000000,
                "protocol_fee_bps": 50
            }
        })
    }

    #[tokio::test]
    async fn health_and_vault_validation() {
        let app = build_router(Arc::new(AppState::in_memory("preprod")));
        let (st, body) = send_json(&app, Method::GET, "/health", None).await;
        assert_eq!(st, StatusCode::OK);
        assert_eq!(body["status"], "ok");
        assert_eq!(body["network"], "preprod");

        // Invalid threshold > members.len()
        let mut bad = sample_vault_payload();
        bad["threshold"] = json!(5);
        let (st, _) = send_json(&app, Method::POST, "/vaults", Some(bad)).await;
        assert_eq!(st, StatusCode::BAD_REQUEST);

        // Valid vault
        let (st, created) =
            send_json(&app, Method::POST, "/vaults", Some(sample_vault_payload())).await;
        assert_eq!(st, StatusCode::CREATED);
        assert_eq!(created["id"], "vault-citax-1");
        assert_eq!(created["threshold"], 2);
    }

    #[tokio::test]
    async fn multisig_proposal_lifecycle_and_security_checks() {
        let app = build_router(Arc::new(AppState::in_memory("preprod")));
        let (st, _) = send_json(&app, Method::POST, "/vaults", Some(sample_vault_payload())).await;
        assert_eq!(st, StatusCode::CREATED);

        // Create proposal with initial partial signature from Mati (1/2 -> pending)
        let (st, prop) = send_json(
            &app,
            Method::POST,
            "/vaults/vault-citax-1/proposals",
            Some(json!({
                "kind": "payroll",
                "description": "Nómina mensual equipo",
                "recipient": "addr_test1employee",
                "amount_lovelace": 100000000,
                "fee_lovelace": 1500000,
                "tx_cbor": "84a400",
                "signer_key_hash": "aaaa1111",
                "created_by": "Mati"
            })),
        )
        .await;
        assert_eq!(st, StatusCode::CREATED);
        assert_eq!(prop["status"], "pending");
        assert_eq!(prop["signed_by"].as_array().unwrap().len(), 1);
        let prop_id = prop["id"].as_str().unwrap().to_string();

        // Reject stranger signing (403)
        let (st, _) = send_json(
            &app,
            Method::POST,
            &format!("/proposals/{prop_id}/sign"),
            Some(json!({ "signer_key_hash": "deadbeef", "tx_cbor": "84a400ff" })),
        )
        .await;
        assert_eq!(st, StatusCode::FORBIDDEN);

        // Reject duplicate signature from Mati (409)
        let (st, _) = send_json(
            &app,
            Method::POST,
            &format!("/proposals/{prop_id}/sign"),
            Some(json!({ "signer_key_hash": "AAAA1111", "tx_cbor": "84a400ff" })),
        )
        .await;
        assert_eq!(st, StatusCode::CONFLICT);

        // Second valid member signs (2/2 -> ready)
        let (st, signed) = send_json(
            &app,
            Method::POST,
            &format!("/proposals/{prop_id}/sign"),
            Some(json!({ "signer_key_hash": "bbbb2222", "tx_cbor": "84a400aa22" })),
        )
        .await;
        assert_eq!(st, StatusCode::OK);
        assert_eq!(signed["status"], "ready");
        assert_eq!(signed["tx_cbor"], "84a400aa22");
        assert_eq!(signed["signed_by"].as_array().unwrap().len(), 2);

        // Third signature rejected once ready (409)
        let (st, _) = send_json(
            &app,
            Method::POST,
            &format!("/proposals/{prop_id}/sign"),
            Some(json!({ "signer_key_hash": "cccc3333", "tx_cbor": "84a400cc33" })),
        )
        .await;
        assert_eq!(st, StatusCode::CONFLICT);

        // Mark submitted on-chain
        let tx_hash = "a".repeat(64);
        let (st, submitted) = send_json(
            &app,
            Method::POST,
            &format!("/proposals/{prop_id}/submitted"),
            Some(json!({ "tx_hash": tx_hash })),
        )
        .await;
        assert_eq!(st, StatusCode::OK);
        assert_eq!(submitted["status"], "submitted");
        assert_eq!(submitted["tx_hash"], tx_hash);
    }

    #[tokio::test]
    async fn expired_proposal_cannot_be_signed() {
        let state = Arc::new(AppState::in_memory("preprod"));
        let app = build_router(state.clone());
        let (st, _) = send_json(&app, Method::POST, "/vaults", Some(sample_vault_payload())).await;
        assert_eq!(st, StatusCode::CREATED);

        let (st, prop) = send_json(
            &app,
            Method::POST,
            "/vaults/vault-citax-1/proposals",
            Some(json!({
                "kind": "spend",
                "description": "Pago corto",
                "recipient": "addr_test1dest",
                "amount_lovelace": 20000000,
                "tx_cbor": "84a400"
            })),
        )
        .await;
        assert_eq!(st, StatusCode::CREATED);
        let prop_id = prop["id"].as_str().unwrap().to_string();

        // Force expiry in state
        {
            let mut guard = state.data.write().unwrap();
            guard.proposals[0].expires_at_ms = now_ms() - 1000;
        }

        let (st, _) = send_json(
            &app,
            Method::POST,
            &format!("/proposals/{prop_id}/sign"),
            Some(json!({ "signer_key_hash": "aaaa1111", "tx_cbor": "84a400bb" })),
        )
        .await;
        assert_eq!(st, StatusCode::CONFLICT);

        let (st, fetched) =
            send_json(&app, Method::GET, &format!("/proposals/{prop_id}"), None).await;
        assert_eq!(st, StatusCode::OK);
        assert_eq!(fetched["status"], "expired");
    }

    #[tokio::test]
    async fn streams_escrows_audit_and_disk_persistence() {
        let tmp_dir = std::env::temp_dir().join(format!("citax_api_test_{}", now_ms()));
        let state_file = tmp_dir.join("state.json");

        {
            let app = build_router(Arc::new(AppState::load_or_new(
                "preprod".into(),
                state_file.clone(),
            )));
            let (st, _) =
                send_json(&app, Method::POST, "/vaults", Some(sample_vault_payload())).await;
            assert_eq!(st, StatusCode::CREATED);

            let (st, _) = send_json(
                &app,
                Method::POST,
                "/streams",
                Some(json!({
                    "vault_id": "vault-citax-1",
                    "beneficiary_alias": "Dev Alice",
                    "beneficiary_address": "addr_test1alice",
                    "beneficiary_key_hash": "1111aaaa",
                    "total_lovelace": 300000000,
                    "start_time_ms": 1000,
                    "end_time_ms": 2000,
                    "recovery_time_ms": 3000,
                    "tx_hash": "b".repeat(64)
                })),
            )
            .await;
            assert_eq!(st, StatusCode::CREATED);

            let (st, _) = send_json(
                &app,
                Method::POST,
                "/escrows",
                Some(json!({
                    "vault_id": "vault-citax-1",
                    "title": "Hito 1: Auditoría",
                    "milestone_hash": "ccdd1122",
                    "payer": "aaaa1111",
                    "payee_alias": "Auditor Bob",
                    "payee_address": "addr_test1bob",
                    "arbiter": "bbbb2222",
                    "amount_lovelace": 150000000,
                    "deadline_ms": 9999999999999i64,
                    "tx_hash": "c".repeat(64)
                })),
            )
            .await;
            assert_eq!(st, StatusCode::CREATED);
        }

        // Reload fresh AppState from disk to verify atomic persistence
        let reloaded = build_router(Arc::new(AppState::load_or_new(
            "preprod".into(),
            state_file.clone(),
        )));
        let (st, audit) = send_json(&reloaded, Method::GET, "/audit/vault-citax-1", None).await;
        assert_eq!(st, StatusCode::OK);
        assert_eq!(audit["vault"]["name"], "Citax Main Treasury");
        assert_eq!(audit["summary"]["active_streams"], 1);
        assert_eq!(audit["summary"]["active_escrows"], 1);
        assert_eq!(audit["summary"]["total_payroll_lovelace"], 300000000);
        assert_eq!(audit["summary"]["total_escrow_lovelace"], 150000000);

        let _ = std::fs::remove_dir_all(&tmp_dir);
    }

    #[tokio::test]
    async fn push_subscription_lifecycle() {
        let app = build_router(Arc::new(AppState::in_memory("preprod")));
        let (st, sub) = send_json(
            &app,
            Method::POST,
            "/push/subscribe",
            Some(json!({
                "vault_id": "vault-citax-1",
                "key_hash": "aaaa1111",
                "endpoint": "https://push.example.com/sub/1",
                "keys": { "p256dh": "key1", "auth": "auth1" }
            })),
        )
        .await;
        assert_eq!(st, StatusCode::CREATED);
        assert_eq!(sub["vault_id"], "vault-citax-1");

        let (st, list) = send_json(
            &app,
            Method::GET,
            "/push/subscriptions?vault_id=vault-citax-1",
            None,
        )
        .await;
        assert_eq!(st, StatusCode::OK);
        assert_eq!(list.as_array().unwrap().len(), 1);

        let (st, del) = send_json(
            &app,
            Method::DELETE,
            "/push/subscribe",
            Some(json!({ "endpoint": "https://push.example.com/sub/1" })),
        )
        .await;
        assert_eq!(st, StatusCode::OK);
        assert_eq!(del["removed"], 1);
    }

    #[tokio::test]
    async fn batch_proposal_validates_sum_and_max_recipients() {
        let app = build_router(Arc::new(AppState::in_memory("preprod")));
        let (st, _) = send_json(&app, Method::POST, "/vaults", Some(sample_vault_payload())).await;
        assert_eq!(st, StatusCode::CREATED);

        // 10 employees, 10 ADA each = 100 ADA total (100_000_000 lovelace)
        let recipients: Vec<_> = (1..=10)
            .map(|i| {
                json!({
                    "address": format!("addr_test1emp{i}"),
                    "alias": format!("Dev {i}"),
                    "amount_lovelace": 10_000_000,
                    "kind": "payroll"
                })
            })
            .collect();

        let (st, created) = send_json(
            &app,
            Method::POST,
            "/vaults/vault-citax-1/proposals",
            Some(json!({
                "kind": "payroll",
                "description": "Nómina batch 10 empleados (1 sola firma)",
                "recipient": "batch:10",
                "amount_lovelace": 100_000_000,
                "fee_lovelace": 1_500_000,
                "recipients": recipients,
                "tx_cbor": "84a400",
                "signer_key_hash": "aaaa1111"
            })),
        )
        .await;
        assert_eq!(st, StatusCode::CREATED);
        assert_eq!(created["recipients"].as_array().unwrap().len(), 10);

        // Mismatched total must fail 400
        let (st, _) = send_json(
            &app,
            Method::POST,
            "/vaults/vault-citax-1/proposals",
            Some(json!({
                "kind": "payroll",
                "description": "Bad sum",
                "recipient": "batch:1",
                "amount_lovelace": 99_000_000,
                "recipients": [{ "address": "addr_test1emp1", "amount_lovelace": 10_000_000, "kind": "direct" }],
                "tx_cbor": "84a400"
            })),
        )
        .await;
        assert_eq!(st, StatusCode::BAD_REQUEST);

        // > 25 recipients must fail 400
        let too_many: Vec<_> = (1..=26)
            .map(|i| json!({ "address": format!("addr_test1e{i}"), "amount_lovelace": 1_000_000, "kind": "direct" }))
            .collect();
        let (st, _) = send_json(
            &app,
            Method::POST,
            "/vaults/vault-citax-1/proposals",
            Some(json!({
                "kind": "spend",
                "description": "Too many",
                "recipient": "batch:26",
                "amount_lovelace": 26_000_000,
                "recipients": too_many,
                "tx_cbor": "84a400"
            })),
        )
        .await;
        assert_eq!(st, StatusCode::BAD_REQUEST);
    }

    #[tokio::test]
    async fn agent_sandbox_enforces_smart_account_guardrails() {
        let app = build_router(Arc::new(AppState::in_memory("preprod")));
        let (st, _) = send_json(
            &app,
            Method::POST,
            "/vaults",
            Some(json!({
                "id": "agent-card-1",
                "name": "Citax AI Bot Card",
                "kind": "smart_account",
                "wallet_address": "addr_test1agentcard",
                "wallet_policy": "d".repeat(56),
                "settings_policy": "e".repeat(56),
                "threshold": 1,
                "members": [{ "alias": "Citax LLM Agent", "key_hash": "9999aaaa", "role": "operator" }],
                "rules": {
                    "per_tx_limit_lovelace": 25_000_000,
                    "period_limit_lovelace": 50_000_000,
                    "period_ms": 86_400_000,
                    "cooldown_ms": 60_000,
                    "allow_list": ["addr_test1approved_vendor"],
                    "fee_cap_lovelace": 1_500_000,
                    "protocol_fee_bps": 50
                }
            })),
        )
        .await;
        assert_eq!(st, StatusCode::CREATED);

        // 1) Valid payment within limits to approved vendor -> allowed: true
        let (st, ok_res) = send_json(
            &app,
            Method::POST,
            "/vaults/agent-card-1/agent-simulate",
            Some(json!({
                "recipient": "addr_test1approved_vendor",
                "amount_lovelace": 10_000_000
            })),
        )
        .await;
        assert_eq!(st, StatusCode::OK);
        assert_eq!(ok_res["allowed"], true);
        assert_eq!(ok_res["protocol_fee_lovelace"], 1_500_000);

        // 2) Attack / prompt injection: unapproved vendor + exceeds per-tx cap + cooldown active -> allowed: false
        let (st, blocked) = send_json(
            &app,
            Method::POST,
            "/vaults/agent-card-1/agent-simulate",
            Some(json!({
                "recipient": "addr_test1attacker",
                "amount_lovelace": 30_000_000,
                "simulated_spent_in_period_lovelace": 40_000_000,
                "simulated_last_spend_at_ms": now_ms() - 5_000
            })),
        )
        .await;
        assert_eq!(st, StatusCode::OK);
        assert_eq!(blocked["allowed"], false);
        let failed_rules: Vec<&str> = blocked["checks"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|c| c["passed"] == false)
            .map(|c| c["rule"].as_str().unwrap())
            .collect();
        assert!(failed_rules.contains(&"lovelace_spending_limit"));
        assert!(failed_rules.contains(&"lovelace_spending_period_limit"));
        assert!(failed_rules.contains(&"spending_window"));
        assert!(failed_rules.contains(&"full_recipient_allow_list"));
    }

    #[tokio::test]
    async fn empty_state_loads_preprod_demo_seed_via_http() {
        let dir = std::env::temp_dir().join(format!(
            "citax-http-seed-{}-{}",
            std::process::id(),
            now_ms()
        ));
        let state_path = dir.join("state.json");
        let app = build_router(Arc::new(AppState::load_or_new(
            "preprod".to_string(),
            state_path,
        )));

        let (st, vaults) = send_json(&app, Method::GET, "/vaults", None).await;
        assert_eq!(st, StatusCode::OK);
        let arr = vaults.as_array().unwrap();
        assert_eq!(arr.len(), 2);
        assert!(arr.iter().any(|v| v["id"] == "vault-citax-catalyst"));
        assert!(arr.iter().any(|v| v["id"] == "vault-citax-ops-card"));

        let (st, audit) = send_json(&app, Method::GET, "/audit/vault-citax-catalyst", None).await;
        assert_eq!(st, StatusCode::OK);
        assert_eq!(audit["vault"]["id"], "vault-citax-catalyst");
        assert!(audit["streams"].as_array().unwrap().len() >= 2);
        assert!(audit["escrows"].as_array().unwrap().len() >= 3);

        let _ = std::fs::remove_dir_all(&dir);
    }
}
