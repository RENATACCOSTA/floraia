// Suporte: libera (ou revoga) o acesso de uma pessoa manualmente e envia o link.
// Uso (libera por ACESSO_MESES, padrão 12): npm run liberar -- maria@exemplo.com        |  npm run liberar -- maria@exemplo.com --revogar
import { loadConfig } from '../src/config.js';
import { openDb, garantirUsuario, liberarAcesso, revogarAcesso } from '../src/db.js';
import { criarEmail } from '../src/email.js';
import { criarAuth } from '../src/auth.js';
const [email, flag] = process.argv.slice(2);
const cfg = loadConfig(), db = openDb(cfg.dbFile);
const u = garantirUsuario(db, email);
if (flag === '--revogar') { revogarAcesso(db, u.id, cfg.produto.id, 'manual'); console.log('Acesso revogado:', u.email); }
else { liberarAcesso(db, u.id, cfg.produto.id, 'manual', cfg.acessoMeses); const link = await criarAuth(cfg, db, criarEmail(cfg, db)).enviarLink(u, 'compra'); console.log('Acesso liberado e link enviado:', u.email, cfg.prod ? '' : link); }
