use std::collections::BTreeSet;
use std::fs;
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};

use crate::paths::{original_wallpaper_path, policy_path};

fn default_permission() -> String {
    "prompt".to_string()
}

fn default_true() -> bool {
    true
}

fn default_fit_mode() -> String {
    "fill".to_string()
}

fn default_feather() -> f32 {
    12.0
}

fn default_blur_amount() -> f32 {
    2.0
}

fn default_backdrop_brightness() -> f32 {
    100.0
}

fn default_zoom() -> f32 {
    100.0
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct BlurBackdropOptions {
    #[serde(default = "default_feather")]
    pub feather_percent: f32,
    #[serde(default = "default_blur_amount")]
    pub blur_amount: f32,
    #[serde(default = "default_backdrop_brightness")]
    pub backdrop_brightness: f32,
    #[serde(default = "default_zoom")]
    pub zoom: f32,
    #[serde(default)]
    pub position_x: f32,
    #[serde(default)]
    pub position_y: f32,
}

impl Default for BlurBackdropOptions {
    fn default() -> Self {
        Self {
            feather_percent: default_feather(),
            blur_amount: default_blur_amount(),
            backdrop_brightness: default_backdrop_brightness(),
            zoom: default_zoom(),
            position_x: 0.0,
            position_y: 0.0,
        }
    }
}

impl BlurBackdropOptions {
    pub fn normalize(&mut self) {
        self.feather_percent = if self.feather_percent.is_finite() {
            self.feather_percent.clamp(0.0, 24.0)
        } else {
            default_feather()
        };
        self.blur_amount = if self.blur_amount.is_finite() {
            self.blur_amount.clamp(0.0, 60.0)
        } else {
            default_blur_amount()
        };
        self.backdrop_brightness = if self.backdrop_brightness.is_finite() {
            self.backdrop_brightness.clamp(0.0, 100.0)
        } else {
            default_backdrop_brightness()
        };
        self.zoom = if self.zoom.is_finite() {
            self.zoom.clamp(100.0, 200.0)
        } else {
            default_zoom()
        };
        self.position_x = if self.position_x.is_finite() {
            self.position_x.clamp(-100.0, 100.0)
        } else {
            0.0
        };
        self.position_y = if self.position_y.is_finite() {
            self.position_y.clamp(-100.0, 100.0)
        } else {
            0.0
        };
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DailyWallpaperPolicy {
    #[serde(default = "default_permission")]
    pub permission: String,
    #[serde(default)]
    pub auto_update_daily: bool,
    #[serde(default = "default_true")]
    pub prefer_hd: bool,
    #[serde(default = "default_fit_mode")]
    pub fit_mode: String,
    #[serde(default = "default_true")]
    pub skip_videos: bool,
    #[serde(default)]
    pub last_applied_date: Option<String>,
    #[serde(default)]
    pub last_applied_title: Option<String>,
    #[serde(default)]
    pub last_applied_at: Option<String>,
    #[serde(default)]
    pub favorite_dates: Vec<String>,
    #[serde(default)]
    pub blur_backdrop: BlurBackdropOptions,
}

impl Default for DailyWallpaperPolicy {
    fn default() -> Self {
        Self {
            permission: default_permission(),
            auto_update_daily: false,
            prefer_hd: true,
            fit_mode: default_fit_mode(),
            skip_videos: true,
            last_applied_date: None,
            last_applied_title: None,
            last_applied_at: None,
            favorite_dates: Vec::new(),
            blur_backdrop: BlurBackdropOptions::default(),
        }
    }
}

impl DailyWallpaperPolicy {
    pub fn normalize(&mut self) {
        self.permission = match self.permission.as_str() {
            "granted" => "granted".to_string(),
            "revoked" => "revoked".to_string(),
            _ => "prompt".to_string(),
        };

        if self.permission != "granted" {
            self.auto_update_daily = false;
        }

        self.fit_mode = match self.fit_mode.as_str() {
            "blur" => "blur".to_string(),
            "fit" => "fit".to_string(),
            "stretch" => "stretch".to_string(),
            "center" => "center".to_string(),
            _ => "fill".to_string(),
        };

        self.favorite_dates = normalize_favorite_dates(&self.favorite_dates);
        self.blur_backdrop.normalize();
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct OriginalWallpaperSnapshot {
    pub wallpaper_path: String,
    pub wallpaper_style: String,
    pub tile_wallpaper: String,
    #[serde(default)]
    pub backup_path: Option<String>,
}

pub fn normalize_favorite_dates(dates: &[String]) -> Vec<String> {
    let mut set = BTreeSet::new();
    for date in dates {
        let trimmed = date.trim();
        if crate::wallpaper::validate_date(trimmed).is_ok() {
            set.insert(trimmed.to_string());
        }
    }
    set.into_iter().collect()
}

pub fn write_atomic(path: &Path, contents: &[u8]) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Falha ao criar diretório '{}': {e}", parent.display()))?;
    }

    let tmp_name = match path.file_name().and_then(|n| n.to_str()) {
        Some(name) => format!("{name}.tmp"),
        None => "file.tmp".to_string(),
    };
    let tmp_path = path.with_file_name(tmp_name);

    fs::write(&tmp_path, contents)
        .map_err(|e| format!("Falha ao gravar arquivo temporário '{}': {e}", tmp_path.display()))?;

    #[cfg(windows)]
    {
        if path.exists() {
            let _ = fs::remove_file(path);
        }
    }

    fs::rename(&tmp_path, path)
        .map_err(|e| format!("Falha ao finalizar gravação de '{}': {e}", path.display()))
}

pub fn load_policy(dir: &Path) -> DailyWallpaperPolicy {
    let path = policy_path(dir);
    let Ok(raw) = fs::read_to_string(path) else {
        return DailyWallpaperPolicy::default();
    };
    let mut policy: DailyWallpaperPolicy = serde_json::from_str(&raw).unwrap_or_default();
    policy.normalize();
    policy
}

pub fn save_policy(dir: &Path, policy: &mut DailyWallpaperPolicy) -> Result<(), String> {
    policy.normalize();
    let json = serde_json::to_vec_pretty(policy)
        .map_err(|e| format!("Falha ao serializar política: {e}"))?;
    write_atomic(&policy_path(dir), &json)
}

pub fn load_original_snapshot(dir: &Path) -> Option<OriginalWallpaperSnapshot> {
    let raw = fs::read_to_string(original_wallpaper_path(dir)).ok()?;
    serde_json::from_str(&raw).ok()
}

pub fn save_original_snapshot_if_missing(
    dir: &Path,
    snapshot: &OriginalWallpaperSnapshot,
) -> Result<(), String> {
    let path = original_wallpaper_path(dir);
    if path.exists() {
        return Ok(());
    }
    let json = serde_json::to_vec_pretty(snapshot)
        .map_err(|e| format!("Falha ao serializar snapshot original: {e}"))?;
    write_atomic(&path, &json)
}

/// Formata `SystemTime::now()` como ISO-8601 UTC (`YYYY-MM-DDTHH:MM:SSZ`) sem crates extras.
pub fn current_iso_timestamp() -> String {
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs();
    format_unix_timestamp_iso(secs)
}

pub fn format_unix_timestamp_iso(unix_secs: u64) -> String {
    let days = (unix_secs / 86_400) as i64;
    let rem = unix_secs % 86_400;
    let hour = rem / 3_600;
    let minute = (rem % 3_600) / 60;
    let second = rem % 60;

    // Civil-from-days algorithm (Howard Hinnant)
    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe as i64 + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = y + if m <= 2 { 1 } else { 0 };

    format!("{year:04}-{m:02}-{d:02}T{hour:02}:{minute:02}:{second:02}Z")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_auto_update_when_not_granted() {
        let mut p = DailyWallpaperPolicy {
            permission: "revoked".to_string(),
            auto_update_daily: true,
            fit_mode: "invalid".to_string(),
            favorite_dates: vec![
                "2026-12-26".to_string(),
                "2026-12-26".to_string(),
                "../evil".to_string(),
                "2025-01-10".to_string(),
            ],
            ..Default::default()
        };
        p.normalize();
        assert!(!p.auto_update_daily);
        assert_eq!(p.fit_mode, "fill");
        assert_eq!(
            p.favorite_dates,
            vec!["2025-01-10".to_string(), "2026-12-26".to_string()]
        );
    }

    #[test]
    fn formats_unix_epoch_and_known_date() {
        assert_eq!(format_unix_timestamp_iso(0), "1970-01-01T00:00:00Z");
        assert_eq!(format_unix_timestamp_iso(1_766_707_200), "2025-12-26T00:00:00Z");
    }

    #[test]
    fn missing_favorite_dates_field_defaults_empty() {
        let raw = r#"{"permission":"granted","autoUpdateDaily":true,"preferHd":true,"fitMode":"fit","skipVideos":true}"#;
        let parsed: DailyWallpaperPolicy = serde_json::from_str(raw).unwrap();
        assert_eq!(parsed.permission, "granted");
        assert!(parsed.favorite_dates.is_empty());
    }
}
