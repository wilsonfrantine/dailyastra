# DailyAstra

Visualizador pessoal do **NASA APOD (Astronomy Picture of the Day)** construído como **PWA híbrido** (Vite + TypeScript + Vanilla JS/TS) com empacotamento desktop nativo em **Tauri 2** para **Windows (NSIS)** — focado em baixo consumo, zero processo residente em background e desinstalação limpa.

## Destaques

- **Visualizador APOD completo:** imagens em alta resolução (HD), suporte a vídeos embutidos/externos, navegação por **Anterior**, **Próxima**, **Seletor de data**, **Aleatória** e **Hoje**.
- **Tradução discreta:** alternância rápida entre o texto original em inglês e a tradução para português na própria leitura.
- **Favoritos & Lightbox:** coleção salva localmente com opção de desfazer remoção, tela cheia com zoom e download em HD.
- **Rota dedicada `#/wallpaper`:**
  - Gestão explícita de **permissão** para troca de papel de parede.
  - Preview de monitor 16:9 com modos de enquadramento (`Preencher`, `Ajustar`, `Esticar`, `Centralizar`).
  - Políticas diárias (preferir HD, pular vídeos e histórico da última aplicação).
  - No navegador/PWA: download da imagem em HD e cópia do link direto.
  - No app Windows (Tauri 2): aplicação nativa com 1 clique e renovação automática diária.
- **Ajustes (`#/settings`):** teste de conexão com o endpoint `apod-basic`, chave legada opcional da NASA, limpeza de cache, instalação do PWA e atalho para downloads/atualizações do app Windows.

## Arquitetura Híbrida (Sem Servidor Próprio)

Para funcionar rápido, offline e sem depender de chave obrigatória da NASA:

1. **Cache local (`localStorage` + Service Worker):** datas visitadas abrem instantaneamente e ficam disponíveis offline.
2. **Snapshot estático diário (`public/data/latest.json`):** atualizado diariamente pelo workflow [`.github/workflows/update-apod.yml`](.github/workflows/update-apod.yml).
3. **Endpoint público `apod-basic` (`science.nasa.gov`):** permite navegar por qualquer data desde `1995-06-16` **sem exigir `NASA_API_KEY`**.
4. **Chave opcional legada (`api.nasa.gov`):** pode ser salva localmente em `#/settings` como fallback adicional.

## Desktop Windows — Tauri 2 (NSIS, Zero-Background)

O instalador desktop é distribuído exclusivamente como **NSIS per-user** (sem versão portable e sem exigir privilégio de administrador):

- **Troca diária silenciosa (`--sync-daily`):** em vez de manter *system tray* ou app residente em memória, o mesmo executável é chamado pelo **Windows Task Scheduler** (`DailyAstraDailySync`) em modo Rust puro, antes de inicializar o WebView2 (**0 MB em background** e **zero impacto no boot**).
- **Pasta única e retenção inteligente:** todos os dados ficam em `%LOCALAPPDATA%\com.wilsonfrantine.dailyastra\`, mantendo sempre a imagem ativa, todas as datas salvas nos **favoritos** e até **10 imagens recentes**.
- **Desinstalação limpa (zero-resíduo):** os hooks NSIS (`src-tauri/nsis/hooks.nsh`) executam `--uninstall-cleanup` (exceto em atualizações, via `$UpdateMode <> 1`) para remover a tarefa agendada, restaurar o papel de parede e estilo originais do Windows (se ainda forem do DailyAstra) e apagar a pasta única de dados.
- **SmartScreen:** builds gerados sem certificado comercial podem exibir aviso na primeira execução (`Mais informações → Executar assim mesmo`). Cada Release acompanha `SHA256SUMS.txt`.

## Desenvolvimento Local

```bash
npm install
npm run dev        # Servidor de desenvolvimento
npm run typecheck  # Checagem estrita de TypeScript
npm test           # Testes unitários e guardrails de UX (Vitest)
npm run build      # Build de produção + manifest/service worker PWA
npm run preview    # Preview local do build
npm run icons      # Regenera ícones PWA (public/icons/) e Tauri (src-tauri/icons/)
```

> **Testes Rust:** em máquinas com Rust instalado, execute `cargo test --manifest-path src-tauri/Cargo.toml`.

## Workflows GitHub Actions

| Workflow | Gatilho | Função |
| --- | --- | --- |
| [`.github/workflows/update-apod.yml`](.github/workflows/update-apod.yml) | Diário (`06:00 UTC`) / manual | Atualiza `public/data/latest.json`. |
| [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) | Push em `main` / manual | Roda `typecheck`, `test`, faz build (`/dailyastra/`) e publica o PWA no GitHub Pages. |
| [`.github/workflows/release-desktop.yml`](.github/workflows/release-desktop.yml) | Tag `v*` / manual | Roda testes frontend + `cargo test`, compila o instalador NSIS em `windows-latest`, gera `SHA256SUMS.txt`, sobe artefato e publica a GitHub Release em tags `v*`. |

## Publicação e Release

1. **GitHub Pages (PWA):** em **Settings → Pages**, escolha **GitHub Actions** como fonte (e opcionalmente adicione o secret `NASA_API_KEY` para fallback no snapshot diário).
2. **Validar build Windows:** vá em **Actions → Release DailyAstra Desktop (Windows NSIS) → Run workflow** e teste o artefato `dailyastra-windows-nsis` no Windows (instalação, troca diária e desinstalação limpa).
3. **Criar Release oficial:**
   ```bash
   git tag v0.1.0 && git push origin v0.1.0
   ```
   O link de download no aplicativo aponta para `releases/latest`.

## Documentação

- [`docs/UX_PHILOSOPHY.md`](docs/UX_PHILOSOPHY.md) — princípios de interface e linguagem humana.
- [`docs/TAURI_DESKTOP.md`](docs/TAURI_DESKTOP.md) — arquitetura desktop, contrato IPC (`wallpaper_*`), retenção e hooks NSIS.
- [`ROADMAP.md`](ROADMAP.md) — próximos passos e ideias futuras.

## Licença

Código licenciado sob [MIT](LICENSE). As imagens e textos do **Astronomy Picture of the Day** pertencem à NASA e aos respectivos autores creditados em cada publicação.
