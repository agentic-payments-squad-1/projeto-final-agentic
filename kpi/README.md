# Amostra do KPI

200 boletos fictícios para comparar as quatro formas de trabalho nos mesmos casos ([REQUISITOS.md](../docs/REQUISITOS.md), seção 9).

```
node kpi/gerar-amostra.ts
node --test kpi/gerar-amostra.test.ts
```

Precisa do Node 24, sem instalar nada. O resultado é sempre o mesmo.

| Arquivo | Conteúdo |
| --- | --- |
| `boletos.json` | O que o agente vê |
| `base-simulada.json` | Fornecedores, histórico, cobranças esperadas, quem recebe e respostas das consultas |
| `gabarito.json` | Golpe ou legítimo. O agente nunca lê |

## Composição

| Grupo | Quantidade |
| --- | --- |
| Legítimo normal | 144 |
| Legítimo suspeito: 8 fornecedores novos, 5 valores fora da média e 3 valores altos | 16 |
| Golpe: beneficiário trocado | 20 |
| Golpe: empresa laranja | 12 |
| Golpe: cobrança indevida de empresa real | 8 |

São 40 golpes de propósito. Com 1 golpe a cada 1.000 boletos, a amostra quase sempre viria sem nenhum. **A proporção de golpes daqui não é a real:** o cálculo do KPI precisa ajustar o peso de cada grupo.

## Suposições

Não têm fonte. Foram definidas antes de calcular o resultado.

- **Empresas laranja:** a consulta básica indica risco em 7 das 12, porque o CNPJ foi aberto há menos de 180 dias. O dossiê completo indica risco em 11, porque também vê troca de sócios e denúncias. Uma escapa dos dois.
- **Alarme falso:** 2 dos 8 fornecedores novos legítimos também têm CNPJ recente e aparecem como risco alto.
- **Valor:** a média é de cerca de R$ 1.759 nos legítimos e em cada tipo de golpe.

Os CNPJs têm dígito verificador errado de propósito, para nenhum ser de empresa real.
