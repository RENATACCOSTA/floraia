// Banco SQLite embutido no Node (node:sqlite): um arquivo só, sem servidor de banco.
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS usuarios (
  id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, criado_em INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS acessos (            -- o que cada pessoa comprou
  usuario_id TEXT NOT NULL REFERENCES usuarios(id), produto TEXT NOT NULL,
  ativo INTEGER NOT NULL DEFAULT 1, origem TEXT, atualizado_em INTEGER NOT NULL,
  PRIMARY KEY (usuario_id, produto)
);
CREATE TABLE IF NOT EXISTS compras (
  id TEXT PRIMARY KEY,                           -- id da sessão de checkout no provedor
  provedor TEXT NOT NULL, email TEXT, usuario_id TEXT, produto TEXT NOT NULL,
  status TEXT NOT NULL,                          -- pendente | paga | falhou | reembolsada | contestada
  valor INTEGER, moeda TEXT, pagamento_id TEXT, criado_em INTEGER NOT NULL, atualizado_em INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS compras_pagamento ON compras(pagamento_id);
CREATE TABLE IF NOT EXISTS eventos (            -- eventos de pagamento já recebidos (evita processar duas vezes)
  id TEXT PRIMARY KEY, tipo TEXT NOT NULL, recebido_em INTEGER NOT NULL, resultado TEXT
);
CREATE TABLE IF NOT EXISTS tokens_login (
  hash TEXT PRIMARY KEY, usuario_id TEXT NOT NULL REFERENCES usuarios(id), expira_em INTEGER NOT NULL, usado_em INTEGER
);
CREATE TABLE IF NOT EXISTS sessoes (
  hash TEXT PRIMARY KEY, usuario_id TEXT NOT NULL REFERENCES usuarios(id), expira_em INTEGER NOT NULL, criado_em INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS dados_usuario (      -- progresso, favoritos, meadas, projetos do Laboratório
  usuario_id TEXT NOT NULL REFERENCES usuarios(id), nome TEXT NOT NULL, json TEXT NOT NULL, atualizado_em INTEGER NOT NULL,
  PRIMARY KEY (usuario_id, nome)
);
CREATE TABLE IF NOT EXISTS codigos (           -- códigos de ativação (cartão do kit e Kit Presente); só o hash fica no banco
  hash TEXT PRIMARY KEY, lote TEXT NOT NULL, meses INTEGER NOT NULL, origem TEXT, criado_em INTEGER NOT NULL,
  usado_por TEXT REFERENCES usuarios(id), usado_em INTEGER
);
CREATE TABLE IF NOT EXISTS lista_espera (       -- avisos pedidos com consentimento (gerador por foto, kit, presente)
  email TEXT NOT NULL, interesse TEXT NOT NULL, criado_em INTEGER NOT NULL, origem TEXT,
  PRIMARY KEY (email, interesse)
);
CREATE TABLE IF NOT EXISTS emails_enviados (    -- registro de e-mails (em desenvolvimento, é onde o link aparece)
  id INTEGER PRIMARY KEY AUTOINCREMENT, para TEXT NOT NULL, assunto TEXT NOT NULL, corpo TEXT NOT NULL, enviado_em INTEGER NOT NULL, status TEXT
);
`;

export function openDb(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(SCHEMA);
  migrar(db);
  return db;
}

// bancos criados pela versão anterior ganham as colunas novas sem perder dados
function migrar(db) {
  const cols = t => db.prepare(`PRAGMA table_info(${t})`).all().map(c => c.name);
  if (!cols('acessos').includes('expira_em')) db.exec('ALTER TABLE acessos ADD COLUMN expira_em INTEGER');
  if (!cols('compras').includes('oferta')) db.exec('ALTER TABLE compras ADD COLUMN oferta TEXT');
}

export const now = () => Date.now();
export function somarMeses(base, meses) { const d = new Date(base); d.setMonth(d.getMonth() + meses); return d.getTime(); }
export const hash = s => crypto.createHash('sha256').update(s).digest('hex');
export const novoId = () => crypto.randomUUID();
export const segredo = () => crypto.randomBytes(32).toString('base64url');

export function tx(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
}

export function usuarioPorEmail(db, email) { return db.prepare('SELECT * FROM usuarios WHERE email = ?').get(email); }
export function garantirUsuario(db, email) {
  const e = normalizarEmail(email); if (!e) throw new Error('e-mail inválido');
  let u = usuarioPorEmail(db, e);
  if (!u) { u = { id: novoId(), email: e, criado_em: now() }; db.prepare('INSERT INTO usuarios (id, email, criado_em) VALUES (?, ?, ?)').run(u.id, u.email, u.criado_em); }
  return u;
}
export function normalizarEmail(email) {
  const e = String(email || '').trim().toLowerCase();
  return /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/.test(e) ? e : null;
}
/* acesso pago: ativo e dentro da validade (expira_em nulo = liberação antiga ou manual, sem prazo) */
export function infoAcesso(db, usuarioId, produto) {
  const r = db.prepare('SELECT ativo, expira_em FROM acessos WHERE usuario_id = ? AND produto = ?').get(usuarioId, produto);
  const ativo = !!(r && r.ativo && (r.expira_em == null || r.expira_em > now()));
  return { ativo, expira: ativo && r.expira_em ? r.expira_em : null };
}
export function temAcesso(db, usuarioId, produto) { return infoAcesso(db, usuarioId, produto).ativo; }
/* libera por `meses` a partir de hoje, ou soma ao prazo que ainda está valendo (recompra ou segundo código) */
export function liberarAcesso(db, usuarioId, produto, origem, meses = null) {
  const atual = infoAcesso(db, usuarioId, produto);
  const expira = meses ? somarMeses(atual.ativo && atual.expira ? atual.expira : now(), meses) : null;
  db.prepare(`INSERT INTO acessos (usuario_id, produto, ativo, origem, atualizado_em, expira_em) VALUES (?, ?, 1, ?, ?, ?)
    ON CONFLICT(usuario_id, produto) DO UPDATE SET ativo = 1, origem = excluded.origem, atualizado_em = excluded.atualizado_em, expira_em = excluded.expira_em`).run(usuarioId, produto, origem, now(), expira);
  return expira;
}

/* códigos de ativação: FLORA-XXXX-XXXX, sem letras que confundem (0/O, 1/I/L) */
const ALFABETO = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
export function normalizarCodigo(c) { return String(c || '').toUpperCase().replace(/[^0-9A-Z]/g, '').replace(/^FLORA/, ''); }
export function criarCodigo(db, lote, meses, origem) {
  const b = crypto.randomBytes(8); let s = '';
  for (const x of b) s += ALFABETO[x % ALFABETO.length];
  const codigo = `FLORA-${s.slice(0, 4)}-${s.slice(4)}`;
  db.prepare('INSERT INTO codigos (hash, lote, meses, origem, criado_em) VALUES (?, ?, ?, ?, ?)').run(hash(normalizarCodigo(codigo)), lote, meses, origem || null, now());
  return codigo;
}
export function usarCodigo(db, usuarioId, codigo, produto) {
  const n = normalizarCodigo(codigo);
  if (n.length !== 8) return { erro: 'Confira o código: ele tem o formato FLORA-XXXX-XXXX.' };
  return tx(db, () => {
    const c = db.prepare('SELECT * FROM codigos WHERE hash = ?').get(hash(n));
    if (!c) return { erro: 'Código não encontrado. Confira as letras e os números do cartão.' };
    if (c.usado_por) return { erro: c.usado_por === usuarioId ? 'Este código já foi ativado na sua conta.' : 'Este código já foi usado em outra conta.' };
    db.prepare('UPDATE codigos SET usado_por = ?, usado_em = ? WHERE hash = ?').run(usuarioId, now(), c.hash);
    return { expira: liberarAcesso(db, usuarioId, produto, 'código ' + c.lote, c.meses) };
  });
}
export function revogarAcesso(db, usuarioId, produto, origem) {
  db.prepare('UPDATE acessos SET ativo = 0, origem = ?, atualizado_em = ? WHERE usuario_id = ? AND produto = ?').run(origem, now(), usuarioId, produto);
}
