/* Ponte do FloraIA fora do Claude.
 * O app foi escrito para o ambiente de artefatos do Claude (window.claude.use). Aqui cada recurso usado
 * é atendido pelo servidor ou pelo navegador, sem mudar o código do app:
 *   db        -> data/users/<id>/<nome>: /api/dados (só da aluna conectada)
 *                conteudo/<nome>: /api/conteudo (biblioteca e textos editados pela dona; todas leem, só a dona grava)
 *   assets    -> /api/assets (envio de imagens e PDFs no modo de edição, só a dona) e /_blob/<id>
 *   user      -> /api/eu (id da conta; admin pelos e-mails em ADMIN_EMAILS)
 *   downloads -> download comum do navegador
 *   tts       -> voz do próprio navegador (Web Speech), quando existir
 *   sample    -> null: a Flora com IA fica desligada até existir um endpoint no servidor (o app já mostra o aviso)
 * Dentro do Claude a ponte não faz nada (window.claude já existe). */
(() => {
  if (window.claude && window.claude.use) return;
  let eu = null;
  // O app tem um modo "site" (window.FLORA_PLATAFORMA): plano vindo do servidor, compra e lista de espera pela API.
  window.FLORA_PLATAFORMA = { eu: async forcar => { if (forcar) eu = null; const e = await quemSou(); if (!e) throw new Error('não conectada'); return e; } };
  const quemSou = () => eu || (eu = fetch('/api/eu', { credentials: 'same-origin' }).then(r => r.ok ? r.json() : null).catch(() => null));
  const api = c => c.startsWith('conteudo/') ? '/api/conteudo?nome=' + encodeURIComponent(c.slice(9)) : '/api/dados?caminho=' + encodeURIComponent(c);
  const db = {
    doc(caminho) {
      return {
        async get() {
          const r = await fetch(api(caminho), { credentials: 'same-origin' });
          if (r.status === 404) return { exists: false, data: () => undefined };
          if (!r.ok) throw Object.assign(new Error('falha ao ler ' + r.status), { code: r.status === 401 ? 'not_granted' : 'error' });
          const j = await r.json(); return { exists: true, data: () => j };
        },
        async set(valor) {
          const r = await fetch(api(caminho), { method: 'PUT', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(valor) });
          if (!r.ok) throw Object.assign(new Error('falha ao salvar ' + r.status), { code: 'error' });
        },
      };
    },
  };
  const user = {
    id: async () => (await quemSou())?.id || null,
    me: async () => ({ id: (await quemSou())?.id || null }),
    isOwner: async () => !!(await quemSou())?.admin,
    canEdit: async () => !!(await quemSou())?.admin,
    can: async () => null,
    profiles: async ids => Object.fromEntries((ids || []).map(i => [i, { name: '' }])),
  };
  const downloads = {
    async save({ filename, data }) {
      const blob = data instanceof Blob ? data : new Blob([data]);
      const u = URL.createObjectURL(blob), a = document.createElement('a');
      a.href = u; a.download = filename || 'arquivo'; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(u), 8000);
    },
  };
  const tts = ('speechSynthesis' in window) ? {
    speak(texto, o = {}) {
      return new Promise((ok, falha) => {
        const u = new SpeechSynthesisUtterance(String(texto)); u.lang = o.language || 'pt-BR'; if (o.rate) u.rate = Math.max(.5, Math.min(2, o.rate));
        u.onend = () => ok(); u.onerror = e => falha(Object.assign(new Error('voz indisponível'), { code: 'error', e }));
        speechSynthesis.speak(u);
      });
    },
    stop() { speechSynthesis.cancel(); },
  } : null;
  const assets = {
    async upload(blob) {
      const r = await fetch('/api/assets', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': blob.type || 'application/octet-stream' }, body: blob });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw Object.assign(new Error(j.erro || 'falha ao enviar ' + r.status), { code: r.status === 403 ? 'not_granted' : 'error' });
      return j;
    },
    async list() { const r = await fetch('/api/assets', { credentials: 'same-origin' }); const j = await r.json(); return { assets: j.assets || [], usage: null }; },
    async delete() { throw Object.assign(new Error('apagar arquivos não está disponível aqui'), { code: 'unsupported' }); },
  };
  let assetsOk = null;   // só a dona recebe o recurso de envio (como no Claude: só quem edita)
  const caps = { db, user, downloads, tts, sample: null };
  window.claude = { use: async nome => {
    if (nome === 'assets') { if (assetsOk === null) assetsOk = !!(await quemSou())?.admin; return assetsOk ? assets : null; }
    return nome in caps ? caps[nome] : null;
  } };

  // botão "Sair" discreto no Meu Ateliê
  addEventListener('DOMContentLoaded', () => {
    const alvo = document.querySelector('#v-ateli .wrap');
    if (!alvo) return;
    const p = document.createElement('p'); p.style.cssText = 'margin:28px 0 0;text-align:right';
    p.innerHTML = '<button type="button" class="ghost" id="afSair">Sair da conta</button>';
    alvo.appendChild(p);
    document.getElementById('afSair').onclick = async () => { await fetch('/api/auth/sair', { method: 'POST', credentials: 'same-origin' }); location.href = '/entrar'; };
  });
})();
