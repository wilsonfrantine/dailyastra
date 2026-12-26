# Filosofia de Experiência e Linguagem — DailyAstra

> **Documento normativo de UX, tom de voz e simplicidade do DailyAstra.**
> Inspirado nos princípios de humanização do Releaf Reader e adaptado à contemplação astronômica.

---

## 1. Identidade

O **DailyAstra** é uma janela tranquila para a fotografia astronômica do dia da NASA — um pequeno observatório editorial feito para pausar, olhar o céu e levá-lo para a sua tela sem ruído visual nem burocracia.

---

## 2. Pilares

### 2.1. Silêncio visual e protagonismo da obra
- A fotografia do dia é sempre o centro da experiência.
- Nada de selos técnicos, contadores ou bordas chamativas sobre a imagem.
- Cores de fundo escuras em obsidiana quente (`#09090b`), texto em marfim suave (`#f4f1ea`) e acento sutil em latão celeste (`#d9b97c`).
- Tipografia editorial: serifada para títulos de obras (`Newsreader`), sem serifa limpa para leitura e controles (`Plus Jakarta Sans`).

### 2.2. Clareza radical, zero tecniquês
Fale com o usuário como alguém que aprecia o céu, nunca como um terminal ou log de servidor.

| Evitar (técnico / frio) | Preferir (humano / claro) |
|---|---|
| `localStorage`, `cache`, `snapshot` | **fotos guardadas**, **cópia temporária** |
| `apod-basic`, `HTTP 503`, `API legada` | **fotos da NASA**, **não conseguimos atualizar agora** |
| `hdurl` | **imagem em alta resolução**, **foto original** |
| `runtime`, `web-pwa`, `tauri-desktop`, `IPC`, `Tauri 2` | **no navegador**, **aplicativo para Windows (.exe)** |
| `Fase 1`, `Fase 2`, `Service Worker` | *(omitir da interface visível)* |

### 2.3. Ações reversíveis e diálogos próprios
- **Nunca** usar `window.alert`, `window.confirm` ou `window.prompt`.
- Ao remover um favorito, executar imediatamente e oferecer **Desfazer** no aviso discreto.
- Ações que apagam cópias temporárias usam confirmação clara em modal próprio, tranquilizando que os favoritos continuam salvos.

### 2.4. Simplicidade progressiva
- No primeiro nível ficam apenas as ações que a pessoa realmente usa: ver a foto, navegar entre dias, salvar, ampliar e definir como papel de parede.
- Detalhes avançados (como uma chave alternativa opcional) ficam recolhidos em *Opções avançadas*.
- No navegador, o fluxo de papel de parede guia de forma simples: **baixar a imagem** → clicar com o botão direito e escolher *Definir como tela de fundo*; e para renovação automática diária, convida a **instalar o aplicativo (.exe)**.

### 2.5. Estados vazios acolhedores
Todo estado vazio convida e orienta em uma linha curta, com um botão claro para seguir em frente.

---

## 3. Checklist para mudanças de UI

1. Algum texto expõe jargão técnico desnecessário?
2. Há algum `alert`, `confirm` ou `prompt` nativo?
3. Falhas evitam códigos crus e oferecem um próximo passo simples?
4. A fotografia continua com destaque e respiro visual?
5. Ações reversíveis oferecem **Desfazer**?
