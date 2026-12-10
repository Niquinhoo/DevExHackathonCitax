use crate::models::{
    MilestoneEscrow, PayrollStream, Proposal, ProposalStatus, PushSubscription, Vault,
};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::RwLock;
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct StoreData {
    #[serde(default)]
    pub vaults: Vec<Vault>,
    #[serde(default)]
    pub proposals: Vec<Proposal>,
    #[serde(default)]
    pub streams: Vec<PayrollStream>,
    #[serde(default)]
    pub escrows: Vec<MilestoneEscrow>,
    #[serde(default)]
    pub push_subscriptions: Vec<PushSubscription>,
}

pub struct AppState {
    pub network: String,
    pub data: RwLock<StoreData>,
    state_path: Option<PathBuf>,
    seq: AtomicU64,
}

impl AppState {
    pub fn load_or_new(network: String, state_path: PathBuf) -> Self {
        let initial = match fs::read_to_string(&state_path) {
            Ok(raw) => serde_json::from_str::<StoreData>(&raw).unwrap_or_else(|err| {
                eprintln!(
                    "Aviso: no se pudo parsear {}, arrancando estado vacío ({err})",
                    state_path.display()
                );
                StoreData::default()
            }),
            Err(_) => StoreData::default(),
        };

        Self {
            network,
            data: RwLock::new(initial),
            state_path: Some(state_path),
            seq: AtomicU64::new(1),
        }
    }

    #[cfg(test)]
    pub fn in_memory(network: &str) -> Self {
        Self {
            network: network.to_string(),
            data: RwLock::new(StoreData::default()),
            state_path: None,
            seq: AtomicU64::new(1),
        }
    }

    pub fn next_id(&self, prefix: &str) -> String {
        let ts = now_ms();
        let n = self.seq.fetch_add(1, Ordering::Relaxed);
        format!("{prefix}-{ts:x}-{n}")
    }

    /// Writes the full store atomically via sibling `.tmp` file + rename.
    pub fn persist(&self, snapshot: &StoreData) -> Result<(), String> {
        let Some(path) = &self.state_path else {
            return Ok(());
        };
        write_atomic_json(path, snapshot)
    }
}

pub fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

pub fn refresh_proposal_expiry(proposal: &mut Proposal, now: i64) -> bool {
    if matches!(proposal.status, ProposalStatus::Pending | ProposalStatus::Ready)
        && now >= proposal.expires_at_ms
    {
        proposal.status = ProposalStatus::Expired;
        proposal.updated_at_ms = now;
        return true;
    }
    false
}

pub fn is_valid_hex(s: &str) -> bool {
    let trimmed = s.trim();
    !trimmed.is_empty()
        && trimmed.len() % 2 == 0
        && trimmed.bytes().all(|b| b.is_ascii_hexdigit())
}

fn write_atomic_json(path: &Path, snapshot: &StoreData) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent).map_err(|e| format!("create_dir_all: {e}"))?;
        }
    }
    let tmp_path = path.with_extension("json.tmp");
    let json = serde_json::to_string_pretty(snapshot).map_err(|e| format!("serialize: {e}"))?;
    fs::write(&tmp_path, json).map_err(|e| format!("write tmp: {e}"))?;
    // On Windows, fs::rename fails if destination already exists; remove first as fallback.
    if let Err(rename_err) = fs::rename(&tmp_path, path) {
        if path.exists() {
            let _ = fs::remove_file(path);
            fs::rename(&tmp_path, path)
                .map_err(|e| format!("rename after remove: {e} (orig: {rename_err})"))?;
        } else {
            return Err(format!("rename: {rename_err}"));
        }
    }
    Ok(())
}
