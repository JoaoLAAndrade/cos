# C.O.S Fase 2 "Campo e subs" — Design

Data: 03/12/2026. Autor: Claude (planejador). Respostas de negócio: Joao, via coordenador (03/12).
Base: Fase 1 concluída (`docs/STATUS.md`), auditoria `docs/reviews/2026-12-03-auditoria-fase-1.md`, decisões D1–D15 (`docs/03-ENGENHARIA-REVERSA.md` §6), ledger `.superpowers/sdd/2026-12-02-fase-0-1/progress.md`.

## 1. Intenção e porquê

A Skyrise quer pôr a equipe e os subs dentro do C.O.S. Hoje só os 2 sócios (owner/admin) usam o app. A Fase 2 dá:
- controle da equipe de campo (tarefas, cronograma, ponto com local);
- controle dos subs e fornecedores (PO, contas a pagar, documentos fiscais e de seguro);
- proteção jurídica na Geórgia (lien waivers nos dois sentidos, pagamento bloqueado sem COI/W-9);
- visão da empresa num painel.

Nada disso pode ser liberado antes de uma **matriz de papéis** real. Hoje o banco trata qualquer membro como dono em quase tudo (auditoria ALTO-1). Por isso a matriz vem primeiro.

## 2. Respostas do Joao (03/12) — valem como regra

| # | Tema | Decisão |
|---|---|---|
| R1 | Ponto | A equipe recebe por **diária ou salário fixo**. O ponto é só **controle** (horas e dias por pessoa e por obra). **Não** calcula custo de mão de obra; o custo continua entrando como despesa. |
| R2 | GPS | Só **gravar** o local na entrada e na saída. **Não** bloquear o ponto. |
| R3 | Portal do sub/fornecedor | **Link seguro sem senha**, no padrão da proposta: só o hash do token no banco, expira, pode ser revogado, página sem nada interno. Lá ele vê/aceita PO, manda bill, envia COI e W-9 e assina lien waiver. |
| R4 | Papéis | **PM vê só custo** (orçamento de custo e gastos), sem preço de venda, lucro ou margem. **Field não vê nenhum valor em dinheiro.** **Accounting** registra pagamentos e aprova bills. |
| R5 | Lien waivers GA | **Nos dois sentidos:** coletar dos subs quando a Skyrise paga; gerar para entregar ao cliente/builder quando a Skyrise recebe. |
| R6 | COI/W-9/1099 | COI vencido ou W-9 ausente **bloqueia** o pagamento ao sub. 1099: o app **só gera o relatório anual por sub**; o contador envia ao IRS. |

## 3. Objetivos, não-objetivos, anti-objetivos

**Objetivos**
1. Matriz de papéis owner/admin/pm/field/accounting aplicada no **banco (RLS/RPC)**, nas **actions** e nas **telas**, com um teste que prova a matriz.
2. Tarefas e cronograma por obra; "Minha semana" para quem é de campo.
3. Ponto no celular com local de entrada/saída; relatório de horas e dias.
4. PO e work order para sub/fornecedor; bills (contas a pagar) com aprovação e pagamento; custo da obra passa a somar bills.
5. Portal do sub/fornecedor por link.
6. W-9 e COI por contato, com alerta de vencimento e bloqueio de pagamento; relatório 1099-NEC anual.
7. Lien waivers GA (interim e final), com o texto da lei, nos dois sentidos, em PDF.
8. Painel (dashboard) da empresa, por papel.
9. Backlog técnico da Fase 1: BAIXO-1, BAIXO-4, BAIXO-5, BAIXO-8 e o teste instável de membro.

**Não-objetivos (ficam para depois)**
- Folha de pagamento ou custo de mão de obra a partir do ponto (R1).
- Bloquear o ponto por distância, geocerca ou rastreio em segundo plano (R2; PWA nem consegue).
- Gantt com arrastar, dependências entre tarefas ou modelos de cronograma.
- Envio de e-mail/SMS (D9 segue valendo): links são copiados e mandados à mão.
- E-file de 1099 no IRS, ou guardar o TIN completo (SSN/EIN) no banco.
- Bid requests (cotação com vários subs), cobrança de retenção (retainage) e AIA.
- Affidavit of nonpayment (é o sub que o registra no condado, não a Skyrise).

**Anti-objetivos (seria falha mesmo funcionando)**
- Um PM ou field ver preço de venda, margem ou lucro, **inclusive pela API REST direta** com o próprio login.
- Um link de portal mostrar dados de outro sub, de outra obra sem PO dele, ou qualquer custo interno/markup.
- Pagar um sub com COI vencido ou sem W-9 porque a regra só existia na tela.
- Um lien waiver com texto diferente do da lei, ou sem o NOTICE.
- Gastar dinheiro: nada de API paga (mapas, geocodificação, SMS, e-mail, assinatura eletrônica de terceiros).

## 4. Restrições (herdadas)

App exclusivo da Skyrise (D13); multiempresa fica (toda tabela com `organization_id` + RLS + FKs compostas `(organization_id, id)`). Só planos gratuitos. Bilíngue EN/PT-BR; documentos de cliente e de sub em EN por padrão. Mobile-first (390 px). Dinheiro em centavos `bigint`. Fuso America/New_York; formatos EUA. Migrations novas, nunca editar as antigas; aplicar no cos-dev com `npx supabase db push --remote`. cos-prod continua sem push (D12).

## 5. Abordagens consideradas

### 5.1 Como esconder preço do PM e dinheiro do field
- **A. Linha inteira por papel + RPCs só de custo (ESCOLHIDA).** Tabelas "de venda" (estimates, proposals, change orders, invoices, payments, budgets com contrato) ficam legíveis só por owner/admin/accounting. Tabelas mistas (budget_lines, catalog_items) também. O PM recebe os dados de custo por funções `security definer` que devolvem **só colunas de custo** e checam o papel. Prós: seguro também pela API; quase não mexe nas telas atuais. Contras: o PM lê custo por RPC, não pela tabela.
- **B. Separar colunas de custo e de preço em tabelas novas.** Seguro, mas é refatorar toda a Fase 1. Caro demais.
- **C. Só esconder na tela.** Barato, mas viola o anti-objetivo (o PM leria tudo pela API). Rejeitada.

### 5.2 Login do sub/fornecedor
- **A. Um link por contato, com validade (ESCOLHIDA, R3).** O token dá acesso ao "portal" daquele contato: POs dele, bills, COI/W-9, waivers e tarefas dele. Validade de 30 dias, botão "Revogar" e "Gerar novo link".
- B. Um link por documento: muitos links para o sub guardar; o W-9/COI não teria onde ficar.
- C. Conta com senha: R3 recusou; exigiria e-mail.

### 5.3 Onde a matriz mora
- **A. Uma tabela de capacidades em TypeScript + o mesmo conteúdo nas policies SQL, com um teste de banco que percorre a matriz para cada papel (ESCOLHIDA).** O teste falha se o banco e a lib divergirem.
- B. Matriz numa tabela do banco lida pelas policies: mais flexível, mas mais lenta e difícil de auditar. Não precisamos editar papéis em tempo de execução.

## 6. Matriz de papéis (D16)

Legenda: **E** = cria/edita, **L** = só lê, **C** = só custo (via RPC), **P** = só o que é dele, **—** = nada.

| Área | owner | admin | pm | field | accounting |
|---|---|---|---|---|---|
| Empresa, membros, configurações | E | E (owner só por owner) | — | — | — |
| Contatos (CRM) | E | E | E | L (nome, telefone, endereço) | E |
| Catálogo e cost codes | E | E | C | — | L |
| Obras (jobs): criar, editar, status, % de sinal | E | E | L | L | L |
| Estimates, propostas, change orders | E | E | — | — | L |
| Budget (linhas com preço) | E | E | C | — | L |
| Faturas: criar, enviar, link | E | E | — | — | E |
| Faturas: anular (void), apagar rascunho | E | E | — | — | — |
| Pagamentos de cliente | E | E | — | — | E |
| Despesas (com valor) | E | E | E | — | E |
| Custos da obra (relatório) | completo | completo | C (orçado de custo × gasto) | — | completo |
| Diário de obra e fotos | E | E | E | E (P para editar) | L |
| Tarefas e cronograma | E | E | E | L + mudar status das P | L |
| Ponto: bater o próprio | E | E | E | E | E |
| Ponto: ver todos, corrigir com motivo | E | E | E | P (ver) | L |
| PO / work order | E | E | E | — | L |
| Bills: lançar | E | E | E | — | E |
| Bills: aprovar, pagar | E | E | — | — | E |
| W-9 (arquivo e dados fiscais) | E | E | — | — | E |
| COI | E | E | L (status e validade) | — | E |
| Link do portal do sub | E | E | E | — | E |
| Lien waiver para cliente: gerar e assinar | E | E | — | — | L (prepara rascunho) |
| Lien waiver de sub: pedir, receber | E | E | L | — | E |
| Relatório 1099-NEC | E | E | — | — | E |
| Painel | completo | completo | versão custo | versão campo | versão financeira |

Notas da matriz:
- "Field não vê dinheiro": field não lê despesas, recibos, faturas, POs, bills, budget, catálogo nem custos. Arquivos (`files` e Storage) com recibo de despesa ficam fora do alcance dele; fotos de diário não.
- `jobs.deposit_bp` é um percentual, não valor. Field e PM podem ler a linha do job (decisão do planejador; não há valor em dinheiro na tabela `jobs`). O builder confirma que `jobs` não tem coluna em centavos; se tiver, ela sai por RPC.
- PM pode criar despesa e bill (custo) mas não aprova nem paga (R4: aprovar/pagar é accounting; owner/admin sempre podem).
- Accounting não mexe em estimate, proposta, change order, catálogo nem membros.
- Assinar lien waiver em nome da Skyrise: só owner/admin (é assinatura legal da empresa).
- `assignableRoles` passa a oferecer os 5 papéis só quando a matriz estiver no banco **e** nas telas (fim da Tarefa 4 do plano).

**Fonte única:** `src/lib/auth/permissions.ts` exporta `CAPABILITIES` (capacidade → papéis) e `can(role, capability)`. As policies SQL usam `private.has_role(org, array[...])` com os mesmos papéis. O teste `tests/db/role-matrix.test.ts` entra com um usuário de cada papel e confere leitura/escrita de cada tabela contra `CAPABILITIES`.

## 7. Módulos

### 7.1 Tarefas e cronograma
- Tabela `tasks`: `job_id`, `title`, `notes`, `status (todo, in_progress, done)`, `start_on date null`, `due_on date null`, `assignee_user_id null`, `assignee_contact_id null` (sub), `sort_order`, `completed_at`.
- Aba **Cronograma** no job: lista por data, com barra simples (início→fim) feita em CSS, em semanas. Adicionar, editar, concluir; atrasadas em destaque (fim < hoje e não concluída).
- Tela **Minha semana** (todos os papéis): tarefas atribuídas a mim nos próximos 7 dias + atrasadas.
- Field só muda o status das tarefas dele.
- Sub vê no portal as tarefas atribuídas ao contato dele (só leitura: título, obra, datas).

### 7.2 Ponto com GPS (R1, R2)
- Tabela `time_entries`: `user_id`, `job_id`, `clock_in_at`, `clock_out_at null`, `in_lat/in_lng numeric(9,6) null`, `in_accuracy_m integer null`, `in_location_status (ok, denied, unavailable)`, os mesmos campos `out_*`, `notes`, `edited_by`, `edited_at`, `edit_reason`.
- Uma entrada aberta por pessoa (índice único parcial). Horários vêm do relógio do banco (`now()`), não do celular.
- `clock_in(job_id, lat, lng, accuracy, location_status)` e `clock_out(...)` são RPCs; o usuário não grava horário direto.
- O navegador pede o local na hora do toque. Se a pessoa negar ou falhar, o ponto **é gravado** com `denied`/`unavailable` (R2).
- Local mostrado como link "Ver no mapa" (`https://www.google.com/maps?q=lat,lng`): grátis e sem chave de API. Sem geocodificação.
- Correção: PM/owner/admin mudam horários com motivo obrigatório; fica registrado quem e quando.
- Relatório: horas e **dias** (datas distintas no fuso NY) por pessoa e por obra, num período (padrão: semana atual, segunda a domingo). Exporta CSV. **Sem valores em dinheiro.**
- Entrada aberta há mais de 14 h aparece como "esqueceu de sair" no painel do PM/admin.

### 7.3 POs e work orders
- `purchase_orders`: `job_id`, `contact_id` (sub ou vendor), `kind (purchase_order, work_order)`, `number` (`PO-n` pela numeração existente), `status (draft, sent, accepted, declined, void, closed)`, `issued_on`, `scope` (texto), `language`, `snapshot jsonb`, `document_hash`, `accepted_at`, `accepted_by_name`.
- `purchase_order_lines`: `description`, `qty numeric(12,3)`, `unit`, `unit_cost_cents`, `amount_cents`, `cost_code_id null`, `cost_type`, `budget_line_id null`.
- Linhas podem vir das linhas de custo do budget (só custo).
- Enviar = congelar snapshot (sem markup, sem preço de venda) e aparecer no portal do contato. Aceite no portal: nome + caixa de consentimento + assinatura desenhada (reaproveita `src/lib/signing`). Grava em `signatures` (`document_type = 'purchase_order'`).
- PDF do PO/WO (EN), no padrão dos PDFs existentes.

### 7.4 Bills (contas a pagar)
- `bills`: `job_id`, `contact_id`, `purchase_order_id null`, `vendor_ref` (número da conta do sub), `bill_date`, `due_on`, `amount_cents` (> 0), `status (submitted, approved, rejected, partially_paid, paid, void)`, `source (internal, portal)`, `file_id null`, `approved_by/at`, `rejection_reason`.
- `bill_payments`: `bill_id`, `amount_cents` (> 0, soma ≤ valor da bill), `method` (mesmo enum de pagamento), `paid_on`, `reference`.
- Fluxo: lançada (por PM/accounting/owner/admin, ou pelo sub no portal) → **aprovada** por accounting/owner/admin → paga (total ou parcial).
- Só bill **aprovada** recebe pagamento. Bill com PO não pode passar o saldo do PO sem aviso (aviso, não bloqueio).
- **Bloqueio (R6), no banco:** trigger em `bill_payments` recusa o pagamento quando o contato é `sub` e (a) não tem W-9 válido, ou (b) não tem COI de responsabilidade geral com validade ≥ data do pagamento. A lib dá a mensagem amigável antes; o trigger é a garantia.
- Custo da obra passa a ser: despesas + bills aprovadas (e pagas). "Pago a fornecedores" aparece separado. O job costing atual (`src/lib/costing`) ganha essas somas.

### 7.5 W-9, COI e 1099-NEC (R6)
- `contact_compliance_documents`: `contact_id`, `kind (w9, coi)`, `file_id`, `received_on`, `source (internal, portal)`, `status (pending_review, accepted, rejected)`.
  - W-9: `legal_name`, `business_name null`, `tax_classification` (individual/sole prop, C corp, S corp, partnership, LLC-C, LLC-S, LLC-P, other), `tin_type (ssn, ein)`, `tin_last4`, `signed_on`. **Nunca o TIN completo** no banco; o número completo fica só no PDF do W-9 (bucket privado `compliance`, leitura owner/admin/accounting).
  - COI: `coverage (general_liability, workers_comp, auto, umbrella)`, `insurer`, `policy_number`, `expires_on`, `limit_cents null`.
- "W-9 válido" = um W-9 `accepted`. "COI válido" = COI `general_liability` `accepted` e não vencido. Documento enviado pelo portal entra `pending_review` e **não** conta até alguém aceitar.
- Alertas (sem e-mail): selo no contato e no painel para COI vencido, vencendo em ≤ 30 dias, sub sem W-9 e documento esperando revisão. Calculado na leitura (sem cron).
- Workers comp: sub sem COI de workers comp gera **aviso**, não bloqueio (na GA a exigência depende do número de empregados). Decisão do planejador; o Joao pode endurecer depois.
- **Relatório 1099-NEC:** por ano civil (fuso NY), soma de `bill_payments` a contatos `sub`, exceto método `card` (cartão vai no 1099-K do processador). Colunas: nome legal, nome comercial, endereço, tipo e últimos 4 do TIN, classificação, total pago, "precisa de 1099?". Limite por ano em constante: pagamentos de 2025 = US$ 600; a partir de 2026 = US$ 2.000 (mudança federal de 2025; o builder confirma no site do IRS e deixa a tabela de limites fácil de editar). Corporação (C/S corp) aparece marcada "geralmente isenta — confirmar com o contador". Exporta CSV. Sub com pagamento e sem W-9 aparece em vermelho.

### 7.6 Portal do sub/fornecedor (R3)
- `vendor_portal_links`: `contact_id`, `token_hash unique`, `expires_at` (padrão: criação + 30 dias), `revoked_at`, `last_used_at`. Um link ativo por contato; gerar um novo revoga o anterior.
- O token é mostrado **uma vez** (botão Copiar), como na proposta. Inválido, revogado e expirado dão a mesma resposta.
- Rota pública `/v/[token]` (sem login, `noindex`, mobile-first, EN padrão com troca EN/PT). Toda leitura e escrita passa por server actions com a chave de servidor, **depois** de validar o token, e sempre filtra por `organization_id` + `contact_id` vindos do token.
- O sub vê: nome da Skyrise e logo; POs/WOs dele (enviados ou aceitos), com aceitar/recusar; bills que ele mandou e o status; enviar bill (contra um PO dele ou avulsa em obra onde ele tem PO; número, data, valor, arquivo PDF/foto ≤ 5 MB); enviar W-9 (PDF + dados do formulário acima) e COI (arquivo + dados); lien waivers pedidos a ele, para assinar; tarefas dele.
- O sub **não** vê: endereço do cliente além do endereço da obra, preço de venda, budget, outros subs, despesas.
- Limite de envios: no máximo 20 uploads por link por dia (protege a cota grátis do Storage).

### 7.7 Lien waivers GA (R5)
- `lien_waivers`: `job_id`, `direction (outgoing, incoming)`, `form (interim, final)`, `status (draft, requested, signed, void)`, `amount_cents`, `through_date null` (obrigatório no interim), `payment_id null` (outgoing; tabela `payments` da Fase 1), `bill_payment_id null` (incoming), `contact_id null` (incoming), campos do formulário (`county`, `contractor_name`, `work_description`, `project_title`, `city`, `property_county`, `owner_name`, `property_description`), `form_text_version`, `document_hash`, `signed_pdf_path`, `signed_at`, `signer_name`, `upload_file_id null` (waiver em papel escaneado).
- O job ganha campos para preencher o formulário: `property_city`, `property_county`, `property_owner_name` (padrão: o cliente) e `hired_by_name` (padrão: o cliente; muda quando a Skyrise trabalha para um builder).
- **Saída (Skyrise → cliente/builder):** a partir de um pagamento de cliente registrado. Interim: valor = o pagamento, "through date" escolhido. Final: só quando o total do contrato + change orders está pago. Contractor = `hired_by_name`. Owner/admin assinam (desenho + nome), o app gera o PDF e um link para baixar/mandar.
- **Entrada (sub → Skyrise):** ao pagar uma bill de sub, o app cria um pedido de waiver (interim; final quando o PO fica totalmente pago). Contractor = Skyrise. Aparece no portal do sub para assinar, ou a Skyrise anexa o waiver em papel escaneado. Não bloqueia pagamento (só R6 bloqueia); waivers pendentes aparecem no painel.
- O texto vem do §8, guardado em `src/lib/lien-waivers/ga-forms.ts` com `GA_FORM_TEXT_VERSION = 'ga-44-14-366-2021'`. PDF: letras maiúsculas como na lei, fonte ≥ 12 pt, NOTICE na frente do documento.
- Documento sempre em EN (texto da lei); a tela é bilíngue.

### 7.8 Painel (dashboard)
Rota inicial `/` passa a ser o painel, por papel. Números calculados na leitura, por RPCs/consultas que respeitam a matriz.
- **Owner/admin:** contas a receber (aberto e vencido), contas a pagar (aprovadas não pagas; vencendo em 7 dias), vendido no mês e no ano, obras ativas com lucro previsto × real, recebido nos últimos 30 dias, alertas (COI, W-9, waivers pendentes, bills esperando aprovação, documentos do portal esperando revisão).
- **Accounting:** os mesmos números de dinheiro e alertas; sem lucro por obra (decisão do planejador: lucro é visão de sócio; o Joao pode liberar).
- **PM:** obras ativas com orçado de custo × gasto, tarefas atrasadas, quem está no ponto agora, "esqueceu de sair", POs esperando aceite, COI vencido de subs.
- **Field:** botão grande de ponto (entrar/sair), minhas tarefas de hoje e da semana.
- Blocos simples (números e listas). Sem biblioteca de gráfico nova.

### 7.9 Backlog técnico da Fase 1
- **BAIXO-1:** link público de fatura com validade (`token_expires_at` = 90 dias depois do pagamento total; enquanto houver saldo, sem expirar) e botão **Revogar link** (zera `public_token_hash`).
- **BAIXO-4:** gerar proposta = revogar a antiga + inserir a nova num só RPC (uma transação).
- **BAIXO-5:** o trigger compara o **hash canônico das linhas** (descrição, qtd, unidade, preço) do snapshot com as linhas atuais, não só o subtotal. Vale para propostas e change orders. Editar uma linha de CO atualiza o `updated_at` do CO.
- **BAIXO-8:** IP da assinatura: preferir `x-vercel-forwarded-for`, depois `x-real-ip`, depois o primeiro `x-forwarded-for`. Documentar a dependência da Vercel. Uma função só para proposta, CO, PO e waiver.
- **Teste instável** `tests/e2e/settings.spec.ts:42`: investigar com a skill de debug sistemático (rodar a suíte 3× com `--repeat-each`, ler o log do servidor que `addMember` já grava). Corrigir a causa ou documentar com evidência. Não basta só aumentar timeout.

## 8. Texto estatutário — O.C.G.A. § 44-14-366 (GA)

**Fonte e verificação.** Lei atual = SB 315 (2020, em vigor desde 01/01/2021) + SB 143 (2021, só mudou o parágrafo (g)(2) e o affidavit). Texto abaixo montado a partir do SB 315 "as passed" (gov.georgia.gov) e conferido com o texto consolidado do FindLaw (atualizado em 2024) nos títulos e no fim de cada formulário. Regras da lei: o formulário deve "seguir substancialmente" este texto; fonte de **pelo menos 12 pt**; **não precisa** ser negrito em maiúsculas; erro em espaço em branco não invalida se der para entender o objeto; o waiver vale de forma definitiva na primeira destas datas: recebimento do valor, recibo de quitação assinado à parte, ou **90 dias** após a assinatura sem affidavit of nonpayment registrado no condado. Waiver assinado **antes** do serviço é nulo (subseção (b)). **Pendência antes de usar com subs/clientes reais:** um advogado da GA confere este texto contra o O.C.G.A. oficial e confirma a assinatura eletrônica sem testemunha (a linha WITNESS fica em branco). Entra em `docs/STATUS.md`.

Campos em branco são preenchidos pelo app; o rótulo entre parênteses continua impresso embaixo do valor.

**Correção (Task 19, 03/12/2026).** O NOTICE dos dois formulários trazia palavras que o SB 315 riscou (`EITHER`, `OR A CLAIM OF LIEN`, `FACE OF THE`). O texto abaixo foi conferido nas páginas do SB 315 "as passed" (riscado = revogado) e em dois formulários publicados (Levelset, Williams).

### 8.1 Interim (subseção (d))

```
WAIVER AND RELEASE OF LIEN AND PAYMENT BOND RIGHTS UPON INTERIM PAYMENT

STATE OF GEORGIA
COUNTY OF __________

THE UNDERSIGNED MECHANIC AND/OR MATERIALMAN HAS BEEN EMPLOYED BY
_______________________ (NAME OF CONTRACTOR) TO FURNISH _______________________
(DESCRIBE MATERIALS AND/OR LABOR) FOR THE CONSTRUCTION OF IMPROVEMENTS KNOWN AS
_______________________ (TITLE OF THE PROJECT OR BUILDING) WHICH IS LOCATED IN THE
CITY OF _________________, COUNTY OF _____________, AND IS OWNED BY
_______________________ (NAME OF OWNER) AND MORE PARTICULARLY DESCRIBED AS FOLLOWS:
____________________________________________________________________
(DESCRIBE THE PROPERTY UPON WHICH THE IMPROVEMENTS WERE MADE BY USING EITHER A METES
AND BOUNDS DESCRIPTION, THE LAND LOT DISTRICT, BLOCK AND LOT NUMBER, OR STREET ADDRESS
OF THE PROJECT.)

UPON THE RECEIPT OF THE SUM OF $__________, THE MECHANIC AND/OR MATERIALMAN WAIVES
AND RELEASES ANY AND ALL LIENS OR CLAIMS OF LIENS IT HAS UPON THE FOREGOING DESCRIBED
PROPERTY OR ANY RIGHTS AGAINST ANY LABOR AND/OR MATERIAL BOND THROUGH THE DATE OF
_______________________ (DATE) AND EXCEPTING THOSE RIGHTS AND LIENS THAT THE MECHANIC
AND/OR MATERIALMAN MIGHT HAVE IN ANY RETAINED AMOUNTS, ON ACCOUNT OF LABOR OR
MATERIALS, OR BOTH, FURNISHED BY THE UNDERSIGNED TO OR ON ACCOUNT OF SAID CONTRACTOR
FOR SAID BUILDING OR PREMISES.

GIVEN UNDER HAND AND SEAL THIS ______ DAY OF ______________, ____.

__________________ (SEAL)
_________________________
_______________________
(WITNESS)
_______________________
(ADDRESS)

NOTICE: WHEN YOU EXECUTE AND SUBMIT THIS DOCUMENT, YOU SHALL BE CONCLUSIVELY DEEMED TO
HAVE WAIVED AND RELEASED ANY AND ALL LIENS AND CLAIMS OF LIENS UPON THE FOREGOING
DESCRIBED PROPERTY AND ANY RIGHTS REGARDING ANY LABOR OR MATERIAL BOND REGARDING THE
SAID PROPERTY TO THE EXTENT (AND ONLY TO THE EXTENT) SET FORTH ABOVE, EVEN IF YOU HAVE
NOT ACTUALLY RECEIVED SUCH PAYMENT, 90 DAYS AFTER THE DATE STATED ABOVE UNLESS YOU FILE
AN AFFIDAVIT OF NONPAYMENT PRIOR TO THE EXPIRATION OF SUCH
90 DAY PERIOD. THE FAILURE TO INCLUDE THIS NOTICE LANGUAGE ON THE FORM
SHALL RENDER THE FORM UNENFORCEABLE AND INVALID AS A WAIVER AND RELEASE UNDER O.C.G.A.
§ 44-14-366.
```

### 8.2 Final (subseção (e))

```
WAIVER AND RELEASE OF LIEN AND PAYMENT BOND RIGHTS UPON FINAL PAYMENT

STATE OF GEORGIA
COUNTY OF __________

THE UNDERSIGNED MECHANIC AND/OR MATERIALMAN HAS BEEN EMPLOYED BY
_______________________ (NAME OF CONTRACTOR) TO FURNISH _______________________
(DESCRIBE MATERIALS AND/OR LABOR) FOR THE CONSTRUCTION OF IMPROVEMENTS KNOWN AS
_______________________ (TITLE OF THE PROJECT OR BUILDING) WHICH IS LOCATED IN THE
CITY OF _________________, COUNTY OF _____________, AND IS OWNED BY
_________________________ (NAME OF OWNER) AND MORE PARTICULARLY DESCRIBED AS FOLLOWS:
____________________________________________________________________
(DESCRIBE THE PROPERTY UPON WHICH THE IMPROVEMENTS WERE MADE BY USING EITHER A METES
AND BOUNDS DESCRIPTION, THE LAND LOT DISTRICT, BLOCK AND LOT NUMBER, OR STREET ADDRESS
OF THE PROJECT.)

UPON THE RECEIPT OF THE SUM OF $__________, THE MECHANIC AND/OR MATERIALMAN WAIVES
AND RELEASES ANY AND ALL LIENS OR CLAIMS OF LIENS IT HAS UPON THE FOREGOING DESCRIBED
PROPERTY OR ANY RIGHTS AGAINST ANY LABOR AND/OR MATERIAL BOND ON ACCOUNT OF LABOR OR
MATERIALS, OR BOTH, FURNISHED BY THE UNDERSIGNED TO OR ON ACCOUNT OF SAID CONTRACTOR
FOR SAID PROPERTY.

GIVEN UNDER HAND AND SEAL THIS ______ DAY OF ______________, ____.

__________________ (SEAL)
_________________________
_______________________
(WITNESS)
_______________________
(ADDRESS)

NOTICE: WHEN YOU EXECUTE AND SUBMIT THIS DOCUMENT, YOU SHALL BE CONCLUSIVELY DEEMED TO
HAVE WAIVED AND RELEASED ANY AND ALL LIENS AND CLAIMS OF LIENS UPON THE FOREGOING
DESCRIBED PROPERTY AND ANY RIGHTS REGARDING ANY LABOR OR MATERIAL BOND REGARDING THE
SAID PROPERTY TO THE EXTENT (AND ONLY TO THE EXTENT) SET FORTH ABOVE, EVEN IF YOU HAVE
NOT ACTUALLY RECEIVED SUCH PAYMENT, 90 DAYS AFTER THE DATE STATED ABOVE UNLESS YOU FILE
AN AFFIDAVIT OF NONPAYMENT PRIOR TO THE EXPIRATION OF SUCH
90 DAY PERIOD. THE FAILURE TO INCLUDE THIS NOTICE LANGUAGE ON THE FORM
SHALL RENDER THE FORM UNENFORCEABLE AND INVALID AS A WAIVER AND RELEASE UNDER O.C.G.A.
§ 44-14-366.
```

Quebras de linha acima são só de leitura; o PDF quebra pelo tamanho da página. O texto entre os títulos e "§ 44-14-366." deve ficar idêntico (palavra por palavra) em `ga-forms.ts`.

Como o app preenche: COUNTY OF (topo) = condado onde o waiver é assinado (padrão: condado da obra); NAME OF CONTRACTOR = quem contratou o signatário; DESCRIBE MATERIALS AND/OR LABOR = descrição do serviço (padrão: escopo do PO ou nome do job); TITLE OF THE PROJECT = nome do job; CITY/COUNTY = da obra; NAME OF OWNER = `property_owner_name`; descrição do imóvel = endereço da obra (ou descrição legal, se preenchida); SUM = valor (US$ formatado); DATE (interim) = through date; dia/mês/ano = data da assinatura; linha (SEAL) = imagem da assinatura; linha seguinte = nome do signatário e empresa; WITNESS = em branco; ADDRESS = endereço do signatário.

## 9. Segurança (o que a revisão deve atacar)

1. Usuário `pm` ou `field` lê preço/lucro pela API REST (`/rest/v1/estimate_lines`, `invoices`, `budget_lines`, `catalog_items`) → zero linhas. Teste de matriz.
2. Token de portal de um sub usado para ler PO/bill/waiver de outro contato ou de outra empresa → "link inválido" e nada gravado.
3. Pagamento a sub com COI vencido/sem W-9 inserido direto na API → recusado pelo trigger.
4. Ponto com horário falso enviado pelo celular → ignorado (`now()` do banco); segunda entrada aberta → recusada.
5. Field abre a URL de um recibo/arquivo de despesa → negado (Storage + `files`).
6. Waiver gerado com texto alterado → teste compara o texto com o da spec; PDF tem o NOTICE.
7. Upload do portal acima de 5 MB ou mais de 20 por dia → recusado.

## 10. Decisões novas (vão para `docs/03-ENGENHARIA-REVERSA.md` §6)

- **D16** Matriz de papéis da §6 (Joao: R4; detalhes: planejador).
- **D17** Ponto só para controle de horas/dias; sem custo de mão de obra (R1).
- **D18** GPS só gravado na entrada/saída; nunca bloqueia (R2).
- **D19** Portal do sub/fornecedor por link de contato, 30 dias, revogável, sem senha (R3).
- **D20** Lien waivers GA nos dois sentidos, texto de O.C.G.A. § 44-14-366 (versão 2021) (R5).
- **D21** Sub sem W-9 aceito ou sem COI de responsabilidade geral válido não pode ser pago; 1099 = só relatório (R6).

## 11. Chamadas do planejador (o Joao pode mudar)

1. PM e field leem a linha do job (`deposit_bp` é percentual).
2. PM lança despesas e bills, mas não aprova nem paga.
3. Accounting prepara rascunho de waiver de saída; só owner/admin assinam pela empresa.
4. Workers comp ausente = aviso, não bloqueio.
5. Waiver de sub pendente não bloqueia pagamento; aparece no painel.
6. Link do portal vale 30 dias; 20 envios por dia.
7. Link de fatura expira 90 dias após quitação.
8. Painel de accounting sem lucro por obra.
9. Limite 1099: US$ 600 (2025) e US$ 2.000 (2026+), em tabela editável no código; o builder confere no IRS.
10. Cronograma em lista com barras, sem arrastar.

## 12. O que fica para o builder

Nomes de arquivos/componentes, layout das telas dentro do padrão atual (shadcn, cards no celular), textos de UI em EN/PT, índices, nomes de RPCs auxiliares e a forma do CSV, desde que respeitem esta spec e a matriz.
