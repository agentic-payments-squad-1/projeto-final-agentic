# Resultado do KPI

**KPI:** custo total por boleto, somando perdas com golpes, consultas, conferência manual e operação.

**Resultado:** com 1 golpe a cada 1.000 boletos, o custo cai de R$ 1,76 (sem verificação) para R$ 1,21 com o Confere, 31% a menos. A conferência grátis sozinha custa R$ 1,17, um pouco menos que o Confere. Ele passa a compensar mais que ela a partir de 1 golpe a cada 777 boletos.

Todos os boletos e consultas são simulados. Os números de entrada estão em [kpi-hipoteses.md](kpi-hipoteses.md), e a amostra, em [kpi/README.md](../kpi/README.md).

## Comparação

Mesmos 200 boletos fictícios nas quatro formas, com 1.000 boletos por mês e 1 golpe a cada 1.000. Valores em reais por boleto.

| Forma | Golpes | Consultas | Conferência manual | Operação | **Total** |
| --- | --- | --- | --- | --- | --- |
| Sem verificação | 1,76 | 0 | 0 | 0 | **1,76** |
| Só a conferência grátis | 0,44 | 0 | 0,73 | menos de 0,01 | **1,17** |
| Verificar todos | 0,30 | 0,62 | 0,59 | 0,01 | **1,52** |
| **Confere** | 0,30 | 0,29 | 0,59 | 0,03 | **1,21** |

**Boletos legítimos retidos**, a cada 1.000: 100 com a conferência grátis e 81 com o Confere.

Total em outras taxas de golpe:

| Forma | 1 em 5.000 | 1 em 1.000 | 1 em 500 | 1 em 100 |
| --- | --- | --- | --- | --- |
| Sem verificação | **0,35** | 1,76 | 3,52 | 17,59 |
| Só a conferência grátis | 0,81 | **1,17** | 1,62 | 5,19 |
| Verificar todos | 1,28 | 1,52 | 1,83 | 4,28 |
| Confere | 0,96 | 1,21 | **1,52** | **3,97** |

## Quando o benefício deixa de cobrir o custo

| Boletos por mês | Ganha de não verificar | Ganha da conferência grátis |
| --- | --- | --- |
| 100 | a partir de 1 golpe em 1.520 | a partir de 1 golpe em 633 |
| 1.000 | a partir de 1 golpe em 1.608 | a partir de 1 golpe em 777 |
| 10.000 | a partir de 1 golpe em 1.617 | a partir de 1 golpe em 795 |

Com menos golpes que isso, o Confere custa mais do que economiza. O volume muda pouco o resultado, porque quase todo o custo cresce junto com os boletos.

**Implantação:** R$ 5.262, pagos uma vez e fora do custo por boleto. Comparado com não verificar, o valor volta em 9,6 meses. Comparado com a conferência grátis, não volta com 1 golpe a cada 1.000.

## Como a conta é feita

- **Golpes:** taxa de golpes x valor do boleto x chance de ele ser pago. A chance é 100% em "Pode pagar", 50% em "Confirmar antes" e 0% em "Não pagar".
- **Consultas:** R$ 0,36 a básica e R$ 14,03 a completa. A completa é comprada a partir de R$ 10.000, como no código do Buyer. "Verificar todos" segue a mesma regra, para a comparação ser justa.
- **Conferência manual:** R$ 7,21 em todo boleto que não sai "Pode pagar".
- **Peso:** a amostra tem 40 golpes de propósito. Cada grupo é ajustado para a taxa de golpes de cada cenário.
- O resultado de cada boleto vem da triagem real do Buyer (`apps/buyer-core`).

Exemplo, sem verificação: 1 em 1.000 x R$ 1.759 = R$ 1,76 por boleto.

## Custo de operação do Confere

Com 1.000 boletos por mês, cerca de R$ 25.

| Item | R$ por mês | Uso suposto |
| --- | --- | --- |
| Modelo de linguagem (Haiku 4.5 e Guardrail) | 17,54 | 100 decisões e 200 perguntas no chat |
| AWS | 7,16 | 20 chamadas por boleto, 5 pessoas e 2 segredos |
| Taxa de pagamento x402 | 0,57 | 100 liquidações |

O valor das consultas não entra aqui, para não contar duas vezes. A AWS do vendedor também não: ela já está no preço da consulta.

**Fontes**, lidas em 2027-01-02:

- **AWS:** tabelas públicas de preço da região us-east-1, sem descontar faixas gratuitas: [Haiku 4.5](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonBedrockFoundationModels/current/us-east-1/index.json), [Guardrails](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonBedrock/current/us-east-1/index.json), [Lambda](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AWSLambda/current/us-east-1/index.json), [DynamoDB](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonDynamoDB/current/us-east-1/index.json), [API Gateway](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonApiGateway/current/us-east-1/index.json), [CloudWatch](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonCloudWatch/current/us-east-1/index.json), [Cognito](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonCognito/current/us-east-1/index.json), [Secrets Manager](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AWSSecretsManager/current/us-east-1/index.json) e [Amplify](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AWSAmplify/current/us-east-1/index.json).
- **Taxa de pagamento:** US$ 0,001 por liquidação, [facilitador da Coinbase](https://docs.cdp.coinbase.com/x402/core-concepts/facilitator.md).
- **Dólar:** R$ 5,69, média de dezembro de 2026 ([Banco Central, PTAX](https://olinda.bcb.gov.br/olinda/servico/PTAX/versao/v1/odata/CotacaoDolarPeriodo(dataInicial=@i,dataFinalCotacao=@f)?@i=%2712-01-2026%27&@f=%2712-31-2026%27&$format=json)).
- **Implantação:** 80 horas (suposição) a R$ 65,78, com salário de R$ 8.512,52 ([Portal Salário](https://www.salario.com.br/profissao/analista-de-desenvolvimento-de-sistemas-cbo-212405/)), 70% de encargos e 220 horas.

O uso não tem fonte. As quantidades estão em `kpi/viabilidade.ts`.

## Limites

- **Taxa de golpes:** não encontramos estatística para boletos recebidos por empresas. Por isso, a conclusão é o ponto de equilíbrio, e não um ganho garantido.
- **Golpes de valor alto:** nenhum dos 40 golpes da amostra passa de R$ 10.000. Aqui, o dossiê completo só gera custo, porque não tem golpe grande para evitar.
- **Cobrança indevida:** a consulta paga não identifica nenhuma das 8, porque quem cobra é uma empresa real.
- **Chat:** o custo do modelo é uma estimativa, não uma medição.
- **Câmbio de reais para USDC:** fora da conta. Cada 1% de taxa somaria cerca de R$ 3 por mês.

## Melhoria identificada depois do cálculo

Não faz parte do resultado acima. Surgiu ao analisar por que o Confere quase empatou com a conferência grátis.

O dossiê completo custa R$ 14,03 para evitar uma conferência de R$ 7,21, e responde por quase todo o gasto com consultas. Se o Confere comprasse só a consulta básica, o custo cairia para cerca de R$ 0,95 por boleto, menos que a conferência grátis.

Ainda não dá para recomendar essa troca. Ela liberaria boletos acima de R$ 10.000 só com a consulta básica, e a amostra não tem golpes desse valor para medir o risco. O próximo passo é incluir esses golpes e testar a escolha da consulta pelo agente (RF08).

## Como reproduzir

```
npm ci --prefix apps/buyer-core
npm exec --prefix apps/buyer-core -- tsx kpi/calcular.ts
npm exec --prefix apps/buyer-core -- tsx kpi/viabilidade.ts
npm exec --prefix apps/buyer-core -- tsx --test kpi/calcular.test.ts kpi/viabilidade.test.ts
```
