# projeto-final-agentic

> **Proposta:** Agente Antifraude para Boletos (Foco Buyer · AP2 + x402 + Testnet)  
> **Trilha:** Trilha A — Agente compra de agente  
> **Prazo de entrega:** `04/01/2027`

## Divisão de Stacks (Equipe de 5 Integrantes)

A divisão separa as frentes por **fronteira de serviço e contrato** para permitir desenvolvimento em paralelo e reforçar a separação de segurança (Buyer ≠ Seller e regras AP2 fora do LLM).

| # | Frente / Stack | Escopo principal | Stack sugerida (AWS `us-east-1`) | Critério de pronto (DoD) |
| :- | :--- | :--- | :--- | :--- |
| **1** | **Seller Service (API Antifraude)** | Serviço **independente** com carteira, BD e identidade próprios: `/.well-known/agent.json` (A2A), `POST /v1/risk-dossier` com fluxo `402` e **duas ofertas** (consulta básica e dossiê completo), verificação de pagamento na testnet, anti-replay (`txHash` ↔ `idempotencyKey`), motor de dossiê simulado, emissão de recibo e flag de falha injetada pós-pagamento (Cenário 3). | Node.js/TS **ou** Python + API Gateway + Lambda + DynamoDB próprio | Sem pagamento → `402`; inválido/replay → rejeita; mesma `idempotencyKey` paga → mesmo dossiê/recibo; testes automatizados verdes. |
| **2** | **Buyer Core, AP2 & Triagem** | Mandatos AP2 (criar, listar, revogar fora do chat), ledger de gasto mensal **atômico** (`ConditionExpression`), seed de fornecedores/histórico, base simulada de quem recebe cada boleto (`cnpjQueRecebe`), parser Febraban de linha digitável (`POST /v1/boletos/analyze`) e motor determinístico de triagem gratuita (R$ 0) vs. paga. | Mesma linguagem do Seller (ideal para reaproveitar schemas) + API Gateway + Lambda + DynamoDB (Buyer) | Bloqueio em código de `maxPerQuery`, `monthlyCap`, provedor, validade e revogação; teste de concorrência contra gasto duplo. |
| **3** | **Pagamentos x402, Web3 & Recuperação** | Descoberta A2A do Seller, **Policy Guard** antes de assinar o `402`, cliente/assinador x402 na testnet (ex.: Base Sepolia) com chave no Secrets Manager, **gravação da autorização assinada (nonce e validade) antes do envio**, máquina de estados (`AWAITING_PAYMENT` → `PAYMENT_SENT` → `COMPLETED` / `FAILED_RECOVERABLE`) e fluxo **Recuperar relatório** por `idempotencyKey`. | `viem`/`ethers` ou SDK x402 + Secrets Manager/SSM + testes de integração em testnet | Cenário 1 (`txHash` real na testnet + link explorer) e Cenário 3 (timeout pós-pagamento recupera sem cobrar 2x) funcionando ponta a ponta. |
| **4** | **Agente LLM, Entrada PDF & Qualidade** | Orquestração do chat com **escopo restrito** (escolhe entre consulta básica, dossiê completo, não comprar ou chamar uma pessoa, e resume o resultado — nunca define preço/limite/destino), defesa contra *prompt injection* no PDF/chat, extrator opcional de PDF/imagem para preencher o contrato normalizado e **suíte de testes de segurança/e2e** + README/evidências dos 3 cenários. | Amazon Bedrock / Strands + API do Buyer + Vitest/Pytest | Teste de manipulação pelo LLM (preço/provedor injetado) sendo barrado pelo Policy Guard; upload de PDF funcionando sobre o pipeline já pronto. |
| **5** | **Frontend, Auth (Cognito) & Infra/Deploy** | Portal React/Vite/Next com login **Amazon Cognito** (auto-cadastro desabilitado), telas de Mandato AP2, Análise de boleto (presets + linha digitável + PDF + chat), Comparador de ROI e Auditoria/Recibos (status, motivo, `txHash`, dossiê). IaC/deploy público na AWS (`us-east-1`). | React/Next + S3/CloudFront (ou Amplify) + Cognito + Terraform/CDK/SAM | App público acessível na AWS, login Cognito funcionando e demo dos 3 cenários navegável em poucos cliques. |

### Notas de alocação e stack
- **Destravamento inicial:** no início, o **Integrante 5** sobe o esqueleto de infra (Cognito + DynamoDB + API Gateway + pipeline) para destravar 1, 2 e 3; enquanto isso, o **Integrante 4** fecha mocks/contratos e escreve os casos de teste antes de plugar o upload de PDF (*stretch* após formulário + presets funcionarem).
- **Segurança por separação:** quem escreve o **Policy Guard/x402 (3)** e o **Mandato/Ledger (2)** é separado de quem escreve o **Agente LLM (4)**, permitindo revisão cruzada contra tentativas de bypass.
- **Homogeneidade opcional:** usar **TypeScript** em Seller + Buyer Core + x402 + Frontend agiliza o prazo curto (SDK x402/`viem` e schemas Zod compartilhados). Se o time preferir **Python** por conta de **Strands/Bedrock**, vale deixar apenas o Lambda do Agente em Python ou padronizar o backend (1–4) em Python e o frontend (5) em TS.

### Responsáveis a definir

| Trabalho | Responsável |
| :--- | :--- |
| KPI e memória de cálculo da viabilidade | A definir |
| Apresentação, ensaio e vídeo de reserva | A definir |
| Infraestrutura e deploy (proposta: separar da frente 5) | A definir |

### Pull requests
Toda mudança entra na `main` por pull request, com a aprovação de pelo menos um colega. O enunciado pede exemplos de PRs revisados na entrega.

## Contratos para congelar no Dia 1

1. **Rede e carteiras de testnet:** confirmar a rede (ex.: Base Sepolia), garantir faucet nas 2 carteiras separadas (Buyer ≠ Seller) e nunca commitar chaves privadas ou segredos no Git.
2. **Envelope Buyer ↔ Seller:** `/.well-known/agent.json`, payload de `POST /v1/risk-dossier` com `ofertaId` e `idempotencyKey`, resposta `402` (`price`, `asset`, `network`, `payTo`, `expiresAt`) e resposta `200` (`dossier`, `receipt`, `idempotentReplay`).
3. **Contrato normalizado do boleto:** `POST /v1/boletos/analyze` (`source`, `linhaDigitavel`, `beneficiarioNome`, `beneficiarioCnpj`, `bancoCodigo`, `valorCentavos`, `vencimento`, `categoriaServico`). O backend acrescenta o `cnpjQueRecebe`, buscado na base simulada; ele nunca é aceito na requisição.
4. **Estados da auditoria:** `PENDING_TRIAGE`, `FREE_APPROVED`, `AWAITING_PAYMENT`, `PAYMENT_SENT`, `COMPLETED`, `BLOCKED`, `FAILED_RECOVERABLE`.

## Ordem sugerida de entrega até `04/01/2027`

- **29–30/12:** Congelar contratos + infra base na AWS + página simples com login já publicada + faucet/testnet testados + Seller respondendo `402` e `200` + tela com Cognito e mocks.
- **31/12–01/01:** Buyer Core + Policy Guard + x402 real em testnet + recuperação pós-pagamento (Cenários 1, 2 e 3 passando sem PDF).
- **02/01:** Agente/chat integrado + upload de PDF (se o fluxo base já estiver redondo) + bateria de testes automatizados.
- **03/01:** Ensaio da apresentação + deploy público final em `us-east-1`, revisão de segredos no Git, roteiro de demo e documentação final (deixando explícito o que é dado simulado).
- **04/01:** Ajustes finos e entrega.
