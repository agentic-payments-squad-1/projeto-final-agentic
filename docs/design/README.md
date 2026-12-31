# Design do Confere

[`confere.html`](confere.html) guarda o design das telas: um protótipo navegável e 27 quadros, no computador e no celular.

**Para abrir:** baixe o arquivo e abra no navegador. O GitHub não mostra a página.

**Para entrar no protótipo:** use `marina@aurora.exemplo` (financeiro) ou `rafael@aurora.exemplo` (administrador), com qualquer senha. Pessoas, empresas e boletos são fictícios. As senhas de exemplo foram retiradas desta cópia.

## Resultados

| Resultado | Texto e ícone | Fundo |
| --- | --- | --- |
| `Pode pagar` | `#1b6b43` | `#e6f4eb` |
| `Confirmar antes` | `#8a5300` | `#fbf0d9` |
| `Não pagar` | `#b42a18` | `#fcebe8` |

O resultado sempre aparece com texto e ícone, nunca só pela cor.

## Base visual

- **Fonte:** Geist, nos pesos de 400 a 600.
- **Cores neutras:** texto `#111111`, fundo `#f5f5f5`, cartões `#ffffff`, linhas `#e2e2e2`.
- **Cantos:** 10 px em botões, 14 px em cartões e 16 px em janelas.
- **Toque:** botões com pelo menos 44 px de altura.

No código, esses valores ficam em `apps/frontend/src/styles/tokens.css`, e os componentes, em `apps/frontend/src/components`.
