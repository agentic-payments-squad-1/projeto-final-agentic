import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAcao } from '../../api/consultas';
import type { NovoBoleto } from '../../api/types';
import { useAvisar } from '../../components/Avisos';
import { Botao } from '../../components/Botao';
import { Campo, CampoDeTexto, Recado } from '../../components/Campo';
import { Modal } from '../../components/Modal';
import { dataNumerica } from '../../lib/datas';
import { formatarReais } from '../../lib/dinheiro';
import { lerLinhaDigitavel, soDigitos } from '../../lib/linhaDigitavel';
import css from './IncluirBoleto.module.css';

const formatarCnpj = (texto: string) =>
  soDigitos(texto).slice(0, 14)
    .replace(/^(\d{2})(\d)/, '$1.$2')
    .replace(/^(\d{2}\.\d{3})(\d)/, '$1.$2')
    .replace(/^(\d{2}\.\d{3}\.\d{3})(\d)/, '$1/$2')
    .replace(/(\/\d{4})(\d)/, '$1-$2');

export function IncluirBoleto({ fechar }: { fechar: () => void }) {
  const avisar = useAvisar();
  const navegar = useNavigate();
  const [linha, setLinha] = useState('');
  const [nome, setNome] = useState('');
  const [cnpj, setCnpj] = useState('');
  const leitura = lerLinhaDigitavel(linha);
  const completo = leitura.situacao === 'ok' && !!nome.trim() && soDigitos(cnpj).length === 14;

  const incluir = useAcao<NovoBoleto>((api, novo) => api.incluirBoleto(novo), {
    erroNaTela: true,
    aoTerminar: ({ beneficiarioNome }) => {
      avisar(`Boleto ${beneficiarioNome} incluído`, 'O Confere já está verificando');
      navegar('/boletos', { replace: true });
      fechar();
    },
  });
  const enviar = (e: FormEvent) => {
    e.preventDefault();
    if (completo) incluir.mutate({ linhaDigitavel: linha, beneficiarioNome: nome.trim(), beneficiarioCnpj: cnpj });
  };

  return (
    <Modal titulo="Incluir boleto" fechar={fechar} largura={500}>
      <form className={css.formulario} onSubmit={enviar}>
        <CampoDeTexto rotulo="Números do boleto (linha digitável)" rows={2} inputMode="numeric" placeholder="Cole os 47 números" value={linha} onChange={(e) => setLinha(e.target.value)} />
        <div role="status">
          {leitura.situacao === 'ok' ? (
            <div className={css.lido}>
              <Dado nome="Banco" valor={leitura.banco} />
              <Dado nome="Valor" valor={formatarReais(leitura.valorCentavos)} />
              <Dado nome="Vencimento" valor={dataNumerica(leitura.vencimento)} />
            </div>
          ) : <p className={leitura.situacao === 'erro' ? css.erro : css.dica}>{leitura.mensagem}</p>}
        </div>
        <Campo rotulo="Nome de quem recebe" autoComplete="off" value={nome} onChange={(e) => setNome(e.target.value)} />
        <Campo rotulo="CNPJ de quem recebe" autoComplete="off" inputMode="numeric" placeholder="00.000.000/0000-00" value={cnpj} onChange={(e) => setCnpj(formatarCnpj(e.target.value))} />
        {incluir.error && <Recado erro>{incluir.error.message}</Recado>}
        <Botao type="submit" tipo="primario" className={css.enviar} disabled={!completo || incluir.isPending}>Verificar boleto</Botao>
      </form>
    </Modal>
  );
}

const Dado = ({ nome, valor }: { nome: string; valor: string }) => <div><span>{nome}</span><b>{valor}</b></div>;
