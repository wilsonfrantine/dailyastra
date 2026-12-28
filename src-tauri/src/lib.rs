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
        ])
        .run(tauri::generate_context!())
        .expect("erro ao executar o aplicativo DailyAstra");
}
