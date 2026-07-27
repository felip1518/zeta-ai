# Zeta AI Desktop v1.1.0

Zeta AI Desktop is a local Windows client for controlling OpenClaude v0.26.0 over gRPC. The application interface is available in Brazilian Portuguese.

## Key features

- Home screen with quick-action cards, connectors, and an integrated prompt field.
- Local chat history with real-time text streaming.
- Live thinking indicator with generated text and a blinking cursor.
- Session context recovery from locally generated summaries.
- Workspace and local OpenClaude folder selection with automatic persistence.
- Dynamic switching between 14 providers: Anthropic, Gemini, OpenAI, DeepSeek, OpenRouter, Ollama, LM Studio, GitHub Models, Codex, Custom OpenAI, xAI, Venice, Xiaomi MiMo, and Groq.
- Provider, model, base URL, API key, and permission-mode configuration.
- Header controls for permission mode, thinking level, session summary, and local logs.
- Code blocks with line numbers, colored diffs, and a copy button.
- Manual provider and model validation.
- Changed-files panel with diff inspection, file opening, and Git-based undo.
- Local diagnostics for Node.js, npm, Bun, Git, OpenClaude, gRPC, providers, and the orchestrator.
- Local security hardening with API keys stored outside `settings.json`, secret masking, and path-traversal protection.
- Isolated provider runtimes with dynamically allocated gRPC ports.
- Automatic model fallback when supported by the selected provider.
- Native context menu with copy, paste, cut, and select-all actions.
- OpenClaude v0.26.0 integration using its descriptor-based vendor system.

## Orchestrator 1.0

Orchestrator 1.0 is Zeta AI Desktop's local multi-agent workflow. It does not use a proprietary cloud or remote execution service. All agents run through the selected local OpenClaude installation over gRPC, with an isolated runtime for each provider.

It includes:

- Independent CEO and CTO agents for mission definition and planning.
- Manual CEO and CTO selection and a list of available models for task delegation.
- Model benchmarking with outdated-model restrictions.
- Role-based tasks for Senior, Fullstack, Mid-level, QA, Security, and Reviewer agents.
- A real-time task board.
- Run, message, permission, and tool-event timelines.
- An approval queue for commands and sensitive decisions.
- Local QA based on real scripts from `package.json`.
- Git diff review with delivery blocking for critical findings.
- File locks and controlled parallelism of up to two non-overlapping tasks.
- Model cost and usage dashboard.
- Auditable final reports.

It does not include:

- An agent marketplace.
- Remote execution.
- A proprietary cloud service.
- Unapproved autonomous execution.

## Supported providers

| Provider | Integration | Default model |
|----------|-------------|---------------|
| Anthropic | Native | `claude-sonnet-4-6` |
| Gemini | Native | `gemini-3-flash-preview` |
| OpenAI | OpenAI-compatible | `gpt-4o-mini` |
| DeepSeek | OpenAI-compatible | `deepseek-chat` |
| OpenRouter | OpenAI-compatible | `openrouter/free` |
| Ollama | Local OpenAI-compatible | `qwen2.5-coder:7b` |
| LM Studio | Local OpenAI-compatible | `local-model` |
| GitHub Models | GitHub | `gpt-4o-mini` |
| Codex | OpenAI Codex | `codex` |
| Custom OpenAI | OpenAI-compatible | `custom-model` |
| xAI | OpenAI-compatible | `grok-4.3` |
| Venice | OpenAI-compatible | `venice-uncensored` |
| Xiaomi MiMo | OpenAI-compatible | `mimo-v2.5-pro` |
| Groq | OpenAI-compatible | `llama-3.3-70b-versatile` |

## Development

Requirements:

- Windows 10 or later.
- Node.js and npm.
- Bun for the local OpenClaude runtime.
- A local OpenClaude v0.26.0 checkout.

```powershell
git clone https://github.com/felip1518/zeta-ai.git
cd zeta-ai
npm install
npm run dev
```

## Validation

```powershell
npm run build
npm run test:stage24
```

`test:stage24` runs a complete build followed by the orchestrator smoke-test suite.

## Windows builds

```powershell
npm run pack
npm run dist:win
```

Main outputs:

```text
release/win-unpacked/Zeta AI Desktop.exe
release/Zeta AI Desktop-1.1.0-x64.exe
release/Zeta AI Desktop-1.1.0-portable-x64.exe
```

## Local data and security

Application data is stored under `%APPDATA%\Zeta AI Desktop` and is excluded from the repository.

- `settings.json` contains non-secret configuration.
- `settings-secrets.dat` stores secrets encrypted with Electron `safeStorage` when available.
- `orchestrator.sqlite` stores local orchestrator state.
- Session history remains local to the application data directory.

OpenClaude is not bundled into the executable. The desktop client uses the local OpenClaude folder selected by the user.

## License

This project is licensed under the [MIT License](LICENSE).
