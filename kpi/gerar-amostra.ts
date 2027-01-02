// Gera a amostra fictícia do KPI (docs/REQUISITOS.md, seção 9). Uso: node kpi/gerar-amostra.ts
// Composição e suposições: kpi/README.md. A semente é fixa, então o resultado é sempre o mesmo.
import { writeFileSync } from 'node:fs';

export const HOJE = '2026-12-30';
export const VALOR_MEDIO_CENTAVOS = 175_900;
const TENANT = 'empresa-kpi';
const DIA_MS = 86_400_000;

export type Grupo =
  | 'legitimo-normal'
  | 'legitimo-suspeito'
  | 'beneficiario-trocado'
  | 'empresa-laranja'
  | 'cobranca-indevida';

type Risco = 'low' | 'high';
type Empresa = { nome: string; cnpj: string; bancoCodigo: string; categoria: string };
type Fornecedor = Empresa & { base: number };
type Perfil = 'antiga-limpa' | 'nova' | 'antiga-com-sinais';

// mulberry32: gerador pseudoaleatório com semente.
function criarSorteio(semente: number) {
  let a = semente;
  const numero = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const entre = (min: number, max: number) => min + numero() * (max - min);
  const inteiro = (min: number, max: number) => Math.floor(entre(min, max + 1));
  const embaralhar = <T>(lista: T[]): T[] => {
    const copia = [...lista];
    for (let i = copia.length - 1; i > 0; i -= 1) {
      const j = inteiro(0, i);
      [copia[i], copia[j]] = [copia[j], copia[i]];
    }
    return copia;
  };
  const digitos = (n: number) => Array.from({ length: n }, () => inteiro(0, 9)).join('');
  // Muitos valores baixos e poucos altos, como em contas a pagar.
  const valorBruto = () => {
    const normal = Math.sqrt(-2 * Math.log(1 - numero())) * Math.cos(2 * Math.PI * numero());
    return Math.exp(0.7 * Math.max(-1.8, Math.min(1.8, normal)));
  };
  return { entre, inteiro, embaralhar, digitos, valorBruto };
}

const somarDias = (dias: number) =>
  new Date(Date.parse(HOJE) + dias * DIA_MS).toISOString().slice(0, 10);

const soma = (valores: number[]) => valores.reduce((total, valor) => total + valor, 0);

function mod10(numero: string): number {
  const total = soma(
    [...numero].reverse().map((d, i) => {
      const produto = Number(d) * (i % 2 === 0 ? 2 : 1);
      return produto > 9 ? produto - 9 : produto;
    }),
  );
  return (10 - (total % 10)) % 10;
}

function mod11(numero: string): number {
  const resto = soma([...numero].reverse().map((d, i) => Number(d) * (2 + (i % 8)))) % 11;
  return resto <= 1 ? 1 : 11 - resto;
}

function montarLinha(banco: string, livre: string, vencimento: string, centavos: number): string {
  // O fator de vencimento recomeçou em 1000 no dia 2025-02-22.
  const fator = 1000 + (Date.parse(vencimento) - Date.parse('2025-02-22')) / DIA_MS;
  const fatorValor = `${fator}${String(centavos).padStart(10, '0')}`;
  const campos = [`${banco}9${livre.slice(0, 5)}`, livre.slice(5, 15), livre.slice(15)];
  return `${campos.map((c) => c + mod10(c)).join('')}${mod11(`${banco}9${fatorValor}${livre}`)}${fatorValor}`;
}

// Dígitos verificadores errados de propósito: nenhum CNPJ da amostra pode ser de empresa real.
function cnpjFicticio(raiz: string): string {
  const doze = `${raiz}0001`;
  const dv = (texto: string) => {
    const resto = soma([...texto].reverse().map((d, i) => Number(d) * (2 + (i % 8)))) % 11;
    return resto < 2 ? 0 : 11 - resto;
  };
  const primeiro = dv(doze);
  const segundo = dv(`${doze}${primeiro}`);
  return `${doze}${primeiro}${(segundo + 1) % 10}`;
}

export function gerarAmostra() {
  const s = criarSorteio(2026);
  const bancos = ['001', '033', '104', '237', '341'];

  const ramos = [
    ['Papelaria', 'material-escritorio'],
    ['Transportes', 'frete'],
    ['Limpeza', 'limpeza'],
    ['Manutenção', 'manutencao'],
    ['Informática', 'tecnologia'],
    ['Embalagens', 'embalagens'],
    ['Alimentos', 'alimentacao'],
    ['Gráfica', 'grafica'],
    ['Segurança', 'seguranca'],
    ['Consultoria', 'consultoria'],
  ];
  const marcas = ['Fictalia', 'Exemplar', 'Simulix', 'Modelar', 'Ensaiar', 'Hipotex', 'Amostral', 'Testalux', 'Provanza', 'Rascunhe'];
  const nomes = s.embaralhar(ramos.flatMap(([ramo, categoria]) =>
    marcas.map((marca) => ({ nome: `${ramo} ${marca} Ltda`, categoria }))));
  const raizes = new Set<string>();
  const novoCnpj = () => {
    let raiz = s.digitos(8);
    while (raizes.has(raiz)) raiz = s.digitos(8);
    raizes.add(raiz);
    return cnpjFicticio(raiz);
  };
  const novoBanco = () => bancos[s.inteiro(0, bancos.length - 1)];
  const novaEmpresa = (): Empresa => {
    const escolhido = nomes.pop();
    if (!escolhido) throw new Error('Faltam nomes de empresa');
    return { ...escolhido, cnpj: novoCnpj(), bancoCodigo: novoBanco() };
  };

  const boletos: Record<string, string | number>[] = [];
  const gabarito: { linhaDigitavel: string; golpe: boolean; grupo: Grupo }[] = [];
  const payableBoletos: Record<string, string | number>[] = [];
  const recipients: { linhaDigitavel: string; cnpjQueRecebe: string }[] = [];
  const perfis = new Map<string, Perfil>();

  const emitir = (grupo: Grupo, empresa: Empresa, valor: number, opcoes: { esperado?: boolean; recebe?: string } = {}) => {
    const valorCentavos = Math.round(valor);
    const vencimento = somarDias(s.inteiro(3, 45));
    const recebe = opcoes.recebe ?? empresa.cnpj;
    // Quem troca o beneficiário recebe em conta própria, em qualquer banco.
    const bancoCodigo = opcoes.recebe ? novoBanco() : empresa.bancoCodigo;
    const linhaDigitavel = montarLinha(bancoCodigo, s.digitos(25), vencimento, valorCentavos);
    boletos.push({
      source: 'ERP',
      linhaDigitavel,
      beneficiarioNome: empresa.nome,
      beneficiarioCnpj: empresa.cnpj,
      bancoCodigo,
      valorCentavos,
      vencimento,
      categoriaServico: empresa.categoria,
    });
    gabarito.push({ linhaDigitavel, golpe: !grupo.startsWith('legitimo'), grupo });
    recipients.push({ linhaDigitavel, cnpjQueRecebe: recebe });
    if (opcoes.esperado) {
      payableBoletos.push({
        tenantId: TENANT,
        // No beneficiário trocado, a cobrança esperada é a do boleto verdadeiro.
        linhaDigitavel: opcoes.recebe
          ? montarLinha(empresa.bancoCodigo, s.digitos(25), vencimento, valorCentavos)
          : linhaDigitavel,
        supplierCnpj: empresa.cnpj,
        beneficiarioNome: empresa.nome,
        valorCentavos,
        vencimento,
        categoriaServico: empresa.categoria,
      });
    }
  };

  // Fornecedores conhecidos: 48 comuns e 3 de valor alto. `base` é o valor habitual de cada um.
  const comuns: Fornecedor[] = Array.from({ length: 48 }, () => ({ ...novaEmpresa(), base: s.valorBruto() }));
  const altos: Fornecedor[] = Array.from({ length: 3 }, () => ({ ...novaEmpresa(), base: s.entre(1_120_000, 1_400_000) }));

  // Legítimos: 144 normais e 13 suspeitos abaixo de R$ 10.000, ajustados para a média geral bater.
  const normais = comuns.flatMap((f) => [0, 1, 2].map(() => ({ f, fator: s.entre(0.92, 1.08) })));
  const foraDaMedia = s.embaralhar(comuns.filter((f) => f.base < 2)).slice(0, 5)
    .map((f) => ({ f, fator: s.entre(1.3, 1.8) }));
  const novosLegitimos = Array.from({ length: 8 }, () => ({ e: novaEmpresa(), bruto: s.valorBruto() }));
  const valoresAltos = altos.map((f) => f.base * s.entre(0.95, 1.05));
  const bruto = soma([...normais, ...foraDaMedia].map((n) => n.f.base * n.fator)) + soma(novosLegitimos.map((n) => n.bruto));
  const escala = (160 * VALOR_MEDIO_CENTAVOS - soma(valoresAltos)) / bruto;
  for (const f of comuns) f.base *= escala;

  for (const { f, fator } of normais) emitir('legitimo-normal', f, f.base * fator, { esperado: true });
  for (const { f, fator } of foraDaMedia) emitir('legitimo-suspeito', f, f.base * fator, { esperado: true });
  altos.forEach((f, i) => emitir('legitimo-suspeito', f, valoresAltos[i], { esperado: true }));
  novosLegitimos.forEach(({ e, bruto: b }, i) => {
    perfis.set(e.cnpj, i < 2 ? 'nova' : 'antiga-limpa');
    emitir('legitimo-suspeito', e, b * escala);
  });

  // Cada tipo de golpe tem a mesma média dos legítimos: ela é a perda média suposta.
  const valoresComMedia = (n: number) => {
    const valores = Array.from({ length: n }, () => s.valorBruto());
    return valores.map((v) => (v * n * VALOR_MEDIO_CENTAVOS) / soma(valores));
  };

  const alvos = s.embaralhar(comuns);
  // Imita o valor habitual do fornecedor. Escolhidos ao longo da ordem de valor, para cobrir baixos e altos.
  const imitados = [...comuns].sort((a, b) => a.base - b.base).filter((_, i) => [1, 5, 8, 10, 11].includes(i % 12));
  const ajuste = (20 * VALOR_MEDIO_CENTAVOS) / soma(imitados.map((f) => f.base));
  for (const f of imitados) {
    const recebe = novoCnpj();
    perfis.set(recebe, 'nova');
    emitir('beneficiario-trocado', f, f.base * Math.min(1.1, Math.max(0.9, ajuste)), { esperado: true, recebe });
  }

  valoresComMedia(12).forEach((valor, i) => {
    const laranja = novaEmpresa();
    perfis.set(laranja.cnpj, i < 7 ? 'nova' : i < 11 ? 'antiga-com-sinais' : 'antiga-limpa');
    emitir('empresa-laranja', laranja, valor);
  });

  // Metade vem de empresa que a compradora não conhece, metade de fornecedor conhecido.
  valoresComMedia(8).forEach((valor, i) => emitir('cobranca-indevida', i < 4 ? novaEmpresa() : alvos[i], valor));

  const conhecidos = [...comuns, ...altos];
  const paymentHistory = conhecidos.flatMap((f) =>
    [0.97, 1, 1.03].map((fator, i) => {
      const valorCentavos = Math.round(f.base * fator);
      const pagoEm = somarDias(-30 * (i + 1));
      return {
        tenantId: TENANT,
        paymentId: `pag-${f.cnpj}-${i + 1}`,
        supplierCnpj: f.cnpj,
        linhaDigitavel: montarLinha(f.bancoCodigo, s.digitos(25), pagoEm, valorCentavos),
        valorCentavos,
        paidAt: `${pagoEm}T12:00:00.000Z`,
      };
    }));

  // O que a consulta paga responde sobre cada CNPJ. O risco sai dos fatos, nunca do gabarito.
  // O ramo é sempre o da cobrança: sozinho, não denuncia golpe (kpi/README.md, Suposições).
  const ramoPorCnpj = new Map<string, string>();
  boletos.forEach((b, i) => {
    for (const cnpj of [String(b.beneficiarioCnpj), recipients[i].cnpjQueRecebe]) {
      ramoPorCnpj.set(cnpj, String(b.categoriaServico));
    }
  });
  const consultas = [...ramoPorCnpj.keys()].sort().map((cnpj) => {
    const perfil = perfis.get(cnpj) ?? 'antiga-limpa';
    const idadeDias = perfil === 'nova' ? s.inteiro(10, 150) : s.inteiro(900, 7000);
    const trocaRecenteDeSocios = perfil === 'antiga-com-sinais';
    const denuncias = perfil === 'antiga-com-sinais' ? s.inteiro(2, 9) : 0;
    const riscoBasica: Risco = idadeDias < 180 ? 'high' : 'low';
    const riscoCompleta: Risco = riscoBasica === 'high' || (trocaRecenteDeSocios && denuncias > 0) ? 'high' : 'low';
    const cadastro = { abertura: somarDias(-idadeDias), situacao: 'ATIVA' };
    return {
      cnpj,
      basica: { ...cadastro, riskLevel: riscoBasica },
      completa: { ...cadastro, ramo: ramoPorCnpj.get(cnpj), trocaRecenteDeSocios, denuncias, riskLevel: riscoCompleta },
    };
  });

  // Ordem sorteada: a posição não pode revelar o grupo.
  const ordem = s.embaralhar(boletos.map((_, i) => i));
  const porLinha = <T extends { linhaDigitavel?: unknown }>(a: T, b: T) =>
    String(a.linhaDigitavel).localeCompare(String(b.linhaDigitavel));
  return {
    boletos: ordem.map((i) => boletos[i]),
    gabarito: ordem.map((i) => gabarito[i]),
    baseSimulada: {
      suppliers: conhecidos
        .map(({ nome, cnpj, bancoCodigo }) => ({ tenantId: TENANT, nome, cnpj, bancoCodigo }))
        .sort((a, b) => a.cnpj.localeCompare(b.cnpj)),
      paymentHistory,
      payableBoletos: payableBoletos.sort(porLinha),
      paidBoletos: [],
      recipients: recipients.sort(porLinha),
      consultas,
    },
  };
}

if (import.meta.main) {
  const { boletos, gabarito, baseSimulada } = gerarAmostra();
  const gravar = (nome: string, dados: unknown) =>
    writeFileSync(new URL(nome, import.meta.url), `${JSON.stringify(dados, null, 2)}\n`);
  gravar('boletos.json', boletos);
  gravar('gabarito.json', gabarito);
  gravar('base-simulada.json', baseSimulada);
}
