use std::path::{Path, PathBuf};

pub const APP_IDENTIFIER: &str = "com.wilsonfrantine.dailyastra";

/// Retorna a pasta única de dados do DailyAstra:
/// - Windows: `%LOCALAPPDATA%\com.wilsonfrantine.dailyastra`
/// - Outros OS (desenvolvimento/testes): `$XDG_DATA_HOME/com.wilsonfrantine.dailyastra` ou `$HOME/.local/share/...`
pub fn data_dir() -> Result<PathBuf, String> {
    #[cfg(windows)]
    {
        if let Ok(local_app_data) = std::env::var("LOCALAPPDATA") {
            let trimmed = local_app_data.trim();
            if !trimmed.is_empty() {
                return Ok(PathBuf::from(trimmed).join(APP_IDENTIFIER));
            }
        }
        if let Ok(user_profile) = std::env::var("USERPROFILE") {
            let trimmed = user_profile.trim();
            if !trimmed.is_empty() {
                return Ok(PathBuf::from(trimmed)
                    .join("AppData")
                    .join("Local")
                    .join(APP_IDENTIFIER));
            }
        }
        Err("Não foi possível localizar %LOCALAPPDATA%.".to_string())
    }

    #[cfg(not(windows))]
    {
        if let Ok(xdg) = std::env::var("XDG_DATA_HOME") {
            let trimmed = xdg.trim();
            if !trimmed.is_empty() {
                return Ok(PathBuf::from(trimmed).join(APP_IDENTIFIER));
            }
        }
        if let Ok(home) = std::env::var("HOME") {
            let trimmed = home.trim();
            if !trimmed.is_empty() {
                return Ok(PathBuf::from(trimmed)
                    .join(".local")
                    .join("share")
                    .join(APP_IDENTIFIER));
            }
        }
        Err("Não foi possível localizar o diretório de dados do usuário.".to_string())
    }
}

pub fn policy_path(dir: &Path) -> PathBuf {
    dir.join("policy.json")
}

pub fn original_wallpaper_path(dir: &Path) -> PathBuf {
    dir.join("original_wallpaper.json")
}

pub fn original_wallpaper_backup_path(dir: &Path) -> PathBuf {
    dir.join("original_wallpaper_backup.jpg")
}

pub fn wallpapers_dir(dir: &Path) -> PathBuf {
    dir.join("wallpapers")
}

pub fn downloads_dir() -> Result<PathBuf, String> {
    #[cfg(windows)]
    {
        if let Ok(profile) = std::env::var("USERPROFILE") {
            let trimmed = profile.trim();
            if !trimmed.is_empty() {
                return Ok(PathBuf::from(trimmed).join("Downloads"));
            }
        }
        Err("Não foi possível localizar a pasta Downloads.".to_string())
    }

    #[cfg(not(windows))]
    {
        if let Ok(home) = std::env::var("HOME") {
            let trimmed = home.trim();
            if !trimmed.is_empty() {
                return Ok(PathBuf::from(trimmed).join("Downloads"));
            }
        }
        Err("Não foi possível localizar a pasta Downloads.".to_string())
    }
}

pub fn temp_task_xml_path(dir: &Path) -> PathBuf {
    dir.join("daily-sync-task.xml")
}
