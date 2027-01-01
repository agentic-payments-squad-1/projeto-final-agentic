# Pesquisa CNAB 240 — o que é, outros usos, e um arquivo DDA de exemplo

- **Natureza:** registro de pesquisa da Frente 2 (Buyer Core), 29/12/2026, complementar a `pesquisa-dda.md` (mesma pasta). Não é decisão de implementação.
- **Arquivo de exemplo:** [`exemplos/dda-retorno-exemplo.cnab240.txt`](exemplos/dda-retorno-exemplo.cnab240.txt) — 10 linhas × 240 caracteres, **dados fictícios**, gerado a partir das posições do manual Itaú de DDA CNAB 240 (jan/2012, layouts `084`/`022`) e validado por re-leitura posicional (§5).

## Resumo (respostas diretas)

1. **Sim, um arquivo CNAB 240 DDA carrega vários boletos.** É a unidade normal de troca: o banco do sacado gera um arquivo *retorno* de varredura (tipicamente diário) com todos os boletos apresentados à empresa — cada boleto ocupa um par de linhas Detalhe `G`+`H` dentro de um lote, e o arquivo fecha com trailers de contagem e soma de valores que permitem conferir integridade sem rede.
2. **CNAB 240 é usado para muito mais que DDA.** É a família de layouts Febraban para troca estruturada empresa↔banco em vários serviços: pagamentos (a fornecedores/funcionários via crédito em conta, títulos, tributos), cobrança (remessa de títulos e retorno de liquidações), boleto eletrônico/DDA, extrato para conciliação e para gestão de caixa, débito em conta, vendor, custódia de cheques, consignado em folha e Compror (§2). O DDA é só um dos serviços — e o arquivo dele é um *retorno* no formato de cobrança.
3. **"240" é o tamanho da linha**, não o número de boletos nem uma versão: cada registro tem exatas 240 posições, organizadas em arquivo → lotes → segmentos de detalhe. O CNAB 400 (400 posições, estrutura mais antiga, ainda comum em cobrança) é um formato irmão, não uma versão menor/maior do mesmo layout.

## 1. O que é CNAB

CNAB (*Centro Nacional de Automação Bancária*, padrão mantido pela Febraban) é o conjunto de layouts de arquivos texto posicionais com que empresas e bancos trocam instruções financeiras estruturadas desde os anos 1980. O manual Febraban vigente (Layout Padrão 240 Posições, v10.9, 2023) se apresenta como *"um padrão para a troca de informações entre Empresas e Bancos"* em que, para cada tipo de serviço/produto, se define *"um conjunto de registros/campos"* que compõem o arquivo.

Conceitos estruturais do 240:

- **Remessa vs retorno.** A empresa envia um arquivo de *remessa* (instruções) e recebe um de *retorno* (ocorrências/resultados); o banco processa e devolve no mesmo layout-esqueleto. O arquivo DDA deste documento é um retorno gerado pelo banco do sacado.
- **Arquivo → lotes → segmentos.** Todo arquivo 240 tem a mesma espinha: `Header de Arquivo (0)` → um ou mais `Header de Lote (1)` … `Trailer de Lote (5)` → `Trailer de Arquivo (9)`. O que muda por serviço são os **segmentos de detalhe** (tipo `3`, identificados por letra na posição 014) dentro do lote.
- **Campos posicionais, sem delimitador.** Numérico (`9`) alinha à direita com zeros à esquerda; alfanumérico (`X`) à esquerda com brancos; `V` é vírgula decimal *assumida* (ex.: `9(13)V(2)` = 15 posições, os 2 últimos são centavos). Não há separador nem aspas — posição é tudo.
- **O arquivo não é o canal.** O mesmo CNAB viaja por internet banking (upload manual), teleprocessamento/host-to-host ou VAN bancária; o layout define os dados, não o transporte (ver `pesquisa-dda.md` §2/§5 para os fluxos reais do DDA).

## 2. Para que mais o CNAB 240 é usado

Segundo a apresentação do manual Febraban 240 (o padrão abrange, entre outros):

| Serviço/produto (manual Febraban) | Direção típica | Segmento(s) de detalhe |
| --- | --- | --- |
| Pagamento via crédito em conta, cheque, OP, DOC, TED, Pix ou pagamento com autenticação | Remessa (a folha de fornecedores/salários vira crédito em conta) + retorno | `P` (+ `Q` SGSPB? e `Z` autenticação no retorno) |
| Pagamento de títulos de cobrança (+ QR Code Pix do boleto) | Remessa | `L` |
| Pagamento de tributos | Remessa | `N` |
| Títulos em cobrança (a cobrança clássica: registrar boletos e baixar liquidações) | Remessa e retorno | `C` (e complementares) |
| Boleto de Pagamento Eletrônico — a base do DDA | Retorno (varredura ao sacado) | `B` no padrão Febraban; `G`/`H` na variante DDA do manual Itaú |
| Alegação do pagador | Retorno/ocorrências | — |
| Extrato para conciliação bancária | Retorno (movimentos da conta) | `E` |
| Extrato para gestão de caixa | Retorno | `F` |
| Débito em conta corrente (convênios) | Remessa (autorizações/débitos) + retorno | — |
| Vendor, custódia de cheques, Compror, empréstimo consignado em folha | Remessa/retorno | — |

Na prática de ERP, os três usos dominantes são **pagamentos** (remessa em lote substituindo digitação individual no banco), **cobrança** (remessa de títulos + retorno de liquidação/baixa) e **conciliação** (extrato eletrônico). O parente CNAB 400 segue vivo sobretudo em cobrança, com layout próprio por banco.

Implicação para o Confere: dominar o esqueleto 240 (headers/trailers/contadores) + segmentos `G`/`H` basta para o adapter DDA; outros serviços reusariam a mesma espinha com outros segmentos no futuro.

## 3. Anatomia do arquivo DDA de exemplo

```
Arquivo (1 lote, empresa sacada única — modalidade "um arquivo/lote" do manual)
├── Header de Arquivo (tipo 0, lote 0000) ................ linha 1
└── Lote 0001
    ├── Header de Lote (tipo 1) .......................... linha 2
    ├── Detalhe G (título 1) ............................. linha 3
    ├── Detalhe H (título 1) ............................. linha 4
    ├── Detalhe G (título 2) ............................. linha 5
    ├── Detalhe H (título 2) ............................. linha 6
    ├── Detalhe G (título 3) ............................. linha 7
    ├── Detalhe H (título 3) ............................. linha 8
    └── Trailer de Lote (tipo 5) ......................... linha 9
Trailer de Arquivo (tipo 9, lote 9999) ................... linha 10
```

Regras de contagem (notas 8/9 do manual, conferidas na geração):

- **Trailer de lote:** quantidade = registros dos tipos 1+3+5 do lote → `1 + 6 + 1 = 8`; valor = soma dos valores nominais dos títulos em cobrança → **R$ 2.184,46**.
- **Trailer de arquivo:** lotes = soma dos tipos 1 → `1`; registros = tipos 0+1+3+5+9 → `10` (o número de linhas do arquivo).
- **Movimento** (posições 016–017 de cada G/H): `01` = entrada do título. Alterações, baixas e protestos de um mesmo boleto aparecem em arquivos seguintes com outros códigos de movimento — o arquivo é um *fluxo de eventos*, não um snapshot.
- **Um lote por CNPJ sacado** é a outra modalidade do manual (um arquivo por filial/matriz); o exemplo usa o lote único consolidado. Para o isolamento por empresa do Buyer (RNF02), cada lote é naturalmente o escopo de um `companyId`.
- **Sequência:** `Nº do Registro` (009–013) é sequencial dentro do lote, contando só os detalhes (00001…00006: G ímpar, H par).

## 4. Trechos do arquivo (o arquivo separado é a fonte byte-exata)

Linha 1 — Header de Arquivo (banco `341`, lote `0000`, tipo `0`, sacada CNPJ `11222333000181`, layout `084`, retorno `2`, geração `10072024`):

```text
34100000         211222333000181                    00000 000000000000  EMPRESA EXEMPLO PAGADORA LTDA BANCO ITAU SA                           210072024093000000001084
```

Linha 3 — Segmento G do título 1 (código de barras embutido nas posições 018–061: banco `341`, moeda `9`, DAC `8`, fator `9778`, valor `0000123456`, campo livre…; cedente `12345678000195`):

```text
3410001300001G 01341989778000012345612341000123450567890000002012345678000195FORNECEDOR EXEMPLO MATERIAIS L1507202400000000012345600000000000000009NF-2024-001    12345           10201072024000000000000000000000000000000000000000000150720240
```

Linha 4 — Segmento H do título 1 (avalista = o próprio cedente; instruções livres):

```text
3410001300002H 012012345678000195FORNECEDOR EXEMPLO MATERIAIS LTDA       000000000000000000000000000000000000000000000000000000000000000000000000000000000000000PAGAR PREFERENCIALMENTE VIA DDA AUTORIZADOCUMENTO FICTICIO PARA EXEMPLO
```

> Espaços à direita podem ser suprimidos por editores ao exibir o `.md` — o arquivo [`.cnab240.txt`](exemplos/dda-retorno-exemplo.cnab240.txt) é a versão byte-exata (240 caracteres por linha, verificado com `awk '{print length}'`).

### 4.1 Os 3 boletos contidos (conferidos por re-leitura posicional)

| # | Cedente (CNPJ fictício válido) | Valor | Vencimento | Doc | Espécie | Linha digitável derivada |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | FORNECEDOR EXEMPLO MATERIAIS L… (`12.345.678/0001-95`) | R$ 1.234,56 | 15/07/2024 | NF-2024-001 | 02 (DM) | `34191.23413 00012.345054 67890.000002 8 97780000123456` |
| 2 | CONDOMINIO EDIFICIO EXEMPLO (`98.765.432/0001-98`) | R$ 850,00 | 20/07/2024 | BOL-2024-0712 | 02 (DM) | `34191.23413 00067.890053 67890.000002 5 97830000085000` |
| 3 | SERVICOS EXEMPLO DIGITAIS LT… (`55.667.788/0001-86`) | R$ 99,90 | 05/08/2024 | DP-8842 | 23 (NF) | `34191.23413 00024.680050 67890.000002 1 97990000009990` |

O título 2 exercita o desconto do segmento G (código `1`, limite 15/07/2024, R$ 50,00) repetido como instrução livre no H. Títulos 2/3 têm avalista em branco no H (zeros) — compare o H do título 1, preenchido com o cedente.

## 5. Como o exemplo foi validado

Re-leitura independente a partir das posições do manual (não reusando as funções geradoras):

- Todas as 10 linhas com exatos **240 caracteres**; tipos de registro `0,1,3,3,3,3,3,3,5,9`.
- CNPJ da sacada e dos 3 cedentes com **dígitos verificadores válidos**.
- **DAC do código de barras** (módulo 11) confere nos 3 títulos; linha digitável derivada tem DVs módulo 10 consistentes — ou seja, o par G+H reconstruído passa nas validações que o RF03 do projeto já implementa.
- **Trailer de lote:** qtd `8` e valor `2184.46` = soma dos nominais dos G; **trailer de arquivo:** `1` lote, `10` registros.
- Datas `DDMMAAAA` válidas; `fator de vencimento` = dias desde 07/10/1997 (9778/9783/9799, sem virada de ciclo — por isso o exemplo é datado de 2024).

## 6. Ressalvas do exemplo (o que é fictício ou simplificado)

- **Dados todos fictícios** (empresas, CNPJs gerados com DV válido, conta/agência zeradas conforme o conteúdo "ZEROS" do manual para headers de retorno DDA, datas de 2024 para fator sem ciclo).
- **Campo livre do código de barras é específico de cada banco** — o exemplo usa uma composição simplificada documentada no gerador (agência+carteira+nosso número+conta); num arquivo real, a estrutura interna é a do banco emissor e o parser do Confere só precisa tratá-la como os 25 dígitos opacos dos quais se deriva a linha digitável.
- **Layouts `084` (arquivo) e `022` (lote)** conforme o manual Itaú de 2012; versões posteriores e variações por banco existem (ver `pesquisa-dda.md` §3.5) — um parser de verdade deve ser dirigido pela configuração de layout da Febraban vigente.
- Códigos de ocupação de campos não exercitados no exemplo (protesto, código de juros de mora, operação do header de lote) foram preenchidos com valores-zero plausíveis apenas para completar os 240 caracteres; o parser MVP os ignora.
- Nomes de cedente são truncados em 30 caracteres no segmento G (limite do campo) — comportamento fiel ao layout, como se vê nos títulos 1 e 3.

## 7. Referências

- Itaú — *DDA Intercâmbio Eletrônico de Arquivos — Layout CNAB 240* (PDF, jan/2012; fonte primária das posições `084`/`022`, segmentos G/H e notas 8/9/11/12): <https://download.itau.com.br/bankline/varredura_dda_itau.pdf>
- Febraban — *Layout Padrão CNAB 240 Posições V10.9* (PDF, ago/2023; §1.1 lista os serviços/produtos cobertos e o sumário mapeia segmentos por serviço): <https://cmsarquivos.febraban.org.br/Arquivos/documentos/PDF/Layout%20padrao%20CNAB240%20V%2010%2011%20-%2021_08_2023.pdf>
- Finnet — *CNAB: o que é, como funciona e como implementar* (remessa/retorno, CNAB 240 vs 400, canal vs formato): <https://finnet.com.br/o-que-e-cnab-e-como-ele-funciona>
- Complemento DDA (fluxo, APIs, Open Finance): [`pesquisa-dda.md`](pesquisa-dda.md)
