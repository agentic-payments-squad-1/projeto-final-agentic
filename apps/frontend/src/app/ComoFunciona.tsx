import type { Resultado } from '../api/types';
import { QuadroDeIcone } from '../components/Basicos';
import type { NomeDoIcone } from '../components/Icone';
import { Modal } from '../components/Modal';
import { APARENCIA } from '../components/resultado';
import css from './ComoFunciona.module.css';

const PASSOS: { icone: NomeDoIcone; titulo: string; texto: string }[] = [
  { icone: 'boleto', titulo: '1. O boleto chega', texto: 'Ele vem direto do ERP, com o PDF. Você também pode incluir um à mão.' },
  {
    icone: 'lupa', titulo: '2. O Confere verifica',
    texto: 'Lê o PDF e compara empresa, banco e valor com o que vocês já pagaram. Também vê se a compra existe no ERP. O que for suspeito fica grifado no boleto. Se ficar em dúvida, compra uma pesquisa sobre a empresa, dentro do seu limite.',
  },
  { icone: 'pessoa', titulo: '3. Você decide', texto: 'Libera ou bloqueia. O Confere nunca decide sozinho, e o seu nome fica registrado.' },
  { icone: 'envio', titulo: '4. O ERP recebe', texto: 'O pagamento acontece no ERP, não no Confere.' },
];

const RESULTADOS: [Resultado, string][] = [
  ['Pode pagar', 'Tudo igual às outras vezes'],
  ['Confirmar antes', 'Algo está diferente. Confira antes de liberar'],
  ['Não pagar', 'Tem sinal de golpe, já foi pago ou é inválido'],
];

export function ComoFunciona({ fechar }: { fechar: () => void }) {
  return (
    <Modal titulo="Como funciona" fechar={fechar} largura={560}>
      <ol className={css.passos}>
        {PASSOS.map(({ icone, titulo, texto }) => (
          <li key={titulo}><QuadroDeIcone icone={icone} desenho={22} /><span><b>{titulo}</b><span>{texto}</span></span></li>
        ))}
      </ol>
      <div className={css.resultados}>
        <h3>O que cada resultado quer dizer</h3>
        <ul>
          {RESULTADOS.map(([resultado, texto]) => {
            const { tom, icone } = APARENCIA[resultado];
            return (
              <li key={resultado} data-tom={tom}><QuadroDeIcone icone={icone} tom={tom} tamanho={36} desenho={20} /><span><b>{resultado}</b><span>{texto}</span></span></li>
            );
          })}
        </ul>
      </div>
    </Modal>
  );
}
