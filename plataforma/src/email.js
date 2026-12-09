// Envio de e-mail pelo Resend (https://resend.com). Sem chave, só registra no banco (desenvolvimento e testes).
import { now } from './db.js';

export function criarEmail(cfg, db, fetchImpl = globalThis.fetch) {
  return async function enviar({ para, assunto, html }) {
    const id = db.prepare('INSERT INTO emails_enviados (para, assunto, corpo, enviado_em, status) VALUES (?, ?, ?, ?, ?)').run(para, assunto, html, now(), 'pendente').lastInsertRowid;
    if (!cfg.email.resendKey) {
      db.prepare('UPDATE emails_enviados SET status = ? WHERE id = ?').run('registrado (sem RESEND_API_KEY)', id);
      if (!cfg.prod) console.log(`[e-mail para ${para}] ${assunto}\n${html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()}`);
      return { ok: true, simulado: true };
    }
    try {
      const r = await fetchImpl('https://api.resend.com/emails', {
        method: 'POST', headers: { Authorization: `Bearer ${cfg.email.resendKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: cfg.email.from, to: [para], subject: assunto, html }),
      });
      db.prepare('UPDATE emails_enviados SET status = ? WHERE id = ?').run(r.ok ? 'enviado' : `erro ${r.status}`, id);
      return { ok: r.ok };
    } catch (e) {
      db.prepare('UPDATE emails_enviados SET status = ? WHERE id = ?').run('erro de rede', id);
      return { ok: false };
    }
  };
}

export const htmlLinkAcesso = (cfg, link, motivo) => `
<div style="font-family:Georgia,serif;color:#3f2c27;max-width:520px">
  <h2 style="color:#a9566a">FloraIA</h2>
  <p>${{ compra: 'Sua compra foi confirmada. Que alegria ter você no ateliê!', cadastro: 'Sua conta grátis está pronta. Comece pela aula de materiais e faça o seu primeiro ponto.' }[motivo] || 'Aqui está o seu link para entrar.'}</p>
  <p><a href="${link}" style="display:inline-block;background:#a9566a;color:#fff;padding:12px 20px;border-radius:999px;text-decoration:none">Entrar no FloraIA</a></p>
  <p style="color:#7a6259;font-size:14px">O link vale por 30 minutos e funciona uma vez. Se ele expirar, peça outro em ${cfg.baseUrl}/entrar.</p>
</div>`;

const escHtml = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const htmlCodigoPresente = (cfg, codigo, meses) => `
<div style="font-family:Georgia,serif;color:#3f2c27;max-width:520px">
  <h2 style="color:#a9566a">FloraIA</h2>
  <p>Seu Kit Presente foi confirmado. Obrigada!</p>
  <p>Este é o código que libera ${meses} meses do app para quem vai ganhar o kit. Ele também vai impresso no cartão dentro da caixa:</p>
  <p style="font:700 22px/1.4 monospace;letter-spacing:.08em;background:#f3dfe2;border-radius:12px;padding:12px 16px;display:inline-block">${escHtml(codigo)}</p>
  <p style="color:#7a6259;font-size:14px">Quem receber cria a conta grátis em ${cfg.baseUrl} e digita o código em Ofertas › Ganhou ou comprou um kit?</p>
</div>`;
