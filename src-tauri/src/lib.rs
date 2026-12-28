pub mod cleanup;
pub mod paths;
pub mod policy;
pub mod scheduler;
pub mod sync;
pub mod wallpaper;

use paths::{data_dir, wallpapers_dir};
use policy::{
    load_policy, normalize_favorite_dates, save_policy, BlurBackdropOptions, DailyWallpaperPolicy,
};
use scheduler::sync_scheduled_task;
use wallpaper::{
    apply_wallpaper_entry, download_image_to_downloads, prune_wallpaper_cache,
    WallpaperApplyRequest, WallpaperApplyResponse, MAX_RECENT_NON_FAVORITES,
};

#[tauri::command]
fn wallpaper_get_policy() -> Result<DailyWallpaperPolicy, String> {
    let dir = data_dir()?;
    Ok(load_policy(&dir))
}

#[tauri::command]
fn wallpaper_request_permission() -> Result<bool, String> {
    let dir = data_dir()?;
    let mut policy = load_policy(&dir);
    policy.permission = "granted".to_string();
    save_policy(&dir, &mut policy)?;
    Ok(true)
}

#[tauri::command]
fn wallpaper_revoke_permission() -> Result<(), String> {
    let dir = data_dir()?;
    let mut policy = load_policy(&dir);
    policy.permission = "revoked".to_string();
    policy.auto_update_daily = false;
    save_policy(&dir, &mut policy)?;
    let _ = sync_scheduled_task(&dir, false);
    Ok(())
}

#[tauri::command]
fn wallpaper_sync_daily_policy(mut policy: DailyWallpaperPolicy) -> Result<(), String> {
    let dir = data_dir()?;
    let existing = load_policy(&dir);
    if policy.favorite_dates.is_empty() && !existing.favorite_dates.is_empty() {
        policy.favorite_dates = existing.favorite_dates;
    }
    if policy.applied_history.is_empty() && !existing.applied_history.is_empty() {
        policy.applied_history = existing.applied_history;
    }
    if policy.last_synced_date.is_none() && existing.last_synced_date.is_some() {
        policy.last_synced_date = existing.last_synced_date;
    }
    save_policy(&dir, &mut policy)?;

    let should_schedule = policy.permission == "granted" && policy.auto_update_daily;
    sync_scheduled_task(&dir, should_schedule)?;
    Ok(())
}

#[tauri::command]
fn wallpaper_sync_favorites(favorite_dates: Vec<String>) -> Result<(), String> {
    let dir = data_dir()?;
    let mut policy = load_policy(&dir);
    policy.favorite_dates = normalize_favorite_dates(&favorite_dates);
    save_policy(&dir, &mut policy)?;

    let cache_dir = wallpapers_dir(&dir);
    let active_path = policy.last_applied_date.as_deref().and_then(|date| {
        ["jpg", "png", "webp", "bmp"]
            .iter()
            .map(|ext| cache_dir.join(format!("apod-{date}.{ext}")))
            .find(|p| p.is_file())
    });
    prune_wallpaper_cache(
        &cache_dir,
        active_path.as_deref(),
        &policy.favorite_dates,
        MAX_RECENT_NON_FAVORITES,
    );
    Ok(())
}

#[tauri::command]
async fn wallpaper_apply(request: WallpaperApplyRequest) -> Result<WallpaperApplyResponse, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let dir = data_dir()?;
        let mut policy = load_policy(&dir);
        apply_wallpaper_entry(&dir, &mut policy, &request)
    })
    .await
    .map_err(|e| format!("Falha interna ao aplicar papel de parede: {e}"))?
}

#[tauri::command]
async fn wallpaper_download_image(
    url: String,
    date: String,
    blur_options: Option<BlurBackdropOptions>,
) -> Result<WallpaperApplyResponse, String> {
    tauri::async_runtime::spawn_blocking(move || {
        download_image_to_downloads(&url, &date, blur_options.as_ref())
    })
    .await
    .map_err(|e| format!("Falha interna ao baixar imagem: {e}"))?
}

fn validate_external_url(url: &str) -> Result<String, String> {
    let trimmed = url.trim();
    if trimmed.is_empty() {
        return Err("Endereço vazio.".to_string());
    }
    if trimmed.chars().any(|c| c.is_control() || c.is_whitespace()) {
        return Err("Endereço inválido.".to_string());
    }
    let lower = trimmed.to_ascii_lowercase();
    if !lower.starts_with("https://") && !lower.starts_with("http://") {
        return Err("Apenas links http:// ou https:// são permitidos.".to_string());
    }
    Ok(trimmed.to_string())
}

#[tauri::command]
fn open_external_url(url: String) -> Result<(), String> {
    let safe_url = validate_external_url(&url)?;

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        std::process::Command::new("rundll32")
            .args(["url.dll,FileProtocolHandler", &safe_url])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|e| format!("Não foi possível abrir o navegador: {e}"))?;
        return Ok(());
    }

    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(&safe_url)
            .spawn()
            .map_err(|e| format!("Não foi possível abrir o navegador: {e}"))?;
        return Ok(());
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    {
        std::process::Command::new("xdg-open")
            .arg(&safe_url)
            .spawn()
            .map_err(|e| format!("Não foi possível abrir o navegador: {e}"))?;
        return Ok(());
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            wallpaper_get_policy,
            wallpaper_request_permission,
            wallpaper_revoke_permission,
            wallpaper_sync_daily_policy,
            wallpaper_sync_favorites,
            wallpaper_apply,
            wallpaper_download_image,
            open_external_url,
        ])
        .run(tauri::generate_context!())
        .expect("erro ao executar o aplicativo DailyAstra");
}

#[cfg(test)]
mod tests {
    use super::validate_external_url;

    #[test]
    fn allows_http_and_https_urls() {
        assert_eq!(
            validate_external_url("https://github.com/wilsonfrantine/dailyastra/releases/latest")
                .unwrap(),
            "https://github.com/wilsonfrantine/dailyastra/releases/latest"
        );
        assert_eq!(
            validate_external_url("  http://example.com/a?b=1&c=2  ").unwrap(),
            "http://example.com/a?b=1&c=2"
        );
    }

    #[test]
    fn rejects_non_http_and_malformed_urls() {
        assert!(validate_external_url("").is_err());
        assert!(validate_external_url("javascript:alert(1)").is_err());
        assert!(validate_external_url("file:///C:/Windows/System32/cmd.exe").is_err());
        assert!(validate_external_url("https://example.com\nfoo").is_err());
        assert!(validate_external_url("https://example.com bad").is_err());
    }
}
