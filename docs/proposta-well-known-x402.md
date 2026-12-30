# Proposta (registro de pesquisa): descoberta do Seller em `/.well-known/x402`

- **Natureza:** isto é uma **proposta de pesquisa**, não uma decisão. Registra achados para Alan (Frente 1, Seller, issue #6) e André (Frente 3, x402/Web3, issue #17) avaliarem.
- **Origem:** levantada na reuniao do dia 29/12 a discrepância em torno de `/.well-known/agent.json`. O endpoint em si é das frentes 1 e 3, não da Frente 2 (autoria deste registro).
- **Autoria:** Luiz Henrique (`@luiztosk`, Frente 2 — Buyer Core, AP2 & Triagem).
- **Data:** 29/12/2026.
- **Escopo:** somente o endpoint de descoberta do Seller. Não altera AP2 (mandatos, issue #14) nem o fluxo de pagamento x402 (resposta `402`, issues #7/#12/#17/#18).

## 1. Contexto: de onde veio o `/.well-known/agent.json`

O README e as issues #6/#17 citam `/.well-known/agent.json` como endpoint de descoberta do Seller. A intenção era correta — o enunciado exige que o seller publique preço, condições e descrição em formato consultável por agentes (`docs/DONT_EDIT-Projeto_final-Agentic_Payments_2026-12-28.md:39`) — mas o caminho é problemático:

1. **O caminho não é o do A2A atual.** A especificação A2A vigente publica o *AgentCard* em `/.well-known/agent-card.json`, não `agent.json`. Ou seja, mesmo se quiséssemos A2A, o caminho planejado já está fora da spec.
2. **A abstração está errada para o nosso caso.** Um AgentCard A2A descreve um agente (habilidades, interface de tarefas) para delegação agente-a-agente. O Seller do Confere é um **serviço HTTP pago por chamada** (issue #7: `POST /v1/risk-dossier` → `402`), mantido simples por ser o lado de referência do foco Buyer (`docs/REQUISITOS.md:18`). Quem o consome é um cliente x402, não um cliente A2A.
3. **A2A é opcional no enunciado.** "A2A e MCP podem complementar a solução" (`DONT_EDIT...md:57`); quem cumpre o requisito de protocolo é AP2 (autorização) + x402 (pagamento). Gastar o prazo com um AgentCard completo compraria descoberta no protocolo errado.

## 2. Evidências verificadas (29/12/2026)

### 2.1 Quem já serve `/.well-known/x402` em produção

| Fonte | Verificação | Formato observado |
| --- | --- | --- |
| Nodely — docs de discovery e endpoint vivo `https://x402.api.nodely.io/.well-known/x402` | `200 application/json`; a variante `.json` retorna `404` | Mínimo: `{"version": 1, "resources": ["https://…/v1/search", …]}` — só lista URLs pagas |
| x402Dash — guia do desenvolvedor e endpoint vivo `https://api.x402dash.com/.well-known/x402` | `200 application/json`; a variante `.json` retorna `404` | Rico: `{"x402Version": 2, "services": [{"path": "/v1/search", "description": "…", "enabled": true, "payment": {"scheme": "exact", "network": "eip155:8453", "asset": "0x…", "payTo": "0x…", "maxAmountRequired": "2000"}}]}` |
| AgentGrade — ferramenta *x402 Checker* | Página pública com schema de referência e validador | Espera `/.well-known/x402.json` com `name`, `network`, `facilitator`, `payTo` e `services[]` com `method`/`path` |
| Diretórios (ex.: x402-list) | Página pública de serviços referencia manifestos nesse caminho | — |

### 2.2 O que é oficial — e o que não é

- **Não é spec oficial.** O próprio AgentGrade declara, sobre `/.well-known/x402.json`: *"a widely used community convention; the official spec's discovery path is the facilitator Bazaar API"*. A documentação oficial do x402 (docs.x402.org) não define nenhum `/.well-known/x402`; o `/.well-known/…` oficial que ela menciona é `did.json` (extensão de recibo).
- **A descoberta oficial do x402 é o Bazaar:** o facilitador expõe `GET /discovery/resources`, e o servidor declara metadados via extensão `bazaar` na resposta `402` (`declareDiscoveryExtension`). É um catálogo mantido pelo operador do facilitador, com indexação assíncrona — dependência externa inadequada como único mecanismo de descoberta de um Seller de referência nosso.
- **Conclusão honesta para a banca:** `/.well-known/x402` é convenção *de facto* do ecossistema (diretórios e validadores sondam exatamente esse caminho), não um padrão IETF/Foundation. Sugestão de redação para o README final: *"convenção de mercado para descoberta pré-402; termos autoritativos são os do `402`; catálogo oficial complementar é o Bazaar do facilitador"*.

### 2.3 Divergências observadas (moldam a proposta abaixo)

1. **Caminho:** vivos usam `/.well-known/x402` (sem `.json`); o validador mais citado espera `/.well-known/x402.json`.
2. **Schema:** três formatos incompatíveis (índice de URLs do Nodely, `services[].payment` do x402Dash, topo `name/network/facilitator/payTo` do AgentGrade).

## 3. Proposta para discussão

1. **Servir o manifesto nas duas rotas, com o mesmo corpo `200 application/json`** (para compatibilidade tanto com os provedores vivos quanto com o validador):
   - `GET /.well-known/x402`
   - `GET /.well-known/x402.json`
2. **Conteúdo:** um manifesto do Seller gerado a partir da **mesma configuração de preço/rede/carteira** que produz o `402` — sugestão de fonte única, para manifesto e `402` não divergirem por edição manual.
3. **Acesso livre:** tratar discovery como rota gratuita, sem autenticação nem pagamento (padrão observado em todos os provedores verificados na §2.1; um `402` neste endpoint esvaziaria o propósito).
4. **Natureza declaratória, não autoritativa:** o manifesto *anuncia*; quem *cobra* é o `accepts[]` da resposta `402`. Uma divergência entre os dois seria tratada como falha — ver §5.

### 3.1 Como poderia ficar (exemplo ilustrativo, MVP com 1 recurso)

Um shape possível, compatível com o validador do AgentGrade (topo) + bloco `payment` por serviço no estilo x402Dash, espelhando o `accepts[]` do `402`:

```json
{
  "x402Version": 2,
  "name": "Confere Seller",
  "network": "eip155:84532",
  "payTo": "0x<carteira-recebedora-seller>",
  "services": [
    {
      "method": "POST",
      "path": "/v1/risk-dossier",
      "description": "Dossiê antifraude de beneficiário (CNPJ, sócios, ramo, denúncias) para um boleto já triado.",
      "payment": {
        "scheme": "exact",
        "network": "eip155:84532",
        "asset": "0x<USDC-Base-Sepolia>",
        "payTo": "0x<carteira-recebedora-seller>",
        "amount": "<inteiro em unidades atômicas, 6 casas, como string>"
      },
      "extensions": {
        "bazaar": {
          "discoverable": true,
          "info": {
            "input": {
              "type": "http",
              "method": "POST",
              "body": {
                "idempotencyKey": "uuid-da-tarefa",
                "beneficiarioCnpj": "00.000.000/0001-00"
              }
            },
            "output": {
              "type": "json",
              "example": {
                "dossier": {},
                "receipt": {},
                "idempotentReplay": false
              }
            }
          }
        }
      }
    }
  ]
}
```

Notas para quem for congelar o envelope:

- `network`: a rede do projeto é testnet — Base Sepolia, CAIP-2 `eip155:84532` (`eip155:8453` seria mainnet). O exemplo usa Sepolia justamente para não induzir uso em produção.
- `facilitator`: campo condicional. Se a issue #5/#12 adotar um facilitador, incluir o nome dele; se a verificação do pagamento for direta on-chain pelo Seller (desenho atual da #12), uma opção é **omitir** o campo em vez de inventar um valor — aceitando o warning do validador.
- Placeholders `<…>` (`payTo`, `asset` USDC Sepolia, `amount`) ficariam para congelar depois da issue #5 (carteiras separadas + faucet validados). O que esta proposta congela é só a *estrutura* acima.
- Evitar duplicar a lista estilo Nodely (`resources[]`): um único recurso no MVP, e duplicação é fonte de drift. Se um segundo recurso pago surgir, `resources[]` poderia ser gerado a partir de `services[]` na build.
- Vale manter o exemplo de `output` enxuto no manifesto; no `PAYMENT-REQUIRED` do `402`, lembrar os limites de header documentados pelo Bazaar oficial (aiohttp rejeita header > 8.190 bytes; Node/undici ~16.384 bytes somando headers).

## 4. Relação com AP2, x402 e A2A (sem tocar neles)

| Camada | Protocolo | Papel | Issue |
| --- | --- | --- | --- |
| Autorização | **AP2** (mandatos) | O que o financeiro autorizou gastar, com quem e até quando — verificado fora do chat | #14 (Frente 2, Tosk) |
| Descoberta | **`/.well-known/x402`** (esta decisão) | Onde está a oferta paga, quanto custa, para onde pagar — antes de qualquer chamada paga | #6 (Alan), consumida na #17 (André) |
| Pagamento | **x402** (`402`/`PAYMENT-REQUIRED`/assinatura) | Cobrança e entrega por chamada HTTP, com idempotência e recuperação | #7/#12/#17/#18 |
| A2A | — | **Proposta: retirar do plano de descoberta.** Um `agent-card.json` completo ficaria como stretch pós-MVP, sem crédito de requisito | — |

Fluxo sugerido de consumo pelo Buyer (issue #17, André) com esta camada:

1. `GET /.well-known/x402` (grátis) → pré-seleção da oferta (RF08: mais barata que caiba no mandato).
2. `POST /v1/risk-dossier` sem pagamento → `402` com `accepts[]`.
3. **Policy Guard** cruzaria três fontes — manifesto × `accepts[]` do `402` × mandato AP2 ativo (`payTo`/provedor permitido, `amount ≤ maxPerQuery`, rede = testnet). Uma divergência bloquearia a compra (Cenário 2) e registraria o motivo na auditoria.
4. Assina, paga em Base Sepolia/USDC, repete com a prova → `200` com dossiê/recibo.

## 5. Propriedades sugeridas para um manifesto consistente

Se a equipe adotar a proposta, estas propriedades ajudariam a evitar drift manifesto↔`402` — são sugestões de aceite, não exigências deste documento:

1. `GET` livre nas duas rotas, `200`, `application/json`, corpo idêntico nas duas.
2. `payment` do manifesto espelhando o `accepts[]` que o `402` emite para o mesmo recurso (idealmente, mesma fonte de configuração).
3. Rede `eip155:84532`; asset = USDC de testnet validado na issue #5.
4. Nenhum segredo no manifesto (o endereço público `payTo` é dado de descoberta, não credencial).
5. Mudança de preço/carteira acompanhada de regeneração do manifesto no mesmo deploy do `402`.

## 6. Impacto por issue 

| Issue | Dono | Ajuste proposto quando o time congelar |
| --- | --- | --- |
| #6 | Alan | Trocar o critério "`/.well-known/agent.json` (A2A) ou equivalente MCP" pelo manifesto da §3.1 servido nas duas rotas |
| #17 | André | Consumo do manifesto no pré-voo + cruzamento triplo do Policy Guard (§4) |
| #12 | Alan | Verificação do pagamento também contra `payTo`/`amount` publicados no manifesto |
| #14 | Luiz Tosk | `allowedProviders`/`payTo` do mandato conferidos contra o manifesto (§4, passo 3) |
| #23 | Tosk + André + Meneses | Teste de consistência manifesto × `402` (propriedades da §5) na suíte do Buyer |

## 7. Alternativas consideradas e deixadas de lado

- **`agent.json` / AgentCard A2A completo:** caminho fora da spec atual e abstração de delegação entre agentes para um serviço HTTP pago simples; custo sem crédito no requisito de protocolo.
- **Só Bazaar (facilitador):** é a descoberta oficial do x402, mas depende de catálogo externo assíncrono de terceiro — frágil para demonstrar seleção determinística de oferta (RF08) no nosso MVP. Pode complementar depois, via extensão `bazaar` já prevista no §3.1.
- **Só OpenAPI/`llms.txt`:** úteis como complemento (o Nodely serve os três), mas não carregam `payTo`/preço por recurso de forma padronizada para clientes x402; não substituem o manifesto.
- **Manifesto como fonte autoritativa de preço:** evitar nesta proposta — diretórios apenas anunciam; o contrato executável é o desafio `402` da chamada em si.

## 8. Referências

- Nodely, *x402 API discovery* — <https://nodely.io/docs/x402/discovery/> (endpoint vivo verificado em 29/12/2026)
- x402Dash, *Developer API Guide* — <https://x402dash.com/developers/> (endpoint vivo verificado em 29/12/2026)
- AgentGrade, *x402 Checker* (schema de referência + validador) — <https://agentgrade.com/tools/x402-checker>
- x402 Foundation, *Bazaar (Discovery Layer)* — <https://docs.x402.org/extensions/bazaar>
- A2A Protocol, especificação (AgentCard em `/.well-known/agent-card.json`) — <https://a2a-protocol.org/latest/specification/>
- Enunciado oficial — `docs/DONT_EDIT-Projeto_final-Agentic_Payments_2026-12-28.md:39,49-57`
- Análise de mercado citada pelo autor: S. Shah, *Who's actually running x402 right now* (Medium) — <https://medium.com/@sagarshah16/whos-actually-running-x402-right-now-c96a055cf53c> (fonte secundária; as verificações primárias são os endpoints vivos acima)
