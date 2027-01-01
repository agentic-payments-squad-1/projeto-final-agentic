Alinhamento rápido do Dia 1 para destravar as 5 frentes em paralelo:

- [x] Comprar dossiê quando só o valor diverge ou só para CNPJ desconhecido/divergente/alto?
  - ambos
- [x] Perfis de analista e gestor serão separados ou unificados no MVP?
  - unificado
- [x] Qual ERP/formato de arquivo será a referência (ex.: webhook/JSON simulado)?
  - DDA? (json api banco)
- [x] Definir stack do backend (TypeScript/Node.js ou Python) e modelo de LLM (Amazon Bedrock).
  - TS / haiku 4.5
- [x] Confirmar rede e ativo de teste (**Base Sepolia + USDC**).
  - sim
- [ ] Congelar envelopes JSON: `/.well-known/agent.json`, `POST /v1/risk-dossier` (`402`/`200`), `POST /v1/boletos/analyze` e estados da auditoria.
  - pesquisar dentro do AP2, A2A, x402
  - [x] Decisão da Frente 1 (31/12): adotar como baseline do MVP a proposta de descoberta do PR #32, seção 3.1: `/.well-known/x402` e `/.well-known/x402.json`, mesmo manifesto público, declaratório e baseado em `x402Version: 2`.
  - [x] `accepts[]` da resposta `402` é a fonte autoritativa da cobrança; divergência com manifesto ou mandato bloqueia a compra. AgentCard A2A completo e Bazaar obrigatório ficam fora do MVP.
  - [ ] André (Frente 3) deve revisar a compatibilidade do baseline com o SDK x402 e com o consumo pelo Buyer; a implementação segue enquanto não houver incompatibilidade concreta.
  - Referência: [proposta de descoberta mergeada no PR #32](proposta-well-known-x402.md); a Frente 1 adotou-a como baseline do MVP.
- [x] Combinar fluxo de branches, PRs e revisão entre colegas (`RNF08`).
  - PR #30 aprovado por todos
- [x] Atribuir os 5 integrantes às frentes neste Kanban.

