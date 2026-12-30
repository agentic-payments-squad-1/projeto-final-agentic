# Convenção de commits

Usamos o padrão [Conventional Commits](https://www.conventionalcommits.org/pt-br/v1.0.0/), em português.

## Formato

```
tipo(escopo): descrição curta
```

- Descrição em minúsculas, sem ponto final e com até 72 caracteres.
- Verbo no presente: "adiciona", "corrige", "remove".
- Um commit por assunto.
- O escopo é opcional quando a mudança vale para o projeto todo.

## Tipos

| Tipo | Quando usar |
| --- | --- |
| `feat` | Funcionalidade nova |
| `fix` | Correção de erro |
| `docs` | Só documentação |
| `test` | Criação ou ajuste de testes |
| `refactor` | Mudança no código sem alterar o comportamento |
| `ci` | GitHub Actions e verificações automáticas |
| `chore` | Dependências, configuração e manutenção |

## Escopos

| Escopo | Parte do projeto |
| --- | --- |
| `seller` | API antifraude |
| `buyer` | Triagem, autorização AP2 e limites |
| `x402` | Pagamento e recuperação |
| `agente` | Chat e modelo de linguagem |
| `frontend` | Telas e login |
| `infra` | AWS e deploy |
| `kpi` | Amostra e cálculo do indicador |

## Exemplos

```
feat(seller): adiciona resposta 402 com preço da consulta
fix(x402): impede cobrança duplicada após queda de conexão
test(buyer): cobre bloqueio acima do teto mensal
docs: atualiza cronograma no README
```

Evite: `ajustes`, `update`, `Add files via upload`, `correções finais`.

## Issues

Cite a issue no fim da mensagem:

```
feat(seller): adiciona resposta 402 com preço da consulta

Refs #7
```

No texto do PR, use `Closes #7` quando ele concluir a issue. Ela fecha sozinha no merge.

## Branches

```
tipo/numero-da-issue-descricao-curta
```

Exemplo: `feat/7-resposta-402`. Sem issue, use só a descrição: `docs/convencao-de-commits`.

## Pull requests

- O título segue o mesmo formato dos commits.
- Nada entra direto na `main`.
- Cada PR precisa da aprovação de pelo menos um colega.
- Quem abriu o PR faz o merge depois de aprovado, com **Squash and merge**.

## Segurança

O repositório é público. Nunca commite senhas, chaves privadas, tokens ou arquivos `.env`. Se isso acontecer, avise o grupo e troque a chave na hora: apagar o commit não resolve.
