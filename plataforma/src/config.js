// Configuração lida das variáveis de ambiente (veja .env.example). Falha cedo quando algo obrigatório falta.
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

export function loadConfig(env = process.env) {
  const prod = env.NODE_ENV === 'production';
  const cfg = {
    prod,
    port: Number(env.PORT || 3000),
    baseUrl: (env.BASE_URL || 'http://localhost:3000').replace(/\/$/, ''),
    dbFile: env.DB_FILE || path.join(here, '..', 'dados', 'atelie.sqlite'),
    appDir: env.APP_DIR || path.join(here, '..', '..', 'app'),
    assetsDir: env.ASSETS_DIR || path.join(path.dirname(env.DB_FILE && env.DB_FILE !== ':memory:' ? path.resolve(env.DB_FILE) : path.join(here, '..', 'dados', 'x')), 'assets'),
    seedDir: env.SEED_DIR || path.join(here, '..', 'seed'),
    publicDir: path.join(here, '..', 'public'),
    produto: { id: env.PRODUTO_ID || 'jardim-de-pontos', nome: env.PRODUTO_NOME || 'FloraIA · Aprenda a bordar, desacelere a mente', precoTexto: env.PRODUTO_PRECO_TEXTO || 'R$ 97,00' },
    checkout: env.CHECKOUT_PROVIDER || (prod ? 'stripe' : 'teste'),
    stripe: { secretKey: env.STRIPE_SECRET_KEY || '', webhookSecret: env.STRIPE_WEBHOOK_SECRET || '', priceId: env.STRIPE_PRICE_ID || '' },
    email: { resendKey: env.RESEND_API_KEY || '', from: env.EMAIL_FROM || 'FloraIA <acesso@exemplo.com.br>' },
    admins: (env.ADMIN_EMAILS || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean),
    devLinks: !prod && env.DEV_MOSTRAR_LINKS !== '0',   // em desenvolvimento, devolve o link de login na resposta (nunca em produção)
    sessaoDias: Number(env.SESSAO_DIAS || 30),
    acessoDias: Number(env.ACESSO_DIAS ?? 365),   // o Flora Essencial vale 12 meses; 0 = sem prazo
    ia: { chave: env.ANTHROPIC_API_KEY || '', modelo: env.ANTHROPIC_MODEL || 'claude-opus-5-5', tentativas: Number(env.IA_TENTATIVAS || 3) },   // criação de riscos: só no servidor
  };
  const erros = [];
  if (prod) {
    if (!cfg.baseUrl.startsWith('https://')) erros.push('BASE_URL precisa começar com https:// em produção');
    if (cfg.checkout !== 'stripe') erros.push('CHECKOUT_PROVIDER=teste não é permitido em produção');
    if (!cfg.email.resendKey) erros.push('RESEND_API_KEY é obrigatória em produção (envio do link de acesso)');
  }
  if (cfg.checkout === 'stripe') {
    if (!cfg.stripe.secretKey) erros.push('STRIPE_SECRET_KEY ausente');
    if (!cfg.stripe.webhookSecret) erros.push('STRIPE_WEBHOOK_SECRET ausente');
    if (!cfg.stripe.priceId) erros.push('STRIPE_PRICE_ID ausente');
    if (prod && cfg.stripe.secretKey.startsWith('sk_test_') && env.PERMITIR_STRIPE_TESTE !== '1') erros.push('chave de teste do Stripe em produção: defina PERMITIR_STRIPE_TESTE=1 só para o ensaio final');
  } else if (cfg.checkout !== 'teste') erros.push(`CHECKOUT_PROVIDER desconhecido: ${cfg.checkout}`);
  if (erros.length) { const e = new Error('Configuração inválida:\n- ' + erros.join('\n- ')); e.erros = erros; throw e; }
  return cfg;
}
