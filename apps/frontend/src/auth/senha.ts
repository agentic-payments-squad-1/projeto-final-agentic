/** A mesma regra do Cognito, em `infra/lib/login.ts`. Mude nos dois lugares. */
export const REGRA_DA_SENHA = 'pelo menos 12 caracteres, com letra maiúscula, letra minúscula, número e símbolo';

const EXIGENCIAS = [/.{12,}/, /[A-Z]/, /[a-z]/, /[0-9]/, /[^A-Za-z0-9\s]/];

export function conferirSenhaNova(senha: string): void {
  if (!EXIGENCIAS.every((e) => e.test(senha))) throw new Error(`A senha precisa ter ${REGRA_DA_SENHA}.`);
}
