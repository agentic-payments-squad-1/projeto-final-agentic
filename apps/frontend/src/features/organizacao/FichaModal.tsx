import { useState, type FormEvent } from 'react';
import { useAcao } from '../../api/consultas';
import type { Funcionario } from '../../api/types';
import { useAvisar } from '../../components/Avisos';
import { Botao } from '../../components/Botao';
import { Campo, Recado } from '../../components/Campo';
import { Modal } from '../../components/Modal';
import css from './Organizacao.module.css';

/** Sem `funcionario`, cria um acesso novo. */
export function FichaModal({ funcionario, fechar }: { funcionario: Funcionario | null; fechar: () => void }) {
  const avisar = useAvisar();
  const [nome, setNome] = useState('');
  const [email, setEmail] = useState('');
  const [administrador, setAdministrador] = useState(funcionario?.administrador ?? false);
  const [certeza, setCerteza] = useState(false);

  const salvar = useAcao(
    (api) => (funcionario ? api.mudarAcesso(funcionario.id, administrador) : api.criarFuncionario({ nome, email, administrador })),
    {
      erroNaTela: true,
      aoTerminar: () => {
        if (!funcionario) avisar(`Acesso de ${nome.trim()} criado`, `O convite foi para ${email.trim().toLowerCase()}`);
        else if (funcionario.administrador !== administrador) avisar(`${funcionario.nome} ${administrador ? 'agora é administrador' : 'não é mais administrador'}`);
        fechar();
      },
    },
  );
  const remover = useAcao((api) => api.removerFuncionario(funcionario!.id), {
    erroNaTela: true,
    aoTerminar: () => {
      avisar(`Acesso de ${funcionario!.nome} removido`, 'O que a pessoa autorizou continua no histórico');
      fechar();
    },
  });
  const erro = salvar.error ?? remover.error;
  const enviar = (e: FormEvent) => {
    e.preventDefault();
    salvar.mutate();
  };

  return (
    <Modal titulo={funcionario?.nome ?? 'Criar funcionário'} fechar={fechar}>
      <form className={css.ficha} onSubmit={enviar} noValidate>
        {erro && <Recado erro>{erro.message}</Recado>}
        {funcionario ? <p className={css.email}>{funcionario.email}</p> : (
          <>
            <Campo rotulo="Nome completo" autoComplete="off" value={nome} onChange={(e) => { setNome(e.target.value); salvar.reset(); }} />
            <Campo rotulo="E-mail corporativo" type="email" autoComplete="off" placeholder="nome@aurora.exemplo" value={email} onChange={(e) => { setEmail(e.target.value); salvar.reset(); }} />
          </>
        )}
        <label className={css.administrador}>
          <input type="checkbox" checked={administrador} onChange={(e) => { setAdministrador(e.target.checked); salvar.reset(); }} />
          <span><b>Administrador</b><span>Também cria e remove funcionários, muda os limites e vê os gastos de todos</span></span>
        </label>
        {!funcionario && <p className={css.dica}>A pessoa recebe um e-mail para criar a própria senha. Ninguém mais fica sabendo qual é.</p>}
        {certeza && <p role="alert" className={css.certeza}>A pessoa não vai mais conseguir entrar. O que ela já autorizou continua no histórico.</p>}
        <div className={css.botoes}>
          {funcionario && (
            <Botao className={css.remover} disabled={remover.isPending} onClick={() => (certeza ? remover.mutate() : setCerteza(true))}>
              {certeza ? 'Sim, remover acesso' : 'Remover acesso'}
            </Botao>
          )}
          <Botao type="submit" tipo="primario" className={css.salvar} disabled={salvar.isPending}>{funcionario ? 'Salvar' : 'Criar e enviar convite'}</Botao>
        </div>
      </form>
    </Modal>
  );
}
