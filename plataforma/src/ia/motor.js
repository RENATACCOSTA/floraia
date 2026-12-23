// Motor de criação de riscos: a designer cria, o servidor confere o técnico, o avaliador dá as notas.
// Nada é publicado sozinho: o que passa no avaliador vai para a fila da dona; o que não passa fica registrado como reprovado.
import { DESIGNER, AVALIADOR, CRITERIOS, BASTIDORES_CM, NIVEIS, CATEGORIAS, julgar, categoriaFinal } from './agentes.js';
import { now, novoId } from '../db.js';

const SCHEMA = `CREATE TABLE IF NOT EXISTS ia_riscos (
  id TEXT PRIMARY KEY, pedido TEXT NOT NULL, autor TEXT, status TEXT NOT NULL,   -- aguardando_dona | reprovado_avaliador | aprovado_dona | recusado_dona
  categoria TEXT, media REAL, menor REAL, tentativas INTEGER NOT NULL, resultado TEXT NOT NULL, avaliacao TEXT NOT NULL,
  criado_em INTEGER NOT NULL, decidido_em INTEGER, decidido_por TEXT
);`;

/* Lê o primeiro objeto JSON da resposta do modelo (ele às vezes põe texto antes ou cercas de código). */
export function extrairJson(txt) {
  const s = String(txt || ''), i = s.indexOf('{');
  if (i < 0) throw new Error('resposta sem JSON');
  let nivel = 0, dentroStr = false, esc = false;
  for (let k = i; k < s.length; k++) {
    const c = s[k];
    if (dentroStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') dentroStr = false; continue; }
    if (c === '"') dentroStr = true; else if (c === '{') nivel++; else if (c === '}' && --nivel === 0) return JSON.parse(s.slice(i, k + 1));
  }
  throw new Error('JSON incompleto');
}

/* SVG seguro: recusa o que pode executar código ou buscar coisa de fora. Não tenta "consertar". */
export function svgSeguro(svg) {
  const s = String(svg || '');
  if (s.length > 400_000) return 'SVG grande demais';
  if (!/^\s*<svg[\s>]/i.test(s) || !/<\/svg>\s*$/i.test(s)) return 'não é um SVG';
  if (/<\s*(script|foreignObject|iframe|image|use|style|a)\b/i.test(s)) return 'SVG com elemento proibido';
  if (/\son[a-z]+\s*=/i.test(s) || /(href|src)\s*=/i.test(s) || /javascript:|data:|url\(/i.test(s)) return 'SVG com atributo proibido';
  return '';
}

const paths = svg => [...String(svg).matchAll(/<path\b[^>]*>/gi)].map(m => {
  const tag = m[0], id = (/\bid\s*=\s*"([^"]+)"/i.exec(tag) || [])[1] || '', d = (/\bd\s*=\s*"([^"]+)"/i.exec(tag) || [])[1] || '';
  return { tag, id, d: d.replace(/\s+/g, ' ').trim() };
});

/* Conferência técnica feita pelo servidor, sem depender do modelo: formato, segurança, guia, margem e fidelidade. */
export function conferirTecnico(r) {
  const erros = [];
  if (!r || typeof r !== 'object') return ['resposta vazia'];
  if (!r.titulo || String(r.titulo).length > 60) erros.push('título ausente ou longo demais');
  if (!CATEGORIAS.includes(r.categoria)) erros.push('categoria fora da lista');
  if (!NIVEIS.includes(r.nivel)) erros.push('nível fora da lista');
  if (!BASTIDORES_CM.includes(Number(r.bastidor_cm))) erros.push('bastidor fora de 9, 10, 12, 15, 18 ou 20 cm');
  if (!Array.isArray(r.paleta) || !r.paleta.length || r.paleta.some(c => !/^#[0-9a-f]{6}$/i.test(c?.hex || ''))) erros.push('paleta sem cores válidas');
  for (const k of ['risco_svg', 'estudo_svg']) { const e = svgSeguro(r[k]); if (e) erros.push(`${k}: ${e}`); }
  if (erros.length) return erros;
  if (!/viewBox\s*=\s*"0 0 1000 1000"/.test(r.risco_svg)) erros.push('risco sem viewBox 0 0 1000 1000');
  if (![...r.risco_svg.matchAll(/<circle\b[^>]*>/gi)].some(m => /\bid="guia"/.test(m[0]) && /stroke-dasharray/.test(m[0]))) erros.push('risco sem círculo-guia tracejado');
  const P = paths(r.risco_svg), E = paths(r.estudo_svg);
  if (!P.length) erros.push('risco sem traços');
  if (P.some(p => !p.id) || new Set(P.map(p => p.id)).size !== P.length) erros.push('cada traço precisa de id único');
  if (P.some(p => /fill="(?!none)/i.test(p.tag))) erros.push('o risco tem preenchimento (deve ser só traço)');
  if (P.some(p => /[a-z]/.test(p.d.replace(/[eE]/g, '')))) erros.push('use só comandos absolutos nos traços');
  else {
    let longe = 0;
    for (const p of P) { if (/A/.test(p.d)) continue; const n = (p.d.match(/-?\d*\.?\d+(?:e-?\d+)?/gi) || []).map(Number); for (let i = 0; i + 1 < n.length; i += 2) if (Math.hypot(n[i] - 500, n[i + 1] - 500) > 430) longe++; }
    if (longe) erros.push(`${longe} ponto(s) fora da margem de segurança`);   // traços com arco (A) ficam fora desta conta
  }
  const chave = x => x.id + '|' + x.d, e = new Set(E.map(chave));
  if (E.length !== P.length || P.some(p => !e.has(chave(p)))) erros.push('o estudo de cores não tem exatamente os mesmos traços do risco');
  return erros;
}

export function criarMotor({ db, chamar, tentativas = 3 }) {
  db.exec(SCHEMA);
  if (typeof chamar !== 'function') throw new Error('motor sem modelo');

  async function gerar({ pedido, autor, existentes = [] }) {
    const p = String(pedido || '').trim().slice(0, 1500);
    if (p.length < 4) throw Object.assign(new Error('Descreva o risco que você quer.'), { status: 400 });
    const lista = existentes.slice(0, 400).join('; ');
    let retorno = '', ultimo = null, ultimaAval = null, juizo = null, cat = 'Reprovado', n = 0;
    for (n = 1; n <= tentativas; n++) {
      const pedidoDesigner = `PEDIDO DA CLIENTE: ${p}\n\nRISCOS QUE JÁ EXISTEM NA BIBLIOTECA (não repita): ${lista || 'nenhum informado'}` + (retorno ? `\n\nA VERSÃO ANTERIOR FOI DEVOLVIDA. Corrija:\n${retorno}` : '');
      let r;
      try { r = extrairJson(await chamar({ sistema: DESIGNER, mensagem: pedidoDesigner, max: 16000 })); } catch (e) { retorno = 'Responda só com o JSON pedido. ' + e.message; continue; }
      ultimo = r;
      const tecnico = conferirTecnico(r);
      if (tecnico.length) { retorno = tecnico.map(x => '- ' + x).join('\n'); ultimaAval = { tecnico }; juizo = { aprovado: false, media: 0, menor: 0, motivo: 'conferência técnica' }; continue; }
      let a;
      try {
        a = extrairJson(await chamar({ sistema: AVALIADOR, max: 4000,
          mensagem: `PEDIDO: ${p}\nRISCOS EXISTENTES: ${lista || 'nenhum informado'}\nFICHA: ${JSON.stringify({ titulo: r.titulo, categoria: r.categoria, nivel: r.nivel, tempo: r.tempo, bastidor_cm: r.bastidor_cm, elementos: r.elementos, paleta: r.paleta })}\n\nRISCO (SVG):\n${r.risco_svg}\n\nESTUDO DE CORES (SVG):\n${r.estudo_svg}` }));
      } catch (e) { retorno = ''; ultimaAval = { erro: 'avaliador sem resposta válida' }; juizo = { aprovado: false, media: 0, menor: 0, motivo: 'avaliador sem resposta válida' }; continue; }
      juizo = julgar(a.notas); cat = categoriaFinal(a.categoria, juizo); ultimaAval = a;
      if (juizo.aprovado) break;
      retorno = (Array.isArray(a.problemas) ? a.problemas : []).map(x => `- ${x.criterio}: ${x.problema} → ${x.correcao}`).join('\n') || '- ' + juizo.motivo;
    }
    const aprovado = !!juizo?.aprovado;
    const reg = { id: novoId(), pedido: p, autor: autor || null, status: aprovado ? 'aguardando_dona' : 'reprovado_avaliador', categoria: aprovado ? cat : (juizo?.media >= 8 ? 'Revisão' : 'Reprovado'),
      media: juizo?.media ?? 0, menor: juizo?.menor ?? 0, tentativas: Math.min(n, tentativas), resultado: ultimo || {}, avaliacao: { ...(ultimaAval || {}), juizo } };
    db.prepare('INSERT INTO ia_riscos (id, pedido, autor, status, categoria, media, menor, tentativas, resultado, avaliacao, criado_em) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
      .run(reg.id, reg.pedido, reg.autor, reg.status, reg.categoria, reg.media, reg.menor, reg.tentativas, JSON.stringify(reg.resultado), JSON.stringify(reg.avaliacao), now());
    return reg;
  }

  const fila = (status) => db.prepare(`SELECT id, pedido, autor, status, categoria, media, menor, tentativas, resultado, avaliacao, criado_em, decidido_em, decidido_por FROM ia_riscos ${status ? 'WHERE status = ?' : ''} ORDER BY criado_em DESC LIMIT 200`)
    .all(...(status ? [status] : [])).map(x => ({ ...x, resultado: JSON.parse(x.resultado), avaliacao: JSON.parse(x.avaliacao) }));

  /* Só a dona publica. Um risco reprovado pelo avaliador não pode ser aprovado por aqui: precisa ser refeito. */
  function decidir(id, decisao, quem) {
    const r = db.prepare('SELECT status FROM ia_riscos WHERE id = ?').get(String(id || ''));
    if (!r) throw Object.assign(new Error('risco não encontrado'), { status: 404 });
    if (r.status !== 'aguardando_dona') throw Object.assign(new Error('este risco não está aguardando decisão'), { status: 409 });
    if (!['aprovar', 'recusar'].includes(decisao)) throw Object.assign(new Error('decisão inválida'), { status: 400 });
    db.prepare('UPDATE ia_riscos SET status = ?, decidido_em = ?, decidido_por = ? WHERE id = ?').run(decisao === 'aprovar' ? 'aprovado_dona' : 'recusado_dona', now(), quem, id);
    return { ok: true };
  }
  return { gerar, fila, decidir, CRITERIOS };
}

/* Modelo de verdade: API da Anthropic, chamada só pelo servidor. A chave nunca vai para o navegador. */
export function chamarAnthropic({ chave, modelo, fetchFn = fetch }) {
  if (!chave) return null;
  return async ({ sistema, mensagem, max = 8000 }) => {
    const r = await fetchFn('https://api.anthropic.com/v1/messages', {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': chave, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model: modelo, max_tokens: max, system: sistema, messages: [{ role: 'user', content: mensagem }] }),
    });
    if (!r.ok) throw Object.assign(new Error(`modelo respondeu ${r.status}`), { status: 502 });
    const j = await r.json();
    return (j.content || []).filter(c => c.type === 'text').map(c => c.text).join('');
  };
}
