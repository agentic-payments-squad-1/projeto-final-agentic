import { type App, Tags, Validations } from 'aws-cdk-lib';
import { AwsSolutionsChecks } from 'cdk-nag';
import { BuyerStack } from './buyer-stack.js';
import { SellerStack } from './seller-stack.js';

const env = { region: 'us-east-1' };

/** Monta as duas aplicações e liga a revisão de segurança: um achado sem justificativa impede o deploy. */
export function montarConfere(app: App) {
  const seller = new SellerStack(app, 'ConfereSeller', { env, description: 'Confere: vende o dossiê antifraude.' });
  const buyer = new BuyerStack(app, 'ConfereBuyer', { env, description: 'Confere: site, login e API de quem compra.' });
  Tags.of(app).add('projeto', 'confere');
  Validations.of(app).addPlugins(new AwsSolutionsChecks(app));
  return { seller, buyer };
}
