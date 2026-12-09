// Login sem senha: link de uso único por e-mail. Sessão em cookie HttpOnly; no banco só fica o hash.
import { hash, segredo, now, normalizarEmail, usuarioPorEmail, garantirUsuario, infoAcesso } from './db.js';
import { htmlLinkAcesso } from './email.js';

const TOKEN_MIN = 30;
const COOKIE = 'af_sessao';

export function criarAuth(cfg, db, enviarEmail) {
  const limites = new Map(); // limite simples em memória a cada 15 min: 5 links por e-mail e 20 por IP

  function limitar(chave, max) {
    const t = now(), janela = 15 * 60e3, l = (limites.get(chave) || []).filter(x => t - x < janela);
    if (l.length >= max) return false; l.push(t); limites.set(chave, l); return true;
  }

  function gerarLink(usuarioId) {
    const tok = segredo();
    db.prepare('INSERT INTO tokens_login (hash, usuario_id, expira_em) VALUES (?, ?, ?)').run(hash(tok), usuarioId, now() + TOKEN_MIN * 60e3);
    return `${cfg.baseUrl}/auth/entrar?token=${tok}`;
  }

  async function enviarLink(usuario, motivo = 'login') {
    const link = gerarLink(usuario.id);
    const assunto = { compra: 'Seu acesso ao FloraIA', cadastro: 'Bem-vinda ao FloraIA: seu link para começar' }[motivo] || 'Seu link para entrar no FloraIA';
    await enviarEmail({ para: usuario.email, assunto, html: htmlLinkAcesso(cfg, link, motivo) });
    return link;
  }

  /* pedido de link: a resposta é sempre a mesma, exista ou não a conta (não revela quem comprou) */
  async function pedirLink(emailBruto, ip) {
    const email = normalizarEmail(emailBruto);
    if (!email) return { status: 400, corpo: { erro: 'Confira o e-mail digitado.' } };
    if (!limitar('e:' + email, 5) || !limitar('i:' + ip, 20)) return { status: 429, corpo: { erro: 'Muitos pedidos seguidos. Tente de novo em alguns minutos.' } };
    const u = usuarioPorEmail(db, email);
    let link = null;
    if (u) link = await enviarLink(u, 'login');
    const corpo = { ok: true, mensagem: 'Se este e-mail tiver cadastro, enviamos um link de acesso para ele.' };
    if (cfg.devLinks && link) corpo.devLink = link;   // só em desenvolvimento, para testar sem e-mail
    return { status: 200, corpo };
  }

  /* cadastro grátis (Primeiro Ponto): cria a conta e manda o link. A resposta é a mesma para conta nova ou antiga. */
  async function cadastrar(emailBruto, aceite, ip) {
    const email = normalizarEmail(emailBruto);
    if (!email) return { status: 400, corpo: { erro: 'Confira o e-mail digitado.' } };
    if (aceite !== true) return { status: 400, corpo: { erro: 'Para criar a conta, aceite os Termos de uso e a Política de privacidade.' } };
    if (!limitar('e:' + email, 5) || !limitar('i:' + ip, 20)) return { status: 429, corpo: { erro: 'Muitos pedidos seguidos. Tente de novo em alguns minutos.' } };
    const u = garantirUsuario(db, email);
    const link = await enviarLink(u, 'cadastro');
    const corpo = { ok: true, mensagem: 'Enviamos um link para o seu e-mail. Toque nele para começar.' };
    if (cfg.devLinks) corpo.devLink = link;
    return { status: 200, corpo };
  }

  function consumirToken(tok) {
    if (!tok || tok.length > 100) return null;
    const r = db.prepare('SELECT * FROM tokens_login WHERE hash = ?').get(hash(tok));
    if (!r || r.usado_em || r.expira_em < now()) return null;
    const ok = db.prepare('UPDATE tokens_login SET usado_em = ? WHERE hash = ? AND usado_em IS NULL').run(now(), r.hash).changes === 1;
    if (!ok) return null;
    const sid = segredo();
    db.prepare('INSERT INTO sessoes (hash, usuario_id, expira_em, criado_em) VALUES (?, ?, ?, ?)').run(hash(sid), r.usuario_id, now() + cfg.sessaoDias * 864e5, now());
    return { sid, usuarioId: r.usuario_id };
  }

  function cookieSessao(sid, apagar = false) {
    const partes = [`${COOKIE}=${apagar ? '' : sid}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${apagar ? 0 : cfg.sessaoDias * 86400}`];
    if (cfg.baseUrl.startsWith('https://')) partes.push('Secure');
    return partes.join('; ');
  }

  function lerSessao(req) {
    const m = (req.headers.cookie || '').split(/;\s*/).find(c => c.startsWith(COOKIE + '='));
    const sid = m && m.slice(COOKIE.length + 1);
    if (!sid) return null;
    const s = db.prepare('SELECT s.hash, s.expira_em, u.id, u.email FROM sessoes s JOIN usuarios u ON u.id = s.usuario_id WHERE s.hash = ?').get(hash(sid));
    if (!s || s.expira_em < now()) return null;
    const a = infoAcesso(db, s.id, cfg.produto.id);
    return { id: s.id, email: s.email, hash: s.hash, admin: cfg.admins.includes(s.email), acesso: a.ativo, plano: a.ativo ? 'essencial' : 'gratis', expira: a.expira };
  }

  function sair(req) { const s = lerSessao(req); if (s) db.prepare('DELETE FROM sessoes WHERE hash = ?').run(s.hash); }

  return { pedirLink, cadastrar, consumirToken, cookieSessao, lerSessao, sair, enviarLink, limitar };
}
