import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useAcao, useLote } from '../api/consultas';
import type { Boleto, LoteDoDia } from '../api/types';
import { CaixaDeAviso, useAvisar } from '../components/Avisos';
import { Botao } from '../components/Botao';
import { separar } from '../features/boletos/situacao';
import { plural } from '../lib/texto';

/** Compara cada atualização do lote com a anterior e avisa o que mudou, em qualquer tela. */
export function AcompanharLote() {
  const { data: lote } = useLote();
  const avisar = useAvisar();
  const cache = useQueryClient();
  const anterior = useRef<LoteDoDia>();
  const [calada, setCalada] = useState('');
  const reenviar = useAcao<string[]>((api, ids) => api.reenviarAoErp(ids));

  useEffect(() => {
    const antes = anterior.current;
    anterior.current = lote;
    if (!lote || !antes || antes === lote) return;

    const terminou = !antes.verificadoAs && !!lote.verificadoAs;
    if (terminou) avisar('Verificação terminada', contarProntos(lote.boletos));

    const estadoAntes = new Map(antes.boletos.map((b) => [b.id, b.decisao?.erp.estado]));
    const recebidos = lote.boletos.filter((b) => b.decisao?.erp.estado === 'RECEBIDO' && estadoAntes.get(b.id) !== 'RECEBIDO');
    if (recebidos.length) avisar(contarDecididos(recebidos), `Por ${recebidos[0].decisao!.por.nome}. O ERP já recebeu.`);

    // Histórico, gastos e indicadores mudam junto com o lote.
    void cache.invalidateQueries({ predicate: ({ queryKey }) => queryKey[0] !== 'boletos' });
  }, [lote, avisar, cache]);

  const falhas = lote?.boletos.filter((b) => b.decisao?.erp.estado === 'FALHOU') ?? [];
  const chave = falhas.map((b) => b.id).join();
  if (!falhas.length || chave === calada) return null;
  return (
    <CaixaDeAviso
      erro
      titulo={`O ERP não respondeu sobre ${falhas.length === 1 ? falhas[0].fornecedor : `${falhas.length} boletos`}`}
      texto="A decisão está guardada"
      fechar={() => setCalada(chave)}
      acao={<Botao onClick={() => { setCalada(''); reenviar.mutate(falhas.map((b) => b.id)); }}>Tentar de novo</Botao>}
    />
  );
}

function contarProntos(boletos: Boleto[]): string {
  const { comProblema, certos } = separar(boletos);
  return [
    comProblema.length && plural(comProblema.length, 'boleto tem problema', 'boletos têm problema'),
    certos.length && plural(certos.length, 'está certo', 'estão certos'),
  ].filter(Boolean).join(' e ');
}

function contarDecididos(boletos: Boleto[]): string {
  const liberados = boletos.filter((b) => b.decisao!.estado === 'RELEASED').length;
  const palavra = liberados === boletos.length ? 'liberado' : liberados === 0 ? 'bloqueado' : 'decidido';
  return boletos.length === 1 ? `Boleto ${boletos[0].fornecedor} ${palavra}` : `${boletos.length} boletos ${palavra}s`;
}
