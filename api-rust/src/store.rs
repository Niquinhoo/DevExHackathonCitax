use crate::models::{
    MilestoneEscrow, PayrollStream, Proposal, ProposalStatus, PushSubscription, Vault,
};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::RwLock;
use std::time::{SystemTime, UNIX_EPOCH};

const DEMO_SEED_JSON: &str = include_str!("../seed/demo.json");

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

impl StoreData {
    pub fn is_empty(&self) -> bool {
        self.vaults.is_empty()
            && self.proposals.is_empty()
            && self.streams.is_empty()
            && self.escrows.is_empty()
    }
}

pub fn load_demo_seed() -> StoreData {
    serde_json::from_str::<StoreData>(DEMO_SEED_JSON).unwrap_or_else(|err| {
        eprintln!("Aviso: no se pudo parsear api-rust/seed/demo.json ({err})");
        StoreData::default()
    })
}

pub struct AppState {
    pub network: String,
    pub data: RwLock<StoreData>,
    state_path: Option<PathBuf>,
    seq: AtomicU64,
}

impl AppState {
    pub fn load_or_new(network: String, state_path: PathBuf) -> Self {
        let mut seeded = false;
        let initial = match fs::read_to_string(&state_path) {
            Ok(raw) if !raw.trim().is_empty() => {
                match serde_json::from_str::<StoreData>(&raw) {
                    Ok(parsed) if !parsed.is_empty() => parsed,
                    Ok(_) => {
                        seeded = true;
                        load_demo_seed()
                    }
                    Err(err) => {
                        eprintln!(
                            "Aviso: no se pudo parsear {}, cargando seed Preprod ({err})",
                            state_path.display()
                        );
                        seeded = true;
                        load_demo_seed()
                    }
                }
            }
            _ => {
                seeded = true;
                load_demo_seed()
            }
        };

        if seeded && !initial.is_empty() {
            if let Err(err) = write_atomic_json(&state_path, &initial) {
                eprintln!(
                    "Aviso: seed Preprod cargado en memoria (no se pudo persistir en {}: {err})",
                    state_path.display()
                );
            }
        }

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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn demo_seed_parses_with_preprod_vaults() {
        let seed = load_demo_seed();
        assert_eq!(seed.vaults.len(), 2);
        assert!(seed.vaults.iter().any(|v| v.id == "vault-citax-catalyst"));
        assert!(seed.vaults.iter().any(|v| v.id == "vault-citax-ops-card"));
        assert!(!seed.streams.is_empty());
        assert!(!seed.escrows.is_empty());
    }

    #[test]
    fn load_or_new_seeds_missing_or_empty_state_and_preserves_existing() {
        let unique = format!("citax-seed-test-{}-{}", std::process::id(), now_ms());
        let dir = std::env::temp_dir().join(unique);
        let state_path = dir.join("state.json");

        // 1) Missing file -> loads embedded Preprod seed and persists it
        let state = AppState::load_or_new("preprod".to_string(), state_path.clone());
        {
            let data = state.data.read().unwrap();
            assert_eq!(data.vaults.len(), 2);
        }
        assert!(state_path.exists());

        // 2) Empty JSON object -> re-seeds
        fs::write(&state_path, "{}").unwrap();
        let reseeded = AppState::load_or_new("preprod".to_string(), state_path.clone());
        assert_eq!(reseeded.data.read().unwrap().vaults.len(), 2);

        // 3) Populated custom state -> preserved verbatim without overwriting
        let mut custom = load_demo_seed();
        custom.vaults.truncate(1);
        custom.vaults[0].name = "Custom Persisted Vault".to_string();
        write_atomic_json(&state_path, &custom).unwrap();
        let preserved = AppState::load_or_new("preprod".to_string(), state_path.clone());
        let data = preserved.data.read().unwrap();
        assert_eq!(data.vaults.len(), 1);
        assert_eq!(data.vaults[0].name, "Custom Persisted Vault");

        let _ = fs::remove_dir_all(&dir);
    }
}
