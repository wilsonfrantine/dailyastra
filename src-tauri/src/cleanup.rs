use crate::paths::data_dir;
use crate::scheduler::sync_scheduled_task;
use crate::wallpaper::restore_original_wallpaper_if_ours;

/// Executado pelo hook NSIS_HOOK_PREUNINSTALL antes de remover os arquivos.
/// Best-effort: nunca entra em pânico para não bloquear a desinstalação.
pub fn run_uninstall_cleanup() {
    if let Ok(dir) = data_dir() {
        let _ = sync_scheduled_task(&dir, false);
        restore_original_wallpaper_if_ours(&dir);
    }
}
