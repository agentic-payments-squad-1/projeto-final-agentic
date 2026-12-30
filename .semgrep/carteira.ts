// Exemplos para `semgrep scan --test .semgrep/`: `ruleid` tem que acusar, `ok` não pode.
declare function privateKeyToAccount(key: string): unknown;
declare function lerSegredo(nome?: string): string;

// ruleid: carteira-chave-no-codigo
privateKeyToAccount("0x0000000000000000000000000000000000000000000000000000000000000001");

const generica = "0x0000000000000000000000000000000000000000000000000000000000000001";
// ruleid: carteira-chave-no-codigo
privateKeyToAccount(generica);

const comTipo = "0x0000000000000000000000000000000000000000000000000000000000000001" as `0x${string}`;
// ruleid: carteira-chave-no-codigo
privateKeyToAccount(comTipo);

// ok: carteira-chave-no-codigo
privateKeyToAccount(lerSegredo("confere/buyer"));

// ruleid: carteira-chave-em-variavel-de-ambiente
lerSegredo(process.env.BUYER_PRIVATE_KEY);

// ruleid: carteira-chave-em-variavel-de-ambiente
lerSegredo(process.env["BUYER_PRIVATE_KEY"]);

// ruleid: carteira-chave-em-variavel-de-ambiente
lerSegredo(process.env?.SIGNER_KEY);

// ruleid: carteira-chave-em-variavel-de-ambiente
lerSegredo(process.env.WALLET_KEY);

// ruleid: carteira-chave-em-variavel-de-ambiente
lerSegredo(process.env.CHAVE_PRIVADA);

// ruleid: carteira-chave-em-variavel-de-ambiente
const { BUYER_WALLET_KEY } = process.env;

// ruleid: carteira-chave-em-variavel-de-ambiente
const { SIGNER_KEY: chaveLocal } = process.env;

// ruleid: carteira-chave-em-variavel-de-ambiente
const { WALLET_KEY = "" } = process.env;

// ruleid: carteira-chave-em-variavel-de-ambiente
const lerConfig = (env = process.env) => env.BUYER_PRIVATE_KEY;

// ok: carteira-chave-em-variavel-de-ambiente
lerSegredo(process.env.BUYER_PRIVATE_KEY_SECRET_NAME);

// ok: carteira-chave-em-variavel-de-ambiente
const { WALLET_KEY_SECRET_NAME } = process.env;

// ruleid: carteira-chave-em-variavel
const BUYER_PRIVATE_KEY = "0x0000000000000000000000000000000000000000000000000000000000000001";

// ruleid: carteira-chave-em-variavel
const chavePrivada = "0x0000000000000000000000000000000000000000000000000000000000000001" as `0x${string}`;

// ruleid: carteira-chave-em-variavel
const config = { rede: "base-sepolia", privateKey: "0x0000000000000000000000000000000000000000000000000000000000000001" };

// ruleid: carteira-chave-em-variavel
const signerKey = "0x0000000000000000000000000000000000000000000000000000000000000001";

// ok: carteira-chave-em-variavel
const txHash = "0x0000000000000000000000000000000000000000000000000000000000000001";

// ok: carteira-chave-em-variavel
const privateKey = lerSegredo("confere/buyer");
