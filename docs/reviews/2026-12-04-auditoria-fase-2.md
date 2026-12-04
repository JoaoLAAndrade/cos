# Auditoria independente — Fase 2 (C.O.S)

- Data: 04/12/2026 · Auditor: Claude (não escreveu o código) · Modo: somente leitura (nenhum código ou banco alterado)
- Escopo: commits 53d2cbf..82cf459 (inclui `git diff e65afe1..HEAD`). Foco: matriz de papéis, portal do sub, dinheiro, dados fiscais, ponto/GPS, lien waivers.
- Método: leitura dirigida das migrations `20261204000100`…`001200`, `src/lib/portal/*`, `src/lib/tax/*`, `src/lib/lien-waivers/*`, ações de bills/waivers/time, rotas de PDF/CSV, `permissions.ts` e spec §6–§8. Testes não foram executados nem lidos.

## Veredito

**APROVADO COM RESSALVA.** Nenhum achado CRÍTICO. Há **1 ALTO** (brecha no bloqueio de pagamento por COI vencido) que deve ser corrigido antes do aceite. Os 2 MÉDIOS podem entrar no aceite com plano de correção; os BAIXOS são melhorias.

| Severidade | Qtde |
|---|---|
| CRÍTICO | 0 |
| ALTO | 1 |
| MÉDIO | 2 |
| BAIXO | 8 |

## Achados

### ALTO-1 — Pagamento retroativo burla o bloqueio por COI vencido
- **Onde:** `supabase/migrations/20261204000900_bills.sql:197` (`sub_payable_on(v_bill.contact_id, new.paid_on)`); `src/lib/validation/bill.ts:23` (`paidOn: z.iso.date()` sem limite); `src/app/(app)/bills/actions.ts:130`.
- **Cenário:** o COI de responsabilidade geral do sub venceu em 30/11. Hoje (04/12) alguém de accounting registra o pagamento com `paid_on = 25/11`. O banco checa o COI só na data digitada e aceita. O mesmo vale por API direta (`insert` em `bill_payments`). Também não há limite para data futura.
- **Correção:** no trigger `check_bill_payment`, recusar `paid_on` maior que a data de hoje (fuso America/New_York) e checar o COI em `greatest(paid_on, hoje NY)`, ou seja, exigir COI válido também na data em que o pagamento é registrado. Se precisar lançar pagamento antigo de verdade, criar exceção explícita só para owner, com motivo gravado. Espelhar a regra em `parseBillPaymentForm` e adicionar teste de banco.

### MÉDIO-1 — Pagamento a sub com waiver pedido não pode mais ser apagado
- **Onde:** `20261204001200_lien_waivers.sql:82` (FK `bill_payment_id` sem `on delete`); `:299-304` (delete só de `draft`); `bills.sql:325` (`bill_payments_delete`); `bills/actions.ts:135` (todo pagamento cria waiver `requested`).
- **Cenário:** owner digita um pagamento errado. O app já criou o waiver `requested`, que não pode ser apagado (só `draft`) e, mesmo anulado (`void`), ainda aponta para o pagamento. O `delete` do pagamento falha por FK. Isso contradiz a regra "pagamento errado é apagado e digitado de novo" e deixa `paid_cents`/status do bill e o relatório 1099 errados para sempre.
- **Correção:** permitir que owner/admin apaguem o waiver incoming `requested` ou `void` sem assinatura (nunca `signed`), ou fazer o delete do pagamento anular e desligar o waiver numa RPC atômica. Waiver `signed` continua bloqueando o delete (correto).

### MÉDIO-2 — Valor do lien waiver editável por API, sem ligação com o pagamento
- **Onde:** `20261204001200_lien_waivers.sql:262-265` (grant `update (… amount_cents …)`); `:102-130` (`require_waiver_payment` só roda no insert e não compara valores).
- **Cenário:** accounting faz `update lien_waivers set amount_cents = …` num waiver incoming `requested` (ou outgoing `draft`). O valor fica diferente do `bill_payments.amount_cents`/`payments.amount_cents`. O sub assina abrindo mão de um valor que não recebeu, ou a empresa recebe um waiver menor que o pago (fica exposta a lien). A checagem `seen` só garante que o sub viu o valor; ela não garante que o valor é o certo.
- **Correção:** tirar `amount_cents` do grant de update. Se houver motivo para editar, validar no trigger: incoming deve ser igual ao pagamento; outgoing deve ser menor ou igual ao pagamento/total pago. Confirmar a intenção no spec §7.7.

### BAIXO-1 — PM corrige o próprio ponto
- **Onde:** `20261204000600_time_entries.sql:131`.
- **Cenário:** um PM usa `edit_time_entry` no próprio registro (ou no de owner/admin) e muda as próprias horas com um motivo qualquer. O spec permite que PM corrija, mas não há separação de função.
- **Correção:** recusar `v_entry.user_id = auth.uid()` para quem não é owner/admin. Opcional: mostrar no relatório quem editou.

### BAIXO-2 — Limite de upload do portal ainda cabe para estourar o Storage grátis
- **Onde:** `20261204001100_portal_uploads.sql:8` (20 por dia); `src/lib/portal/rules.ts:9` (4 MB).
- **Cenário:** um link vazado envia 20 × 4 MB = 80 MB por dia. Em cerca de 13 dias ocupa o 1 GB do plano grátis (o link dura 30 dias). Nenhum alerta avisa.
- **Correção:** somar também um teto de bytes por link e por empresa por dia (ex.: 25 MB), ou um teto total por link. Mostrar o uso no painel.

### BAIXO-3 — Imagens de assinatura do portal fora do limite de upload
- **Onde:** `src/lib/portal/server.ts:92-93` e `:102`; `src/lib/portal/waivers.ts:56-57` e `:84`.
- **Cenário:** o PNG (até cerca de 500 KB) é gravado antes da RPC e não conta em `portal_upload_allowed`. Se a RPC der erro, o arquivo fica. O abuso é limitado (a PO precisa estar `sent` e o waiver `requested`), mas sobram órfãos.
- **Correção:** contar a assinatura em `portal_upload_allowed`, ou limpar órfãos de `signatures` sem linha em `signatures` periodicamente.

### BAIXO-4 — "Scan" do waiver em papel aceita qualquer arquivo da obra
- **Onde:** `src/app/(app)/jobs/[jobId]/waivers/actions.ts:214-218`; policy `lien_waivers_update` (`:297`).
- **Cenário:** accounting anexa o PDF de um bill ou um recibo da mesma obra como "waiver assinado" e o waiver vira `signed` para sempre.
- **Correção:** exigir arquivo enviado pelo próprio usuário nos últimos minutos, como em `discard_receipt`, e que não esteja ligado a bill ou despesa.

### BAIXO-5 — Mudar sub → vendor tira o bloqueio, sem registro
- **Onde:** `20261204000900_bills.sql:246-257`.
- **Cenário:** owner/admin/accounting muda o tipo do contato para `vendor`, paga sem COI e depois volta para `sub`. O sub também some do relatório 1099 enquanto for vendor (`src/lib/tax/server.ts:31`).
- **Correção:** gravar quem mudou o tipo e quando (auditoria), ou recusar a mudança quando houver bill aberto.

### BAIXO-6 — GPS vem do aparelho e é visto por accounting
- **Onde:** `src/app/(app)/time/actions.ts:16`; policy `time_entries_select` (`time_entries.sql:167-175`).
- **Cenário:** a latitude e a longitude são as que o navegador manda (dá para falsificar). Accounting vê a localização de todos. Isso está conforme o spec ("ver todos": accounting L), mas é mais do que a função precisa.
- **Correção:** opcional: mostrar a localização só para owner/admin/pm, por exemplo com uma view sem `*_lat/*_lng` para accounting. Documentar que o GPS é indicativo.

### BAIXO-7 — PM lê todas as colunas do COI
- **Onde:** `20261204000700_compliance.sql:205`.
- **Cenário:** a matriz diz "COI: PM L (status e validade)", mas o RLS entrega seguradora, número da apólice e `limit_cents`. Não há dado fiscal nem lucro, então o risco é baixo.
- **Correção:** aceitar e atualizar o spec, ou expor ao PM uma view só com status e validade.

### BAIXO-8 — Token do portal no caminho da URL
- **Onde:** `src/app/v/[token]/…`.
- **Cenário:** a URL `/v/<token>` aparece nos logs da Vercel e no histórico do navegador. O `no-referrer` e o `noindex` já estão aplicados (`v/[token]/page.tsx:25`).
- **Correção:** aceitável para o plano grátis. Se quiser endurecer: trocar o token por um cookie de sessão curta na primeira visita e redirecionar para uma URL sem o token.

## Verificado e OK (sem achado)

1. **Matriz de papéis:** `permissions.ts` bate com o spec §6. O RLS de bills, bill_payments, purchase_orders, compliance, lien_waivers, time_entries e tasks usa os mesmos papéis. As RPCs SECURITY DEFINER (`job_cost_budget`, `catalog_cost_items`, `clock_*`, `send_purchase_order`, `sign_outgoing_waiver`, triggers de bill e waiver) checam o papel. O PM vê custo sem preço (`job_cost_budget`, `catalog_items` fechado para ele), não vê budget, proposta nem fatura, e o lucro do painel é só owner/admin. Field fica sem dinheiro: não lê bills, POs, despesas, recibos nem compliance; o painel exige `costing.cost` e o "Hoje" esconde bills.
2. **Portal:** o token tem 256 bits e só o SHA-256 é gravado (o hash não pode ser selecionado). O link expira em 30 dias, pode ser revogado e um novo revoga o anterior. `resolve_portal_link` e `sign_incoming_waiver` só rodam via service_role. Toda consulta filtra por `orgId` + `contactId` vindos do token. O tipo do arquivo é verificado pelos primeiros bytes (PDF/JPG/PNG), há limite de 4 MB, o nome é gerado (UUID), a pasta vem do token, o limite é 20 por dia por link e o bucket `compliance` é privado. O contato que deixa de ser sub ou vendor perde o acesso.
3. **Dinheiro:** tudo em centavos (`bigint`). `amount_cents` do bill é imutável (`guard_bill`). `paid_cents`, status e aprovação ficam fora do grant e são mantidos pelo banco. Pagamento não pode ser editado. Há trava `for update` contra pagamento duplo e checagem de saldo. O bloqueio W-9/COI está no trigger para qualquer papel (exceto o ALTO-1).
4. **Fiscal:** não existe coluna de TIN completo; a regex recusa SSN/EIN digitado em nome, razão social e motivo. A tela e o CSV mostram só os últimos 4 (`maskedTin`). O 1099 (página e CSV) exige `report1099.read` (owner/admin/accounting), lê como o usuário (RLS), o CSV tem `no-store` e proteção contra fórmula (`csvCell`).
5. **Ponto:** não há grant de insert/update em `time_entries`. `clock_in`/`clock_out` usam `auth.uid()`, então ninguém bate o ponto de outra pessoa. Field só vê o próprio ponto. A hora vem do relógio do banco.
6. **Lien waivers:** títulos, corpo, parágrafos interim/final, bloco de assinatura e NOTICE em `src/lib/lien-waivers/ga-forms.ts` conferem palavra por palavra com `docs/reviews/lien-waiver-GA-referencia.md` (inclusive o título interim sem o "INTERIM" inicial). O PDF usa fonte de 12 pt (`lien-waiver-pdf.tsx:9`), um waiver `signed`/`void` nunca muda e o hash do texto vai junto da assinatura. Ressalva do próprio documento de referência: pedir revisão de advogado sobre emendas após 2021.
