# Pesquisa DDA — formato de arquivo, API Santander, ERPs e relação com Open Finance

- **Natureza:** registro de pesquisa da Frente 2 (Buyer Core), 29/12/2026. Não é decisão de implementação.
- **Contexto no projeto:** `docs/decisoes-stack.md:7-8` deixou em aberto "Qual ERP/formato de arquivo será a referência? — DDA? (json api banco)"; `REQUISITOS.md` trata a entrada como "boletos chegam do ERP" (RF01, *Simulado*) e a devolução da decisão ao ERP (RF18, *Falta*). Este documento alimenta essa escolha.
- **Fontes:** links fornecidos pelo autor, acessados em 29/12/2026 (ver §8; limitações de acesso assinaladas onde houve).

## Resumo executivo

1. **DDA não é uma API pública padronizada.** É um trilho de apresentação eletrônica de boletos via CIP (Câmara Interbancária de Pagamentos), operado banco a banco desde 2009. O pagador adere como *sacado eletrônico* no seu banco e passa a ver, nos canais desse banco, todos os boletos registrados contra ele — de qualquer emissor.
2. **O formato dominante é arquivo texto posicional CNAB 240** (arquivo *retorno* de varredura DDA, 240 bytes/linha, segmentos `G`/`H`), com layout-padrão Febraban e variações por banco. É o que ERPs importam (Senior, Globaltec) e o que fintechs de integração aceitam via upload (Tecnospeed).
3. **"API de DDA" no mercado significa, na prática, uma de três coisas:** (a) upload do arquivo CNAB para uma API de terceiro que processa e devolve títulos em JSON (Tecnospeed); (b) API REST/JSON proprietária do banco, com aplicação credenciada — Santander Payment Hub com sandbox via portal (§4), Banco do Brasil via integrador (BankPlus/Invent: `client_id`/`client_secret` só após aprovação); (c) apresentação dos boletos nos canais do próprio banco (internet banking/app/ERP plugado), sem API para terceiros.
4. **Open Finance Brasil não inclui DDA** porque seu escopo é definido regulamentarmente em fases (dados abertos → dados cadastrais/transacionais → iniciação de pagamentos Pix → crédito/investimentos/seguros etc.) e nenhuma fase/groupo de API cobre "boletos a pagar apresentados" nem o trilho CIP de débito autorizado (§6).
5. **Recomendação para o MVP do Confere:** manter a entrada simulada já especificada (contrato normalizado JSON via webhook/analyze, RF01/RF18) e, como adapter opcional de baixo custo, **importação manual de arquivo DDA CNAB 240** (parser posicional dos segmentos G/H — §3). A API real do Santander (§4) é um adapter viável atrás da mesma interface — sandbox acessível via aplicação no portal, produção exigindo workspace/convênio — e fica como stretch pós-MVP, junto dos demais bancos/ERPs como TODO (§7).

## 1. O que é o DDA e como funciona

O Débito Direto Autorizado, disponível desde outubro de 2009, substitui o boleto em papel pela apresentação eletrônica: o boleto de cobrança registrada emitido contra um pagador aderente é disponibilizado nos canais eletrônicos do banco do pagador, que pode pagá-lo ali mesmo (cartilha Santander/Febraban: "seu banco… todos os boletos registrados em seu nome — independente do banco ou entidade emissora").

Pontos que importam para o desenho do Confere:

- **Adesão prévia obrigatória.** Pessoa física ou jurídica cadastra-se como *sacado eletrônico* no banco de relacionamento (internet banking, agência, canais digitais). Sem adesão, nenhum boleto aparece via DDA — é um contrato bancário por empresa/CNPJ, não um serviço público consultável.
- **Não há débito automático.** Aderir ao DDA não debita a conta sozinho: o débito só ocorre **mediante autorização do sacado a partir da apresentação eletrônica do boleto** (cartilha, Q6/Q7). É a diferença estrutural para o *débito automático* de convênios (conta de luz etc., autorização permanente): no DDA, cada boleto apresentado é autorizado (ou não) no canal.
- **Escopo de títulos:** boletos de cobrança registrada e, desde 2012, faturas de cartão PF. A cartilha de 2020 assinala que tributos (IPTU/IPVA) e concessionárias de serviço público **não** estavam incluídos "neste momento" — condição datada; confirmar a elegibilidade atual por tipo de título antes de assumir cobertura.
- **Agregados:** o sacado pode incluir dependentes/filiais (correntistas ou não do mesmo banco) e passa a receber também as apresentações deles, respondendo pela formalização — relevante para o desenho multi-CNPJ/empresa do Buyer (RNF02, isolamento por empresa).
- **Atores:** beneficiário/cedente (emissor), banco do beneficiário (registra o boleto), CIP (central que operacionaliza o intercâmbio entre bancos), banco do sacado (apresenta no canal), sacado eletrônico (pagador aderente) e *sacado eletrônico autorizado* (terceiro autorizado a visualizar/pagar em nome do aderente — papel próximo ao do nosso agente, mas concedido no canal do banco, não via API aberta).

## 2. Como os boletos chegam ao pagador/ERP — três vias observadas

| Via | Como funciona | Quem a usa |
| --- | --- | --- |
| **Arquivo retorno CNAB 240** (varredura) | O banco do sacado gera arquivo texto (240 bytes/linha) com todos os boletos DDA do dia; a empresa baixa do internet banking/teleprocessamento e importa no ERP | Itaú (manual de layout), Senior (importação F510DDA), Globaltec UAU (layout configurável), Tecnospeed (upload ao fluxo manual) |
| **API do banco com credenciamento** | A empresa é credenciada pelo banco (ou via parceiro integrador com relacionamento direto); troca `client_id`/`client_secret` e importa automaticamente | Banco do Brasil via BankPlus/Invent (credenciais de produção só após aprovação da aplicação) |
| **Apresentação no canal/ERP plugado** | Boletos visíveis no internet banking/app e em sistemas plugados ao banco | Internet banking Santander (cartilha: "ou sistemas de ERP das empresas") |

Banco do Brasil e Santander mantêm página/guia de API de DDA para desenvolvedores (Santander: "Authorized Direct Debit", §4). O acesso efetivo é credenciado — no Santander, o sandbox é self-service para quem cria uma aplicação no portal (com certificado mTLS), mas produção exige workspace/convênio; no BB, o credenciamento passa pelo integrador. O padrão do mercado é o integrador (BankPlus, Tecnospeed) absorver esse credenciamento e revender a integração ao ERP.

## 3. O formato de arquivo: CNAB 240 retorno DDA

### 3.1 Estrutura geral (manual Itaú, jan/2012, CNAB 240)

Arquivo texto, um registro por linha, **240 bytes por registro**, sem compactação. Estrutura:

```
Header de Arquivo (tipo 0)
└─ Header de Lote (tipo 1, versão de layout do lote '022' no manual de 2012)
   ├─ Detalhe Segmento G (tipo 3)  ← o boleto
   ├─ Detalhe Segmento H (tipo 3)  ← sacador/avalista, descontos, multa, instruções
   ├─ ...
   ├─ Trailer de Lote (tipo 5)     ← qtd. de registros e valor total dos títulos do lote
└─ Trailer de Arquivo (tipo 9, lote 9999) ← totais de lotes/registros
```

- Um arquivo pode conter vários lotes (um por variação de CNPJ da empresa sacada). Há duas modalidades de geração: **um arquivo/lote único** com varredura pela raiz do CNPJ (matriz+filiais juntos; header de lote = header de arquivo) ou **um arquivo por CNPJ** (matriz e cada filial em arquivo/lote próprio). Para o Confere, isso define se a importação é por empresa-tenant ou consolidada — o isolamento por empresa (RNF02) favorece tratar cada lote como escopo de um `companyId`.
- Header de arquivo carrega banco, agência/conta da empresa, nome, código do arquivo retorno `'2'`, data/hora de geração, nº sequencial e **versão do layout do arquivo** (`'084'` no manual de 2012). A versão é o gancho de evolução: parsers devem aceitar layouts por versão.
- Teleprocessamento (troca eletrônica direta) é a via recomendada pelo banco no manual; o fallback manual é baixar o arquivo do canal e importar — exatamente o fluxo que os ERPs documentam.

### 3.2 Segmento G (obrigatório) — onde mora o boleto

Posições 1-based do manual Itaú (CNAB 240). Campos úteis ao Confere marcados com a correspondência no domínio:

| Posições | Campo | Uso no Confere |
| --- | --- | --- |
| 001–003 / 018–020 | Código do banco (câmara) / código do banco do cedente | Identifica o emissor da cobrança |
| 016–017 | Código de movimento | `01` entrada de títulos; demais = alterações/baixa/protesto — eventos sobre o mesmo boleto |
| 021–061 | Código de barras desmembrado (moeda 021, DAC 022, fator vencimento 023–026, valor 027–036 `9(08)V9(2)`, campo livre 037–061) | **Reconstrói a linha digitável** → alimenta o parser/validador de DV já feito (RF03) |
| 062–077 | Tipo de inscrição do cedente (`1`=CPF, `2`=CNPJ) + nº | **CNPJ/CPF do beneficiário** → chave de fornecedor (RF04, seed #8) |
| 078–107 | Nome do cedente (30) | Razão social do beneficiário |
| 108–115 | Data de vencimento `DDMMAAAA` | Vencimento (RF02) |
| 116–130 | Valor nominal do título `9(13)V(2)` | **Valor a pagar** (RF02) |
| 131–147 | Quantidade de moeda (5 casas) + código da moeda (`09`=Real) | Valor efetivo/moeda dos títulos variáveis |
| 148–162 | Nº do documento (DP, NF…) | Documento de cobrança do cedente |
| 163–181 | Agência cobradora + DAC, praça, carteira, espécie do título (`02`=DM, `04`=DS, `23`=NF…) | Roteamento/classificação |
| 182–189 | Data de emissão | Emissão |
| 190–228 | Juros de mora/dia, 1º desconto (código, data limite, valor/percentual) | Encargos — insumo futuro de decisão, não do MVP |
| 229–239 | Protesto (código + dias) e data limite de pagamento | — |
| 240 | Código de juros de mora | — |

### 3.3 Segmento H (obrigatório) — complementos

- **Sacador/avalista:** tipo de inscrição (018), número (019–033) e nome (034–073) — quem avaliza o título, distinto do cedente no segmento G.
- **2º e 3º descontos** (código/data/valor), **multa** (código/data/valor ou %), **abatimento** (146–160), e **instruções 1 e 2** livres (161–240) — textos do cedente ao sacado.

### 3.4 Totais e conferência

Trailer de lote traz quantidade de registros e **valor total dos títulos em cobrança** (`9(16)V(2)`); trailer de arquivo, totais de lotes e registros. Um parser de importação deve conferir esses totais contra os segmentos G lidos — arquivo truncado/adulterado é detectável sem rede.

### 3.5 Variações por banco

O layout-padrão é o da Febraban, mas **cada banco pode ter o seu leiaute ou variações do padrão** (Senior). Por isso o ERP Globaltec UAU trata o layout como configuração por banco (registro, segmento, posição inicial, tamanho por campo; botão *Default* preenche o padrão Febraban, resto é manual), e a Senior seleciona o layout de importação por portador/banco (ex.: "00084-Débito Direto Autorizado - Itaú" — o `084` coincide com a versão do header de arquivo do manual Itaú). Software de importação sério, portanto, é **dirigido por configuração de layout versionada**, não por posições fixas no código.

### 3.6 O que um parser MVP precisaria

Mínimo viável sobre um arquivo retorno real: aceitar `.txt` de 240/linha → validar headers/trailers e totais → por par G+H, extrair linha digitável/código de barras, CNPJ+nome do cedente, vencimento, valor nominal, nº documento, movimento → emitir o boleto no contrato interno normalizado. Anexos de configuração por banco (posições) só quando um segundo banco entrar.

## 4. A API do Santander ("Authorized Direct Debit") — especificação obtida

A especificação foi obtida em 29/12/2026 a partir do deep link do Developer Portal (`…/authorized-direct-debit#/paths/workspaces-workspace_id--authorized_direct_debits/get`): o portal é uma SPA (Stoplight), cujo conteúdo é servido pelo CMS público do portal; a spec ativa é o documento `document.yaml` (OpenAPI 3.0.3, título **Payment Hub**, versão **1.1.7**).

### 4.1 Hub e ambientes

O DDA é um recurso do **Payment Hub** (`management_payments_partners/v1`) — o mesmo hub que paga boletos, Pix, tributos, débitos veiculares e TED. Servidores declarados na spec (as strings trazem sufixo de rótulo; usar só a URL):

- Sandbox: `https://trust-sandbox.api.santander.com.br/management_payments_partners/v1`
- Homologação: `https://trust-open-h.api.santander.com.br/management_payments_partners/v1`
- Produção: `https://trust-open.api.santander.com.br/management_payments_partners/v1`

Pelo guia de onboarding, o **sandbox é self-service**: login no portal → criar aplicação → credenciais. Produção para pagamentos próprios exige workspace tipo `PAYMENTS` e o convênio de "Pagamento a Fornecedores" ativo no Internet Banking PJ.

### 4.2 Workspace (pré-requisito de tudo)

Nenhum recurso do hub é acessado sem **workspace**: `POST /workspaces` com `type=PAYMENTS` e `mainDebitAccount {branch, number}` (agência até 4 dígitos, conta até 12 com zeros à esquerda), mais contas adicionais opcionais. Flags por modalidade — para DDA, o guia impõe: `bankSlipAvailableActive=true` **e** `bankSlipPaymentsActive=true`. Webhook DDA: `bankSlipAvailableWebhookActive=true` + `webhookURL` (https, ≤350 caracteres).

### 4.3 Endpoints DDA

| Operação | Endpoint | Observação |
| --- | --- | --- |
| Consulta em lista | `GET /workspaces/{workspace_id}/authorized_direct_debits` | Filtros obrigatórios na spec: `initialDueDate`, `finalDueDate` (YYYY-MM-DD); opcionais: `beneficiaryDocument`, `titleSituation`, `_limit` (guia: máx. 200/página), `_pageNumber`. Resposta paginada (`_pageable` + `_content[]`) |
| Consulta detalhada | `GET /workspaces/{workspace_id}/authorized_direct_debits/{authorized_direct_debit_code}` | `authorizedDirectDebitCode` = identificação do título no banco; opcional `payerDocumentNumber` |
| _(legado)_ | `GET /workspaces/{workspace_id}/available_bank_slips` | Resumo na spec: *"will be discontinued soon"* — sucessor é o endpoint acima (schemas `…V2`) |
| Webhook (saída) | POST para a `webhookURL` da workspace | Disparado quando um boleto é emitido no CNPJ do cliente (inclusive agregados/autorizados). Campos: `dueDate`, `code` (linha digitável), `paymentLimitDate`, `payerDocumentNumber`, `nominalValue`, `beneficiary`, `finalBeneficiary` |

Divergência encontrada: o guia ("Consulta em Lista") lista filtros que a spec 1.1.7 não declara (`titleOrigin`, `originAggregates`, `originAuthorized`, `bankNumber`, `initialValue`/`finalValue`). Tratar a spec como contrato e o guia como intenção — confirmar no sandbox antes de depender deles. `titleSituation` (spec): `ALL | OPEN_TO_EXPIRE | OPEN_EXPIRED | SCHEDULED | PAID | ISSUED | HIDDEN`.

### 4.4 Modelo do título (o que mapear)

Lista (`AuthorizedDirectDebitBaseV2`, itens exigem `id`, `name`, `registrationNumber` do beneficiário) e detalhe (`AuthorizedDirectDebitDetails`) compartilham: `code` (linha digitável, string ~47 dígitos), `authorizedDirectDebitCode` (id no banco), `authorizedDirectDebitId` (id na **Núclea** — confirma a CIP de hoje), `bankCode`, `bankIdentificationNumber` (nosso número), `kindCode`/`kind` (espécie, ex. `02`/`DM - DUPLICATA MERCANTIL` — mesma tabela do CNAB), `dueDate`, `paymentLimitDate`, `nominalValue`, `minimumValue`, `payerDocumentType` (`F`/`J`) + `payerDocumentNumber` + `payerName`, `beneficiary {beneficiaryType, beneficiaryDocument, beneficiaryName, beneficiaryIdentificationNumber}` e `finalBeneficiary`. Só o detalhe traz: `situationCode`/`situationDescription` (ex. `EM ABERTO`), `documentDate`, `writeOffValue`, `discountsValue`, `rebateValue`, `otherAdditionsValue`, `feesValue`, `fineValue` e `calculated {referenceDate, values{total, discounts/rebate/fees/fine}}` (valores calculados pelo banco).

**Armadilha de formato:** valores monetários vêm como **string com vírgula decimal** (`"13,45"`), não número — o adapter precisa normalizar para decimal antes do contrato interno (e para comparar com os caps em R$ do mandato).

Erros: envelope único (`_errorCode`, `_message` ≤30, `_details` ≤100, `_timestamp`, `_traceId`, `_errors[]` opcional) para 400/401/403/404/405/406/410/422/429/499/5xx.

### 4.5 Autenticação (mTLS + OAuth 2.0)

Exige os dois esquemas da spec em conjunto: header `X-Application-Key` (o *client id* da aplicação) **e** `Authorization: Bearer <JWT>`. O JWT sai de `POST /auth/oauth/v2/token` (`grant_type=client_credentials`, `client_id`, `client_secret`) sobre **mTLS** com certificado da aplicação (CRT+KEY ou PFX; hosts `trust-sandbox…`/`trust-open…`); o token vive **15 minutos** e é vinculado ao fingerprint do certificado (RFC 8705). Ou seja: JSON estruturado e sandbox acessível, mas autenticação de nível bancário (certificado) — custo real de um adapter de produção; em sandbox, é o preço de explorar.

### 4.6 Conclusão prática

A API Santander entrega exatamente o dado do DDA em JSON paginado + detalhe + webhook, mapeável 1:1 para o contrato interno (linha digitável→RF03, beneficiário→RF04, valor/vencimento→RF02). Para o MVP, o importador CNAB (§3) cobre o mesmo dado sem certificado/credenciamento; o adapter Santander é o caminho realista de "fonte real" pós-MVP, começando pelo sandbox do portal.

## 5. Quem já implementa: ERPs e integradores

| Sistema | Como implementa DDA | Fato útil para o Confere |
| --- | --- | --- |
| **Senior Gestão Empresarial** | Importação de arquivo eletrônico do banco (tela F510DDA) com **leiaute por banco** selecionado no cadastro do portador; cria título novo ou atualiza código de barras/vencimento/valor do existente; título pode nascer *previsto* ou *efetivo* | O arquivo retorno é tratado como **fonte de atualização de movimento** (registro/alterações/baixas), não só de entrada — espelha os códigos de movimento CNAB |
| **Globaltec UAU** | Configuração tela-a-tela do layout por banco (registro/segmento/posição/tamanho), *Default* = padrão Febraban; ferramenta de verificação lê um `.txt` e mostra os campos principais encontrados | Confirma o desenho dirigido por configuração (§3.5) e que "verificar arquivo" é funcionalidade esperada de importador |
| **Tecnospeed (API Pagamento Bancário)** | **API de upload do CNAB 240** (segmentos G/H, arquivo gerado pelo banco do cliente): fluxo manual = cliente baixa o arquivo do internet banking e sobe via `POST /api/v1/dda` (multipart: arquivo + conta; headers `cnpjsh`, `tokensh`, `payercpfcnpj`); fluxo automático via VAN dispensa o upload. Depois consulta os títulos processados por `uniqueId` | "API de DDA" vendida ao mercado é, neste caso, **processamento do arquivo CNAB como serviço** — valida o caminho "importação manual de arquivo" do MVP e mostra o contrato mínimo (arquivo + conta pagadora) |
| **BankPlus/Invent (Banco do Brasil)** | API do BB permite importação **automática**; exige ticket de credenciamento das empresas (CNPJs com contrato no BB), credenciais de produção só após aprovação | O caminho automático existe, mas é **contrato + credenciamento por cliente**, não API pública — reforça o desenho MVP-simula/agora, adapter-depois |
| **SAP S/4HANA Cloud** | Há página de ajuda sobre DDA no portal SAP (link fornecido) | Conteúdo não extraível no ambiente (portal JS); não afirmamos nada além da existência do tópico na documentação |

Leitura transversal: **nenhum ERP conecta direto num feed público de DDA.** Todos consomem arquivo CNAB (manual ou VAN) ou API credenciada de banco. A integração "ERP webhook/JSON" que o Confere já especifica (RF01/RF18) é uma simplificação de MVP sobre esse mundo — defensável para a banca desde que declarada: entrada simulada normalizada + importador CNAB como evidência de formato real.

## 6. Por que o Open Finance Brasil não inclui DDA

### 6.1 O que está documentado

1. **O escopo do Open Finance é fechado por regulamentação e fatiado em fases/grupos de API.** O catálogo oficial de especificações organiza as APIs em: Dados Abertos, Dados Cadastrais e Transacionais (contas, transações, cartões, crédito, investimentos…), Serviços (iniciação de pagamentos — Pix), Portabilidade de Crédito, além de segurança/diretório/certificação. **Não existe grupo de API para apresentação de boletos a pagar, DDA ou débito autorizado.** A página institucional resume o sistema como compartilhamento de dados com consentimento + iniciação de pagamentos, sob governança BCB/Associação Open Finance.
2. **Iniciação de pagamento no Open Finance é Pix.** A jornada regulada é: terceiro iniciador pede consentimento, inicia um Pix na instituição detentora e acompanha o estado. O DDA não se encaixa: a apresentação do boleto é um ato do trilho CIP entre bancos, e o pagamento só sai por autorização do sacado **no canal do próprio banco** — não há iniciação por terceiro nem consentimento dinâmico por transação no modelo Open Finance.
3. **Dado do Open Finance é dado da conta já existente; boleto DDA apresentado é obrigação ainda não liquidada.** Transações compartilhadas via Open Finance são movimentos de conta (incluem DDA *pago*, já debitado). O valor do DDA para um ERP está exatamente no pré-pagamento — títulos apresentados e não pagos — que moram no registro da CIP/cobrança, fora do conjunto de dados cadastrais/transacionais especificado.
4. **O trilho é anterior e paralelo.** DDA opera desde 2009 sob governança Febraban/CIP, com adesão contratual banco↔sacado e intercâmbio de arquivos CNAB. O Open Finance (2020/2021) foi desenhado sobre dados e pagamentos Pix por APIs padronizadas com certificação — trilhos legados (DDA, débito automático de convênios, salário) ficaram fora do mandato inicial e seguiram com seus integradores (VANs, fintechs de CNAB, APIs credenciadas por banco).

### 6.2 Inferência fundamentada (não consta como justificativa oficial pública)

- **Prioridade regulatória:** o BCB concentrou o mandato inicial onde a portabilidade destravava competição (dados do cliente, Pix). Migrar o DDA exigiria nova frente normativa (API padronizada de "contas a pagar apresentadas", modelo de consentimento para visualizar obrigações de terceiros/agregados, certificação) sem urgência competitiva equivalente — os bancos já expõem o DDA nos próprios canais e via ERPs integrados.
- **Governança separada:** DDA é um arranjo de mercado (Febraban/CIP) com regras próprias de adesão e responsabilização; o Open Finance é arranjo regulado com associação própria. Absorver um no outro é decisão de governança, não apenas técnica.
- **Risco operacional do débito:** autorizar débito em conta a partir de apresentação eletrônica carrega risco de fraude/contestação distinto do de compartilhar dados ou iniciar um Pix puntual — plausivelmente fora do apetite inicial do desenho.

Implicação prática: **não existe "API DDA do Open Finance" para plug-ar** — qualquer integração real passa por arquivo CNAB, API credenciada do banco ou integrador terceirizado. Para a banca, a frase defensável é: *"DDA não está no escopo do Open Finance; nosso adapter de entrada trata o formato real (CNAB 240) atrás do contrato normalizado, e a fonte simulada é o ERP/webhook do RF01."*

## 7. Recomendação de desenho para o Confere (para discussão)

1. **Manter o MVP no contrato normalizado** (`fonte`/webhook → boleto interno → triagem → decisão → devolução ao ERP), como já especificado em RF01/RF18 e no item aberto de `decisoes-stack.md`.
2. **Adapter opcional "importação manual DDA"** (baixo custo, alto valor de evidência): upload de `.txt` CNAB 240 → parser de headers/trailers + segmentos G/H (§3.6) → mesmos boletos internos (linha digitável reconstruída valida DV pelo RF03 já feito; cedente casa com o seed por CNPJ, RF04). Baixa complexidade e demonstra o formato real sem credenciamento bancário.
3. **Layouts por banco como configuração** quando um segundo banco entrar (precedente Globaltec/Senior) — não fixar posições no código além do padrão Febraban do MVP.
4. **API Santander real: adapter pós-MVP viável** — spec já obtida (§4): explorar o sandbox (aplicação no portal → credenciais + certificado mTLS → workspace `PAYMENTS` com flags DDA) e mapear lista/detalhe/webhook para o contrato interno (atenção: valores como string `"13,45"`). Não bloquear o MVP por isso.
5. **Declarar a simulação** na entrega: entrada via ERP simulado/webhook + importador CNAB de exemplo; elegibilidade de tipos de título (tributos/concessionárias) confirmada antes de prometer cobertura (§1).

TODOs explícitos: (a) exercitar o sandbox Santander com credenciais/certificado reais do portal definidos em §4.5 (validar token mTLS e os filtros do guia que a spec 1.1.7 não declara — §4.3); (b) manual CNAB 240 vigente Febraban (o manual Itaú de 2012 prova o formato, mas versões de layout podem ter evoluído); (c) página SAP de DDA (conteúdo não extraído); (d) elegibilidade atual de tributos/concessionárias no DDA; (e) cartilha Febraban em texto (PDF só-imagem, sem OCR no ambiente — usada apenas via cartilha Santander equivalente).

## 8. Referências (acessadas em 29/12/2026)

- Santander Developer Portal — *Authorized Direct Debit* (guia + spec Payment Hub v1.1.7 `document.yaml`, obtida via CMS do portal em 29/12/2026; deep link da operação de lista): <https://developer.santander.com.br/api/user-guide/authorized-direct-debit>, <https://developer.santander.com.br/api/user-guide/authorized-direct-debit#/paths/workspaces-workspace_id--authorized_direct_debits/get>
- Santander/Febraban — Cartilha do Cliente DDA (PDF, 20 págs.): <https://cms.santander.com.br/sites/WPS/documentos/Arq-generico-DDA_cartilhaCLiente/18-04-18_202007_dda_cartilhacliente.pdf>
- Febraban — Cartilha DDA (PDF só-imagem, 16 págs.): <https://cmsarquivos.febraban.org.br/Arquivos/documentos/PDF/CartilhaDDA.pdf>
- Itaú — *DDA Intercâmbio Eletrônico de Arquivos — Layout CNAB 240* (PDF, jan/2012; fonte primária do §3): <https://download.itau.com.br/bankline/varredura_dda_itau.pdf>
- nfe.io — *API DDA: o que é, como funciona e como integrar ao ERP*: <https://nfe.io/blog/gestao-empresarial/api-dda-o-que-e-como-funciona-e-como-integrar-ao-erp/>
- Tecnospeed — *Começando com a API de DDA* / *Fluxo Manual e Automático* / *Envio do arquivo DDA*: <https://atendimento.tecnospeed.com.br/hc/pt-br/articles/26632687978007-Comece-por-aqui-Primeiros-passos-com-a-API-de-DDA-da-Tecnospeed>, <https://atendimento.tecnospeed.com.br/hc/pt-br/articles/36645443596183-Entendendo-o-Fluxo-Manual-e-o-Fluxo-Autom%C3%A1tico-de-Arquivos-DDA>, <https://atendimento.tecnospeed.com.br/hc/pt-br/articles/26626379984663-Envio-do-arquivo-DDA>
- Invent BankPlus — *Contrato de Pagamento, particularidades API Banco do Brasil — DDA* (credenciamento): <https://atendimento.inventsoftware.info/kb/pt-br/article/487784/bankplus-pagamento-contrato-de-pagamento-particularidades-de-con>
- Globaltec UAU — *Como configurar layout de arquivo DDA* (posições por banco, default Febraban): <https://ajuda.globaltec.com.br/virtuau/como-configurar-layout-de-arquivo-debito-direto-autorizado-dda/>
- Senior Gestão Empresarial — *Débito Direto Autorizado (DDA)* (importação F510DDA, leiaute por banco): <https://documentacao.senior.com.br/gestaoempresarialerp/5.10.4/manual-processos/financas/gestao-de-contas-pagar/debito-direto-autorizado/>
- SAP S/4HANA Cloud Help — tópico DDA (conteúdo não extraído, portal JS): <https://help.sap.com/docs/SAP_S4HANA_CLOUD/0864cb07010642b3bde45a20de4975bc/39e3b9d3719e4cf5ad327404bd877645.html?locale=pt-BR>
- Open Finance Brasil — institucional e catálogo de APIs: <https://openfinancebrasil.org.br/o-que-e-o-open-finance/>, <https://openfinancebrasil.org.br/>, especificações em <https://openfinancebrasil.atlassian.net/wiki/spaces/OF/pages/17367659/Especifica+es+de+APIs>
