# Infra do Confere

A base do Confere na AWS (`us-east-1`), escrita em CDK com TypeScript.

> **Situação em 30/12/2026:** pronta e testada em uma AWS simulada. **Ainda não foi publicada na AWS real.**
> A API do Buyer já usa o Buyer Core; a Lambda do Seller publica `/health` e as duas rotas de descoberta, e devolve `501` nas demais rotas até o código do Seller entrar.

- [Como é](#como-é)
- [Entra agora](#entra-agora) · [Entra depois](#entra-depois) · [A decidir](#a-decidir)
- [Rodar os testes](#rodar-os-testes)
- [Publicar na AWS](#publicar-na-aws)
- [Cuidados](#cuidados)

## Como é

São duas stacks que não se conhecem: quem compra (Buyer) e quem vende (Seller) só conversam pela internet.

```mermaid
flowchart LR
  P([Pessoa]) --> Site[Site<br/>Amplify]
  subgraph B[ConfereBuyer]
    Site
    Login[Login<br/>Cognito]
    ApiB[API do Buyer]
    LB[Lambda do Buyer]
    TB[(Tabela do Buyer)]
    SM[/Segredo dos mandatos/]
    SC[/Chave da carteira/]
    LP[Lambda de pagamento]:::depois
  end
  subgraph S[ConfereSeller]
    ApiS[API do Seller] --> LS[Lambda do Seller] --> TS[(Tabela do Seller)]
  end
  Site -- entra --> Login
  Site -- pedido com token --> ApiB
  ApiB -. confere o token .-> Login
  ApiB --> LB --> TB
  LB --> SM
  LB -.-> LP
  LP -.-> SC
  LP -. x402 .-> ApiS
  classDef depois stroke-dasharray: 5 5
```

O que está tracejado em volta da Lambda de pagamento ainda não existe.

| Arquivo | O que cria |
|---|---|
| [`lib/confere.ts`](lib/confere.ts) | As duas stacks e a revisão de segurança (cdk-nag) |
| [`lib/login.ts`](lib/login.ts) | Cognito: entrada só por convite, senha forte e grupos |
| [`lib/rotas.ts`](lib/rotas.ts) | **A lista de rotas do Buyer.** Rota nova precisa entrar aqui |
| [`lib/api.ts`](lib/api.ts) | Entrada HTTPS, limite de pedidos, CORS e registro de acesso |
| [`lib/tabela.ts`](lib/tabela.ts) | DynamoDB com `pk` e `sk`, backup contínuo e validade em `expiraEm` |
| [`lib/segredos.ts`](lib/segredos.ts) | Segredo dos mandatos e lugar da chave da carteira |
| [`lib/funcao.ts`](lib/funcao.ts) | Lambda em Node 24, com logs de 30 dias |
| [`lib/site.ts`](lib/site.ts) | Endereço do site no Amplify |

### Variáveis que cada Lambda recebe

| Buyer | Seller |
|---|---|
| `BUYER_STORAGE`, `BUYER_DYNAMODB_TABLE` | `SELLER_DYNAMODB_TABLE`, `SELLER_PAY_TO`, `SELLER_ASSET`, `SELLER_BASIC_AMOUNT`, `SELLER_FULL_AMOUNT` |
| `BUYER_MANDATE_SIGNING_SECRET_ARN` (o endereço do segredo, não o valor), `BUYER_MANDATE_SIGNING_KEY_ID` | |
| `COGNITO_USER_POOL_ID`, `COGNITO_CLIENT_ID` | |
| `NODE_ENV=production`, `SERVICO` | `NODE_ENV=production`, `SERVICO` |

### Empresa e perfil

Vêm dos grupos do Cognito, na informação `cognito:groups` do token de acesso: `empresa-alpha` ou `empresa-beta` para a empresa, e `admin` para administradores. O backend deve recusar quem não tiver exatamente uma empresa.

## Entra agora

- [x] Login com auto-cadastro desligado, senha provisória e grupos por empresa
- [x] Uma tabela para o Buyer e outra para o Seller. As Lambdas leem e gravam, mas não apagam
- [x] Duas APIs independentes. No Buyer, tudo exige login, menos `/health`
- [x] Segredo que assina os mandatos, sorteado pela AWS
- [x] Lugar para a chave da carteira. Está vazio, e nenhuma Lambda pode ler
- [x] Endereço do site, ainda sem os arquivos
- [x] Código do Buyer na Lambda, lendo o segredo pelo ARN no Secrets Manager
- [x] Empresa e perfil lidos dos grupos do token Cognito, recusando quem não tem exatamente uma empresa
- [x] Testes das regras de segurança

## Entra depois

| O quê | Depende de |
|---|---|
| Primeiro deploy e usuários da demo | Nada |
| Decisões e cache de dossiê gravados no DynamoDB, e análise ligada às decisões | PRs #38 e #39 |
| Handler Lambda do Seller e descoberta com as ofertas configuradas | Esta implementação |
| Lambda de pagamento, chamada só pelo Buyer e a única a ler a chave da carteira | Código do x402 |
| Chat com Haiku 4.5 no Bedrock (`us.anthropic.claude-haiku-4-5-20251001-v1:0`), com permissão só para esse modelo e um Guardrail para o escopo. A conta já tem acesso | Código do agente |
| Cognito nas telas, `config.json` e envio do site | PR #41 |

## A decidir

- Quem escreve a gravação das decisões e do cache no DynamoDB?
- Qual rota lista os boletos do dia? A tela principal precisa dela
- O formato `pk` e `sk` serve para o Seller? Mudar as chaves depois do deploy recria a tabela
- O Seller precisa de chave própria ou só do endereço da carteira?
- O chat será uma Lambda própria? Sugestão: sim, em TypeScript com Strands
- Administrador e financeiro são perfis separados? O MVP previa um só, e as telas têm dois

## Rodar os testes

Precisa do Node 22.12 ou mais novo. Não precisa de conta AWS nem de Docker.

O CDK empacota a Lambda do Buyer com o `esbuild` e as dependências de `apps/buyer-core`; por isso, instale as dependências dos dois projetos antes de gerar os templates ou publicar.

```bash
# na raiz do repositório
cd apps/buyer-core
npm ci
cd ../../infra
npm ci
npm run typecheck
npm test          # regras de segurança e permissões
npm run synth     # gera os templates em cdk.out/, sem falar com a AWS
```

### O que foi testado na AWS simulada

As duas stacks foram publicadas no [Floci](https://github.com/floci-io/floci) 2.7.0, no computador e com credenciais falsas.

| Funcionou | Não dá para confirmar no simulador |
|---|---|
| Convite, senha provisória e troca de senha | Recusa de auto-cadastro: a configuração chegou certa, mas o simulador não a aplica |
| Grupo da empresa no token de acesso | Proteção contra apagar as tabelas, pelo mesmo motivo |
| `401` sem token nas 15 rotas protegidas e com token falso | Lambdas rodando: ficaram desligadas. O código do Buyer tem teste próprio; o do Seller ainda é provisório |
| Token válido aceito. Para isso, o emissor foi trocado pelo do simulador | Emissor real do Cognito e envio de e-mails |
| CORS só para os sites permitidos | Amplify: o simulador não tem |
| Gravação nas tabelas sem duplicar | Permissões da conta |

## Publicar na AWS

**Uma pessoa só publica, combinada com o time**, para dois deploys não se atropelarem. Os comandos são para o Git Bash, dentro de `infra/`, com o AWS CLI v2 instalado.

**1. Entrar na conta**

```bash
aws configure sso --profile confere   # só na primeira vez, se usar IAM Identity Center
export AWS_PROFILE=confere
export AWS_REGION=us-east-1
aws sso login
aws sts get-caller-identity     # confira se é a conta certa
```

O perfil precisa poder criar e descrever segredos no Secrets Manager. Não coloque access keys no repositório nem no chat.

**2. Criar as carteiras de teste.** O utilitário grava as chaves diretamente no Secrets Manager e imprime somente os endereços públicos. Execute a partir de `infra/`:

```bash
cd ../apps/x402-client
npm ci
npm run carteiras:criar
BUYER_PAY_TO="COLE_AQUI_O_ENDERECO_PUBLICO_BUYER"
npm run carteiras:saldo -- "$BUYER_PAY_TO"
cd ../../infra
```

Copie o endereço público `buyer` que o comando imprimir para `BUYER_PAY_TO` e consulte o saldo; copie o endereço `seller` para `SELLER_PAY_TO` no passo de deploy. As chaves ficam em `confere/buyer/carteira-testnet` e `confere/seller/carteira-testnet`. Não copie nem compartilhe os valores dos segredos. Para testar saldo e pagar na Base Sepolia, peça USDC de testnet para a carteira Buyer pelo faucet Circle; o Seller só precisa receber.

**3. Preparar a conta para CDK.** Só na primeira vez que ela usa CDK nesta região.

```bash
npx cdk bootstrap
```

**4. Ver o que vai mudar e publicar**

O ativo é o contrato USDC da Base Sepolia usado pelo cliente do projeto: `0x036CbD53842c5426634e7929541eC2318f3dCF7e`. USDC tem 6 casas decimais; para uma demo, use `360` (0,00036 USDC) na consulta básica e `14030` (0,01403 USDC) no dossiê completo. O manifesto também informa os preços de referência em reais (`precoReferenciaCentavos`): `36` centavos e `1403` centavos, respectivamente. Os valores de pagamento são simbólicos de testnet.

```bash
npm ci --prefix ../apps/buyer-core
npm ci && npm test
npx cdk diff ConfereSeller
SELLER_PAY_TO="COLE_AQUI_O_ENDERECO_PUBLICO_SELLER"
npx cdk deploy ConfereSeller --outputs-file saidas.json \
  --parameters ConfereSeller:SellerPayTo="$SELLER_PAY_TO" \
  --parameters ConfereSeller:SellerAsset=0x036CbD53842c5426634e7929541eC2318f3dCF7e \
  --parameters ConfereSeller:SellerBasicAmount=360 \
  --parameters ConfereSeller:SellerFullAmount=14030
```

Esse comando publica só o Seller, que é o escopo da Issue #6. Confira o diff e a conta antes de confirmar; não use `--all` aqui, pois isso também publica a stack Buyer. Os parâmetros do Seller são obrigatórios; use somente endereço público e preços de testnet, nunca uma chave privada. O `saidas.json` guarda os endereços e fica fora do Git.

**5. Conferir se está no ar e se a descoberta está íntegra**

```bash
curl <EnderecoDaApi>/health          # 200, no Buyer e no Seller
curl -i <EnderecoDaApi do Buyer>/v1/mandates   # 401, porque não tem login
curl <EnderecoDaApi do Seller>/.well-known/x402
curl <EnderecoDaApi do Seller>/.well-known/x402.json
```

As duas rotas de descoberta devem retornar o mesmo JSON, com as ofertas `consulta-basica` e `dossie-completo`, rede `eip155:84532`, `payTo`, contrato do ativo e valores configurados. Neste passo, `POST /v1/risk-dossier` ainda retorna `501`; o fluxo de pagamento e entrega do dossiê pertence às issues #7/#12.

**6. Criar uma pessoa.** Ela recebe a senha provisória por e-mail, válida por 3 dias.

```bash
export POOL=<CognitoUserPoolId>
export EMAIL=<e-mail da pessoa>
aws cognito-idp admin-create-user --user-pool-id "$POOL" --username "$EMAIL" \
  --user-attributes Name=email,Value="$EMAIL" Name=email_verified,Value=true Name=name,Value="<nome>" \
  --desired-delivery-mediums EMAIL
aws cognito-idp admin-add-user-to-group --user-pool-id "$POOL" --username "$EMAIL" --group-name empresa-alpha
```

Para administradores, repita o último comando com `--group-name admin`. A primeira senha só pode ser trocada pelo site quando o Cognito estiver nas telas.

**7. Confirmar o que o simulador não mostrou:** chegada do e-mail e recusa de auto-cadastro.

```bash
aws cognito-idp sign-up --client-id <CognitoClientId> --username teste@example.com \
  --password 'Exemplo-de-senha-1' --user-attributes Name=email,Value=teste@example.com Name=name,Value=Teste
# esperado: NotAuthorizedException
```

### Tirar do ar

`npx cdk destroy --all` remove as APIs, as Lambdas e o site. Tabelas, login e segredos **ficam na conta**, para ninguém perder dados por engano. Apague cada um pelo console depois, se for o caso. Tabelas e login têm uma proteção que precisa ser desligada antes.

## Cuidados

- **Nunca** coloque no Git a chave da carteira, senhas, `saidas.json` ou o número da conta. O repositório é público.
- **As rotas `/v1/ledger/authorize`, `reserve`, `settle` e `release` não são publicadas**, de propósito. Elas mexem no controle de gastos, e só o pagamento deve usá-las, por dentro da AWS. A Lambda pública também recusa qualquer `/v1/ledger/*` que não seja `GET /v1/ledger/reservations`.
- **Um pedido dura no máximo 30 segundos.** O pagamento precisa gravar o estado antes de esperar a rede, para poder ser recuperado.
- **Limite de 20 pedidos por segundo** em cada API, com picos de 40.
- **Custo parado:** perto de US$ 0,80 por mês, pelos dois segredos. O resto é cobrado pelo uso.
- **`npm audit` mostra 2 avisos moderados**, os dois pelo `minimatch` que vem dentro do CDK, ainda sem correção na versão atual (2.280.1). Ele só roda ao gerar os templates e não vai para as Lambdas.
