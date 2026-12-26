# Arquitetura Desktop — Tauri 2 (Windows NSIS)

Este documento descreve a arquitetura nativa do **DailyAstra** para Windows e o contrato IPC entre o frontend (`src/platform/bridge.ts`) e o backend Rust (`src-tauri/`).

A versão web/PWA **não** depende de Rust nem de `@tauri-apps/api`. Quando executado no app desktop, o frontend detecta automaticamente `window.__TAURI_INTERNALS__` e utiliza `TauriWallpaperBridge` no lugar de `WebWallpaperBridge`.

---

## 1. Estrutura

```text
dailyastra/
├── src/                        # Frontend (PWA + Desktop)
├── .github/workflows/
│   └── release-desktop.yml     # Build NSIS em windows-latest + GitHub Release
└── src-tauri/
    ├── Cargo.toml              # tauri 2, serde, serde_json, ureq (rustls), windows-sys
    ├── tauri.conf.json         # frontendDist: "../dist", target único: nsis (currentUser)
    ├── build.rs
    ├── capabilities/
    │   └── default.json        # Permissões mínimas para a janela main
    ├── icons/                  # Ícones PNG + icon.ico multi-resolução
    ├── nsis/
    │   └── hooks.nsh           # Limpeza zero-resíduo na desinstalação ($UpdateMode <> 1)
    └── src/
        ├── main.rs             # Intercepta --sync-daily e --uninstall-cleanup antes do Tauri
        ├── lib.rs              # Registro dos comandos IPC wallpaper_*
        ├── paths.rs            # Pasta única: %LOCALAPPDATA%\com.wilsonfrantine.dailyastra
        ├── policy.rs           # policy.json e original_wallpaper.json (escrita atômica)
        ├── wallpaper.rs        # Validação, download, retenção (10 + favoritos) e Win32 API
        ├── scheduler.rs        # Tarefa agendada DailyAstraDailySync (Task Scheduler XML v1.2)
        ├── sync.rs             # Rotina headless --sync-daily (latest.json -> apod-basic)
        └── cleanup.rs          # Rotina --uninstall-cleanup (tarefa + papel de parede original)
```

---

## 2. Arquitetura Zero-Background

Em vez de *system tray*, `tauri-plugin-autostart` ou processo residente, o mesmo binário opera em 3 modos:

1. **Execução normal (`DailyAstra.exe`):** abre a interface Tauri/WebView2.
2. **`DailyAstra.exe --sync-daily`:** interceptado no topo do `main.rs`, antes de inicializar o Tauri ou WebView2. Em Rust puro:
   - lê `policy.json` (sai imediatamente se `permission != "granted"` ou `!autoUpdateDaily`);
   - consulta `https://wilsonfrantine.github.io/dailyastra/data/latest.json` com fallback para `https://science.nasa.gov/wp-json/wp/v2/apod-basic?per_page=1`;
   - ignora se `lastAppliedDate == date` ou se for vídeo com `skipVideos: true`;
   - baixa/reutiliza a imagem, atualiza o papel de parede via Win32 API e encerra (0 MB residente).
3. **`DailyAstra.exe --uninstall-cleanup`:** executado por `NSIS_HOOK_PREUNINSTALL` (apenas quando `$UpdateMode <> 1`):
   - remove a tarefa agendada `DailyAstraDailySync`;
   - restaura o papel de parede e estilo originais (`original_wallpaper.json`) se o wallpaper atual ainda pertencer ao DailyAstra.

---

## 3. Comandos IPC (`TAURI_COMMANDS`)

Centralizados em [`src/platform/bridge.ts`](../src/platform/bridge.ts):

### 3.1 `wallpaper_get_policy`
Lê `%LOCALAPPDATA%\com.wilsonfrantine.dailyastra\policy.json` e devolve `DailyWallpaperPolicy` (permite que atualizações feitas em background por `--sync-daily` apareçam na UI).

- **Args:** `{}`
- **Retorno:** `DailyWallpaperPolicy`

### 3.2 `wallpaper_request_permission`
Registra autorização explícita em `policy.json` (`permission: "granted"`).

- **Args:** `{}`
- **Retorno:** `boolean` (`true`)

### 3.3 `wallpaper_revoke_permission`
Define `permission: "revoked"`, `autoUpdateDaily: false` e remove a tarefa agendada `DailyAstraDailySync`.

- **Args:** `{}`
- **Retorno:** `void`

### 3.4 `wallpaper_sync_daily_policy`
Salva a política atual em `policy.json` (preservando `favoriteDates` já salvas) e cria/remove a tarefa agendada conforme `permission == "granted" && autoUpdateDaily`.

- **Args:** `{ "policy": DailyWallpaperPolicy }`
- **Retorno:** `void`

### 3.5 `wallpaper_sync_favorites`
Mantém `favoriteDates` sincronizado com o backend Rust e executa a limpeza de cache respeitando a política de retenção.

- **Args:** `{ "favoriteDates": ["2026-12-20", "2026-12-26"] }`
- **Retorno:** `void`

### 3.6 `wallpaper_apply`
Executa fora da thread da UI (`spawn_blocking`): valida permissão, data (`YYYY-MM-DD`) e URL (`https://` em `nasa.gov`/`*.nasa.gov`), reutiliza arquivo local em cache quando disponível ou baixa com limite de 50 MB, salva snapshot do papel de parede original (na 1ª troca, incluindo backup quando o original é `TranscodedWallpaper`), compõe a imagem com fundo desfocado + Lanczos3 quando `fitMode === "blur"`, ajusta `WallpaperStyle`/`TileWallpaper` em `HKCU\Control Panel\Desktop`, chama `SystemParametersInfoW` e executa a rotação de cache.

- **Args:** `{ "request": WallpaperApplyRequest }`
- **Retorno:** `{ "ok": boolean, "message": string, "savedPath"?: string }`

### 3.7 `wallpaper_download_image`
Baixa a imagem diretamente para `%USERPROFILE%\Downloads\` sem abrir nova guia nem depender de CORS. Quando `blurOptions` é enviado, gera a composição 16:9 (ou resolução nativa do monitor) com fundo desfocado, Lanczos3, zoom, posição e *feathering*.

- **Args:** `{ "url": string, "date": string, "blurOptions"?: BlurBackdropOptions }`
- **Retorno:** `{ "ok": boolean, "message": string, "savedPath"?: string }`

---

## 4. Mapeamento de `fitMode` no Windows (`HKCU\Control Panel\Desktop`)

| `fitMode` | `WallpaperStyle` | `TileWallpaper` |
| --- | --- | --- |
| `fill` | `10` | `0` |
| `fit` | `6` | `0` |
| `stretch` | `2` | `0` |
| `center` | `0` | `0` |

Em seguida: `SystemParametersInfoW(SPI_SETDESKWALLPAPER, 0, wide_path, SPIF_UPDATEINIFILE | SPIF_SENDCHANGE)`.

---

## 5. Retenção de Imagens e Desinstalação Limpa

- **Pasta única de dados:** `%LOCALAPPDATA%\com.wilsonfrantine.dailyastra\` (`policy.json`, `original_wallpaper.json`, `wallpapers/` e dados do WebView2).
- **Retenção de cache em `wallpapers/`:** mantém sempre:
  1. a imagem ativa atual;
  2. todas as imagens cujas datas estão em `favoriteDates`;
  3. até **10** imagens não-favoritas mais recentes.
- **Desinstalação (NSIS):**
  - `NSIS_HOOK_PREUNINSTALL` (`$UpdateMode <> 1`): executa `"$INSTDIR\${MAINBINARYNAME}.exe" --uninstall-cleanup` (com fallback `schtasks /Delete /TN "DailyAstraDailySync" /F`).
  - `NSIS_HOOK_POSTUNINSTALL` (`$UpdateMode <> 1`): executa `RMDir /r "$LOCALAPPDATA\com.wilsonfrantine.dailyastra"`.
- **Atualizações:** como os hooks são protegidos por `${If} $UpdateMode <> 1`, instalar uma nova versão sobre a antiga preserva preferências, histórico e favoritos.
