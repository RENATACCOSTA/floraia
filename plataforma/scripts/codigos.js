// Gera códigos de ativação para os cartões dos kits. Só o hash fica no banco: guarde o CSV impresso com segurança.
// Uso: npm run codigos -- --lote L1 --qtd 50 [--meses 12] > codigos-L1.csv
import { loadConfig } from '../src/config.js';
import { openDb, criarCodigo } from '../src/db.js';
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : d; };
const cfg = loadConfig(), db = openDb(cfg.dbFile);
const lote = String(arg('lote', '')).trim(), qtd = Number(arg('qtd', 0)), meses = Number(arg('meses', cfg.acessoMeses));
if (!/^[A-Za-z0-9-]{1,20}$/.test(lote) || !(qtd >= 1 && qtd <= 5000) || !(meses >= 1 && meses <= 36)) {
  console.error('Uso: npm run codigos -- --lote L1 --qtd 50 [--meses 12]'); process.exit(1);
}
console.log('lote,codigo,meses');
for (let i = 0; i < qtd; i++) console.log(`${lote},${criarCodigo(db, lote, meses, 'cartão do kit')},${meses}`);
console.error(`${qtd} códigos do lote ${lote} gravados em ${cfg.dbFile}.`);
