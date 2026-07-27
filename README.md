# Zeta AI Desktop v1.1.0

Cliente visual local em PT-BR para controlar o OpenClaude v0.26.0 via gRPC no Windows.

## Recursos principais

- **Tela inicial (HomeScreen)** com cards de ações rápidas, conectores e input integrado.
- Chat local com histórico de sessões e **streaming de texto em tempo real**.
- **Indicador de pensamento ("Pensando...")** com texto sendo gerado ao vivo e cursor piscando.
- Recuperação de contexto por resumo local da sessão.
- Seleção de workspace e pasta local do OpenClaude (persistido automaticamente).
- **14 providers** com alternância dinâmica: Anthropic (Claude), Gemini, OpenAI, DeepSeek, OpenRouter, Ollama, LM Studio, GitHub Models, Codex, Custom OpenAI, xAI (Grok), Venice, Xiaomi MiMo e Groq.
- Configuração de provider, modelo, base URL, API key e modo de permissão.
- **Controles no Header**: permissão (Perguntar/Permitir/Negar), thinking level (Rápido/Normal/Profundo/Máximo), resumo da sessão e logs.
- **Code blocks com numeração de linhas**, diff colorido (verde/vermelho) e botão copiar.
- Validação manual de provider/modelo.
- Painel de arquivos alterados com diff, abrir arquivo e desfazer alteração via Git.
- Diagnóstico local de Node, npm, Bun, Git, OpenClaude, gRPC, provider e orquestrador.
- Hardening local com API keys fora do `settings.json`, mascaramento de segredos e bloqueio de path traversal.
- **Multi-runtime**: porta gRPC dinâmica por provider, processos isolados.
- **Fallback automático de modelo** em caso de falha do provider.
- Menu de contexto (botão direito) com Copiar/Colar/Recortar/Selecionar tudo.
- Integração completa com OpenClaude v0.26.0 (descriptor-based vendor system).

## Orquestrador 1.0

O Orquestrador 1.0 é o fluxo multiagente local do Zeta AI Desktop. Ele não usa cloud própria nem execução remota: tudo roda contra o OpenClaude local via gRPC com runtime isolado por provider.

Inclui:

- CEO/CTO para estruturar missão e plano (com modelos independentes).
- Escolha manual do CEO/CTO e lista de modelos disponíveis para delegar tarefas.
- Benchmark de modelos com bloqueio de modelos defasados como candidato.
- Tarefas por papel: Senior, Fullstack, Pleno, QA, Security e Reviewer.
- Board de tarefas com status em tempo real.
- Timeline de runs, mensagens, permissões e tool events.
- ApprovalQueue para comandos e decisões sensíveis.
- QA local baseado em scripts reais do `package.json`.
- Reviewer com diff Git (`git diff HEAD --`) e bloqueio por achado crítico.
- File locks e paralelismo controlado de até 2 tarefas sem sobreposição de arquivos.
- Dashboard de custo/uso por modelo.
- Relatório final auditável.

Não inclui:

- Marketplace de agentes.
- Execução remota.
- Cloud própria.
- Autonomia sem aprovação.

## Providers suportados (14)

| Provider | Tipo | Modelo padrão |
|----------|------|---------------|
| Anthropic (Claude) | Nativo | claude-sonnet-4-6 |
| Gemini | Nativo | gemini-3-flash-preview |
| OpenAI | OpenAI-compatível | gpt-4o-mini |
| DeepSeek | OpenAI-compatível | deepseek-chat |
| OpenRouter | OpenAI-compatível | openrouter/free |
| Ollama | OpenAI-compatível (local) | qwen2.5-coder:7b |
| LM Studio | OpenAI-compatível (local) | local-model |
| GitHub Models | GitHub | gpt-4o-mini |
| Codex | OpenAI (Codex) | codex |
| Custom OpenAI | OpenAI-compatível | modelo-personalizado |
| xAI (Grok) | OpenAI-compatível | grok-4.3 |
| Venice | OpenAI-compatível | venice-uncensored |
| Xiaomi MiMo | OpenAI-compatível | mimo-v2.5-pro |
| Groq | OpenAI-compatível | llama-3.3-70b-versatile |

## Como rodar em desenvolvimento

```powershell
cd D:\Meus_Projetos\zeta_ai_desktop\zeta_ai
npm install
npm run dev
```

## Validacao

```powershell
npm run build
npm run test:stage24
```

`test:stage24` executa build completo e smoke tests finais do orquestrador.

## Build Windows

```powershell
npm run pack
npm run dist:win
```

Saidas principais:

```txt
release/win-unpacked/Zeta AI Desktop.exe
release/Zeta AI Desktop-1.1.0-x64.exe
release/Zeta AI Desktop-1.1.0-portable-x64.exe
```

## Dados locais

Os dados ficam em `%APPDATA%\Zeta AI Desktop`.

- `settings.json`: configuracoes sem API key em texto puro.
- `settings-secrets.dat`: segredos criptografados via `safeStorage` quando disponivel.
- `orchestrator.sqlite`: banco local do orquestrador.
- Historico de sessoes locais.

O OpenClaude nao e embutido no executavel; a GUI aponta para a pasta local selecionada.
