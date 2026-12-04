# C.O.S — Status (03/12/2026): Fases 1 e 2 concluídas

App no ar: **https://cos-lkpo.vercel.app**. Ele usa o banco de **testes** (cos-dev). Por enquanto, só **dados falsos**.

## O que o app faz hoje

**Do orçamento ao dinheiro (Fase 1)**

- Clientes, leads, subempreiteiros e fornecedores; obras com status.
- Catálogo, orçamento por cômodo, proposta em PDF assinada no celular.
- Budget, aditivos assinados, faturas e pagamentos do cliente.
- Despesas com foto do recibo, custos da obra e diário de obra.

**Campo e subs (Fase 2)**

- Cinco papéis: **owner, admin, PM, campo (field) e contabilidade (accounting)**. Cada um vê só o que pode.
- Cronograma, tarefas e "Minha semana".
- Ponto com local (GPS), correção com motivo e relatório de horas em CSV. Sem dinheiro.
- Ordens de compra e work orders, aceitas e assinadas pelo sub.
- Contas a pagar: lançar, aprovar e pagar.
- Portal do sub por link (30 dias, pode revogar): ele vê as ordens dele, manda conta, W-9 e seguro (COI) e assina o lien waiver.
- W-9 e COI com alerta. **Sub sem W-9 aceito ou sem seguro de responsabilidade geral válido não é pago.**
- Relatório anual 1099-NEC (só relatório; o contador envia ao IRS).
- Lien waivers da Geórgia nos dois sentidos.
- Tela inicial e painel por papel.

Telas em inglês e português. Documentos para cliente saem em inglês. Instala no celular.

O app **não envia e-mail** e **não cobra cartão**. Você copia o link e manda. O pagamento você registra à mão.

## Como usar: obra → orçamento → proposta → pagamento

1. **Configurações:** preencha dados da empresa, logo, % de sinal, instruções de pagamento e termos da proposta. Salve.
2. **Catálogo:** troque os itens "EDIT ·" pelos seus preços reais.
3. **Contatos → Novo contato:** cadastre o cliente.
4. **Obras → Nova obra:** escolha o cliente, dê um nome e confira o % de sinal. Criar obra.
5. Aba **Orçamento → Criar orçamento → Adicionar cômodo:** informe comprimento, largura e % de perda.
6. Em cada cômodo, **Adicionar item** (do catálogo ou linha livre). Confira o total.
7. Aba **Proposta → Gerar proposta.** Copie o link na hora e mande ao cliente.
8. O cliente abre o link, escreve o nome, marca a caixa, desenha a assinatura e aceita. A obra vira "vendida", e o app cria o **budget** e a **fatura de sinal** (rascunho).
9. Aba **Faturas:** abra a fatura de sinal → **Enviar fatura** → copie o link e mande.
10. Quando o dinheiro chegar: **Registrar pagamento** → valor, forma e referência → Salvar.
11. Mudou o serviço? Aba **Aditivos → Criar change order**, adicione itens, **Enviar para assinatura**. Aceito, ele entra no budget e gera fatura própria.
12. No fim: aba **Faturas → Criar fatura final**, envie e registre o pagamento.
13. Durante a obra: lance **Despesas** e o **Diário de obra** (botões "Tirar foto" ou "Escolher foto").
14. Aba **Custos da obra:** veja quanto vendeu, gastou, recebeu e o lucro.

## Roteiro por papel (Fase 2)

**Owner / admin**

1. **Configurações → Membros:** adicione a pessoa, escolha o papel e entregue a senha temporária.
2. **Painel:** veja a receber, a pagar, vendido, lucro por obra e alertas.
3. Depois de receber do cliente (aba **Faturas → Registrar pagamento**), gere o lien waiver, preencha, salve, desenhe a assinatura e **Assinar waiver**.

**PM**

1. Na obra, aba **Cronograma:** crie tarefas e escolha o responsável.
2. Aba **Compras:** crie a ordem, puxe as linhas do budget e **Enviar**.
3. No contato do sub: **Criar link do portal**, copie e mande ao sub.
4. **Contas a pagar:** pode lançar; não aprova nem paga.
5. **Ponto → Relatório de horas:** confira e corrija as horas da equipe. O próprio ponto, só owner ou admin corrige.

**Campo (field)**

1. **Ponto:** escolha a obra e toque em **Entrar**; no fim, **Sair**. Se o celular negar o local, o ponto é gravado mesmo assim.
2. **Minha semana:** veja e conclua suas tarefas. Esse papel não vê valores em dinheiro.

**Contabilidade (accounting)**

1. No contato do sub: confira o W-9 e o COI e toque em **Aceitar**.
2. **Contas a pagar:** **Aprovar** e registrar o pagamento. A data não pode ser no futuro, e o seguro precisa estar válido **hoje**.
3. O app pede o lien waiver ao sub sozinho. Se ele assinar em papel, anexe o scan (arquivo enviado por você na hora, até 30 minutos).
4. **Relatórios:** 1099-NEC do ano, com download em CSV.

**Sub (sem login):** abre o link, aceita a ordem, manda conta, W-9 e COI e assina o waiver. Limite por link: 20 arquivos e 25 MB por dia.

Roteiros de conferência para os sócios: `docs/FASE-1-CHECKLIST.md` e `docs/FASE-2-CHECKLIST.md`.

## Pendências ANTES de usar com clientes reais

- [ ] **Preços do catálogo:** trocar todos os itens "EDIT ·" pelos preços reais (D11).
- [ ] **Texto de consentimento da assinatura e termos da proposta:** revisão por advogado.
- [ ] **Hospedagem (D12):** o Vercel grátis proíbe uso comercial. Decidir: Vercel Pro (pago, só com sua autorização) ou outra opção.
- [ ] **Trocar a secret key do Supabase:** criar uma nova no painel, atualizar na Vercel e no arquivo `.env.local`, fazer Redeploy e apagar a antiga. Nunca mande a chave no chat.
- [ ] **Desligar cadastro aberto:** no painel do Supabase, Authentication → Sign In / Providers → desligar "Allow new users to sign up". Fazer no cos-dev e no cos-prod.
- [ ] **Criar/usar o cos-prod:** o projeto existe, mas está sem as tabelas. Falta aplicar as migrations, criar o usuário e a empresa, apontar a hospedagem para ele e rodar de novo a checagem de segurança. Crie sua conta e a empresa antes de desligar o cadastro, ou crie o usuário pelo painel.
- [ ] **Advogado da Geórgia:** conferir o texto dos lien waivers contra a lei oficial (spec §8) e confirmar a assinatura eletrônica sem testemunha.
- [ ] **Contador:** conferir o limite do 1099 (US$ 600 em 2025; US$ 2.000 a partir de 2026).

## Backlog (não corrigido ainda)

Detalhes em `docs/reviews/2026-12-04-auditoria-fase-2.md`.

- **BAIXO-3:** a imagem da assinatura feita no portal não conta no limite diário de envios; se der erro, o arquivo fica sobrando.
- **BAIXO-5:** mudar um contato de sub para vendor tira o bloqueio de pagamento sem registrar quem mudou.
- **BAIXO-6:** accounting vê a localização (GPS) do ponto. O GPS vem do celular: é só indicativo.
- **BAIXO-7:** o PM consegue ler todas as colunas do COI, não só status e validade.
- **BAIXO-8:** o código do link do portal aparece no endereço da página (logs e histórico do navegador).
- Pagamento de bill errado: o banco já deixa owner/admin apagar, mas **ainda não existe botão na tela**.
- Não há exceção para o owner lançar pagamento antigo de sub com COI vencido hoje.
- Pagamento de **cliente** com lien waiver assinado não pode ser apagado (o rascunho precisa ser removido antes).
- Da Fase 1: editar despesa, apagar uma foto, apagar change order em rascunho.

## Checagem final da Fase 2 (03/12/2026)

- Auditoria independente: `docs/reviews/2026-12-04-auditoria-fase-2.md`. Corrigidos: ALTO-1, MÉDIO-1, MÉDIO-2, BAIXO-1, BAIXO-2 e BAIXO-4. Os outros estão no backlog acima.
- Lint, tipos e build sem erro. 832 testes automáticos passaram.
- Testes de tela: 52 de 52, **duas vezes seguidas** (rodados em duas metades), incluindo o fluxo completo da Fase 2 (`tests/e2e/phase2-flow.spec.ts`). O teste instável de "adicionar membro" não falhou.
- Segurança do banco (Supabase advisors, cos-dev): **nenhum alerta de RLS**. Restam 18 avisos: 17 funções que usuários logados podem chamar (são usadas pelo app e checam quem chama) e "proteção contra senha vazada" desligada (recurso do plano pago do Supabase; não ativar sem sua autorização).
- O cos-prod continua sem as tabelas e não foi checado nesta rodada.
- Os testes automáticos criam empresas falsas no cos-dev; as que têm assinatura ou ordem enviada não podem ser apagadas.
