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
  - proposta de descoberta: [docs/proposta-well-known-x402.md](proposta-well-known-x402.md) (registro de pesquisa; endpoint é das Frentes 1/3 — aguarda congelamento com Alan/André)
- [x] Combinar fluxo de branches, PRs e revisão entre colegas (`RNF08`).
  - PR #30 aprovado por todos
- [x] Atribuir os 5 integrantes às frentes neste Kanban.

