# projeto-final-agentic

> **Proposta:** Confere — Agente Antifraude para Boletos (Foco Buyer · AP2 + x402 + Testnet)  
> **Trilha:** Trilha A — Agente compra de agente  
> **Prazo de entrega:** `04/01/2027`  
> **Kanban:** [Projeto-final (GitHub Projects)](https://github.com/agentic-payments-squad-1/projeto-final-agentic/projects)  
> **Requisitos:** [docs/REQUISITOS.md](docs/REQUISITOS.md) · [Enunciado oficial](docs/DONT_EDIT-Projeto_final-Agentic_Payments_2026-12-28.md)

## Divisão de Stacks (Equipe de 5 Integrantes)

A divisão separa as frentes por **fronteira de serviço e contrato** para permitir desenvolvimento em paralelo e reforçar a separação de segurança (Buyer ≠ Seller e regras AP2 fora do LLM).

| # | Frente / Stack | Responsável | Escopo principal | Stack sugerida (AWS `us-east-1`) | Critério de pronto (DoD) |
| :- | :--- | :--- | :--- | :--- | :--- |
| **1** | **Seller Service (API Antifraude)** | **Alan** (`@Nalan27`) | Serviço **independente** com carteira, BD e identidade próprios: manifesto declaratório em `/.well-known/x402` e `/.well-known/x402.json`, `POST /v1/risk-dossier` com fluxo `402` e **duas ofertas** (consulta básica e dossiê completo), verificação de pagamento na testnet, anti-replay (`txHash` ↔ `idempotencyKey`), motor de dossiê simulado, emissão de recibo e flag de falha injetada pós-pagamento (Cenário 3). | Node.js/TS **ou** Python + API Gateway + Lambda + DynamoDB próprio | Sem pagamento → `402`; inválido/replay → rejeita; mesma `idempotencyKey` paga → mesmo dossiê/recibo; testes automatizados verdes. |
| **2** | **Buyer Core, AP2 & Triagem** | **Luiz Tosk** (`@luiztosk`) | Mandatos AP2 (criar, listar, revogar fora do chat), ledger de gasto mensal **atômico** (`ConditionExpression`), seed de fornecedores/histórico, base simulada de quem recebe cada boleto (`cnpjQueRecebe`), parser Febraban de linha digitável (`POST /v1/boletos/analyze`) e motor determinístico de triagem gratuita (R$ 0) vs. paga (`Pode pagar`, `Confirmar antes`, `Não pagar`). | Mesma linguagem do Seller (ideal para reaproveitar schemas) + API Gateway + Lambda + DynamoDB (Buyer) | Bloqueio em código de `maxPerQuery`, `monthlyCap`, provedor, validade e revogação; teste de concorrência contra gasto duplo. |
| **3** | **Pagamentos x402, Web3 & Recuperação** | **André** (`@AndrePianco`) | Consumo do manifesto x402 do Seller, **Policy Guard** antes de assinar o `402`, cliente/assinador x402 na testnet (Base Sepolia + USDC) com chave no Secrets Manager, **gravação da autorização assinada (nonce e validade) antes do envio**, máquina de estados (`AWAITING_PAYMENT` → `PAYMENT_SENT` → `COMPLETED` / `FAILED_RECOVERABLE`) e fluxo **Recuperar relatório** por `idempotencyKey`. | `viem`/`ethers` ou SDK x402 + Secrets Manager/SSM + testes de integração em testnet | Cenário 1 (`txHash` real na testnet + link explorer) e Cenário 3 (timeout pós-pagamento recupera sem cobrar 2x) funcionando ponta a ponta. |
| **4** | **Agente LLM, KPI & Qualidade** | **Luiz Meneses** (`@MenesesLuiz`) | Orquestração do chat com **escopo restrito** (escolhe entre consulta básica, dossiê completo, não comprar ou chamar uma pessoa, e explica resultados, pendências e gastos — nunca define preço/limite/destino), defesa contra *prompt injection*, ampliação da amostra e memória de cálculo do KPI (**custo total por boleto**), **suíte de testes críticos** (`RNF07`) e evidências/roteiro dos 3 cenários. | Amazon Bedrock / Strands + API do Buyer + Vitest/Pytest | Teste de manipulação pelo LLM (preço/provedor injetado) sendo barrado pelo Policy Guard; testes críticos verdes e KPI documentado. |
| **5** | **Frontend, Auth (Cognito) & Infra/Deploy** | **Ana** (`@anabraghim`) | Portal React/Vite/Next com login **Amazon Cognito** (auto-cadastro desabilitado), telas de Lote/Análise, Mandato AP2, Comparador de KPI/ROI e Auditoria/Recibos (trilha para contestação). IaC (`RNF06`) e deploy público na AWS (`us-east-1`). | React/Next + S3/CloudFront (ou Amplify) + Cognito + Terraform/CDK/SAM | App público acessível na AWS sem serviços locais, login Cognito funcionando e demo dos 3 cenários navegável em poucos cliques. |

### Notas de alocação e stack
- **Destravamento inicial:** no início, **Ana (5)** sobe o esqueleto de infra (Cognito + DynamoDB + API Gateway + IaC) para destravar **Alan (1)**, **Luiz Tosk (2)** e **André (3)**; enquanto isso, **Luiz Meneses (4)** amplia a amostra do KPI e mapeia os casos de teste críticos.
- **Segurança por separação:** quem escreve o **Policy Guard/x402 (André — 3)** e o **Mandato/Ledger (Luiz Tosk — 2)** é separado de quem escreve o **Agente LLM (Luiz Meneses — 4)**, permitindo revisão cruzada contra tentativas de bypass.
- **Homogeneidade opcional:** usar **TypeScript** em Seller + Buyer Core + x402 + Frontend agiliza o prazo curto (SDK x402/`viem` e schemas Zod compartilhados). Se o time preferir **Python** por conta de **Strands/Bedrock**, vale deixar apenas o Lambda do Agente em Python ou padronizar o backend (1–4) em Python e o frontend (5) em TS.

### Pull requests
Toda mudança entra na `main` por pull request, com a aprovação de pelo menos um colega. O enunciado pede exemplos de PRs revisados na entrega.

## Contratos para congelar no Dia 1

1. **Rede e carteiras de testnet:** confirmar a rede (ex.: Base Sepolia), garantir faucet nas 2 carteiras separadas (Buyer ≠ Seller) e nunca commitar chaves privadas ou segredos no Git.
2. **Envelope Buyer ↔ Seller:** manifesto declaratório em `/.well-known/x402` e `/.well-known/x402.json`, seguindo como baseline do MVP a proposta do PR #32 (seção 3.1); `accepts[]` no `402` é autoritativo e divergências com o manifesto ou mandato bloqueiam a compra. O payload de `POST /v1/risk-dossier` usa `ofertaId` e `idempotencyKey`; os demais envelopes (`402`/`200`) seguem em implementação.
3. **Contrato normalizado do boleto:** `POST /v1/boletos/analyze` (`source`, `linhaDigitavel`, `beneficiarioNome`, `beneficiarioCnpj`, `bancoCodigo`, `valorCentavos`, `vencimento`, `categoriaServico`). O backend acrescenta o `cnpjQueRecebe`, buscado na base simulada; ele nunca é aceito na requisição.
4. **Estados da auditoria:** `PENDING_TRIAGE`, `FREE_APPROVED`, `AWAITING_PAYMENT`, `PAYMENT_SENT`, `COMPLETED`, `BLOCKED`, `FAILED_RECOVERABLE`.

## Infraestrutura

A base na AWS está em [`infra/`](infra/), em CDK com TypeScript: login (Cognito), duas APIs, duas tabelas, segredos e o endereço do site. **Ainda não foi publicada**; a API do Buyer já usa o Buyer Core e a Lambda do Seller publica `/health` e as duas rotas de descoberta quando implantada com seus parâmetros; o endpoint `POST /v1/risk-dossier` ainda não está completo nesta integração.

```bash
npm ci --prefix apps/buyer-core && cd infra && npm ci && npm test    # não precisa de conta AWS
```

O [README da infra](infra/README.md) explica como publicar e guarda o que [entra depois](infra/README.md#entra-depois) e o que [falta decidir](infra/README.md#a-decidir).

## Ordem sugerida de entrega até `04/01/2027`

- **Quarta (`30/12/2026`):** Fechar decisões em aberto (§11) e contratos + infra base na AWS (IaC) + carteiras/faucet Base Sepolia + descoberta/402 do Seller + seed/parser Buyer + shell com Cognito + amostra KPI e mapa de testes.
- **Quinta (`31/12/2026`):** Verificação on-chain e dossiê do Seller + Mandatos AP2 e ledger atômico + triagem determinística e cache 30d + fluxo de decisões humanas + Policy Guard/x402 real e recuperação pós-pagamento + telas completas do Frontend.
- **Sábado (`02/01/2027`):** Chat LLM restrito + suítes automatizadas (Seller e Buyer) + deploy público final em `us-east-1` + README final (protocolo, PRs revisados, contribuições, KPI/viabilidade) + evidências e backup da demo.
- **Domingo (`03/01/2027`):** Apenas ensaio da apresentação (10 min + 5 min perguntas) e checagem final da demo.
- **Segunda (`04/01/2027`):** Entrega final.
