// Servidor HTTP do FloraIA: páginas de compra e login, API e o app protegido por acesso.
// Sem framework: só o Node (http, fs) e o pacote oficial do Stripe.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { loadConfig } from './config.js';
import { openDb, now, normalizarEmail, usarCodigo } from './db.js';
import { criarEmail } from './email.js';
import { criarAuth } from './auth.js';
import { criarPagamentos } from './pagamentos.js';

const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png',
  '.webp': 'image/webp', '.pdf': 'application/pdf', '.mp4': 'video/mp4', '.wasm': 'application/wasm', '.vtt': 'text/vtt; charset=utf-8', '.ico': 'image/x-icon' };
const NOMES_DADOS = /^[a-z0-9-]{1,40}$/;
const INTERESSES = new Set(['gerador-foto', 'kit', 'presente', 'essencial']);
// vídeo-aulas fora do plano grátis: o servidor só entrega com acesso pago (as 3 de preparação ficam abertas)
const VIDEO_PAGO = /^\/app\/videos\/(aula([5-9]|1[0-2])|jp\d+)\.mp4$/;
// imagens do app que a página de venda pública pode mostrar
const VITRINE = new Set(['kit-caixa.jpg', 'bastidor-risco.jpg', 'meadas.jpg', 'flora-avatar.jpg', 'videos/aula7.jpg', 'riscos/pilotos/pontos.jpg', 'riscos/jardim-dos-pontos-c.jpg', 'riscos/botanica/capa.webp', 'riscos/botanica/cb-t01-p.webp']);
const MAX_JSON = 512 * 1024;

export async function criarServidor(opts = {}) {
  const cfg = opts.cfg || loadConfig();
  const db = opts.db || openDb(cfg.dbFile);
  const stripe = opts.stripe || (cfg.checkout === 'stripe' ? new (await import('stripe')).default(cfg.stripe.secretKey) : null);
  const enviarEmail = opts.enviarEmail || criarEmail(cfg, db);
  const auth = criarAuth(cfg, db, enviarEmail);
  const pag = criarPagamentos(cfg, db, auth, enviarEmail, stripe);
  const shimTag = '<script src="/plataforma/claude-shim.js"></script>';

  const envia = (res, status, corpo, headers = {}) => {
    const json = typeof corpo !== 'string';
    res.writeHead(status, { 'Content-Type': json ? 'application/json; charset=utf-8' : 'text/html; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
    res.end(json ? JSON.stringify(corpo) : corpo);
  };
  const redireciona = (res, para, headers = {}) => { res.writeHead(303, { Location: para, 'Cache-Control': 'no-store', ...headers }); res.end(); };

  async function lerCorpo(req, limite = MAX_JSON) {
    const partes = []; let n = 0;
    for await (const c of req) { n += c.length; if (n > limite) throw Object.assign(new Error('grande demais'), { status: 413 }); partes.push(c); }
    return Buffer.concat(partes);
  }
  async function lerJson(req) { const b = await lerCorpo(req); try { return b.length ? JSON.parse(b.toString('utf8')) : {}; } catch { throw Object.assign(new Error('JSON inválido'), { status: 400 }); } }

  // pedidos que mudam algo precisam vir do próprio site (proteção contra CSRF)
  const mesmaOrigem = req => { const o = req.headers.origin; return !o || o === cfg.baseUrl || (!cfg.prod && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o)); };

  function arquivo(res, req, base, rel, { injetar = false, privado = false } = {}) {
    const alvo = path.resolve(base, '.' + path.posix.normalize('/' + rel));
    if (!alvo.startsWith(path.resolve(base) + path.sep) && alvo !== path.resolve(base)) return envia(res, 404, 'Não encontrado');
    let st; try { st = fs.statSync(alvo); } catch { return envia(res, 404, 'Não encontrado'); }
    if (st.isDirectory()) return arquivo(res, req, base, path.posix.join(rel, 'index.html'), { injetar, privado });
    const tipo = TIPOS[path.extname(alvo).toLowerCase()] || 'application/octet-stream';
    const cache = privado ? 'private, max-age=300' : 'public, max-age=3600';
    if (injetar && alvo.endsWith('index.html')) {   // injeta a ponte que substitui o ambiente do Claude
      let html = fs.readFileSync(alvo, 'utf8');
      html = html.includes(shimTag) ? html : html.replace(/<head([^>]*)>/i, m => m + '\n' + shimTag);
      res.writeHead(200, { 'Content-Type': tipo, 'Cache-Control': 'private, no-cache' }); return res.end(html);
    }
    const range = req.headers.range && /^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
    if (range) {   // vídeos precisam de Range para avançar e voltar
      let a = range[1] === '' ? st.size - Number(range[2]) : Number(range[1]), b = range[2] === '' || range[1] === '' ? st.size - 1 : Math.min(Number(range[2]), st.size - 1);
      if (isNaN(a) || a < 0 || a > b || a >= st.size) { res.writeHead(416, { 'Content-Range': `bytes */${st.size}` }); return res.end(); }
      res.writeHead(206, { 'Content-Type': tipo, 'Content-Length': b - a + 1, 'Content-Range': `bytes ${a}-${b}/${st.size}`, 'Accept-Ranges': 'bytes', 'Cache-Control': cache });
      return fs.createReadStream(alvo, { start: a, end: b }).pipe(res);
    }
    res.writeHead(200, { 'Content-Type': tipo, 'Content-Length': st.size, 'Accept-Ranges': 'bytes', 'Cache-Control': cache });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(alvo).pipe(res);
  }

  const pagina = (nome, troca = {}) => {
    let h = fs.readFileSync(path.join(cfg.publicDir, nome), 'utf8');
    const aVenda = pag.ofertasAVenda();
    const base = { PRODUTO_NOME: cfg.produto.nome, PRODUTO_PRECO: cfg.produto.precoTexto, MODO_TESTE: cfg.checkout === 'teste' ? '1' : '0',
      PRECO_KIT: aVenda.includes('kit') && cfg.ofertas.kit.precoTexto || 'Pré-venda', PRECO_PRESENTE: aVenda.includes('presente') && cfg.ofertas.presente.precoTexto || 'Pré-venda',
      VENDE_KIT: aVenda.includes('kit') ? '1' : '0', VENDE_PRESENTE: aVenda.includes('presente') ? '1' : '0', ACESSO_MESES: cfg.acessoMeses,
      EMPRESA: [cfg.empresa.nome, cfg.empresa.cnpj && 'CNPJ ' + cfg.empresa.cnpj].filter(Boolean).join(' · ') || 'Jardim de Pontos',
      CONTATO: cfg.empresa.email || 'os canais oficiais do Jardim de Pontos', ANO: new Date().getFullYear() };
    for (const [k, v] of Object.entries({ ...base, ...troca }))
      h = h.split('{{' + k + '}}').join(String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
    return h;
  };

  async function rotear(req, res) {
    const url = new URL(req.url, cfg.baseUrl), p = decodeURIComponent(url.pathname), m = req.method;
    const sessao = auth.lerSessao(req);
    res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Referrer-Policy', 'same-origin'); res.setHeader('X-Frame-Options', 'SAMEORIGIN');

    if (m !== 'GET' && m !== 'HEAD' && p !== '/api/webhooks/stripe' && !mesmaOrigem(req)) return envia(res, 403, { erro: 'origem não permitida' });

    // ---------- públicas ----------
    if (p === '/' || p === '/comprar') {
      if (p === '/' && sessao && !url.searchParams.has('cancelado') && !url.searchParams.has('ofertas')) return redireciona(res, '/app/');
      return envia(res, 200, pagina('venda.html', { LOGADA: sessao ? sessao.email : '' }));
    }
    if (p === '/termos' || p === '/privacidade') return envia(res, 200, pagina('legal.html'));
    if (p.startsWith('/vitrine/')) { const rel = p.slice('/vitrine/'.length); return VITRINE.has(rel) ? arquivo(res, req, cfg.appDir, rel) : envia(res, 404, 'Não encontrado'); }
    if (p === '/saude') return envia(res, 200, { ok: true, checkout: cfg.checkout });
    if (p === '/entrar') return envia(res, 200, pagina('entrar.html'));
    if (p.startsWith('/plataforma/')) return arquivo(res, req, cfg.publicDir, p.slice('/plataforma/'.length));
    if (p === '/compra/sucesso') return envia(res, 200, pagina('sucesso.html'));
    if (p === '/compra/teste' && cfg.checkout === 'teste') return envia(res, 200, pagina('teste-checkout.html'));

    if (p === '/api/auth/link' && m === 'POST') { const b = await lerJson(req); const r = await auth.pedirLink(b.email, req.socket.remoteAddress); return envia(res, r.status, r.corpo); }
    if (p === '/auth/entrar') {
      const r = auth.consumirToken(url.searchParams.get('token'));
      if (!r) return envia(res, 400, pagina('entrar.html').replace('<!--AVISO-->', '<p class="aviso">Este link expirou ou já foi usado. Peça um novo abaixo.</p>'));
      return redireciona(res, '/app/', { 'Set-Cookie': auth.cookieSessao(r.sid) });
    }
    if (p === '/api/auth/sair' && m === 'POST') { auth.sair(req); return envia(res, 200, { ok: true }, { 'Set-Cookie': auth.cookieSessao('', true) }); }
    if (p === '/api/eu') return sessao ? envia(res, 200, { id: sessao.id, email: sessao.email, admin: sessao.admin, acesso: sessao.acesso, plano: sessao.plano, expira: sessao.expira ? new Date(sessao.expira).toISOString() : null }) : envia(res, 401, { erro: 'não conectada' });
    if (p === '/api/cadastro' && m === 'POST') { const b = await lerJson(req); const r = await auth.cadastrar(b.email, b.aceite, req.socket.remoteAddress); return envia(res, r.status, r.corpo); }
    if (p === '/api/lista' && m === 'POST') {   // lista de espera com consentimento (LGPD): e-mail + interesse, nada mais
      const b = await lerJson(req), email = normalizarEmail(b.email), interesse = String(b.interesse || '');
      if (!email) return envia(res, 400, { erro: 'Confira o e-mail digitado.' });
      if (!INTERESSES.has(interesse)) return envia(res, 400, { erro: 'Lista desconhecida.' });
      if (b.aceite !== true) return envia(res, 400, { erro: 'Marque a caixa para autorizar o aviso.' });
      if (!auth.limitar('l:' + req.socket.remoteAddress, 20)) return envia(res, 429, { erro: 'Muitos pedidos seguidos. Tente de novo em alguns minutos.' });
      db.prepare('INSERT OR IGNORE INTO lista_espera (email, interesse, criado_em, origem) VALUES (?, ?, ?, ?)').run(email, interesse, now(), sessao ? 'app' : 'site');
      return envia(res, 200, { ok: true });
    }
    if (p === '/api/ativar' && m === 'POST') {
      if (!sessao) return envia(res, 401, { erro: 'Entre na sua conta para ativar o código.' });
      if (!auth.limitar('c:' + sessao.id, 10)) return envia(res, 429, { erro: 'Muitas tentativas. Tente de novo em alguns minutos.' });
      const b = await lerJson(req); const r = usarCodigo(db, sessao.id, b.codigo, cfg.produto.id);
      if (r.erro) return envia(res, 400, { erro: r.erro });
      return envia(res, 200, { ok: true, expira: r.expira ? new Date(r.expira).toISOString() : null, mensagem: 'Código ativado! O app está liberado' + (r.expira ? ' até ' + new Date(r.expira).toLocaleDateString('pt-BR') : '') + '.' });
    }

    if (p === '/api/checkout' && m === 'POST') {
      const b = await lerJson(req);
      const email = b.email ? normalizarEmail(b.email) : (sessao && sessao.email);
      if (b.email && !email) return envia(res, 400, { erro: 'Confira o e-mail digitado.' });
      try { const r = await pag.criarCheckout(email, String(b.oferta || 'essencial')); return envia(res, 200, r); }
      catch (e) { if (e.status) return envia(res, e.status, { erro: e.message }); console.error('checkout', e.message); return envia(res, 502, { erro: 'Não foi possível abrir o pagamento agora. Tente de novo em instantes.' }); }
    }
    if (p === '/api/compra/status') { const s = pag.statusCompra(String(url.searchParams.get('sid') || '').slice(0, 200)); return envia(res, s ? 200 : 404, s ? { status: s.status } : { erro: 'compra não encontrada' }); }
    if (p === '/api/webhooks/stripe' && m === 'POST') {
      if (cfg.checkout !== 'stripe') return envia(res, 404, { erro: 'Stripe desligado' });
      const corpo = await lerCorpo(req, 1024 * 1024); const r = await pag.webhookStripe(corpo, req.headers['stripe-signature']);
      return envia(res, r.status, { resultado: r.resultado });
    }
    if (p === '/api/teste/evento' && m === 'POST' && cfg.checkout === 'teste') {   // só existe no modo teste
      const b = await lerJson(req);
      const evt = pag.eventoTeste(String(b.compra || ''), String(b.tipo || ''), { email: b.email, pendente: !!b.pendente, repetirDe: b.repetirDe });
      if (!evt) return envia(res, 404, { erro: 'compra de teste não encontrada' });
      const r = await pag.processarEvento(evt); return envia(res, r.status, { evento: evt.id, resultado: r.resultado });
    }

    // ---------- da aluna (precisa estar conectada; o plano grátis entra no app, com parte do conteúdo) ----------
    if (p === '/app' ) return redireciona(res, '/app/');
    if (p.startsWith('/app/') || p === '/api/dados') {
      if (!sessao) return p.startsWith('/api/') ? envia(res, 401, { erro: 'não conectada' }) : redireciona(res, '/entrar?volta=' + encodeURIComponent(p));
      if (!sessao.acesso && VIDEO_PAGO.test(p)) return envia(res, 403, { erro: 'Esta vídeo-aula faz parte do Flora Essencial.' });
    }
    if (p === '/api/dados') {   // substitui o banco do Claude: um documento JSON por nome, só da própria aluna
      const cam = String(url.searchParams.get('caminho') || ''), pref = `data/users/${sessao.id}/`;
      const nome = cam.startsWith(pref) ? cam.slice(pref.length) : '';
      if (!NOMES_DADOS.test(nome)) return envia(res, 403, { erro: 'caminho não permitido' });
      if (m === 'GET') { const r = db.prepare('SELECT json FROM dados_usuario WHERE usuario_id = ? AND nome = ?').get(sessao.id, nome); return r ? envia(res, 200, JSON.parse(r.json)) : envia(res, 404, { erro: 'vazio' }); }
      if (m === 'PUT') {
        const b = await lerJson(req);
        db.prepare('INSERT INTO dados_usuario (usuario_id, nome, json, atualizado_em) VALUES (?, ?, ?, ?) ON CONFLICT(usuario_id, nome) DO UPDATE SET json = excluded.json, atualizado_em = excluded.atualizado_em').run(sessao.id, nome, JSON.stringify(b), now());
        return envia(res, 200, { ok: true });
      }
      return envia(res, 405, { erro: 'método não permitido' });
    }
    if (p.startsWith('/app/')) return arquivo(res, req, cfg.appDir, p.slice(4), { injetar: true, privado: true });
    return envia(res, 404, pagina('entrar.html').replace('<!--AVISO-->', '<p class="aviso">Página não encontrada.</p>'));
  }

  const server = http.createServer((req, res) => {
    rotear(req, res).catch(e => { if (!res.headersSent) envia(res, e.status || 500, { erro: e.status ? e.message : 'erro interno' }); if (!e.status) console.error(e); });
  });
  return { server, db, cfg, auth, pag };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  try {
    const { server, cfg } = await criarServidor();
    server.listen(cfg.port, () => console.log(`FloraIA em ${cfg.baseUrl} (porta ${cfg.port}, checkout: ${cfg.checkout})`));
  } catch (e) { console.error(e.message); process.exit(1); }
}
