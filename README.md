# REV

Aplicação web SaaS construída com estética refinada inspirada nas diretrizes **Apple Human Interface Guidelines (HIG)** e **Google Material 3**, hospedada na **Vercel** e integrada ao banco **PostgreSQL no Supabase** (ambos em São Paulo — `gru1` / `sa-east-1`).

> **Documentação viva para humanos e agentes de IA:**
> - [AGENTS.md](./AGENTS.md) — Acordo de trabalho, regras de design fechadas, política de segurança e uso obrigatório da skill `rev-preflight`.
> - [docs/PROJECT_STATE.md](./docs/PROJECT_STATE.md) — Estado atual do projeto, histórico cronológico de evoluções, limitações conhecidas e próximos passos.
> - [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) — Arquitetura técnica, fluxos de dados, contrato da API `/api/users`, schema SQL e variáveis de ambiente.

---

## O que está construído hoje

- **Infraestrutura ponta a ponta conectada:**
  - **GitHub (`issoevinicius-ops/REV`)** vinculado ao projeto **`rev`** na **Vercel** (deploy automático a cada `git push` na branch `main`).
  - **Supabase** projeto **`REV`** (`sa-east-1`, PostgreSQL 17) conectado à Vercel via variáveis de ambiente gerenciadas.
- **Barra Lateral SaaS Minimalista (Rail Fixo `80px`, Light-only):**
  - Topo com **iniciais do usuário** em medalhão circular tonal (sincronizadas dinamicamente com o backend), substituindo logo de marca.
  - Navegação exclusivamente por ícones com rótulo flutuante (`tooltip`) exibido apenas no hover.
  - Rodapé limpo contendo somente o ícone de **Configurações** (engrenagem geométrica `D6` de 6 dentes com micro-rotação mecânica de `30°`/`60°`), sem retração e sem alternador de tema.
- **Módulo `Configurações → Usuários`:**
  - Clicar na engrenagem abre a visão de **Usuários** conectada em tempo real ao Supabase via `/api/users`.
  - CRUD completo (listar, criar, editar e excluir) com formulário estritamente enxuto de **3 campos**: **Nome**, **Sobrenome** e **Email**.

---

## Stack & Estrutura do Repositório

```text
REV/
├── index.html                                    # Estrutura semântica do rail e módulo Configurações -> Usuários
├── styles.css                                    # Design System Apple HIG × Google Material 3 (Light-only)
├── app.js                                        # Navegação do rail, sincronia de iniciais e CRUD via /api/users
├── api/
│   └── users.js                                  # Vercel Function (Node.js) -> Supabase PostgREST + Custom Metrics
├── supabase/
│   └── migrations/
│       └── 20261213170731_create_users_table.sql # Migração aplicada em public.users (com RLS)
├── docs/
│   ├── ARCHITECTURE.md                           # Arquitetura, contrato de API, schema e design tokens
│   └── PROJECT_STATE.md                          # Estado vivo, evoluções, limitações e roadmap
├── AGENTS.md                                     # Diretrizes para agentes de IA e contrato de trabalho
├── CLAUDE.md                                     # Ponteiro para AGENTS.md
├── .env.example                                  # Nomes das variáveis de ambiente (sem valores/segredos)
├── package.json                                  # Dependências de runtime (@vercel/functions)
├── package-lock.json                             # Lockfile pinado
└── vercel.json                                   # Pin de região gru1 (São Paulo) para Vercel Functions
```

---

## Variáveis de Ambiente e Segurança

Este repositório é **público**. **Nenhum segredo, token, chave de API, URL compartilhável com token ou e-mail pessoal/corporativo** deve ser versionado no Git.

As credenciais de integração entre a Vercel e o Supabase ficam armazenadas exclusivamente como variáveis criptografadas no projeto `rev` da Vercel (veja o contrato de nomes em [`.env.example`](./.env.example)).

---

## Fluxo de Deploy

Qualquer alteração enviada para a branch `main` dispara automaticamente o build e o deploy de produção na Vercel (`https://rev-two-chi.vercel.app`):

1. Edite o código (e, se houver alteração de banco, aplique a migration no Supabase e salve o `.sql` correspondente em `supabase/migrations/`).
2. Atualize [`docs/PROJECT_STATE.md`](./docs/PROJECT_STATE.md) (e [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md) se houver mudança estrutural).
3. Faça `commit` e `push` para `origin/main` após auditar que nenhum dado sensível entrou no diff.