// Semente: o conteúdo editado no Claude (Editar app) e as imagens enviadas, exportados para a pasta seed/.
// Carrega só o que o banco ainda não tem: nunca sobrescreve edições feitas depois no servidor.
//   seed/conteudo/<nome>.json   -> tabela conteudo (biblioteca, textos)
//   seed/assets/<id>.<ext>      -> pasta de assets + tabela assets (o id é o mesmo do /_blob/<id> usado no conteúdo)
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { now } from './db.js';

const TIPO = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.pdf': 'application/pdf' };

export function carregarSemente(cfg, db, { silencioso = false } = {}) {
  const dir = cfg.seedDir; if (!dir || !fs.existsSync(dir)) return { conteudo: 0, assets: 0 };
  let nc = 0, na = 0;
  const dc = path.join(dir, 'conteudo');
  if (fs.existsSync(dc)) for (const f of fs.readdirSync(dc).filter(f => /^[a-z]+\.json$/.test(f))) {
    const nome = f.slice(0, -5);
    if (db.prepare('SELECT 1 FROM conteudo WHERE nome = ?').get(nome)) continue;
    const json = JSON.parse(fs.readFileSync(path.join(dc, f), 'utf8'));
    db.prepare('INSERT INTO conteudo (nome, json, atualizado_em, autor) VALUES (?, ?, ?, ?)').run(nome, JSON.stringify(json), now(), 'semente'); nc++;
  }
  const da = path.join(dir, 'assets');
  if (fs.existsSync(da)) for (const f of fs.readdirSync(da)) {
    const m = /^([a-f0-9]{32})(\.[a-z]+)$/.exec(f); if (!m || !TIPO[m[2]]) continue;
    if (db.prepare('SELECT 1 FROM assets WHERE id = ?').get(m[1])) continue;
    const b = fs.readFileSync(path.join(da, f));
    fs.mkdirSync(cfg.assetsDir, { recursive: true }); fs.writeFileSync(path.join(cfg.assetsDir, m[1]), b);
    db.prepare('INSERT INTO assets (id, tipo, tamanho, sha256, criado_em, autor) VALUES (?, ?, ?, ?, ?, ?)').run(m[1], TIPO[m[2]], b.length, crypto.createHash('sha256').update(b).digest('hex'), now(), 'semente'); na++;
  }
  if (!silencioso && (nc || na)) console.log(`semente: ${nc} documento(s) de conteúdo e ${na} arquivo(s) carregados de ${dir}`);
  return { conteudo: nc, assets: na };
}
