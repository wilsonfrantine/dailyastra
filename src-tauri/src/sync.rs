use std::time::Duration;

use serde_json::Value;

use crate::paths::data_dir;
use crate::policy::load_policy;
use crate::wallpaper::{apply_wallpaper_entry, WallpaperApplyRequest};

const SNAPSHOT_URL: &str = "https://wilsonfrantine.github.io/dailyastra/data/latest.json";
const APOD_BASIC_LATEST_URL: &str =
    "https://science.nasa.gov/wp-json/wp/v2/apod-basic?per_page=1";
const HTTP_TIMEOUT: Duration = Duration::from_secs(20);

#[derive(Debug, Clone)]
struct ApodMetadata {
    date: String,
    title: String,
    url: String,
    hd_url: Option<String>,
    media_type: String,
}

fn fetch_json(url: &str) -> Result<Value, String> {
    let agent = ureq::AgentBuilder::new()
        .timeout(HTTP_TIMEOUT)
        .user_agent("DailyAstra/0.1 (DailySync)")
        .build();
    let resp = agent
        .get(url)
        .call()
        .map_err(|e| format!("Falha ao consultar '{url}': {e}"))?;
    resp.into_json::<Value>()
        .map_err(|e| format!("Resposta JSON inválida de '{url}': {e}"))
}

fn extract_attr_src(html: &str, tag: &str) -> Option<String> {
    let lower = html.to_ascii_lowercase();
    let mut search_from = 0;
    let needle = format!("<{tag}");
    while let Some(rel_idx) = lower[search_from..].find(&needle) {
        let start = search_from + rel_idx;
        let end = lower[start..].find('>')? + start;
        let snippet = &html[start..=end];
        let snippet_lower = &lower[start..=end];
        if let Some(src_pos) = snippet_lower.find("src=") {
            let after_eq = &snippet[src_pos + 4..].trim_start();
            let quote = after_eq.chars().next()?;
            if quote == '"' || quote == '\'' {
                let rest = &after_eq[1..];
                if let Some(close) = rest.find(quote) {
                    let val = rest[..close].replace("&amp;", "&");
                    return Some(val);
                }
            }
        }
        search_from = end + 1;
    }
    None
}

fn parse_snapshot_value(value: &Value) -> Option<ApodMetadata> {
    let obj = value.as_object()?;
    let date = obj.get("date")?.as_str()?.trim().to_string();
    let title = obj.get("title")?.as_str()?.trim().to_string();
    let url = obj.get("url")?.as_str()?.trim().to_string();
    let media_type = match obj.get("media_type").and_then(|v| v.as_str()) {
        Some("video") => "video".to_string(),
        _ => "image".to_string(),
    };
    let hd_url = obj
        .get("hdurl")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    if date.is_empty() || title.is_empty() || url.is_empty() {
        return None;
    }
    Some(ApodMetadata {
        date,
        title,
        url,
        hd_url,
        media_type,
    })
}

fn parse_apod_basic_value(value: &Value) -> Option<ApodMetadata> {
    let item = match value {
        Value::Array(arr) => arr.first()?,
        Value::Object(_) => value,
        _ => return None,
    };
    let obj = item.as_object()?;
    let date = obj.get("date")?.as_str()?.trim().to_string();
    let title = obj.get("title")?.as_str()?.trim().to_string();
    let media_type = match obj.get("media_type").and_then(|v| v.as_str()) {
        Some("video") => "video".to_string(),
        _ => "image".to_string(),
    };
    let hd_url = obj
        .get("hdurl")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    let basic_html = obj.get("basic_html").and_then(|v| v.as_str()).unwrap_or("");

    let url = if media_type == "image" {
        extract_attr_src(basic_html, "img")
            .or_else(|| {
                obj.get("url")
                    .and_then(|v| v.as_str())
                    .map(|s| s.trim().to_string())
            })
            .or_else(|| hd_url.clone())?
    } else {
        extract_attr_src(basic_html, "iframe")
            .or_else(|| {
                obj.get("url")
                    .and_then(|v| v.as_str())
                    .map(|s| s.trim().to_string())
            })
            .unwrap_or_default()
    };

    if date.is_empty() || title.is_empty() || url.is_empty() {
        return None;
    }
    Some(ApodMetadata {
        date,
        title,
        url,
        hd_url,
        media_type,
    })
}

fn fetch_latest_apod() -> Result<ApodMetadata, String> {
    if let Ok(json) = fetch_json(SNAPSHOT_URL) {
        if let Some(meta) = parse_snapshot_value(&json) {
            return Ok(meta);
        }
    }
    let json = fetch_json(APOD_BASIC_LATEST_URL)?;
    parse_apod_basic_value(&json)
        .ok_or_else(|| "Não foi possível interpretar o APOD mais recente.".to_string())
}

/// Modo silencioso executado por `DailyAstra.exe --sync-daily` (sem iniciar WebView2/Tauri).
pub fn run_daily_sync() -> Result<(), String> {
    let dir = data_dir()?;
    let mut policy = load_policy(&dir);

    if policy.permission != "granted" || !policy.auto_update_daily {
        return Ok(());
    }

    let entry = fetch_latest_apod()?;

    if policy.last_applied_date.as_deref() == Some(entry.date.as_str()) {
        return Ok(());
    }
    if entry.media_type == "video" && policy.skip_videos {
        return Ok(());
    }

    let request = WallpaperApplyRequest {
        date: entry.date,
        title: entry.title,
        image_url: entry.url,
        hd_url: entry.hd_url,
        fit_mode: policy.fit_mode.clone(),
        media_type: entry.media_type,
    };

    let _ = apply_wallpaper_entry(&dir, &mut policy, &request)?;
    Ok(())
}
