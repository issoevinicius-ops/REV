# AGENTS.md — Contrato de Trabalho & Diretrizes do Projeto `REV`

Este documento define as regras obrigatórias para qualquer agente de IA (e colaboradores) atuando no repositório **`issoevinicius-ops/REV`**.

---

## 1. Preflight Obrigatório em Toda Nova Sessão

Ao iniciar **qualquer** sessão neste repositório (mesmo diante de um simples *"bom dia"*):

1. Execute a skill **`rev-preflight`** **antes da primeira resposta**.
2. Leia obrigatoriamente:
   - `AGENTS.md` (este arquivo)
   - `docs/PROJECT_STATE.md`
   - `docs/ARCHITECTURE.md`
3. Sincronize a branch `main` (`git status -sb` / `git pull --ff-only origin main`), valide os conectores MCP (**Vercel** e **Supabase**) e faça a auditoria rápida de segurança antes de responder com um resumo objetivo de pré-voo.

---

## 2. Política Estrita de Segurança (Repositório Público — Zero Dados Sensíveis)

O repositório `issoevinicius-ops/REV` é **PÚBLICO** no GitHub. **Nunca** versione nem exponha em commits, código, comentários ou documentação:

- Arquivos `.env`, `.env.local`, `.env.*` (apenas `.env.example` com valores vazios é permitido) ou diretório `.vercel/`.
- Chaves de API ou JWTs do Supabase (`sb_publishable_*`, `sb_secret_*`, tokens `eyJ...`, `service_role`).
- Credenciais GCP / Google Sheets (`GOOGLE_SERVICE_ACCOUNT_*`, chaves privadas RSA `BEGIN PRIVATE KEY`, IDs de planilhas corporativas privadas).
- Credenciais GoTo Connect (`GOTO_CLIENT_ID`, `GOTO_CLIENT_SECRET`, `GOTO_PAT`, `access_token` / `refresh_token`).
- Links de bypass/compartilhamento da Vercel contendo `?_vercel_share=...` ou tokens de autenticação/OIDC.
- E-mails pessoais ou corporativos reais cadastrados no banco de dados (ex.: seeds de usuários reais ficam no Supabase, nunca hardcoded no Git).
- IDs/tokens privados desnecessários que possam ser descobertos dinamicamente via MCP (`list_projects`, `list_teams`).

---

## 3. Decisões de Produto e Design Fechadas (Não Regredir)

As decisões abaixo foram explicitamente definidas pelo Vinicius e devem ser respeitadas em todas as evoluções futuras, salvo mudança explícita de direção:

1. **Estética Apple HIG × Google Material 3:** superfícies limpas, folha principal recuada (`14px` radius, hairline de `1px`), tipografia `Inter` com ajuste óptico, pills tonais sutis (`#E7EFFD` / `#0B57D0`), sem excessos decorativos ou clichês de dashboards genéricos.
2. **Apenas Modo Claro (Light-only):** **não** existe tema escuro e **não** deve ser recriado toggle de luz/tema.
3. **Barra Lateral Fixa (`80px`), sem Retração:**
   - **Sem botão de recolher/expandir** (`⌘B` removido de forma definitiva).
   - **Somente ícones** para os módulos; os nomes aparecem **apenas em tooltip flutuante quando o mouse passa sobre o ícone**.
   - **Sem logo de marca no topo:** no lugar do logo, exibir sempre as **iniciais do usuário** em medalhão circular tonal (sincronizadas dinamicamente com o backend).
   - **Sem nome do usuário fixo no rodapé** e sem toggle de tema.
   - **Ícone de Configurações:** manter a engrenagem geométrica `D6` de 6 dentes (`viewBox="0 0 24 24"`, traço `1.75px`, concêntrica em `(12, 12)`) no rodapé da barra lateral.
4. **Módulo `Configurações → Usuários`:**
   - Clicar na engrenagem chama diretamente o submódulo **Usuários**.
   - O cadastro/edição de usuário contém **Nome**, **Sobrenome**, **Email** e checkboxes de **Módulos de acesso** (`Prospecção`, `Configurações`), com trava visual e server-side contra auto-remoção de `Configurações`.
5. **Cabeçalho do Sistema (Topbar):** exibir o **nome do módulo ativo** à esquerda (`Prospecção`, `Configurações` — acompanhado do contador contextual quando aplicável, sem repetir o título no corpo) e o e-mail do usuário autenticado + botão **`Sair`** à direita.
6. **Espaçamento Rail × Módulo e Densidade de Cards:** manter respiro visível (`10px`) entre o rail lateral (`VR`) e a folha principal `.canvas-sheet`, com cards de Prospecção em densidade compacta (`minmax(264px, 1fr)`, `padding: 12px 14px`, título em 1 linha, até 2 chips + `+N`).

---

## 4. Padrão de Engenharia, Subagentes e Qualidade

- **Design e Iconografia:** sempre que houver refinamento visual relevante ou criação de novos ícones/componentes críticos, delegue a revisão/design para subagentes especialistas em **Apple HIG** e **Google Material 3** antes de implementar.
- **Banco de Dados (Supabase):**
  - Toda alteração de schema deve ser aplicada via Supabase MCP (`apply_migration`), espelhada como arquivo `.sql` em `supabase/migrations/` no Git, seguir boas práticas Postgres (`bigint generated always as identity`, `text`, `timestamptz`, índices e constraints idempotentes), manter **RLS habilitado** e passar por `get_advisors` (`security`).
- **Backend (Vercel Functions):**
  - Manter o runtime padrão **Node.js** (evitar Edge) em `/api/**/*.js`, com região fixada em `gru1` (`vercel.json`) para baixa latência com o Supabase `sa-east-1`.
  - Consumir as credenciais do Supabase exclusivamente via `process.env` no servidor (nunca hardcode no frontend).
  - Instrumentar rotas de negócio com Vercel Custom Metrics (`metric()` de `@vercel/functions`, versão pinada em `package.json`).
- **Deploy & Verificação:**
  - Todo `git push` na branch `main` dispara deploy automático de produção na Vercel.
  - Após cada push, confirmar status `READY` via MCP da Vercel (`list_deployments`).
  - Lembrete: o projeto possui **Deployment Protection (SSO)** ativo em `*.vercel.app`; para inspeção automatizada em navegador, gerar link temporário via `get_access_to_vercel_url` (e nunca versionar esse link).

---

## 5. Regra de Continuidade (Obrigatória ao Final de Cada Entrega)

Antes de encerrar qualquer tarefa ou sessão que altere código, banco ou infraestrutura:

1. Atualize **`docs/PROJECT_STATE.md`** com o último commit, deployment ID, evoluções entregues, limitações atuais e próximos passos.
2. Atualize **`docs/ARCHITECTURE.md`** e **`README.md`** sempre que houver novos módulos, endpoints, tabelas ou mudanças estruturais.
3. Rode auditoria de segurança (`git status`, `git diff`, `git ls-files`) confirmando **Zero Dados Sensíveis** antes do `git push origin main`.
