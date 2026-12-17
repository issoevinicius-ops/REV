# Rev

Aplicação web SaaS construída com estética refinada inspirada nas diretrizes **Apple Human Interface Guidelines (HIG)** e **Google Material 3**, hospedada na **Vercel** e integrada ao banco **PostgreSQL no Supabase** (ambos em São Paulo — `gru1` / `sa-east-1`).

> **Documentação viva para humanos e agentes de IA:**
> - [AGENTS.md](./AGENTS.md) — Acordo de trabalho, regras de design fechadas, política de segurança e uso obrigatório da skill `rev-preflight`.
> - [docs/PROJECT_STATE.md](./docs/PROJECT_STATE.md) — Estado atual do projeto, histórico cronológico de evoluções, limitações conhecidas e próximos passos.
> - [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) — Arquitetura técnica, fluxos de autenticação e API, schema SQL, security headers e variáveis de ambiente.

---

## O que está construído hoje

- **Infraestrutura ponta a ponta conectada:**
  - **GitHub (`issoevinicius-ops/REV`)** vinculado ao projeto **`rev`** na **Vercel** (deploy automático a cada `git push` na branch `main`).
  - Domínio customizado **`https://rev.revbox.com.br`** com SSL/TLS automático e cabeçalhos de segurança (`CSP`, `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`).
  - **Supabase** projeto **`REV`** (`sa-east-1`, PostgreSQL 17) conectado à Vercel via variáveis de ambiente gerenciadas e SMTP customizado da Hostinger.
- **Auth Gate (Email OTP 6–8 dígitos + Allowlist):**
  - Acesso bloqueado por padrão até validação Zero-Trust da sessão no servidor (`/api/session`).
  - Disparo de código OTP protegido no servidor (`/api/auth/send-otp`), enviando e-mail apenas para endereços previamente cadastrados em `public.users` (com resposta neutra anti-enumeração).
- **Topbar & Barra Lateral Minimalista (Rail Fixo `80px`, Light-only):**
  - Topbar exibindo o **nome do módulo ativo** à esquerda (`Prospecção` + contador contextual, ou `Configurações`; fallback `Rev` em `#no-modules-state`) e e-mail do usuário autenticado + botão **`Sair`** à direita.
  - Topo do rail com **iniciais do usuário autenticado** em medalhão circular tonal (1 clique retorna ao primeiro módulo permitido, tooltip com nome completo no hover).
  - Itens do rail (`Prospecção` e engrenagem geométrica `D6` de `Configurações`) exibidos/ocultados dinamicamente conforme as permissões (`allowed_modules`) do usuário, sem retração e sem alternador de tema.
- **Módulo `Prospecção` (`#prospeccao`):**
  - Grid responsivo compacto (sem estágios/Kanban) humanizando os 12 campos da base corporativa (Title Case, pills de plano, chips de canais de venda e logística, contatos deduplicados com Copiar/WhatsApp/E-mail).
  - Botão **Buscar próximo** (ação principal) que puxa atomicamente o próximo cliente pendente da fila (`public.prospect_queue` via `POST /api/prospects/next`), pulando empresas já cadastradas em `public.prospects` e abrindo o modal direto; além do modal **Nova prospecção** com consulta instantânea por ID ou CNPJ em `public.company_catalog` (`/api/prospects/lookup`).
  - **Modal Centralizado Amplo de 3 Folhas** (`1240×780px` desktop, segmented tabs no tablet/mobile): **Folha 1** (`Dados da importação`), **Folha 2** (`Inserções & Trabalho` com **Ligar via GoTo** via WebRTC embarcado no navegador — áudio no fone, Mudo, Encerrar e cronômetro —, **Contatos encontrados** adicionais e **Registrar interação** para `WhatsApp`, `Ligação`, `E-mail`, `Reunião` e `Nota`), **Folha 3** (`Histórico` em timeline vertical cronológica) e seletor discreto de **Responsável** com salvamento imediato no rodapé.
- **Módulo `Configurações → Usuários`, `Base de empresas` & `Lista de prospecção`:**
  - Clicar na engrenagem abre a visão de **Usuários** conectada ao Supabase via `/api/users` (protegida por JWT + RLS).
  - CRUD completo (listar, criar, editar e excluir) com **Nome**, **Sobrenome**, **Email** e checkboxes de **Módulos de acesso** (`Prospecção`, `Configurações`), coluna **Acesso** (pills) na tabela, trava visual e server-side contra auto-remoção de `Configurações`, e guardas `403` + RLS por módulo (`private.has_module_access`).
  - Subaba **`Base de empresas`** (`#configuracoes/base`) para administradores com permissão `Configurações`: upload de CSV com validação de cabeçalho no navegador e envio em lotes de até 1.000 linhas (`GET/POST /api/catalog`) para upsert idempotente em `public.company_catalog`.
  - Subaba **`Lista de prospecção`** (`#configuracoes/lista`): upload de CSV com os mesmos 12 campos para `public.prospect_queue` (`GET/POST /api/prospect-queue`), substituindo a fila pendente anterior e preservando o histórico de empresas já puxadas.

---

## Stack & Estrutura do Repositório

```text
REV/
├── index.html                                         # Auth Gate (Email OTP), rail 80px, Prospecção, Usuários, Base de empresas, Lista de prospecção, Modal de 3 folhas, Pílula de ligação (#call-dock) e #no-modules-state
├── styles.css                                         # Design System Apple HIG × Google Material 3 (Light-only, checkboxes, pills, CSV dropzone e empty states)
├── css/
│   ├── goto-callback.css                              # Estilos CSP-safe da janela de callback OAuth 2.0 do GoTo Connect
│   └── prospects.css                                  # Estilos do módulo Prospecção (cartões compactos, modal de busca, modal centralizado de 3 folhas, pílula flutuante WebRTC e timeline)
├── js/
│   ├── main.js                                        # Entrypoint ES Module (auth, roteamento por hash e visibilidade dinâmica por allowed_modules)
│   ├── goto-callback.js                               # Script CSP-safe de comunicação postMessage do popup OAuth GoTo
│   ├── core/                                          # auth.js, api.js, dom.js, csv.js
│   └── modules/
│       ├── users/users.view.js                        # Submódulo Configurações → Usuários (CRUD + checkboxes de módulos)
│       ├── companies/companies-import.view.js         # Submódulo Configurações → Base de empresas (parser CSV RFC-4180 streaming + upload em lotes)
│       ├── prospect-list/prospect-list-import.view.js # Submódulo Configurações → Lista de prospecção (substituição de fila pendente + upload em lotes)
│       └── prospects/                                 # dictionary.js, prospects.api.js, prospects.view.js, capture.modal.js, call.dock.js, goto.oauth.js, prospect.drawer.js
├── api/
│   ├── _lib/
│   │   ├── auth.js                                    # Helper Zero-Trust (fast-fail JWT + GoTrue + PostgREST paralelo + hasModuleAccess)
│   │   ├── catalog.js                                 # Lookup exato, status e upsert em lote em public.company_catalog (Zero-Trust server-side)
│   │   ├── goto.js                                    # Cliente GoTo Connect OAuth 2.0 por usuário (AES-256-GCM/HKDF, HMAC state, refresh single-flight e WebRTC)
│   │   ├── prospect-queue.js                          # Stats, substituição/inserção em lote e claim atômico em public.prospect_queue
│   │   └── prospects.js                               # Seletores PostgREST, hidratação de usuários e validadores compartilhados
│   ├── auth/
│   │   └── send-otp.js                                # Disparo de OTP restrito à allowlist public.users
│   ├── goto/
│   │   ├── oauth/callback.js                          # GET callback OAuth 2.0 GoTo (troca code, resolve linha, persiste tokens criptografados)
│   │   ├── oauth.js                                   # GET/POST/DELETE status, URL OAuth e desconexão GoTo por usuário
│   │   ├── call.js                                    # POST Click-to-Call (calls/v2/calls) + registro na timeline
│   │   └── webrtc.js                                  # POST sinalização WebRTC (session, call, hangup, log) isolando credenciais no servidor
│   ├── prospects/
│   │   ├── [id]/
│   │   │   ├── contacts.js                            # POST e DELETE de contatos adicionais encontrados na empresa
│   │   │   └── interactions.js                        # POST de interações manuais na timeline vertical
│   │   ├── [id].js                                    # GET (single-fetch PostgREST embedding) e PATCH (owner_user_id / notes)
│   │   ├── index.js                                   # GET, POST (re-validação em company_catalog + 1x por ID), PATCH
│   │   ├── lookup.js                                  # GET ?q=<id|cnpj> exato em public.company_catalog
│   │   └── next.js                                    # POST claim atômico do próximo prospect da fila (claim_next_prospect)
│   ├── auth-config.js                                 # Configuração pública do Supabase (SWR)
│   ├── catalog.js                                     # GET status e POST upsert em lote (até 1.000 linhas / 2,5 MB) restrito ao módulo settings
│   ├── prospect-queue.js                              # GET status e POST substituição da fila pendente em public.prospect_queue
│   ├── session.js                                     # Validação de sessão (+ ?include=users)
│   └── users.js                                       # Vercel Function CRUD /api/users + guardas settings + Custom Metrics
├── supabase/
│   └── migrations/
│       ├── 20261213170731_create_users_table.sql      # Tabela inicial public.users
│       ├── 20261214160405_harden_users_rls.sql        # Revogação de anon e RLS via schema private
│       ├── 20261214161704_enable_email_otp_rls.sql    # Suporte a Email OTP e Google OAuth no RLS
│       ├── 20261214194330_create_opportunities_table.sql # Criação inicial (renomeada para public.prospects)
│       ├── 20261215142920_add_opportunity_contacts_and_interactions.sql # Contatos adicionais + timeline vertical + triggers
│       ├── 20261215150705_remove_planilha_wording.sql # Remoção do termo "planilha" no trigger e registros históricos
│       ├── 20261215190435_add_user_allowed_modules.sql # Permissões por módulo (allowed_modules) e RLS private.has_module_access()
│       ├── 20261216131235_create_company_catalog_table.sql # Tabela public.company_catalog (base corporativa indexada por ID/CNPJ)
│       ├── 20261216131255_harden_company_catalog_zero_trust.sql # Política deny-all em public.company_catalog (acesso mediado via Vercel Functions)
│       ├── 20261216165301_rename_opportunities_to_prospects.sql # Renomeação completa opportunities -> prospects (tabelas, triggers, RLS e allowed_modules)
│       ├── 20261216173744_create_prospect_queue_and_claim_rpc.sql # Tabela public.prospect_queue + RPC atômica claim_next_prospect(bigint)
│       ├── 20261216174419_harden_prospect_queue_rpc.sql # RPC transacional import_prospect_queue_batch + filtro NOT EXISTS em claim_next_prospect
│       └── 20261216213542_create_user_goto_connections_table.sql # Tokens OAuth 2.0 GoTo criptografados por usuário (RLS deny-all)
├── docs/
│   ├── ARCHITECTURE.md                                # Arquitetura, contratos de API, schema e segurança
│   └── PROJECT_STATE.md                               # Estado vivo, evoluções, limitações e roadmap
├── AGENTS.md                                          # Diretrizes para agentes de IA e contrato de trabalho
├── CLAUDE.md                                          # Ponteiro para AGENTS.md
├── .env.example                                       # Nomes das variáveis de ambiente (sem valores/segredos)
├── package.json                                       # Dependências de runtime (@vercel/functions)
├── package-lock.json                                  # Lockfile pinado
└── vercel.json                                        # Pin de região gru1 + Security Headers (CSP, X-Frame-Options)
```

---

## Variáveis de Ambiente e Segurança

Este repositório é **público**. **Nenhum segredo, token, chave de API, URL compartilhável com token ou e-mail pessoal/corporativo** deve ser versionado no Git.

As credenciais de integração da Vercel com o **Supabase** ficam armazenadas exclusivamente como variáveis criptografadas no projeto `rev` da Vercel (veja o contrato de nomes em [`.env.example`](./.env.example)).

---

## Fluxo de Deploy

Qualquer alteração enviada para a branch `main` dispara automaticamente o build e o deploy de produção na Vercel (`https://rev.revbox.com.br`):

1. Edite o código (e, se houver alteração de banco, aplique a migration no Supabase e salve o `.sql` correspondente em `supabase/migrations/`).
2. Atualize [`docs/PROJECT_STATE.md`](./docs/PROJECT_STATE.md) (e [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md) / `README.md` se houver mudança estrutural).
3. Faça `commit` e `push` para `origin/main` após auditar que nenhum dado sensível entrou no diff.