use std::collections::HashSet;
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

use serde::{Deserialize, Serialize};

use crate::paths::{downloads_dir, wallpapers_dir};
use crate::policy::{
    current_iso_timestamp, save_policy, write_atomic, BlurBackdropOptions, DailyWallpaperPolicy,
};

pub const MAX_RECENT_NON_FAVORITES: usize = 10;
pub const MAX_DOWNLOAD_BYTES: u64 = 50 * 1024 * 1024;
const DOWNLOAD_TIMEOUT: Duration = Duration::from_secs(30);
const KNOWN_EXTENSIONS: [&str; 4] = ["jpg", "png", "webp", "bmp"];

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WallpaperApplyRequest {
    pub date: String,
    pub title: String,
    pub image_url: String,
    #[serde(default)]
    pub hd_url: Option<String>,
    pub fit_mode: String,
    pub media_type: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WallpaperApplyResponse {
    pub ok: bool,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub saved_path: Option<String>,
}

/// Valida estritamente o formato `YYYY-MM-DD` (evita path traversal e nomes inválidos).
pub fn validate_date(date: &str) -> Result<(), String> {
    let bytes = date.as_bytes();
    if bytes.len() != 10 {
        return Err("Data inválida: esperado formato YYYY-MM-DD.".to_string());
    }
    for (idx, &b) in bytes.iter().enumerate() {
        let is_sep = idx == 4 || idx == 7;
        if is_sep {
            if b != b'-' {
                return Err("Data inválida: separador esperado '-'.".to_string());
            }
        } else if !b.is_ascii_digit() {
            return Err("Data inválida: apenas dígitos são permitidos.".to_string());
        }
    }
    let month: u32 = date[5..7].parse().unwrap_or(0);
    let day: u32 = date[8..10].parse().unwrap_or(0);
    if !(1..=12).contains(&month) || !(1..=31).contains(&day) {
        return Err("Data fora do intervalo válido.".to_string());
    }
    Ok(())
}

/// Aceita apenas URLs `https://` de domínios da NASA (`nasa.gov` ou `*.nasa.gov`).
pub fn validate_image_url(url: &str) -> Result<(), String> {
    let trimmed = url.trim();
    if trimmed.is_empty() || trimmed.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return Err("Endereço de imagem inválido.".to_string());
    }
    let rest = trimmed
        .strip_prefix("https://")
        .ok_or_else(|| "Apenas imagens via HTTPS são permitidas.".to_string())?;
    let authority = rest.split(['/', '?', '#']).next().unwrap_or("");
    if authority.is_empty() || authority.contains('@') {
        return Err("Host de imagem inválido.".to_string());
    }
    let host = authority
        .split(':')
        .next()
        .unwrap_or("")
        .to_ascii_lowercase();
    let allowed = host == "nasa.gov" || host.ends_with(".nasa.gov");
    if !allowed {
        return Err(format!("Domínio não permitido para papel de parede: '{host}'."));
    }
    Ok(())
}

pub fn infer_extension(url: &str) -> &'static str {
    let without_query = url.split(['?', '#']).next().unwrap_or(url);
    let ext = without_query
        .rsplit('.')
        .next()
        .unwrap_or("")
        .to_ascii_lowercase();
    match ext.as_str() {
        "png" => "png",
        "webp" => "webp",
        "bmp" => "bmp",
        "jpeg" | "jpg" => "jpg",
        _ => "jpg",
    }
}

pub fn fit_mode_registry_values(fit_mode: &str) -> (&'static str, &'static str) {
    match fit_mode {
        "fit" => ("6", "0"),
        "stretch" => ("2", "0"),
        "center" => ("0", "0"),
        _ => ("10", "0"), // fill
    }
}

pub fn extract_date_from_filename(name: &str) -> Option<&str> {
    let rest = name.strip_prefix("apod-")?;
    let (stem, ext) = rest.split_once('.')?;
    if !KNOWN_EXTENSIONS.contains(&ext.to_ascii_lowercase().as_str()) {
        return None;
    }
    let date = stem
        .strip_suffix("-blur")
        .or_else(|| stem.strip_suffix("-hd"))
        .unwrap_or(stem);
    if validate_date(date).is_ok() {
        Some(date)
    } else {
        None
    }
}

pub fn wallpaper_cache_filename(date: &str, ext: &str, is_hd: bool) -> String {
    if is_hd {
        format!("apod-{date}-hd.{ext}")
    } else {
        format!("apod-{date}.{ext}")
    }
}

fn find_cached_wallpaper(dir: &Path, date: &str, is_hd: bool) -> Option<PathBuf> {
    for ext in KNOWN_EXTENSIONS {
        let candidate = dir.join(wallpaper_cache_filename(date, ext, is_hd));
        if let Ok(meta) = fs::metadata(&candidate) {
            if meta.is_file() && meta.len() > 0 {
                return Some(candidate);
            }
        }
    }
    None
}

/// Resolve o arquivo ativo em cache (priorizando `-blur.jpg` quando `fit_mode == "blur"`
/// e `-hd.{ext}` antes da versão padrão) para evitar que o prune apague o papel de parede em uso.
pub fn find_active_wallpaper_path(dir: &Path, date: &str, fit_mode: &str) -> Option<PathBuf> {
    if fit_mode == "blur" {
        let blur_path = dir.join(format!("apod-{date}-blur.jpg"));
        if let Ok(meta) = fs::metadata(&blur_path) {
            if meta.is_file() && meta.len() > 0 {
                return Some(blur_path);
            }
        }
    }
    find_cached_wallpaper(dir, date, true).or_else(|| find_cached_wallpaper(dir, date, false))
}

fn download_image(url: &str, dest_path: &Path) -> Result<(), String> {
    let agent = ureq::AgentBuilder::new()
        .timeout(DOWNLOAD_TIMEOUT)
        .user_agent("DailyAstra/0.1 (Windows Desktop)")
        .build();

    let response = agent
        .get(url)
        .call()
        .map_err(|e| format!("Falha ao baixar imagem da NASA: {e}"))?;

    let mut reader = response.into_reader().take(MAX_DOWNLOAD_BYTES + 1);
    let mut bytes = Vec::new();
    reader
        .read_to_end(&mut bytes)
        .map_err(|e| format!("Falha ao ler dados da imagem: {e}"))?;

    if bytes.is_empty() {
        return Err("A imagem recebida está vazia.".to_string());
    }
    if bytes.len() as u64 > MAX_DOWNLOAD_BYTES {
        return Err("A imagem excede o limite máximo permitido (50 MB).".to_string());
    }

    write_atomic(dest_path, &bytes)
}

/// Remove imagens antigas que não sejam:
/// 1) a imagem ativa atual;
/// 2) qualquer data presente em `favorite_dates`;
/// 3) até `max_recent` (10) imagens não-favoritas mais recentes (por data no nome, desempate por mtime).
pub fn prune_wallpaper_cache(
    cache_dir: &Path,
    active_path: Option<&Path>,
    favorite_dates: &[String],
    max_recent: usize,
) {
    let Ok(entries) = fs::read_dir(cache_dir) else {
        return;
    };

    let fav_set: HashSet<&str> = favorite_dates.iter().map(|s| s.as_str()).collect();
    let active_norm = active_path.map(|p| {
        p.file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("")
            .to_ascii_lowercase()
    });

    let mut candidates: Vec<(String, SystemTime, PathBuf)> = Vec::new();

    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
            continue;
        };
        if let Some(ref active_name) = active_norm {
            if !active_name.is_empty() && name.to_ascii_lowercase() == *active_name {
                continue;
            }
        }
        let Some(date) = extract_date_from_filename(name) else {
            continue;
        };
        if fav_set.contains(date) {
            continue;
        }
        let modified = entry
            .metadata()
            .and_then(|m| m.modified())
            .unwrap_or(SystemTime::UNIX_EPOCH);
        candidates.push((date.to_string(), modified, path));
    }

    // Mais recentes primeiro (data descendente, depois mtime descendente)
    candidates.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| b.1.cmp(&a.1)));

    for (_, _, stale_path) in candidates.into_iter().skip(max_recent) {
        let _ = fs::remove_file(stale_path);
    }
}

/// Compõe uma imagem 16:9 (ou resolução nativa do monitor) com fundo desfocado
/// sobre preto + fotografia original inteira com Lanczos3, zoom, posição e feathering.
pub fn compose_blur_wallpaper(
    src_path: &Path,
    dest_path: &Path,
    canvas_w: u32,
    canvas_h: u32,
    options: &BlurBackdropOptions,
) -> Result<(), String> {
    use image::codecs::jpeg::JpegEncoder;
    use image::imageops::{blur, resize, FilterType};
    use image::{DynamicImage, Rgb, RgbImage, Rgba};

    let src = image::open(src_path)
        .map_err(|e| format!("Falha ao abrir imagem para composição: {e}"))?;
    let src_rgba = src.to_rgba8();
    let (src_w, src_h) = src_rgba.dimensions();
    if src_w == 0 || src_h == 0 || canvas_w == 0 || canvas_h == 0 {
        return Err("Dimensões de imagem inválidas.".to_string());
    }

    let feather_ratio = (options.feather_percent / 100.0).clamp(0.0, 0.24);
    let blur_factor = options.blur_amount.clamp(0.0, 60.0);
    let brightness = (options.backdrop_brightness / 100.0).clamp(0.0, 1.0);
    let zoom_scale = (options.zoom / 100.0).clamp(1.0, 2.0);
    let pos_x_ratio = (options.position_x / 100.0).clamp(-1.0, 1.0);
    let pos_y_ratio = (options.position_y / 100.0).clamp(-1.0, 1.0);

    // Base escura (#050507)
    let mut canvas = RgbImage::from_pixel(canvas_w, canvas_h, Rgb([5, 5, 7]));

    // 1) Fundo desfocado (em resolução reduzida para ser rápido e suave)
    if brightness > 0.0 {
        let cover_scale =
            (canvas_w as f32 / src_w as f32).max(canvas_h as f32 / src_h as f32) * 1.18;
        let bg_full_w = (src_w as f32 * cover_scale).round().max(1.0);
        let bg_full_h = (src_h as f32 * cover_scale).round().max(1.0);
        let bg_x = ((bg_full_w - canvas_w as f32) / 2.0).max(0.0);
        let bg_y = ((bg_full_h - canvas_h as f32) / 2.0).max(0.0);

        let work_scale = 0.25_f32;
        let work_w = (bg_full_w * work_scale).round().max(1.0) as u32;
        let work_h = (bg_full_h * work_scale).round().max(1.0) as u32;

        let mut bg_work = resize(&src_rgba, work_w, work_h, FilterType::Triangle);
        if blur_factor > 0.0 {
            let sigma = (blur_factor * 0.45).max(0.5);
            bg_work = blur(&bg_work, sigma);
        }

        // Leve realce de saturação (1.28) + brilho configurado pelo usuário
        for px in bg_work.pixels_mut() {
            let r = px.0[0] as f32 / 255.0;
            let g = px.0[1] as f32 / 255.0;
            let b = px.0[2] as f32 / 255.0;
            let luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
            let sat = 1.28_f32;
            let nr = ((luma + (r - luma) * sat) * brightness).clamp(0.0, 1.0);
            let ng = ((luma + (g - luma) * sat) * brightness).clamp(0.0, 1.0);
            let nb = ((luma + (b - luma) * sat) * brightness).clamp(0.0, 1.0);
            *px = Rgba([
                (nr * 255.0).round() as u8,
                (ng * 255.0).round() as u8,
                (nb * 255.0).round() as u8,
                255,
            ]);
        }

        let crop_x = (bg_x * work_scale).round() as u32;
        let crop_y = (bg_y * work_scale).round() as u32;
        let crop_w = ((canvas_w as f32 * work_scale).round().max(1.0) as u32)
            .min(work_w.saturating_sub(crop_x));
        let crop_h = ((canvas_h as f32 * work_scale).round().max(1.0) as u32)
            .min(work_h.saturating_sub(crop_y));

        if crop_w > 0 && crop_h > 0 {
            let cropped = image::imageops::crop_imm(&bg_work, crop_x, crop_y, crop_w, crop_h)
                .to_image();
            let bg_final = resize(&cropped, canvas_w, canvas_h, FilterType::Triangle);
            for (dst_px, bg_px) in canvas.pixels_mut().zip(bg_final.pixels()) {
                *dst_px = Rgb([bg_px.0[0], bg_px.0[1], bg_px.0[2]]);
            }
        }
    }

    // 2) Foto original inteira com Lanczos3, zoom, posição e feathering suave
    let contain_scale = (canvas_w as f32 / src_w as f32).min(canvas_h as f32 / src_h as f32);
    let fg_w = (src_w as f32 * contain_scale * zoom_scale).round().max(1.0) as u32;
    let fg_h = (src_h as f32 * contain_scale * zoom_scale).round().max(1.0) as u32;

    let fg = resize(&src_rgba, fg_w, fg_h, FilterType::Lanczos3);

    let extra_x = canvas_w as i32 - fg_w as i32;
    let extra_y = canvas_h as i32 - fg_h as i32;
    let fg_x = ((extra_x as f32 / 2.0) * (1.0 + pos_x_ratio)).round() as i32;
    let fg_y = ((extra_y as f32 / 2.0) * (1.0 + pos_y_ratio)).round() as i32;

    let has_side_margins = fg_w + 2 < canvas_w;
    let has_vertical_margins = fg_h + 2 < canvas_h;

    for fy in 0..fg_h {
        let dy = fg_y + fy as i32;
        if dy < 0 || dy >= canvas_h as i32 {
            continue;
        }
        let mut alpha_y = 1.0_f32;
        if has_vertical_margins && feather_ratio > 0.0 {
            let t = fy as f32 / (fg_h.saturating_sub(1).max(1) as f32);
            let edge = t.min(1.0 - t);
            alpha_y = (edge / feather_ratio).clamp(0.0, 1.0);
        }

        for fx in 0..fg_w {
            let dx = fg_x + fx as i32;
            if dx < 0 || dx >= canvas_w as i32 {
                continue;
            }
            let mut alpha_x = 1.0_f32;
            if has_side_margins && feather_ratio > 0.0 {
                let t = fx as f32 / (fg_w.saturating_sub(1).max(1) as f32);
                let edge = t.min(1.0 - t);
                alpha_x = (edge / feather_ratio).clamp(0.0, 1.0);
            }

            let src_px = fg.get_pixel(fx, fy);
            let a = (src_px.0[3] as f32 / 255.0) * alpha_x * alpha_y;
            let dst_px = canvas.get_pixel_mut(dx as u32, dy as u32);
            let inv = 1.0 - a;
            dst_px.0[0] = (src_px.0[0] as f32 * a + dst_px.0[0] as f32 * inv).round() as u8;
            dst_px.0[1] = (src_px.0[1] as f32 * a + dst_px.0[1] as f32 * inv).round() as u8;
            dst_px.0[2] = (src_px.0[2] as f32 * a + dst_px.0[2] as f32 * inv).round() as u8;
        }
    }

    let mut out_bytes = Vec::new();
    let encoder = JpegEncoder::new_with_quality(&mut out_bytes, 92);
    DynamicImage::ImageRgb8(canvas)
        .write_with_encoder(encoder)
        .map_err(|e| format!("Falha ao codificar JPEG: {e}"))?;

    write_atomic(dest_path, &out_bytes)
}

pub fn download_image_to_downloads(
    url: &str,
    date: &str,
    blur_options: Option<&BlurBackdropOptions>,
) -> Result<WallpaperApplyResponse, String> {
    validate_date(date)?;
    let trimmed = url.trim();
    validate_image_url(trimmed)?;

    let target_dir = downloads_dir()?;
    fs::create_dir_all(&target_dir)
        .map_err(|e| format!("Falha ao acessar pasta Downloads: {e}"))?;

    if let Some(opts) = blur_options {
        let mut normalized = opts.clone();
        normalized.normalize();

        let ext = infer_extension(trimmed);
        let temp_src = std::env::temp_dir().join(format!(
            "dailyastra-dl-{date}-{}.{ext}",
            std::process::id()
        ));
        download_image(trimmed, &temp_src)?;

        let filename = format!("dailyastra-{date}-wallpaper.jpg");
        let dest = target_dir.join(&filename);
        let (screen_w, screen_h) = os::get_primary_screen_size();
        let compose_res = compose_blur_wallpaper(&temp_src, &dest, screen_w, screen_h, &normalized);
        let _ = fs::remove_file(&temp_src);
        compose_res?;

        return Ok(WallpaperApplyResponse {
            ok: true,
            message: format!("Papel de parede salvo em Downloads: {filename}"),
            saved_path: Some(dest.to_string_lossy().into_owned()),
        });
    }

    let ext = infer_extension(trimmed);
    let filename = format!("dailyastra-{date}.{ext}");
    let dest = target_dir.join(&filename);
    download_image(trimmed, &dest)?;

    Ok(WallpaperApplyResponse {
        ok: true,
        message: format!("Imagem salva em Downloads: {filename}"),
        saved_path: Some(dest.to_string_lossy().into_owned()),
    })
}

pub fn apply_wallpaper_entry(
    data_dir: &Path,
    policy: &mut DailyWallpaperPolicy,
    request: &WallpaperApplyRequest,
) -> Result<WallpaperApplyResponse, String> {
    if policy.permission != "granted" {
        return Ok(WallpaperApplyResponse {
            ok: false,
            message: "Autorize a troca de papel de parede antes de aplicar.".to_string(),
            saved_path: None,
        });
    }

    if request.media_type == "video" {
        return Ok(WallpaperApplyResponse {
            ok: false,
            message: "A publicação deste dia é um vídeo. Escolha uma fotografia salva.".to_string(),
            saved_path: None,
        });
    }

    validate_date(&request.date)?;

    let use_hd = policy.prefer_hd && request.hd_url.is_some();
    let chosen_url = if use_hd {
        request.hd_url.as_deref().unwrap_or(&request.image_url)
    } else {
        &request.image_url
    };
    let chosen_url = chosen_url.trim();
    validate_image_url(chosen_url)?;

    let cache_dir = wallpapers_dir(data_dir);
    fs::create_dir_all(&cache_dir)
        .map_err(|e| format!("Falha ao preparar pasta de imagens: {e}"))?;

    let raw_target_path = if let Some(cached) = find_cached_wallpaper(&cache_dir, &request.date, use_hd) {
        cached
    } else {
        let ext = infer_extension(chosen_url);
        let dest = cache_dir.join(wallpaper_cache_filename(&request.date, ext, use_hd));
        download_image(chosen_url, &dest)?;
        dest
    };

    let fit_mode = if request.fit_mode.trim().is_empty() {
        policy.fit_mode.as_str()
    } else {
        request.fit_mode.as_str()
    };

    let (apply_path, os_fit_mode) = if fit_mode == "blur" {
        let (screen_w, screen_h) = os::get_primary_screen_size();
        let composed_path = cache_dir.join(format!("apod-{}-blur.jpg", request.date));
        compose_blur_wallpaper(
            &raw_target_path,
            &composed_path,
            screen_w,
            screen_h,
            &policy.blur_backdrop,
        )?;
        // A imagem composta já está na resolução exata da tela — usar "fill" sem corte.
        (composed_path, "fill")
    } else {
        (raw_target_path.clone(), fit_mode)
    };

    os::apply_os_wallpaper(data_dir, &apply_path, os_fit_mode)?;

    policy.record_applied_wallpaper(&request.date, &request.title, &current_iso_timestamp());
    save_policy(data_dir, policy)?;

    prune_wallpaper_cache(
        &cache_dir,
        Some(&apply_path),
        &policy.favorite_dates,
        MAX_RECENT_NON_FAVORITES,
    );

    Ok(WallpaperApplyResponse {
        ok: true,
        message: "Papel de parede atualizado com sucesso!".to_string(),
        saved_path: Some(apply_path.to_string_lossy().into_owned()),
    })
}

pub fn restore_original_wallpaper_if_ours(data_dir: &Path) {
    os::restore_original_wallpaper_if_ours(data_dir);
}

#[cfg(windows)]
mod os {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;
    use std::path::Path;
    use std::ptr;

    use windows_sys::Win32::Foundation::ERROR_SUCCESS;
    use windows_sys::Win32::System::Registry::{
        HKEY, HKEY_CURRENT_USER, KEY_READ, KEY_SET_VALUE, REG_SZ, REG_VALUE_TYPE, RegCloseKey,
        RegOpenKeyExW, RegQueryValueExW, RegSetValueExW,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetSystemMetrics, SM_CXSCREEN, SM_CYSCREEN, SPIF_SENDCHANGE, SPIF_UPDATEINIFILE,
        SPI_GETDESKWALLPAPER, SPI_SETDESKWALLPAPER, SystemParametersInfoW,
    };

    use super::fit_mode_registry_values;
    use crate::paths::{original_wallpaper_backup_path, wallpapers_dir};
    use crate::policy::{
        load_original_snapshot, save_original_snapshot_if_missing, OriginalWallpaperSnapshot,
    };

    const DESKTOP_SUBKEY: &str = "Control Panel\\Desktop";

    pub fn get_primary_screen_size() -> (u32, u32) {
        let w = unsafe { GetSystemMetrics(SM_CXSCREEN) };
        let h = unsafe { GetSystemMetrics(SM_CYSCREEN) };
        if w >= 640 && h >= 480 {
            (w as u32, h as u32)
        } else {
            (1920, 1080)
        }
    }

    fn to_wide(value: &str) -> Vec<u16> {
        OsStr::new(value)
            .encode_wide()
            .chain(std::iter::once(0))
            .collect()
    }

    fn read_reg_string(key: HKEY, name: &str) -> Option<String> {
        let name_w = to_wide(name);
        let mut reg_type: REG_VALUE_TYPE = 0;
        let mut size: u32 = 0;

        let status = unsafe {
            RegQueryValueExW(
                key,
                name_w.as_ptr(),
                ptr::null(),
                &mut reg_type,
                ptr::null_mut(),
                &mut size,
            )
        };
        if status != ERROR_SUCCESS || size == 0 || reg_type != REG_SZ {
            return None;
        }

        let mut buf = vec![0u16; (size as usize / 2) + 1];
        let mut out_size = (buf.len() * 2) as u32;
        let status = unsafe {
            RegQueryValueExW(
                key,
                name_w.as_ptr(),
                ptr::null(),
                &mut reg_type,
                buf.as_mut_ptr() as *mut u8,
                &mut out_size,
            )
        };
        if status != ERROR_SUCCESS {
            return None;
        }

        let len = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
        Some(String::from_utf16_lossy(&buf[..len]))
    }

    fn write_reg_string(key: HKEY, name: &str, value: &str) -> Result<(), String> {
        let name_w = to_wide(name);
        let value_w = to_wide(value);
        let byte_len = (value_w.len() * 2) as u32;
        let status = unsafe {
            RegSetValueExW(
                key,
                name_w.as_ptr(),
                0,
                REG_SZ,
                value_w.as_ptr() as *const u8,
                byte_len,
            )
        };
        if status != ERROR_SUCCESS {
            return Err(format!("Falha ao gravar registro '{name}' (código {status})."));
        }
        Ok(())
    }

    fn get_current_wallpaper_path() -> Option<String> {
        let mut buf = [0u16; 1024];
        let ok = unsafe {
            SystemParametersInfoW(
                SPI_GETDESKWALLPAPER,
                buf.len() as u32,
                buf.as_mut_ptr() as *mut _,
                0,
            )
        };
        if ok == 0 {
            return None;
        }
        let len = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
        Some(String::from_utf16_lossy(&buf[..len]))
    }

    fn set_desktop_style(style: &str, tile: &str) -> Result<(), String> {
        let subkey_w = to_wide(DESKTOP_SUBKEY);
        let mut key: HKEY = ptr::null_mut();
        let status = unsafe {
            RegOpenKeyExW(
                HKEY_CURRENT_USER,
                subkey_w.as_ptr(),
                0,
                KEY_SET_VALUE,
                &mut key,
            )
        };
        if status != ERROR_SUCCESS {
            return Err(format!(
                "Falha ao abrir registro do desktop (código {status})."
            ));
        }

        let res = write_reg_string(key, "WallpaperStyle", style)
            .and_then(|()| write_reg_string(key, "TileWallpaper", tile));

        unsafe {
            RegCloseKey(key);
        }
        res
    }

    fn capture_current_wallpaper_state() -> Option<OriginalWallpaperSnapshot> {
        let wallpaper_path = get_current_wallpaper_path().unwrap_or_default();
        let subkey_w = to_wide(DESKTOP_SUBKEY);
        let mut key: HKEY = ptr::null_mut();
        let status = unsafe {
            RegOpenKeyExW(
                HKEY_CURRENT_USER,
                subkey_w.as_ptr(),
                0,
                KEY_READ,
                &mut key,
            )
        };
        let (wallpaper_style, tile_wallpaper) = if status == ERROR_SUCCESS {
            let style = read_reg_string(key, "WallpaperStyle").unwrap_or_else(|| "10".to_string());
            let tile = read_reg_string(key, "TileWallpaper").unwrap_or_else(|| "0".to_string());
            unsafe {
                RegCloseKey(key);
            }
            (style, tile)
        } else {
            ("10".to_string(), "0".to_string())
        };

        Some(OriginalWallpaperSnapshot {
            wallpaper_path,
            wallpaper_style,
            tile_wallpaper,
            backup_path: None,
        })
    }

    fn normalize_win_path(p: &str) -> String {
        let replaced = p.replace('/', "\\").to_ascii_lowercase();
        replaced
            .strip_prefix("\\\\?\\")
            .unwrap_or(&replaced)
            .to_string()
    }

    fn is_inside_dir(candidate: &str, dir: &Path) -> bool {
        let cand_norm = normalize_win_path(candidate);
        let mut dir_norm = normalize_win_path(&dir.to_string_lossy());
        if !dir_norm.ends_with('\\') {
            dir_norm.push('\\');
        }
        cand_norm.starts_with(&dir_norm)
    }

    fn is_transcoded_wallpaper(path_str: &str) -> bool {
        normalize_win_path(path_str).contains("transcodedwallpaper")
    }

    fn set_wallpaper_path(path_str: &str) -> Result<(), String> {
        let wide = to_wide(path_str);
        let ok = unsafe {
            SystemParametersInfoW(
                SPI_SETDESKWALLPAPER,
                0,
                wide.as_ptr() as *mut _,
                SPIF_UPDATEINIFILE | SPIF_SENDCHANGE,
            )
        };
        if ok == 0 {
            return Err("SystemParametersInfoW falhou ao atualizar o papel de parede.".to_string());
        }
        Ok(())
    }

    pub fn apply_os_wallpaper(data_dir: &Path, image_path: &Path, fit_mode: &str) -> Result<(), String> {
        let cache_dir = wallpapers_dir(data_dir);
        if let Some(mut snapshot) = capture_current_wallpaper_state() {
            if !is_inside_dir(&snapshot.wallpaper_path, &cache_dir) {
                if !crate::paths::original_wallpaper_path(data_dir).exists()
                    && !snapshot.wallpaper_path.trim().is_empty()
                    && is_transcoded_wallpaper(&snapshot.wallpaper_path)
                    && Path::new(&snapshot.wallpaper_path).is_file()
                {
                    let backup = original_wallpaper_backup_path(data_dir);
                    if std::fs::copy(&snapshot.wallpaper_path, &backup).is_ok() {
                        snapshot.backup_path = Some(backup.to_string_lossy().into_owned());
                    }
                }
                let _ = save_original_snapshot_if_missing(data_dir, &snapshot);
            }
        }

        let (style, tile) = fit_mode_registry_values(fit_mode);
        set_desktop_style(style, tile)?;
        set_wallpaper_path(&image_path.to_string_lossy())
    }

    pub fn restore_original_wallpaper_if_ours(data_dir: &Path) {
        let cache_dir = wallpapers_dir(data_dir);
        let Some(current) = get_current_wallpaper_path() else {
            return;
        };
        if !is_inside_dir(&current, &cache_dir) {
            return;
        }
        let Some(original) = load_original_snapshot(data_dir) else {
            return;
        };

        let orig_path = original.wallpaper_path.trim();
        // Se o original era o cache TranscodedWallpaper (que o Windows sobrescreve),
        // devolve a cópia de segurança para o mesmo caminho antes do POSTUNINSTALL.
        if let Some(ref backup_str) = original.backup_path {
            let backup_path = Path::new(backup_str);
            if !orig_path.is_empty() && is_transcoded_wallpaper(orig_path) && backup_path.is_file()
            {
                let _ = std::fs::copy(backup_path, orig_path);
            }
        }

        if !orig_path.is_empty() && !Path::new(orig_path).exists() {
            let _ = set_desktop_style(&original.wallpaper_style, &original.tile_wallpaper);
            let _ = set_wallpaper_path("");
            return;
        }
        let _ = set_desktop_style(&original.wallpaper_style, &original.tile_wallpaper);
        let _ = set_wallpaper_path(orig_path);
    }
}

#[cfg(not(windows))]
mod os {
    use std::path::Path;

    pub fn get_primary_screen_size() -> (u32, u32) {
        (1920, 1080)
    }

    pub fn apply_os_wallpaper(_data_dir: &Path, _image_path: &Path, _fit_mode: &str) -> Result<(), String> {
        Err("A aplicação nativa de papel de parede está disponível apenas no Windows.".to_string())
    }

    pub fn restore_original_wallpaper_if_ours(_data_dir: &Path) {}
}

#[cfg(test)]
mod tests {
    use super::*;

    fn make_temp_dir(label: &str) -> PathBuf {
        let unique = format!(
            "dailyastra-test-{label}-{}-{}",
            std::process::id(),
            SystemTime::now()
                .duration_since(SystemTime::UNIX_EPOCH)
                .unwrap_or_default()
                .as_nanos()
        );
        let path = std::env::temp_dir().join(unique);
        fs::create_dir_all(&path).unwrap();
        path
    }

    #[test]
    fn validates_date_strictly() {
        assert!(validate_date("2026-12-26").is_ok());
        assert!(validate_date("1995-06-16").is_ok());
        assert!(validate_date("../2026-12").is_err());
        assert!(validate_date("2026-13-01").is_err());
        assert!(validate_date("2026-00-10").is_err());
        assert!(validate_date("2026-12-32").is_err());
        assert!(validate_date("2026/12/26").is_err());
    }

    #[test]
    fn validates_https_nasa_urls_only() {
        assert!(validate_image_url("https://apod.nasa.gov/apod/image/2612/foo.jpg").is_ok());
        assert!(validate_image_url("https://assets.science.nasa.gov/dynamicimage/x.png").is_ok());
        assert!(validate_image_url("https://nasa.gov/img.jpg").is_ok());
        assert!(validate_image_url("http://apod.nasa.gov/apod/image/foo.jpg").is_err());
        assert!(validate_image_url("https://evilnasa.gov/foo.jpg").is_err());
        assert!(validate_image_url("https://nasa.gov.evil.com/foo.jpg").is_err());
        assert!(validate_image_url("https://user@apod.nasa.gov/foo.jpg").is_err());
        assert!(validate_image_url("file:///etc/passwd").is_err());
    }

    #[test]
    fn maps_fit_modes() {
        assert_eq!(fit_mode_registry_values("fill"), ("10", "0"));
        assert_eq!(fit_mode_registry_values("fit"), ("6", "0"));
        assert_eq!(fit_mode_registry_values("stretch"), ("2", "0"));
        assert_eq!(fit_mode_registry_values("center"), ("0", "0"));
        assert_eq!(fit_mode_registry_values("unknown"), ("10", "0"));
    }

    #[test]
    fn prunes_cache_keeping_active_favorites_and_ten_recent() {
        let dir = make_temp_dir("prune");
        // 15 datas distintas: 2026-12-01 .. 2026-12-15
        for day in 1..=15 {
            let file = dir.join(format!("apod-2026-12-{day:02}.jpg"));
            fs::write(&file, b"img").unwrap();
        }
        // Favorita antiga + ativa
        let fav_dates = vec!["2026-12-01".to_string(), "2026-12-02".to_string()];
        let active = dir.join("apod-2026-12-03.jpg");

        prune_wallpaper_cache(&dir, Some(&active), &fav_dates, 10);

        // Favoritas e ativa continuam salvas
        assert!(dir.join("apod-2026-12-01.jpg").exists());
        assert!(dir.join("apod-2026-12-02.jpg").exists());
        assert!(dir.join("apod-2026-12-03.jpg").exists());
        // 10 não-favoritas mais recentes (06..15) continuam salvas
        for day in 6..=15 {
            assert!(
                dir.join(format!("apod-2026-12-{day:02}.jpg")).exists(),
                "expected day {day} to be kept"
            );
        }
        // 04 e 05 foram removidas
        assert!(!dir.join("apod-2026-12-04.jpg").exists());
        assert!(!dir.join("apod-2026-12-05.jpg").exists());

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn extracts_date_from_composed_blur_filename() {
        assert_eq!(extract_date_from_filename("apod-2026-12-26-blur.jpg"), Some("2026-12-26"));
        assert_eq!(extract_date_from_filename("apod-2026-12-26-hd.jpg"), Some("2026-12-26"));
        assert_eq!(extract_date_from_filename("apod-2026-12-26.png"), Some("2026-12-26"));
        assert_eq!(extract_date_from_filename("apod-invalid-blur.jpg"), None);
    }

    #[test]
    fn differentiates_standard_and_hd_cache_files() {
        let dir = make_temp_dir("hd-cache");
        let std_file = dir.join("apod-2026-12-26.jpg");
        let hd_file = dir.join("apod-2026-12-26-hd.png");
        fs::write(&std_file, b"std").unwrap();

        assert_eq!(find_cached_wallpaper(&dir, "2026-12-26", false), Some(std_file.clone()));
        assert_eq!(find_cached_wallpaper(&dir, "2026-12-26", true), None);

        fs::write(&hd_file, b"hd").unwrap();
        assert_eq!(find_cached_wallpaper(&dir, "2026-12-26", true), Some(hd_file.clone()));

        let blur_file = dir.join("apod-2026-12-26-blur.jpg");
        fs::write(&blur_file, b"blur").unwrap();
        assert_eq!(find_active_wallpaper_path(&dir, "2026-12-26", "blur"), Some(blur_file));
        assert_eq!(find_active_wallpaper_path(&dir, "2026-12-26", "fill"), Some(hd_file));

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn composes_blur_wallpaper_to_target_dimensions() {
        let dir = make_temp_dir("compose");
        let src_path = dir.join("src.png");
        let dest_path = dir.join("out.jpg");

        let img = image::RgbImage::from_pixel(400, 400, image::Rgb([120, 60, 180]));
        img.save(&src_path).unwrap();

        let opts = BlurBackdropOptions::default();
        compose_blur_wallpaper(&src_path, &dest_path, 320, 180, &opts).unwrap();

        let out = image::open(&dest_path).unwrap();
        assert_eq!(out.width(), 320);
        assert_eq!(out.height(), 180);

        let _ = fs::remove_dir_all(&dir);
    }
}
