import type {} from '@testing-library/jest-dom/vitest';
import * as comparadores from '@testing-library/jest-dom/matchers';

// Usa o `expect` dos próprios testes. Importar "jest-dom/vitest" direto carrega outra cópia do Vitest
// no Windows quando o terminal abre em "c:" minúsculo, e os comparadores somem.
expect.extend(comparadores);

// O jsdom ainda não abre <dialog>.
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true; };
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.open = false; };

beforeEach(() => sessionStorage.clear());
