import { montarLinhaDigitavel, soDigitos } from '../../lib/linhaDigitavel';
import type { Boleto, Resultado, Verificacao } from '../types';

/** Tudo aqui é fictício: empresas, CNPJs, pessoas e valores. */

export const EMPRESA = 'Móveis Aurora';
export const DOMINIO_DE_EMAIL = '@aurora.exemplo';

/** Valores do design. Os requisitos pedem outros (RN04 e RN05); troque aqui quando o time decidir. */
export const PRECO_DA_PESQUISA = 400;
export const LIMITE_INICIAL = { porPesquisaCentavos: 600, porMesCentavos: 6000, validoAte: '2027-01-31' };
export const VALOR_ALTO = 1_000_000;

export interface PessoaDaSemente {
  id: string;
  nome: string;
  iniciais: string;
  email: string;
  administrador: boolean;
  convitePendente: boolean;
  removida: boolean;
  ultimoAcesso: string | null;
  empresa: string;
}

export const criarPessoas = (): PessoaDaSemente[] => [
  { id: 'mar', nome: 'Marina Costa', iniciais: 'MC', email: 'marina@aurora.exemplo', administrador: false, convitePendente: false, removida: false, empresa: EMPRESA, ultimoAcesso: 'hoje às 07:52' },
  { id: 'raf', nome: 'Rafael Lima', iniciais: 'RL', email: 'rafael@aurora.exemplo', administrador: true, convitePendente: false, removida: false, empresa: EMPRESA, ultimoAcesso: 'hoje às 07:40' },
  { id: 'jul', nome: 'Júlia Nunes', iniciais: 'JN', email: 'julia@aurora.exemplo', administrador: false, convitePendente: false, removida: false, empresa: EMPRESA, ultimoAcesso: '30 de novembro às 10:30' },
];

export interface CompraDaSemente {
  donoId: string;
  porque: string;
  descoberta: string;
  codigo: string;
  observacao?: string;
}

/** Boleto sem o que muda com o tempo, e a pesquisa que o Confere compra para ele. */
export type BoletoBase = Omit<Boleto, 'andamento' | 'decisao' | 'encerrado' | 'comprovanteId'> & {
  compra: CompraDaSemente | null;
};

const MESES_ANTERIORES = ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11'];

interface Ficha {
  fornecedor: string;
  valor: number;
  vencimento: string;
  documento: string;
  cnpj: string;
  banco: string;
  resultado: Resultado;
  resumo: string;
  titulo: string;
  explicacao: string;
  historico: number[];
  verificacoes: Verificacao[];
  compra: CompraDaSemente | null;
}

export const idDoBoleto = (banco: string, valorCentavos: number, vencimento: string, documento: string, cnpj: string) =>
  montarLinhaDigitavel({ banco, valorCentavos, vencimento, campoLivre: documento + soDigitos(cnpj) });

const NAO_REPETIDO: Verificacao = { tipo: 'repetido', situacao: 'ok', resumo: 'Este boleto ainda não foi pago' };

function montar(f: Ficha): BoletoBase {
  const valorCentavos = Math.round(f.valor * 100);
  const soma = f.historico.reduce((t, v) => t + v, 0);
  return {
    id: idDoBoleto(f.banco, valorCentavos, f.vencimento, f.documento, f.cnpj),
    fornecedor: f.fornecedor,
    cnpj: f.cnpj,
    banco: f.banco,
    valorCentavos,
    vencimento: f.vencimento,
    numeroDocumento: f.documento,
    resultado: f.resultado,
    resumo: f.resumo,
    titulo: f.titulo,
    explicacao: f.explicacao,
    verificacoes: [...f.verificacoes, NAO_REPETIDO],
    pagamentosAnteriores: f.historico.map((v, i) => ({ mes: MESES_ANTERIORES[i], valorCentavos: v * 100 })),
    mediaCentavos: f.historico.length ? Math.round((soma / f.historico.length) * 100) : null,
    incluidoPor: null,
    compra: f.compra,
  };
}

const compararCnpj = (noBoleto: string, esperado: string, rotulo = 'CNPJ que vocês sempre pagaram') => ({
  noBoleto: { rotulo: 'CNPJ neste boleto', valor: noBoleto },
  esperado: { rotulo, valor: esperado },
});

const COMPRA_NO_ERP: Verificacao = {
  tipo: 'cobranca',
  situacao: 'ok',
  resumo: 'Vocês fizeram esta compra',
  nota: 'Ela está registrada no ERP e ainda não foi paga.',
};

const comProblema: Ficha[] = [
  {
    fornecedor: 'Embalagens Sul', valor: 8740, vencimento: '2026-12-30', documento: '004812',
    cnpj: '48.217.905/0001-60', banco: '403', resultado: 'Não pagar',
    resumo: 'O dinheiro iria para outra empresa',
    titulo: 'Este boleto parece golpe',
    explicacao: 'O nome no boleto é Embalagens Sul, mas o dinheiro iria para outra empresa.',
    historico: [8420, 8610, 8390, 8550, 8590],
    compra: { donoId: 'mar', porque: 'O CNPJ era diferente do de sempre', descoberta: 'Empresa aberta há 23 dias, com 14 denúncias', codigo: '0x7c41…a0e1' },
    verificacoes: [
      { tipo: 'recebedor', situacao: 'problema', resumo: 'Não é a Embalagens Sul', comparacao: compararCnpj('48.217.905/0001-60', '12.384.556/0001-00', 'CNPJ da Embalagens Sul') },
      { tipo: 'banco', situacao: 'problema', resumo: 'Não é o banco de sempre', comparacao: { noBoleto: { rotulo: 'Banco neste boleto', valor: '403' }, esperado: { rotulo: 'Banco que vocês sempre pagaram', valor: '237' } } },
      {
        tipo: 'reputacao', situacao: 'problema', resumo: 'Aberta há 23 dias e com 14 denúncias',
        fatos: [
          { nome: 'Tempo de existência', valor: '23 dias', explicacao: 'Empresa tão nova é um sinal de golpe' },
          { nome: 'Denúncias', valor: '14', explicacao: 'Outras empresas reclamaram dela' },
          { nome: 'Troca de donos', valor: '2 vezes', explicacao: 'Incomum em tão pouco tempo' },
          { nome: 'O que ela faz', valor: 'Promoção de vendas', explicacao: 'A Embalagens Sul vende embalagens' },
        ],
      },
      { tipo: 'valor', situacao: 'ok', resumo: 'Parecido com os outros meses' },
      COMPRA_NO_ERP,
    ],
  },
  {
    fornecedor: 'Madeireira Paraná', valor: 6374.4, vencimento: '2027-01-05', documento: '004815',
    cnpj: '07.551.320/0001-00', banco: '001', resultado: 'Confirmar antes',
    resumo: 'Valor 28% acima do normal',
    titulo: 'O valor veio mais alto que o normal',
    explicacao: 'Vocês costumam pagar perto de R$ 4.980,00. Confirme o valor com o fornecedor antes de liberar.',
    historico: [4890, 5060, 4950, 5010, 4990],
    compra: null,
    verificacoes: [
      { tipo: 'valor', situacao: 'atencao', resumo: 'Mais alto que o normal' },
      { tipo: 'recebedor', situacao: 'ok', resumo: 'É a Madeireira Paraná', comparacao: compararCnpj('07.551.320/0001-00', '07.551.320/0001-00') },
      { tipo: 'banco', situacao: 'ok', resumo: 'É o banco de sempre, 001' },
      { tipo: 'reputacao', situacao: 'ok', resumo: 'Existe há 18 anos, sem denúncias', nota: 'Usei a pesquisa de 30 de novembro. Não houve gasto novo.' },
      COMPRA_NO_ERP,
    ],
  },
  {
    fornecedor: 'Anuário Moveleiro', valor: 1290, vencimento: '2027-01-08', documento: '004821',
    cnpj: '33.904.118/0001-00', banco: '104', resultado: 'Confirmar antes',
    resumo: 'Vocês nunca pagaram esta empresa',
    titulo: 'Vocês nunca pagaram esta empresa',
    explicacao: 'A compra também não está registrada no ERP. Confirme se alguém contratou antes de liberar.',
    historico: [],
    compra: { donoId: 'mar', porque: 'Vocês nunca pagaram esta empresa', descoberta: 'Existe há 2 anos, com 2 denúncias', codigo: '0x3f08…5da9' },
    verificacoes: [
      { tipo: 'recebedor', situacao: 'atencao', resumo: 'Empresa nova para vocês', nota: 'O CNPJ 33.904.118/0001-00 não está no cadastro de fornecedores.' },
      { tipo: 'cobranca', situacao: 'atencao', resumo: 'Não achei esta compra no ERP', nota: 'Pode ser a cobrança de algo que ninguém contratou.' },
      {
        tipo: 'reputacao', situacao: 'atencao', resumo: 'Existe há 2 anos, com 2 denúncias',
        fatos: [
          { nome: 'Tempo de existência', valor: '2 anos', explicacao: 'Não é um sinal de golpe' },
          { nome: 'Denúncias', valor: '2', explicacao: 'Poucas, mas vale confirmar' },
        ],
      },
      { tipo: 'valor', situacao: 'sem-dados', resumo: 'Sem pagamentos antigos para comparar' },
    ],
  },
];

type LinhaCerta = [fornecedor: string, valor: number, vencimento: string, documento: string, cnpj: string, banco: string];

const certos: LinhaCerta[] = [
  ['Ferragens União', 1862.4, '2026-12-30', '004811', '19.220.417/0001-00', '237'],
  ['Aço Forte Perfis', 12480, '2027-01-04', '004813', '02.918.664/0001-00', '341'],
  ['Transportadora Vale Verde', 2315, '2027-01-07', '004819', '26.105.873/0001-00', '001'],
  ['Tintas Cor Viva', 945.8, '2027-01-05', '004816', '11.476.092/0001-00', '033'],
  ['Papelaria Central', 312.5, '2027-01-05', '004817', '08.663.251/0001-00', '104'],
  ['Contabilidade Prado', 2200, '2027-01-04', '004814', '15.082.739/0001-00', '237'],
  ['Internet Fibra Max', 489.9, '2026-12-30', '004810', '21.347.508/0001-00', '341'],
  ['Locadora Pátio Leste', 5600, '2027-01-06', '004818', '05.794.116/0001-00', '001'],
  ['Espumas Confort', 4127.35, '2027-01-06', '004820', '17.630.285/0001-00', '756'],
];

function fichaCerta([fornecedor, valor, vencimento, documento, cnpj, banco]: LinhaCerta): Ficha {
  const alto = valor * 100 >= VALOR_ALTO;
  const pesquisa: Verificacao[] = alto
    ? [{ tipo: 'reputacao', situacao: 'ok', resumo: 'Existe há 21 anos, sem denúncias', nota: 'Pesquisei porque o boleto passa de R$ 10.000,00.' }]
    : [];
  return {
    fornecedor, valor, vencimento, documento, cnpj, banco,
    resultado: 'Pode pagar',
    resumo: 'Tudo igual às outras vezes',
    titulo: 'Está tudo certo com este boleto',
    explicacao: 'A empresa, o banco e o valor são os mesmos de sempre.',
    historico: [0.98, 1.01, 0.99, 1.02, 1].map((k) => Math.round(valor * k)),
    compra: alto
      ? {
          donoId: 'raf', porque: 'O boleto passa de R$ 10.000,00', descoberta: 'Empresa confiável, sem denúncias', codigo: '0x91b7…22c4',
          observacao: 'A internet caiu logo depois do pagamento. O Confere recuperou a pesquisa e não pagou de novo.',
        }
      : null,
    verificacoes: [
      { tipo: 'recebedor', situacao: 'ok', resumo: 'É o fornecedor de sempre', comparacao: compararCnpj(cnpj, cnpj) },
      { tipo: 'banco', situacao: 'ok', resumo: `É o banco de sempre, ${banco}` },
      ...pesquisa,
      { tipo: 'valor', situacao: 'ok', resumo: 'Parecido com os outros meses' },
      { tipo: 'cobranca', situacao: 'ok', resumo: 'Vocês já esperavam esta cobrança' },
    ],
  };
}

export const criarBoletosDeHoje = (): BoletoBase[] => [...comProblema, ...certos.map(fichaCerta)].map(montar);

/** Boleto incluído à mão: a semente trata todo fornecedor novo do mesmo jeito. */
export function criarBoletoIncluido(dados: {
  id: string; fornecedor: string; cnpj: string; banco: string; valorCentavos: number; vencimento: string;
  por: { id: string; nome: string };
}): BoletoBase {
  const descoberta = 'Existe há 6 anos, sem denúncias';
  const { por, ...campos } = dados;
  return {
    ...campos,
    numeroDocumento: null,
    resultado: 'Confirmar antes',
    resumo: 'Vocês nunca pagaram esta empresa',
    titulo: 'Vocês nunca pagaram esta empresa',
    explicacao: 'A compra também não está registrada no ERP. Confirme se alguém contratou antes de liberar.',
    verificacoes: [
      { tipo: 'recebedor', situacao: 'atencao', resumo: 'Empresa nova para vocês', nota: `O CNPJ ${dados.cnpj} não está no cadastro de fornecedores.` },
      { tipo: 'cobranca', situacao: 'atencao', resumo: 'Não achei esta compra no ERP', nota: 'Pode ser a cobrança de algo que ninguém contratou.' },
      { tipo: 'reputacao', situacao: 'ok', resumo: descoberta },
      { tipo: 'valor', situacao: 'sem-dados', resumo: 'Sem pagamentos antigos para comparar' },
      NAO_REPETIDO,
    ],
    pagamentosAnteriores: [],
    mediaCentavos: null,
    incluidoPor: por,
    compra: { donoId: por.id, porque: 'Vocês nunca pagaram esta empresa', descoberta, codigo: '0x5e27…b9c3' },
  };
}
