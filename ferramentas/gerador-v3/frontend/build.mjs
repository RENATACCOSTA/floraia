// Monta o app (um único index.html) a partir dos módulos de src/. Uso: node build.mjs <index.html de entrada> <saída>
import fs from 'node:fs';
const [inp, out] = process.argv.slice(2);
let html = fs.readFileSync(inp, 'utf8');
const sec = fs.readFileSync(new URL('./src/section.html', import.meta.url), 'utf8');
const a = html.indexOf('<!-- ============ CRIAR MEU RISCO ============ -->'), b = html.indexOf('<!-- ============ VÍDEO ============ -->');
if (a < 0 || b < a) throw new Error('marcadores da seção não encontrados');
html = html.slice(0, a) + sec.trim() + '\n' + html.slice(b);
// remove o gerador antigo (v2) do script principal, se ainda estiver lá
const o1 = html.indexOf('/* ---------- criar meu risco (v2'), o2 = html.indexOf('/* ---------- video editor ---------- */');
if (o1 >= 0 && o2 > o1) html = html.slice(0, o1) + html.slice(o2);
// o script principal do app fica dentro de um bloco { }: as constantes dele não são globais.
// Exponho só o necessário numa ponte explícita (window.JP_APP), em vez de depender de variáveis soltas.
html = html.replace(/\n\/\* ponte para o risco v3 \*\/[^\n]*\n/, '\n');
const firstScriptEnd = html.indexOf('</script>', html.indexOf('<script>'));
const blockEnd = html.lastIndexOf('}', firstScriptEnd);
const bridge = "\n/* ponte para o risco v3 */ window.JP_APP = { KIT, toast, setFlora, get downloads() { return downloads; }, get photo() { return photo; }, set photo(f) { photo = f; } };\n";
html = html.slice(0, blockEnd) + bridge + html.slice(blockEnd);
// remove versão anterior do bloco v3 e insere a nova antes de </body>
html = html.replace(/<script id="risco-v3">[\s\S]*?<\/script>\n?/, '');
const mods = ['vector.js', 'svgsafe.js', 'exporters.js', 'ui-risco.js'].map(f => fs.readFileSync(new URL('./src/' + f, import.meta.url), 'utf8')
  .replace(/^if \(typeof module !== 'undefined'[^\n]*\n?/m, ''));
const tag = `<script id="risco-v3">\n${mods.join('\n')}\n</script>\n`;
if (mods.join('').includes('</script')) throw new Error('</script dentro do código');
const end = html.lastIndexOf('</body>'); html = html.slice(0, end) + tag + html.slice(end);
fs.writeFileSync(out, html);
// IA de traço no aparelho: modelo, runtime, worker e detector de rosto vão ao lado do index.html
const iaSrc = new URL('./ia/', import.meta.url), iaDst = new URL('./ia/', new URL(out, 'file://' + process.cwd() + '/'));
fs.cpSync(iaSrc, iaDst, { recursive: true });
console.log('ok', out, (html.length / 1024).toFixed(0) + ' KB');
