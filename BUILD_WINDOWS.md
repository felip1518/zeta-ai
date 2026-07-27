# Zeta AI Desktop v1.1.0 - Build Windows

Este pacote gera:

- Instalador Windows `.exe` via NSIS.
- Versao portatil `.exe`.
- App empacotado em modo diretorio para teste local.

## Pre-requisitos

Instale no Windows antes do build:

1. Node.js LTS.
2. Git.
3. Bun, quando o OpenClaude local precisar dele.
4. Dependencias do projeto.

```powershell
npm install
```

## Validacao antes do release

```powershell
npm run test:stage24
```

Esse comando executa build completo e os smoke tests finais do Orquestrador.

## Build de teste sem instalador

```powershell
npm run pack
```

Saida esperada:

```txt
release/win-unpacked/Zeta AI Desktop.exe
```

## Build final: instalador + portatil

```powershell
npm run dist:win
```

Saidas esperadas:

```txt
release/Zeta AI Desktop-1.0.2-x64.exe
release/Zeta AI Desktop-1.0.2-portable-x64.exe
```

## Build apenas instalador

```powershell
npm run dist:setup
```

## Build apenas portatil

```powershell
npm run dist:portable
```

## Dados locais

- O app usa `%APPDATA%\Zeta AI Desktop` para configuracoes, sessoes e banco local.
- O banco local do Orquestrador fica em `orchestrator.sqlite`.
- O `settings.json` nao deve conter API key em texto puro.
- Segredos sao gravados em `settings-secrets.dat` usando `safeStorage` quando disponivel.
- O OpenClaude nao e embutido no executavel; a GUI aponta para a pasta local configurada.

## Escopo do Orquestrador 1.0

Incluido no release:

- CEO, CTO, Benchmark, Senior, Dev Pleno, QA e Reviewer.
- Execucao local via OpenClaude gRPC.
- ApprovalQueue para comandos e decisoes sensiveis.
- Banco local, auditoria, file locks, uso por modelo e relatorio final.

Fora do release 1.0:

- Marketplace de agentes.
- Execucao remota.
- Cloud propria.
- Autonomia sem aprovacao.
