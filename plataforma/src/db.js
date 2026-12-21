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
CREATE TABLE IF NOT EXISTS conteudo (          -- edições da dona que valem para todas (biblioteca, textos e fotos)
  nome TEXT PRIMARY KEY, json TEXT NOT NULL, atualizado_em INTEGER NOT NULL, autor TEXT
);
CREATE TABLE IF NOT EXISTS assets (            -- imagens e PDFs enviados pela dona no modo de edição
  id TEXT PRIMARY KEY, tipo TEXT NOT NULL, tamanho INTEGER NOT NULL, sha256 TEXT NOT NULL, criado_em INTEGER NOT NULL, autor TEXT
);
CREATE TABLE IF NOT EXISTS lista_espera (        -- avisos pedidos no app (kit, presente, gerador por foto)
  email TEXT NOT NULL, interesse TEXT NOT NULL, aceite INTEGER NOT NULL, criado_em INTEGER NOT NULL, PRIMARY KEY (email, interesse)
);
CREATE TABLE IF NOT EXISTS emails_enviados (    -- registro de e-mails (em desenvolvimento, é onde o link aparece)
  id INTEGER PRIMARY KEY AUTOINCREMENT, para TEXT NOT NULL, assunto TEXT NOT NULL, corpo TEXT NOT NULL, enviado_em INTEGER NOT NULL, status TEXT
);
`;

export function openDb(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(SCHEMA);
  // migração: prazo do acesso (o Essencial vale 12 meses). NULL = sem prazo.
  if (!db.prepare("SELECT 1 FROM pragma_table_info('acessos') WHERE name = 'expira_em'").get()) db.exec('ALTER TABLE acessos ADD COLUMN expira_em INTEGER');
  return db;
}

export const now = () => Date.now();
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
export function acessoDe(db, usuarioId, produto) {
  const r = db.prepare('SELECT ativo, expira_em FROM acessos WHERE usuario_id = ? AND produto = ?').get(usuarioId, produto);
  return r ? { ativo: !!r.ativo && (r.expira_em == null || r.expira_em > now()), expira: r.expira_em } : { ativo: false, expira: null };
}
export function temAcesso(db, usuarioId, produto) { return acessoDe(db, usuarioId, produto).ativo; }
/* dias: prazo do acesso a partir de agora (0 ou nada = sem prazo). Uma nova compra recomeça a contagem. */
export function liberarAcesso(db, usuarioId, produto, origem, dias = 0) {
  const expira = dias > 0 ? now() + dias * 864e5 : null;
  db.prepare(`INSERT INTO acessos (usuario_id, produto, ativo, origem, atualizado_em, expira_em) VALUES (?, ?, 1, ?, ?, ?)
    ON CONFLICT(usuario_id, produto) DO UPDATE SET ativo = 1, origem = excluded.origem, atualizado_em = excluded.atualizado_em, expira_em = excluded.expira_em`).run(usuarioId, produto, origem, now(), expira);
}
export function revogarAcesso(db, usuarioId, produto, origem) {
  db.prepare('UPDATE acessos SET ativo = 0, origem = ?, atualizado_em = ? WHERE usuario_id = ? AND produto = ?').run(origem, now(), usuarioId, produto);
}
