# Hipóteses do KPI

Números de entrada para calcular o custo total por boleto ([REQUISITOS.md](REQUISITOS.md), seção 9). Fontes consultadas em 2026-12-30.

## Números com fonte

| Número | Valor | Fonte |
| --- | --- | --- |
| Valor médio do boleto | R$ 1.759 | [Banco Central, meios de pagamento por trimestre](https://olinda.bcb.gov.br/olinda/servico/MPV_DadosAbertos/versao/v1/odata/MeiosdePagamentosTrimestralDA(trimestre=@trimestre)?@trimestre=%2720254%27&$format=json) |
| Dossiê completo | R$ 14,03 | [Direct Data, risco de empresa](https://www.directd.com.br/central-de-ajuda/apis/catalogo/BoaVistaRiscoPositivoPJ) |
| Consulta básica | R$ 0,36 | [Direct Data, Receita Federal pessoa jurídica](https://www.directd.com.br/central-de-ajuda/apis/catalogo/ReceitaFederalPessoaJuridica) |
| Salário do analista de contas a pagar | R$ 5.598 por mês | [Portal Salário](https://www.salario.com.br/profissao/analista-de-contas-a-pagar-cbo-252210/) |

O valor médio do boleto é o valor total dividido pela quantidade, de outubro de 2025 a setembro de 2026. Ele inclui boletos pagos por pessoas físicas. No cálculo, é também a perda média por golpe.

## Suposições

Não têm fonte. São escolhas do grupo para a simulação.

| Número | Valor |
| --- | --- |
| Boletos por mês | 1.000 |
| Boletos suspeitos | 100 por mês, com 80 consultas básicas e 20 completas |
| Frequência de golpes | 1 a cada 1.000 boletos, testada de 1 em 5.000 até 1 em 100 |
| Beneficiário trocado | 50% dos golpes |
| Empresa laranja | 30% dos golpes |
| Cobrança indevida de empresa real | 20% dos golpes |
| Golpes descobertos pela pessoa em "Confirmar antes" | 50% |
| Tempo de cada conferência manual | 10 minutos |
| Encargos sobre o salário | 70% |

Com 220 horas por mês, cada conferência manual custa cerca de R$ 7,21.

## Limites

- Não encontramos estatística de quantos boletos recebidos por empresas são golpe. Por isso, o cálculo testa uma faixa e deve indicar em qual taxa o ganho acaba.
- A conferência grátis já identifica o beneficiário trocado. O ganho da consulta paga depende principalmente da parcela de empresas laranja.
- Custos de AWS, modelo de linguagem, taxas e implantação estão em [kpi-resultado.md](kpi-resultado.md).
