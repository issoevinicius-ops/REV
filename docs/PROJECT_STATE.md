# Rev — Estado Atual do Projeto (`PROJECT_STATE.md`)

> **Última atualização:** 2026-12-17  
> **Branch principal:** `main` (`issoevinicius-ops/REV`)  
> **URL de Produção:** `https://rev.revbox.com.br` (domínio customizado ativo com HTTPS · alias `https://rev-two-chi.vercel.app` protegido por Vercel SSO)

---

## 1. Resumo Executivo (Onde Estamos)

A base de infraestrutura, o domínio customizado (`rev.revbox.com.br`), o Auth Gate (Email OTP + Allowlist), o controle de acesso por módulo (`allowed_modules`), a base própria de empresas no Supabase (`public.company_catalog` com `186.308` empresas importadas via CSV), a fila de prospecção (`public.prospect_queue`), o módulo **`Prospecção`** (com botão **Buscar próximo** atômico da fila, busca por ID/CNPJ, modal centralizado de 3 folhas e timeline vertical) e o módulo **`Configurações`** (`Usuários`, `Base de empresas` e `Lista de prospecção`) estão construídos, integrados ao **Supabase** e publicados em produção na **Vercel**.

| Camada | Recurso | Região / Stack | Status |
|---|---|---|---|
| **Repositório** | `issoevinicius-ops/REV` (GitHub, público) | Branch `main` | Sincronizado e vinculado à Vercel |
| **Frontend + API** | Projeto **`rev`** na Vercel (`issoevinicius-8212's projects`) | `gru1` (São Paulo) · Static + Node.js Functions | **READY** · produção ativa |
| **Domínio & DNS** | `rev.revbox.com.br` (DNS na Hostinger → CNAME Vercel) | SSL/TLS automático (Vercel) | **Verificado e Ativo** (`HTTP/2 200` + HSTS) |
| **Banco de Dados** | Projeto **`REV`** no Supabase (`ISSOEVINICIUS`) | `sa-east-1` (São Paulo) · PostgreSQL `17.12` | **ACTIVE_HEALTHY** · 9 tabelas (`public.users`, `public.company_catalog`, `public.prospect_queue`, `public.prospects`, `public.prospect_contacts`, `public.prospect_interactions`, `public.prospect_tickets`, `public.prospect_phone_verifications`, `public.user_goto_connections`) |
| **Integração Env** | Variáveis Supabase (`SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`) + GoTo OAuth (`GOTO_CLIENT_ID`, `GOTO_CLIENT_SECRET`) | `production`, `preview`, `development` | **Configuradas na Vercel (`encrypted`/`sensitive`) e Validadas** |

---

## 2. Histórico Cronológico de Evoluções

1. **Provisionamento & Integração Inicial (2026-12-11):**
   - Criado o projeto **`REV`** no Supabase (`ISSOEVINICIUS`, região `sa-east-1`).
   - Criado o projeto **`rev`** na Vercel (`issoevinicius-8212's projects`), autorizado o Vercel GitHub App para `issoevinicius-ops/REV` e configuradas todas as variáveis de ambiente de integração entre Vercel e Supabase.
2. **Primeira Barra Lateral SaaS — Teste de Deploy (`d9b4c8a`, 2026-12-11):**
   - Protótipo inicial estilo Apple HIG × Google Material 3 com navegação expandida, retração `⌘B`, Command Palette `⌘K` e seletor de tema; validou o pipeline automático GitHub → Vercel.
3. **Simplificação para Rail Minimalista Fixo (`6329a42`, 2026-12-11):**
   - Removida a retração e todos os módulos fictícios; barra passou para rail fixo (`80px`) com ícones e rótulos apenas no hover.
4. **Módulo `Configurações → Usuários` + Backend Supabase (`5a33704`, 2026-12-13):**
   - Aplicada migration `20261213170731_create_users_table` criando `public.users` (`id`, `first_name`, `last_name`, `email`, `created_at`) com índice único case-insensitive em `email` e RLS ativo (`0` alertas nos advisors de segurança).
   - Inserido o usuário inicial do Vinicius diretamente no banco de produção no Supabase.
   - Criada a Vercel Function [`api/users.js`](../api/users.js) na região `gru1` com suporte completo a `GET`, `POST`, `PATCH` e `DELETE` + Custom Metrics (`users.operations`, `users.duration_ms`).
   - Implementada a tela `Configurações → Usuários` e o modal de cadastro estritamente com **Nome**, **Sobrenome** e **Email**, validados ponta a ponta em produção (criação, listagem, exclusão e persistência após reload).
5. **Refinamento Final do Rail e Redesenho do Ícone de Configurações (`eaaccba`, 2026-12-13):**
   - Eliminado o logo `R` no topo, substituído por um medalhão circular tonal com as **iniciais do usuário** (sincronizadas dinamicamente com `/api/users`).
   - Eliminado o nome do usuário no rodapé e **desfeito completamente** todo o código/estilo de modo escuro e toggle de luz.
   - Subagentes especialistas em design (**Apple HIG** e **Google Material 3**) diagnosticaram desalinhamento concêntrico no SVG antigo e projetaram a nova engrenagem geométrica `D6` de 6 dentes (`viewBox="0 0 24 24"`, traço `1.75px`, micro-rotação `30°` no hover / `60°` ativa).
   - Deploy `dpl_3Ju6vTjsipN4X3rjUzQH5frYd8Yx` publicado com status `READY`.
6. **Documentação Completa no GitHub & Skill `rev-preflight` (2026-12-14):**
   - Espelhada a migration SQL em `supabase/migrations/`, adicionados `.env.example`, `README.md`, `AGENTS.md`, `CLAUDE.md`, `docs/PROJECT_STATE.md` e `docs/ARCHITECTURE.md`.
   - Criada a skill global **`rev-preflight`** para pré-voo automático em todas as próximas sessões.
7. **Domínio Customizado `rev.revbox.com.br` Ativo (2026-12-14):**
   - Adicionado `rev.revbox.com.br` ao projeto `rev` na Vercel e configurado `CNAME` na Hostinger (`36a0f1166f6576d5.vercel-dns-017.com`).
   - DNS propagado, domínio verificado na Vercel (`misconfigured: false`) e certificado SSL/TLS ativo (`HTTP/2 200`).
8. **Autenticação por Código no E-mail (OTP 6 dígitos) + Endurecimento RLS Zero-Trust (2026-12-14):**
   - Aplicadas migrations `20261214160405_harden_users_rls` e `20261214161704_enable_email_otp_rls` revogando todos os privilégios de `anon`/`PUBLIC` e restringindo `public.users` via funções `SECURITY DEFINER` no schema `private` (`private.verified_auth_email()`, `private.is_registered_user()`, `private.users_count()`), com `0` alertas nos advisors de segurança.
   - Implementada verificação Zero-Trust de JWT e disparo protegido de OTP no servidor ([`api/_lib/auth.js`](../api/_lib/auth.js), [`api/auth/send-otp.js`](../api/auth/send-otp.js), [`api/session.js`](../api/session.js), [`api/auth-config.js`](../api/auth-config.js) e [`api/users.js`](../api/users.js)).
   - Implementado Auth Gate minimalista (Apple HIG × Material 3) em 2 passos, topbar com **`Rev`** + e-mail/Sair, Security Headers em [`vercel.json`](../vercel.json) e SRI no SDK `@supabase/supabase-js`.
9. **Otimização de Latência de Boot Zero-Trust (`37071fa`, 2026-12-14):**
   - Paralelizadas as chamadas GoTrue + PostgREST via `Promise.all` com fast-fail local de JWT em [`api/_lib/auth.js`](../api/_lib/auth.js), `?include=users` em [`api/session.js`](../api/session.js) e cache SWR de `/api/auth-config`.
10. **Módulo `Oportunidades` + Modularização ES Modules (`5832239`, 2026-12-14):**
    - Aplicada migration `20261214194330_create_opportunities_table` criando `public.opportunities` com trava única estritamente por `empresa_id_digits` (`UNIQUE`), sem estágios/funil, sem carga da base de 188k linhas no Supabase, e RLS Zero-Trust reaproveitando `private.is_registered_user()` (`0` alertas em tabelas/RLS).
    - Criados [`api/_lib/sheets.js`](../api/_lib/sheets.js), [`api/opportunities/lookup.js`](../api/opportunities/lookup.js) (`GET /api/opportunities/lookup?q=...`) e [`api/opportunities/index.js`](../api/opportunities/index.js) (`GET`, `POST` com re-validação autoritativa no Sheets, `PATCH` de `notes`/`owner_user_id`) com telemetria `@vercel/functions`.
    - Modularizado `app.js` em ES Modules nativos (`js/main.js`, `js/core/*`, `js/modules/users/*`, `js/modules/opportunities/*`) + [`css/opportunities.css`](../css/opportunities.css), com entrada padrão pós-login em `#oportunidades`, grid de cartões humanizados (sem funil/Kanban), modal "Nova oportunidade" com suporte a múltiplos IDs por CNPJ e Slide-over Drawer de trabalho (contatos deduplicados, WhatsApp/copiar, canais/logística, responsável e notas).
11. **Integração Google Sheets API v4 via Service Account / GCP (`42b3254`, 2026-12-14):**
    - Substituída a ponte Apps Script por cliente nativo **Google Sheets API v4** (`crypto` JWT RS256 em [`api/_lib/sheets.js`](../api/_lib/sheets.js), zero dependências novas) com cache de índice `A2:B` em memória (5 min) + `batchGet` apenas das linhas encontradas (~4,2s cold / ~336ms warm em 188.294 linhas).
    - Provisionada Service Account somente leitura no GCP, compartilhada na planilha corporativa e gravadas `GOOGLE_SHEETS_SPREADSHEET_ID` e `GOOGLE_SERVICE_ACCOUNT_JSON` criptografadas na Vercel.
12. **Refinamento Visual Apple HIG × Material 3 — Topbar Contextual, Respiro do Rail e Cards Compactos (`0d3189b`, 2026-12-15):**
    - Revisão conjunta de subagentes especialistas (**Apple HIG** e **Google Material 3**).
    - Topbar passou a exibir o **nome do módulo ativo** (`Oportunidades`, `Configurações`) + contador contextual, eliminando a duplicação com o título interno da toolbar.
    - Adicionado canal de `10px` (`gap: 10px`) entre o rail lateral (`VR`) e a folha principal `.canvas-sheet`, com rail transparente integrado ao `#F2F4F7`.
    - Cards de `Oportunidades` compactados (`minmax(264px, 1fr)`, `padding: 12px 14px`, título em 1 linha com `title` no hover, até 2 chips + `+N`, ícones `12px`/`13px`), elevando a densidade para 4 colunas em `1280px+`.
13. **Modal Centralizado Amplo (3 Folhas) — Importação, Inserções e Histórico Vertical (`7cf86a7`, 2026-12-15):**
    - Aplicadas migrations `20261215142920_add_opportunity_contacts_and_interactions` e `20261215150705_remove_planilha_wording` criando `public.opportunity_contacts` e `public.opportunity_interactions` (append-only) com triggers automáticos de timeline (`imported`, `owner_changed`, `contact_added`, sem expor o termo "planilha") e RLS Zero-Trust (`0` alertas em tabelas/RLS).
    - Criados [`api/_lib/opportunities.js`](../api/_lib/opportunities.js), [`api/opportunities/[id].js`](../api/opportunities/%5Bid%5D.js) (single-fetch PostgREST embedding), [`api/opportunities/[id]/contacts.js`](../api/opportunities/%5Bid%5D/contacts.js) e [`api/opportunities/[id]/interactions.js`](../api/opportunities/%5Bid%5D/interactions.js).
    - Substituído o slide-over drawer por modal centralizado amplo (`1240×780px` desktop, segmented tabs no tablet/mobile) com 3 folhas independentes: **Folha 1** (Dados da importação), **Folha 2** (Contatos encontrados no topo + Registrar interação com `WhatsApp`, `Ligação`, `E-mail`, `Reunião` e `Nota`), **Folha 3** (Timeline vertical cronológica) e seletor discreto de **Responsável** com salvamento imediato no rodapé.
14. **Segurança e Visibilidade de Módulos por Usuário (`8f77575`, 2026-12-15):**
    - Aplicada migration `20261215190435_add_user_allowed_modules` adicionando `allowed_modules text[]` em `public.users` (com backfill completo para usuários existentes), função `private.has_module_access(text)` e policies RLS por módulo em `public.users`, `public.opportunities`, `public.opportunity_contacts` e `public.opportunity_interactions` (`0` alertas em tabelas/RLS).
    - Protegidas todas as rotas `/api/users` (`POST/PATCH/DELETE` exigem `settings`, com bloqueio de auto-remoção) e `/api/opportunities/*` (exigem `opportunities`, retornando `403` sem permissão).
    - Adicionadas checkboxes de **Módulos de acesso** no modal de cadastro/edição de usuário, pills na tabela de Usuários, ocultação dinâmica no rail lateral e estado vazio `#no-modules-state` para usuários sem módulos liberados.
15. **Catálogo Próprio de Empresas no Supabase + Importação CSV em Lotes (`de53684`, 2026-12-16):**
    - Aplicadas migrations `20261216131235_create_company_catalog_table` e `20261216131255_harden_company_catalog_zero_trust` criando `public.company_catalog` com índices B-tree exatos em `empresa_id_digits` (`UNIQUE`) e `empresa_cnpj_digits`, e política RLS `deny-all` para `anon`/`authenticated` (`0` alertas nos advisors de segurança).
    - Criados [`api/_lib/catalog.js`](../api/_lib/catalog.js), [`api/catalog/stats.js`](../api/catalog/stats.js) e [`api/catalog/import.js`](../api/catalog/import.js), importando `186.308` empresas reais sem perdas.
    - Adicionada a subaba **`Configurações → Base de empresas`** (`#configuracoes/base`) com parser CSV RFC-4180 em streaming no navegador (UTF-8 / Windows-1252).
16. **Remoção Completa da Integração Google Sheets (`6edcc2f`, 2026-12-16):**
    - Removido `api/_lib/sheets.js` e variáveis `GOOGLE_*` de `.env.example`; auditoria de segurança pós-limpeza aprovada.
17. **Renomeação para `Prospecção` + Ícone de Telefone (`f8786b5`, 2026-12-16):**
    - Aplicada migration `20261216165301_rename_opportunities_to_prospects` renomeando `public.opportunities` → `public.prospects`, `opportunity_contacts` → `prospect_contacts`, `opportunity_interactions` → `prospect_interactions`, chave de módulo `'opportunities'` → `'prospects'`, triggers e policies RLS (`0` alertas de segurança).
    - Renomeadas rotas `/api/prospects/*`, módulo frontend `js/modules/prospects/*`, `css/prospects.css`, rótulo **`Prospecção`**, ícone de telefone Apple HIG × Material 3 no rail/empty state, hash `#prospeccao` (com aliases `#prospeccoes` e `#oportunidades`) e toda a documentação.
18. **Fila de Prospecção (`Lista de prospecção`) + Botão Atômico `Buscar próximo` (`17cca23`, 2026-12-16):**
    - Aplicadas migrations `20261216173744_create_prospect_queue_and_claim_rpc` e `20261216174419_harden_prospect_queue_rpc` criando `public.prospect_queue` (mesmos 12 campos do CSV, índice único parcial em `empresa_id_digits` `WHERE status = 'pending'`, índice FIFO parcial e RLS `deny-all`), a RPC transacional/idempotente `public.import_prospect_queue_batch` e a RPC atômica `public.claim_next_prospect(p_user_id)` com `FOR UPDATE SKIP LOCKED` (`0` alertas de segurança).
    - Criados [`api/_lib/prospect-queue.js`](../api/_lib/prospect-queue.js), [`api/prospect-queue.js`](../api/prospect-queue.js) (`GET` status + `POST` substituição da fila pendente preservando histórico `'pulled'`/`'skipped'`) e [`api/prospects/next.js`](../api/prospects/next.js) com telemetria `@vercel/functions`.
    - Extraído parser CSV compartilhado para [`js/core/csv.js`](../js/core/csv.js), criada a 3ª subaba **`Configurações → Lista de prospecção`** (`#configuracoes/lista`, [`js/modules/prospect-list/prospect-list-import.view.js`](../js/modules/prospect-list/prospect-list-import.view.js)) e adicionado o botão principal **`Buscar próximo`** (com indicador discreto `N na fila` e aviso inline quando esgotada) ao lado de **`Nova prospecção`** em `Prospecção`.
19. **Click-to-Call GoTo Connect no Módulo `Prospecção` (`0940b2e` / `dbc5a8d`, 2026-12-16):**
    - Criados [`api/_lib/goto.js`](../api/_lib/goto.js) (troca OAuth via PAT + cache em memória com single-flight, descoberta automática do `lineId` primário em `GET /users/v1/lines`, normalização E.164 brasileira/internacional e `POST https://api.goto.com/calls/v2/calls` com retry em `401` e timeout `504`) e [`api/goto/call.js`](../api/goto/call.js) (`POST /api/goto/call` autenticado + `hasModuleAccess('prospects')`, registro automático best-effort em `public.prospect_interactions` e métricas `goto.call` / `goto.call_duration_ms`).
    - Adicionado o botão **Ligar via GoTo** ao lado de cada telefone na Folha 2 do Modal de 3 Folhas (Contatos da base e Contatos encontrados) em [`prospect.drawer.js`](../js/modules/prospects/prospect.drawer.js), [`prospects.api.js`](../js/modules/prospects/prospects.api.js) e [`css/prospects.css`](../css/prospects.css), com spinner inline, proteção cross-prospect (`drawerSessionId`), feedback no rodapé e atualização instantânea da timeline na Folha 3.
20. **Discador WebRTC Embarcado GoTo Connect no Navegador (`dde74f4`, 2026-12-16):**
    - Atualizado [`vercel.json`](../vercel.json) (`connect-src` com `wss://*.jive.com wss://*.goto.com`) para sinalização WebSocket em tempo real.
    - Expandidos [`api/_lib/goto.js`](../api/_lib/goto.js) e [`api/goto/webrtc.js`](../api/goto/webrtc.js) (`POST /api/goto/webrtc` com ações `session`, `call`, `hangup` e `log`, mantendo `GOTO_*` e `access_token` 100% isolados no servidor + métricas `goto.webrtc` / `goto.webrtc_duration_ms`).
    - Criado [`js/modules/prospects/call.modal.js`](../js/modules/prospects/call.modal.js) (`RTCPeerConnection` + WebSocket GoTo + áudio direto no fone/microfone do navegador, controles **Mudo** e **Encerrar**, cronômetro `Em ligação · MM:SS` disparado no evento de atendimento e registro automático de duração na timeline da Folha 3).
21. **Autenticação GoTo Connect OAuth 2.0 por Usuário (2026-12-16):**
    - Aplicada migration `20261216213542_create_user_goto_connections_table` criando `public.user_goto_connections` com RLS Zero-Trust (`deny-all` para `anon`/`authenticated`, acesso exclusivo via `SUPABASE_SECRET_KEY`).
    - Refatorado [`api/_lib/goto.js`](../api/_lib/goto.js) para OAuth 2.0 individual (`authorization_code` + `refresh_token` criptografado em repouso via AES-256-GCM/HKDF, `state` assinado por HMAC-SHA256, cache e single-flight lock por `userId`), com novos endpoints [`api/goto/oauth.js`](../api/goto/oauth.js) (`GET`/`POST`/`DELETE`) e [`api/goto/oauth/callback.js`](../api/goto/oauth/callback.js) + [`js/goto-callback.js`](../js/goto-callback.js) + [`css/goto-callback.css`](../css/goto-callback.css) + [`js/modules/prospects/goto.oauth.js`](../js/modules/prospects/goto.oauth.js).
    - Movida a pill **Conectar GoTo / GoTo · Ramal** para o canto superior direito (`.topbar-session`), agrupado o contador da fila junto de **Buscar próximo** e adicionado botão **Conectar GoTo** com rediscagem automática no Modal de Ligação.
22. **Correção de Sinalização WebSocket GoTo no Modal de Ligação (2026-12-17):**
    - Corrigido o parser em [`js/modules/prospects/call.modal.js`](../js/modules/prospects/call.modal.js) (`parseWsCallEvent`) para ler o envelope real do Notification Channel GoTo (`msg.data.type` e `msg.data.content.callId`) nos eventos `ringing`, `answered` (iniciando `Em ligação · MM:SS`) e `ended` (encerrando o modal e registrando duração na timeline).
    - Removido o envio manual de `{"type":"ping"}` no WebSocket que era rejeitado pelo servidor GoTo com HTTP `400` (`REQUEST_DECODING_ERROR`).
23. **Pílula Flutuante Não-Bloqueante de Ligação — Estilo Dynamic Island (2026-12-17):**
    - Substituído o modal bloqueante (`#call-modal-backdrop`) por pílula flutuante não-bloqueante no centro superior ([`#call-dock`](../index.html), [`css/prospects.css`](../css/prospects.css)) com popover anexado apenas para erros/ações (`Conectar GoTo` / `Fechar`).
    - Desacoplado o ciclo de vida da chamada para [`js/modules/prospects/call.dock.js`](../js/modules/prospects/call.dock.js) (instanciado em [`prospects.view.js`](../js/modules/prospects/prospects.view.js)), permitindo navegar nas 3 folhas, anotar na Folha 2, fechar ou trocar de prospect durante a ligação sem interromper áudio, cronômetro ou registro na timeline do `prospectId` original.

---

## 3. O que Está Ativo e Funcionando

- **Auth Gate (Email OTP + Allowlist):** acesso bloqueado por padrão; após autenticar, `resolveDefaultRoute()` redireciona automaticamente para o primeiro módulo liberado em `allowed_modules` (`#prospeccao` → `#configuracoes/usuarios` → `#no-modules-state`).
- **Topbar & Rail Lateral (`80px`, Light-only):**
  - Topbar: exibe o **nome do módulo ativo** à esquerda (`Prospecção` + contador contextual, ou `Configurações`; fallback `Rev` em `#no-modules-state`) e a pill **Conectar GoTo / GoTo · Ramal** + e-mail + `Sair` à direita.
  - Rail topo: medalhão circular com iniciais do usuário autenticado (clique retorna ao primeiro módulo permitido).
  - Rail módulos/rodapé: ícone de telefone (**Prospecção**) e engrenagem `D6` (**Configurações**, `#configuracoes/usuarios`) exibidos dinamicamente conforme `allowed_modules`.
- **Módulo `Prospecção` (`#prospeccao`):**
  - Grid responsivo compacto (`minmax(264px, 1fr)`, até 2 chips + `+N`) humanizando os 12 campos da base corporativa (Title Case, pills de plano, chips de canais de venda e logística, contatos deduplicados com Copiar/WhatsApp/E-mail).
  - Botão principal **Buscar próximo** (com contador numérico da fila integrado dentro do próprio botão e oculto quando zerado/carregando; puxa atomicamente o próximo cliente da fila `public.prospect_queue` na ordem do CSV, pula quem já estiver em `public.prospects` e abre o modal direto) + botão secundário **Nova prospecção** (busca exata por ID ou CNPJ em `public.company_catalog`).
  - **Modal Centralizado Amplo de 3 Folhas + Pílula Flutuante *Dynamic Island* (`#call-dock`):** **Folha 1** (`Dados da importação`), **Folha 2** (`Inserções & Trabalho` com **Ligar via GoTo** por usuário via OAuth 2.0 + WebRTC embarcado na pílula não-bloqueante no centro superior, **Contatos encontrados** adicionais e **Registrar interação** para `WhatsApp`, `Ligação`, `E-mail`, `Reunião` e `Nota`), **Folha 3** (`Histórico` em timeline vertical) e seletor discreto de **Responsável** com salvamento imediato no rodapé.
- **Submódulo `Configurações → Usuários`, `Base de empresas` & `Lista de prospecção` (`#configuracoes/usuarios` · `#configuracoes/base` · `#configuracoes/lista`):**
  - Listagem e CRUD autenticados (`GET/POST/PATCH/DELETE /api/users`) protegidos por JWT + RLS por módulo, com checkboxes de **Módulos de acesso** (`Prospecção`, `Configurações`), coluna **Acesso** e trava anti-auto-remoção de `Configurações`.
  - Importação da base de empresas em lotes (`public.company_catalog` com `186.308` empresas) com **substituição atômica via staging** (`public.company_catalog_staging` + `finalize_company_catalog_import`, mantendo a base online durante o envio e intacta em caso de cancelamento) e importação da lista de prospecção em lotes (`public.prospect_queue`) com substituição da fila pendente anterior.

---

## 4. Limitações Conhecidas & Débitos Técnicos

1. **Integração Google Sheets Descontinuada e Removida do Código:**
   - `api/_lib/sheets.js` e as referências em `.env.example` foram removidos do repositório; resta apenas excluir as variáveis legadas (`GOOGLE_SERVICE_ACCOUNT_JSON`, `GOOGLE_SHEETS_SPREADSHEET_ID`) no painel da Vercel e revogar/excluir a Service Account no Google Cloud Console.
2. **SMTP Customizado & `SUPABASE_SECRET_KEY` Configurados:**
   - `SUPABASE_SECRET_KEY` configurada na Vercel e SMTP customizado da Hostinger ativo no Supabase.
3. **Vercel Deployment Protection (SSO) em `*.vercel.app`:**
   - Os domínios `*.vercel.app` mantêm proteção SSO; `https://rev.revbox.com.br` é público e protegido pelo Auth Gate do Rev.
4. **Ausência de `favicon.ico`:**
   - Gera `404` inofensivo no navegador; fácil de resolver com SVG leve.
5. **Sem Confirmação de Exclusão em Usuários:**
   - Vale adicionar confirmação simples antes de escalar para equipe maior.

---

## 5. Próximos Passos Sugeridos

- [ ] Coletar feedback de uso real no módulo **Prospecção** (novos campos de trabalho, filtros ou ações no cartão/modal).
- [ ] (Opcional/Futuro) Ativar **Google OAuth** no Supabase Dashboard quando quiser oferecer login social além do código por e-mail.
- [ ] Adicionar confirmação antes de excluir um usuário e incluir `favicon` minimalista.
