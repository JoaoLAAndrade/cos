# 03 — Engenharia reversa do JobTread → C.O.S

## Regras desta engenharia reversa (proteção legal)

- Estudamos só o que é **público**: site, página de features, central de ajuda, vídeos no YouTube, reviews.
- **Não** criamos conta no JobTread (não tem trial grátis; e os termos de uso podem proibir usar a conta para criar concorrente).
- **Não** copiamos código, textos, logo, telas ou nome. Recriamos a **função** do nosso jeito.

---

## 1. A ideia central: tudo gira em torno do "JOB" (a obra)

O segredo do JobTread é que **o orçamento vira o orçamento de custos da obra, que vira as compras, que viram as faturas, que viram o relatório de lucro**. Você digita o número uma vez só.

```
 LEAD ──► CLIENTE ──► JOB
                       │
   Catálogo de custos ─┼─► ESTIMATE (orçamento) ──► PROPOSTA + assinatura
                       │                                   │ (cliente aprova)
                       │                                   ▼
                       ├─► BUDGET (orçamento aprovado vira meta de custo)
                       │        │
                       │        ├─► PO / WORK ORDER ──► sub/fornecedor ──► BILL (conta a pagar)
                       │        ├─► TIME ENTRIES (horas da equipe = custo de mão de obra)
                       │        └─► CHANGE ORDER (assinado) ──► aumenta budget + fatura
                       │
                       ├─► INVOICES (depósito, etapas, AIA) ──► PAYMENTS
                       ├─► SCHEDULE / TASKS / DAILY LOGS / FOTOS
                       └─► JOB COSTING: previsto x real = LUCRO DA OBRA
                                   └─► WARRANTY (garantia depois de entregue)
```

## 2. Mapa de módulos (o que o JobTread tem) e nossa prioridade

| Grupo | Módulo | O que faz | Fase |
|---|---|---|---|
| Vendas | CRM (clientes, leads, subs, fornecedores) | Cadastro único de todos os contatos | **1** |
| | Cost Catalog | Itens salvos com custo, unidade e markup (ex.: "LVP install – sq ft – $1.75 custo / $3.50 preço") | **1** |
| | Estimating + Takeoff por fórmula | Orçamento com quantidades calculadas (área × perda %) | **1** |
| | Proposta + e-signature | PDF bonito + cliente assina online | **1** |
| | Bid Requests | Pedir preço para subs e converter em PO | 2 |
| | Lead forms do site | Formulário do site cai direto no CRM | 3 |
| Obra | Tasks & Schedule | Tarefas com data, cronograma | 2 |
| | Daily Logs + Fotos/Arquivos | Diário da obra com fotos | **1** |
| | Time Tracking | Equipe bate ponto no celular (GPS) | 2 |
| | Forms | Checklists (inspeção, entrega) | 3 |
| | Portal de sub/fornecedor | Sub vê PO, aceita, manda bill | 2 |
| | Workflows (automação) | "Se proposta aprovada → criar tarefas X" | 3 |
| Finanças | Budget | Estimate aprovado vira budget | **1** |
| | Change Orders | Mudança assinada → budget + fatura | **1** |
| | Job Costing | Previsto x real por obra | **1** |
| | POs & Work Orders | Ordem de compra / serviço | 2 |
| | Bills (contas a pagar) | Conta do fornecedor ligada ao PO | 2 |
| | Invoices + Payments | Fatura (depósito/etapa) e registro de pagamento | **1** |
| | AIA G702/G703 | Cobrança padrão AIA | 4 |
| | Dashboards | KPIs da empresa | 2 |
| Cliente | Customer Portal | Cliente vê progresso, documentos, faturas | 3 |
| | Selections & Allowances | Cliente escolhe acabamentos dentro de verba | 3 |
| | Pagamento online | Cartão/ACH via Stripe (**tem taxa → precisa sua autorização**) | 3 |
| | Warranty | Garantia e chamados pós-obra | 3 |
| EUA/GA (extra nosso) | Lien waivers GA, W-9/1099, COI com alerta | **Diferencial** — o JobTread não destaca isso | 2 |
| Integrações | QuickBooks Online, Home Depot, Gusto, Zapier | | 4 |
| IA | Assistente (gerar orçamento a partir de foto/medida, etc.) | | 4 |

## 3. Modelo de dados (tabelas principais)

Toda tabela tem `organization_id` (qual empresa é dona) + regra de segurança RLS → assim o mesmo app atende várias empresas (SaaS) desde o dia 1.

| Tabela | Campos principais |
|---|---|
| organizations | nome, endereço, logo, licença, fuso, numeração de docs |
| users / memberships | pessoa, empresa, papel (owner, admin, PM, field, accounting) |
| contacts | tipo (lead, customer, sub, vendor), nome, empresa, email, phone, endereço, W-9 recebido?, COI vencimento |
| jobs | cliente, endereço da obra, status (lead → estimating → sold → in progress → complete → warranty), datas |
| cost_codes | código e nome (ex.: 09-650 Resilient Flooring) |
| catalog_items | nome, cost_type (labor/material/sub/equipment/other), unidade, custo, markup %, cost_code |
| estimates / estimate_lines | job, versão, status; linha: item, quantidade, fórmula, custo, preço, grupo |
| proposals / signatures | PDF gerado, link público, assinatura (nome, data/hora, IP, hash do documento) |
| budgets / budget_lines | gerado a partir do estimate aprovado |
| change_orders / co_lines | descrição, valor, status, assinatura |
| purchase_orders / po_lines | fornecedor/sub, itens, status |
| bills | fornecedor, PO, valor, vencimento, pago? |
| time_entries | pessoa, job, entrada/saída, GPS, custo/hora |
| invoices / invoice_lines | tipo (deposit, progress, final, change order), valor, vencimento, status |
| payments | fatura, valor, método (check, Zelle, ACH, card), data |
| daily_logs / files | job, texto, fotos, quem, quando |
| lien_waivers | job, tipo (interim/final GA), valor, through date, PDF |
| tasks | job, responsável, data, status |

**Regras técnicas:** dinheiro em **centavos (inteiro)** para nunca dar erro de arredondamento; datas no fuso America/New_York; unidades sq ft / lin ft / each.

## 4. Stack (tudo no plano gratuito — mesma linha do Purple Cleaning App)

- **Next.js + TypeScript** (site/app) → hospedado na **Vercel** (grátis)
- **Supabase** (banco Postgres, login, armazenamento de fotos, segurança RLS) (grátis)
- **Tailwind + shadcn/ui** (visual)
- **PWA** no lugar de app nativo: funciona no celular como app, sem pagar Apple (US$ 99/ano) nem Google
- PDF gerado no próprio app (propostas, faturas, lien waivers)
- Atenção: o plano gratuito do Supabase tem limite de armazenamento → **comprimir fotos** antes de subir

## 5. Fases

**Status (03/12/2026): Fases 1 e 2 concluídas.** Detalhes e pendências antes do uso real: `docs/STATUS.md`.

| Fase | Entrega | Resultado para você |
|---|---|---|
| **0** | Projeto criado, login, empresas, usuários, papéis | Base segura |
| **1 — MVP "do orçamento ao dinheiro"** | CRM, catálogo, estimate, proposta PDF + assinatura, job, budget, change order, invoice, payment, job costing, daily log/fotos | Já dá para usar na Skyrise |
| **2 — Campo e subs** | Cronograma, tarefas, ponto com GPS, POs, bills, portal do sub, COI/W-9/1099, **lien waivers GA**, dashboard | Controle de equipe e subs |
| **3 — Cliente** | Portal do cliente, selections, pagamento online (Stripe — autorização), warranty, mensagens, forms | Experiência premium |
| **4 — SaaS** | Cobrança de assinantes, onboarding, QuickBooks, AIA, RFIs/submittals/punch list, IA | Vender para outras empresas |

### Backlog atual

Aberto: ver "Backlog" em `docs/STATUS.md` (auditoria da Fase 2: `docs/reviews/2026-12-04-auditoria-fase-2.md`).

### Backlog da Fase 1, resolvido na Fase 2 (auditoria `docs/reviews/2026-12-03-auditoria-fase-1.md`)

- **Matriz de papéis (ALTO-1):** hoje só owner/admin podem ser atribuídos. Antes de liberar pm/field/accounting: criar a matriz, trocar `is_member` por `has_role(...)` nas policies de escrita (finanças, catálogo, jobs, estimates) e no RPC `create_final_invoice`, e espelhar a mesma regra nas actions.
- **BAIXO-1:** link público de fatura nunca expira → dar validade (ex.: 90 dias após pagamento total) e botão "Revogar link".
- **BAIXO-4:** gerar proposta revoga o link antigo antes de inserir o novo → fazer os dois num RPC só (uma transação).
- **BAIXO-5:** snapshot de proposta/change order pode divergir das linhas em edição simultânea → comparar hash das linhas no banco, não só o subtotal.
- **Teste instável:** `tests/e2e/settings.spec.ts:42` (owner adiciona sócio) falhou 1 vez na suíte completa de 03/12 com "Something went wrong"; depois passou 5/5 isolado e 30/30 na suíte. Causa não identificada; `addMember` agora registra o erro no log do servidor.
- **BAIXO-8:** IP da assinatura vem do primeiro `x-forwarded-for` → preferir `x-vercel-forwarded-for` / `x-real-ip` e documentar a dependência da Vercel.

## 6. Decisões registradas

| # | Decisão | Status |
|---|---|---|
| D1 | Planta-base = JobTread (não Procore) | ✅ tomada |
| D2 | Stack Next.js + Supabase + Vercel, só planos gratuitos | ✅ proposta (igual ao Purple Cleaning) |
| D3 | PWA em vez de app nativo | ✅ proposta |
| D4 | Multiempresa (SaaS) desde o dia 1 | ✅ proposta |
| D5 | Nenhum gasto sem autorização expressa do Joao | ✅ regra |
| D6 | Interface bilíngue: inglês + português (troca por usuário; documentos do cliente em inglês por padrão) | ✅ tomada |
| D7 | Primeiro usuário real = Skyrise Construction (GA) | ✅ tomada |
| D8 | Supabase do C.O.S em conta grátis NOVA (email da Skyrise); nada pausado | ✅ tomada |
| D9 | Fase 1 só para os 2 sócios; envio por link + PDF (sem serviço de email) | ✅ tomada |
| D10 | Sales tax: desligado por padrão; quando ligado, proporcional no depósito | ✅ tomada (coordenador — Joao pode mudar) |
| D11 | Preços do catálogo são exemplos "EDIT ·" — Joao precisa colocar os reais | ❗ pendente |
| D12 | Vercel Hobby (grátis) SÓ para testes com cos-dev e dados falsos — Hobby proíbe uso comercial. Antes do uso real da Skyrise: decidir Vercel Pro (US$ 20/mês, com autorização do Joao) ou migrar | ✅ tomada (02/12) |
| D13 | C.O.S passa a ser app interno EXCLUSIVO da Skyrise (não será vendido como SaaS). Fase 4 "SaaS" cancelada; multiempresa já pronto permanece. Atenção: isso NÃO libera o Vercel Hobby — uso interno de empresa com fins lucrativos ainda é "comercial" para a Vercel (ver D12) | ✅ tomada (02/12) |
| D14 | Estimate: a % de perda (waste) vale por padrão só para MATERIAL; mão de obra (labor), sub e demais usam a área real, sem perda (cômodo de 300 sq ft + 5% → material sobre 315, labor sobre 300). Cada linha pode ser mudada à mão | ✅ tomada (coordenador, 02/12) |
| D15 | Fotos (Daily Logs e recibo de Despesas): dois botões lado a lado, "Tirar foto" (abre a câmera) e "Escolher foto" (galeria; no daily log aceita várias, no recibo aceita PDF) | ✅ tomada (Joao, 03/12) |
| D16 | Home bonita + Dashboard visual (Task 23b da Fase 2), pedido do Joao em 03/12 | ✅ tomada |
| D17 | Ponto só para controle de horas e dias; sem custo de mão de obra | ✅ tomada (Joao, 03/12) |
| D18 | GPS gravado só na entrada e na saída; nunca bloqueia o ponto | ✅ tomada (Joao, 03/12) |
| D19 | Portal do sub/fornecedor por link de contato, 30 dias, revogável, sem senha | ✅ tomada (Joao, 03/12) |
| D20 | Lien waivers da Geórgia nos dois sentidos, texto de O.C.G.A. § 44-14-366 (versão 2021) | ✅ tomada (Joao, 03/12) |
| D21 | Sub sem W-9 aceito ou sem COI de responsabilidade geral válido não é pago; 1099 = só relatório | ✅ tomada (Joao, 03/12) |
| D22 | Matriz de 5 papéis da spec da Fase 2 §6 (lá chamada D16) | ✅ tomada |
| D23 | Pagamento a sub não tem data futura e exige documentos válidos no dia do registro, sem exceção nem para owner | ✅ tomada (coordenador, 03/12 — Joao pode mudar) |

## 7. Primeiro prompt para o Claude Code (copiar e colar)

Antes: no Claude Code digite `/model opus` (planejamento). Depois do plano aprovado, `/model sonnet` para programar.

```
Leia CLAUDE.md e docs/03-ENGENHARIA-REVERSA.md.
Objetivo: planejar a FASE 0 e a FASE 1 do C.O.S.
Use a skill de brainstorming e depois a de writing-plans.
Restrições: só planos gratuitos; nada pago; multiempresa com RLS desde o início; dinheiro em centavos.
Entrega: um plano em docs/plans/ dividido em tarefas pequenas (cada uma cabe em 1 sessão).
Não escreva código ainda. Me faça no máximo 5 perguntas, em português simples.
```
