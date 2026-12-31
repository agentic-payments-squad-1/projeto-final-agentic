import type { Funcionario } from '../../api/types';
import { useSessao, useUsuario } from '../../auth/Sessao';
import { Botao } from '../../components/Botao';
import { Modal } from '../../components/Modal';
import { Olho } from '../../components/Olho';
import css from './Organizacao.module.css';

/** Só existe no protótipo: mostra na tela o e-mail que a pessoa receberia. */
export function ConviteModal({ funcionario, fechar }: { funcionario: Funcionario; fechar: () => void }) {
  const eu = useUsuario();
  const { sair } = useSessao();
  return (
    <Modal titulo="E-mail do convite" fechar={fechar}>
      <p className={css.email}>Enviado para {funcionario.email}</p>
      <div className={css.convite}>
        <Olho tamanho={40} />
        <p className={css.ola}>Olá, {funcionario.nome.split(' ')[0]}! Seu acesso ao Confere está pronto.</p>
        <p>{eu.nome} criou a sua conta na Móveis Aurora. Entre com o seu e-mail e a senha provisória. No primeiro acesso, você cria a sua.</p>
        <Botao tipo="primario" onClick={() => sair({ aviso: `Entre com ${funcionario.email}. No protótipo, qualquer senha serve como provisória.` })}>Entrar no Confere</Botao>
      </div>
      <p className={css.dica}>Só no protótipo: este e-mail aparece aqui para você testar como a pessoa entra.</p>
    </Modal>
  );
}
