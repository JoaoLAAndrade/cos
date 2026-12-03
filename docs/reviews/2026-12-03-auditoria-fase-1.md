# Auditoria independente — Fase 1 (commit d95cdff) — 03/12/2026

Escopo: somente leitura. Nenhum arquivo de código nem o banco foi alterado.
Lido: todas as 12 migrations em `supabase/migrations`, todas as Server Actions e rotas de `src/app`, helpers de `src/lib` (auth, supabase, tokens, signing, proposals, change-orders, invoicing, files, money), `CLAUDE.md`, spec, "Foco de revisão" do plano e `docs/reviews/2026-12-02-tarefa-4.md`.
Não verificado (fora do alcance de leitura): configuração do painel Supabase/Vercel, estado real do banco remoto, execução dos testes.

## Veredito

**APROVADO COM RESSALVAS.**

Nenhum vazamento entre empresas foi encontrado. As páginas públicas guardam só o hash do token. O aceite é idempotente e trava no banco. A chave secreta fica só no servidor. O banco recusa pagamento inválido.
Ressalva principal (ALTO-1): os papéis `pm`, `field` e `accounting` já podem ser dados pela tela de Membros, mas o banco e as actions os tratam como owner/admin em quase tudo. **Não adicionar membros com esses papéis antes de corrigir.**

Contagem: CRÍTICO 0 · ALTO 1 · MÉDIO 2 · BAIXO 9.

---

## ALTO

### ALTO-1 — Papéis não restritivos já podem ser atribuídos pela UI
- **Onde:** `src/lib/auth/members.ts:5` e `:10-13` (`assignableRoles` oferece `pm/field/accounting`). Escrita liberada para qualquer membro em: `supabase/migrations/20261202000500_finance.sql:351-357` (invoices insert/update), `:369-375` (invoice_lines), `:383-385` (payments insert); `20261202000300_catalog.sql:189-195` (preços do catálogo); `20261202000200_crm.sql:134-137` (jobs: `status`, `deposit_bp`); `20261202000400_estimates.sql:305-314` (linhas do estimate). Actions sem checagem de papel: `src/app/(app)/jobs/[jobId]/invoices/actions.ts:28` (`createFinalInvoice`), `:160` (`recordPayment`); `src/app/(app)/jobs/actions.ts:45` (`updateJobStatus`); `src/app/(app)/catalog/actions.ts:30,49`.
- **Cenário:** o owner adiciona um funcionário de campo com papel `field`, achando que ele só verá diário de obra. Esse usuário registra um pagamento falso e a fatura vira `paid`. Ele também pode mudar o preço do catálogo ou o `deposit_bp` de um job. Ele pode fazer isso pela UI ou direto pela API REST do Supabase, com o próprio JWT e a chave pública.
- **Correção:** até a Fase 2, restringir `assignableRoles` a `owner/admin`, ou esconder os demais papéis. Antes de liberá-los: criar uma matriz de papéis e trocar `is_member` por `has_role(...)` nas policies de escrita de finanças, catálogo, jobs e estimates. Espelhar a matriz nas actions com `getMembership()` + checagem de papel.

## MÉDIO

### MÉDIO-1 — Cadastro aberto + "Confirm email" desligado = qualquer pessoa cria conta e empresa
- **Onde:** `docs/plans/2026-12-02-fase-0-1.md:41` (confirmação de e-mail desligada); `supabase/migrations/20261202000100_tenancy.sql:130-153` (`create_organization` liberada para qualquer `authenticated`); `src/app/onboarding/actions.ts:10-21`.
- **Cenário:** um estranho chama `POST /auth/v1/signup` com a publishable key, que é pública. A conta nasce confirmada. O estranho entra em `/onboarding`, cria uma empresa e usa o app e o Storage. Não há vazamento entre empresas, porque o RLS segura. Mas o sistema é exclusivo (D13), e um abuso pode esgotar a cota grátis (1 GB Storage / 500 MB DB) e derrubar a Skyrise.
- **Correção:** no painel Supabase, desligar **"Allow new users to sign up"**. O `auth.admin.createUser` continua funcionando. Opcional: restringir `create_organization` a `service_role`, ou recusar quando o usuário já tiver empresa. Não verifiquei o painel. Se o cadastro estiver ligado em produção, este achado sobe para ALTO.

### MÉDIO-2 — O banco aceita valores em dinheiro arbitrários por API direta
- **Onde:** `20261202000500_finance.sql:310-321` (grants de insert/update em `subtotal_cents/tax_cents/total_cents`, `invoice_lines.amount_cents/unit_price_cents`); `20261202000400_estimates.sql:250-259` e `20261202000700_change_orders.sql:392-400` (`price_cents`, `cost_cents` sem relação com `qty × unit_price`).
- **Cenário:** depois do aceite, a fatura de sinal nasce `draft`. Um membro faz `PATCH /rest/v1/invoices?id=eq.X` com outro `total_cents`. O check só exige `total = subtotal + tax`. O cliente recebe um sinal diferente do contrato assinado. A action `updateDraftInvoice` (`invoices/actions.ts:94-106`) só muda datas, então o grant de valores nem é usado pela UI. O mesmo vale para `invoice_lines`, cuja soma não é conferida com o `subtotal_cents`.
- **Correção:** revogar de `authenticated` os grants de update dos valores de `invoices` e `invoice_lines`. Mover a criação da fatura final para um RPC `security definer`, que calcula a partir do budget e do snapshot. Opcional: um trigger que confere `sum(invoice_lines.amount_cents) = subtotal_cents` ao sair de draft.

## BAIXO

### BAIXO-1 — Link público de fatura nunca expira
- **Onde:** `src/app/(app)/jobs/[jobId]/invoices/actions.ts:126` (`token_expires_at: null`).
- **Cenário:** um link vazado mostra para sempre os valores, o endereço do cliente e as instruções de pagamento. Só é revogado por void (que é proibido para o sinal e para faturas com pagamento) ou por um reenvio.
- **Correção:** definir uma validade (ex.: 90 dias após o pagamento total) e um botão "Revogar link" que zere `public_token_hash`.

### BAIXO-2 — Qualquer membro pode "queimar" números de fatura
- **Onde:** `20261202000800_members_logos_bucket.sql:59-91`; grant em `20261202000100_tenancy.sql:221`.
- **Cenário:** um membro chama `rpc('next_document_number', {p_kind:'invoice'})` em loop. A sequência INV ganha buracos, e isso atrapalha a auditoria contábil.
- **Correção:** dar execute só a `service_role`. Os triggers de número já rodam como invoker, então passariam a usar um wrapper `security definer` interno.

### BAIXO-3 — `duplicate_estimate` ainda usa `current_setting('role')`
- **Onde:** `20261202000400_estimates.sql:179`.
- **Cenário:** é o mesmo padrão que a revisão da Tarefa 4 mandou trocar. Só `next_document_number` foi corrigida. Hoje não há falha conhecida, só inconsistência.
- **Correção:** em uma nova migration, trocar por `(select auth.role())`.

### BAIXO-4 — Gerar proposta revoga o link antigo antes de inserir a nova, sem transação
- **Onde:** `src/app/(app)/jobs/[jobId]/proposal/actions.ts:73-90`.
- **Cenário:** o insert falha (snapshot diverge, timeout). O link que o cliente já tinha morre, e nenhum link novo existe.
- **Correção:** fazer revoke + insert em um RPC só (uma transação).

### BAIXO-5 — O snapshot pode divergir das linhas em uma corrida de edição
- **Onde:** `proposal/actions.ts:41-88` e `20261202000600_proposals.sql:87-94`; `change-orders/actions.ts:215-258` e `20261202000700_change_orders.sql:164-171`. O `updated_at` do CO não muda quando uma linha é editada.
- **Cenário:** outra aba edita a descrição ou a quantidade de uma linha, mantendo o mesmo total, entre a leitura e o envio. O banco só compara o subtotal. O cliente assina o snapshot antigo, e o budget é criado com as linhas novas.
- **Correção:** comparar no trigger o hash das linhas (descrição, qtd, unidade, preço), não só o subtotal. Outra opção: travar as linhas `for share` dentro de um RPC que também monta o snapshot.

### BAIXO-6 — `createExpense` apaga um arquivo arbitrário quando o insert falha
- **Onde:** `src/app/(app)/jobs/[jobId]/expenses/actions.ts:34-35` → `src/lib/files/server.ts:16-21`.
- **Cenário:** um admin, ou o autor do arquivo, chama a action com um `receiptFileId` que é uma foto de diário de outro job. A FK recusa, porque o job é diferente, e a limpeza apaga o registro e o objeto da foto.
- **Correção:** só remover se o arquivo for do mesmo `job_id`, tiver `daily_log_id is null`, não estiver ligado a nenhuma despesa e tiver sido criado pelo próprio usuário há poucos minutos.

### BAIXO-7 — Qualquer membro apaga objetos "órfãos" do bucket `job-files`
- **Onde:** `20261202001100_expenses_files.sql:127-133`.
- **Cenário:** entre o upload e o insert em `files` (`src/lib/files/upload.ts:35-49`), outro membro apaga o objeto. O registro passa a apontar para um arquivo inexistente.
- **Correção:** limitar o delete ao dono do objeto (`owner_id = auth.uid()`) ou a owner/admin.

### BAIXO-8 — O IP da trilha de assinatura vem do primeiro valor de `x-forwarded-for`
- **Onde:** `src/lib/proposals/rules.ts:90`, `src/lib/signing/server.ts:91`.
- **Cenário:** na Vercel o cabeçalho é reescrito pela borda. Fora dela (ou atrás de outro proxy), o visitante forja o IP gravado na prova ESIGN.
- **Correção:** preferir `x-vercel-forwarded-for` / `x-real-ip`, e documentar a dependência da Vercel.

### BAIXO-9 — O banco permite apagar a fatura de sinal em draft, e o app proíbe anular
- **Onde:** `20261202000500_finance.sql:359-364` × `invoices/actions.ts:145`.
- **Cenário:** um owner/admin apaga o sinal via API. `createFinalInvoice` passa a responder `noDeposit` para sempre, e o contrato não pode mais ser faturado pelo app.
- **Correção:** na policy de delete, excluir `kind = 'deposit'` (e `change_order`).

---

## O que foi conferido e está correto
- **Isolamento:** todas as tabelas têm `organization_id`, RLS ligado, grants por coluna e FKs compostas `(organization_id, id)`, que impedem ligar um registro a outra empresa. `is_member`/`has_role` são `security definer` com `search_path=''`. As funções `private` não têm execute público. Storage: os buckets são privados, `path_org` usa a 1ª pasta, e `signatures`/`documents` só aceitam escrita pelo service role. O `logo_path` tem check de pasta própria.
- **Servidor:** a empresa ativa vem do cookie validado contra `memberships` (`pick-org.ts`). Todo uso da chave admin vem depois de `getMembership` + `canManageCompany`, ou da validação do token, e sempre filtra por `orgId` do servidor. `getUser()` consulta o servidor de Auth.
- **Links públicos:** token de 256 bits, só o SHA-256 vai para o banco. Inválido, revogado e expirado têm a mesma resposta. `accept_*`/`decline_*` só existem para `service_role`, com lock job→documento, `already_accepted` idempotente e `unique(document_type, document_id)` em `signatures`. Expiração checada com `now()` do banco. O snapshot copia campos por nome, sem custo, markup ou ids. O PDF sai com `no-store` + `noindex`.
- **Segredos:** `admin.ts` tem `server-only`. Nenhum componente `"use client"` importa admin, tokens ou `process.env`. `.env*` está no `.gitignore`, e o histórico do git só tem `.env.example` vazio. Nenhuma chave aparece no repositório. Os logs não imprimem tokens nem chaves.
- **Dinheiro:** valores em centavos `bigint`. `divHalfUp` em BigInt é igual ao `round()` numeric do SQL. `amount_cents > 0`, `paid_cents between 0 and total_cents`, excesso recusado sob lock, e fatura void recusa pagamento.
