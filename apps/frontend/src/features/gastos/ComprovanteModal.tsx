import type { ReactNode } from 'react';
import { useComprovante } from '../../api/consultas';
import { Carregando, Falhou } from '../../components/Basicos';
import { Botao } from '../../components/Botao';
import { Icone } from '../../components/Icone';
import { Modal } from '../../components/Modal';
import { useAbrirBoleto } from '../../hooks/useAbrirBoleto';
import { dataPorExtenso } from '../../lib/datas';
import { formatarReais } from '../../lib/dinheiro';
import css from './ComprovanteModal.module.css';

export function ComprovanteModal({ id, fechar }: { id: string; fechar: () => void }) {
  const { data: c, error, refetch } = useComprovante(id);
  const abrir = useAbrirBoleto();
  return (
    <Modal titulo="Comprovante" fechar={fechar} largura={440}>
      {!c && (error ? <Falhou erro={error} tentar={() => void refetch()} /> : <Carregando />)}
      {c && (
        <>
          <div className={css.topo}>
            <span className={css.valor}>{formatarReais(c.custoCentavos)}</span>
            <span className={css.pago}><Icone nome="ok" tamanho={18} />Pago em {dataPorExtenso(c.dia)}, às {c.hora}</span>
          </div>
          <dl className={css.dados}>
            <Dado nome="O que foi comprado">Pesquisa sobre a empresa que receberia o boleto {c.fornecedor}, de {formatarReais(c.valorBoletoCentavos)}</Dado>
            <Dado nome="Por que o Confere comprou">{c.porque}</Dado>
            <Dado nome="O que descobriu">{c.descoberta}</Dado>
            <Dado nome="De quem é o boleto">{c.dono.nome}</Dado>
            <Dado nome="Quem autorizou o limite de gastos">{c.autorizadoPor.nome}</Dado>
            <Dado nome="Quem vendeu">O vendedor autorizado com a oferta mais barata e completa</Dado>
            <Dado nome="Código do pagamento">{c.codigoPagamento}{c.simulado && ', simulado'}</Dado>
          </dl>
          {c.observacao && <p className={css.observacao}>{c.observacao}</p>}
          {c.boletoId && <Botao onClick={() => { fechar(); abrir(c.boletoId!); }}>Ver o boleto {c.fornecedor}</Botao>}
        </>
      )}
    </Modal>
  );
}

const Dado = ({ nome, children }: { nome: string; children: ReactNode }) => <div><dt>{nome}</dt><dd>{children}</dd></div>;
