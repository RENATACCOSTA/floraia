// Confere um risco gerado contra as regras do prompt antes de salvar ou mostrar à cliente.
// Uso: node validar.js risco.json   (sai com código 1 se houver erro)
const fs = require("fs");
const PONTOS = new Set(["cheio", "longo-e-curto", "espinha-de-peixe", "no-frances", "haste", "atras", "corrido", "margarida", "nenhum", "corrente"]);
const CONTORNO = new Set(["haste", "atras", "no-frances", "corrido", "margarida", "corrente"]);

function pontosDoCaminho(d) {
  const nums = (d.match(/-?\d*\.?\d+(?:e-?\d+)?/gi) || []).map(Number);
  const pts = []; for (let i = 0; i + 1 < nums.length; i += 2) pts.push([nums[i], nums[i + 1]]);
  return pts;
}

// Largura da forma medida no eixo curto dela (as formas inclinadas não ficam mais largas do que são).
function larguraNoEixo(pts) {
  if (pts.length < 3) return 0;
  const mx = pts.reduce((a, p) => a + p[0], 0) / pts.length, my = pts.reduce((a, p) => a + p[1], 0) / pts.length;
  let sxx = 0, syy = 0, sxy = 0;
  for (const [x, y] of pts) { sxx += (x - mx) ** 2; syy += (y - my) ** 2; sxy += (x - mx) * (y - my); }
  const a = 0.5 * Math.atan2(2 * sxy, sxx - syy), nx = -Math.sin(a), ny = Math.cos(a);
  const proj = pts.map(([x, y]) => (x - mx) * nx + (y - my) * ny);
  return (Math.max(...proj) - Math.min(...proj)) * 0.9;  // pontos de controle passam um pouco da curva
}

function validar(r) {
  const erros = [], avisos = [];
  if (!r || typeof r !== "object") return { erros: ["Não é um objeto JSON."], avisos };
  if (!r.titulo) erros.push("Falta o título.");
  if (!Array.isArray(r.viewBox) || r.viewBox.length !== 4) erros.push("viewBox precisa ter 4 números.");
  if (!Array.isArray(r.pecas) || !r.pecas.length) { erros.push("Sem peças."); return { erros, avisos }; }
  const [x0, y0, w, h] = r.viewBox || [0, 0, 1000, 1000];
  const cx = x0 + w / 2, cy = y0 + h / 2, raio = (r.areaUtil?.raio ?? 480) * (w / 1000);
  const mmPorUnidade = ((r.diametroCm ?? 15) * 10 - 6) / (2 * raio);  // círculo do risco = bastidor - 6 mm
  const ids = new Set();
  for (const p of r.pecas) {
    const q = `Peça "${p.id ?? "?"}"`;
    if (!p.id) erros.push("Peça sem id.");
    else if (ids.has(p.id)) erros.push(`${q}: id repetido.`); else ids.add(p.id);
    if (!p.nome) erros.push(`${q}: falta o nome.`);
    if (!["regiao", "linha"].includes(p.tipo)) erros.push(`${q}: tipo deve ser "regiao" ou "linha".`);
    if (!/^#[0-9a-fA-F]{6}$/.test(p.cor ?? "")) erros.push(`${q}: cor deve ser #RRGGBB.`);
    if (!PONTOS.has(p.cheio)) erros.push(`${q}: ponto de preenchimento "${p.cheio}" não reconhecido.`);
    if (!CONTORNO.has(p.contorno)) erros.push(`${q}: ponto de contorno "${p.contorno}" não reconhecido.`);
    for (const [campo, d] of [["d", p.d], ["risco", p.risco]]) {
      if (d === undefined || (campo === "risco" && d === "")) continue;
      if (typeof d !== "string" || !d.trim()) { erros.push(`${q}: ${campo} vazio.`); continue; }
      if (/[^MLCQZ0-9.,\s-]/i.test(d) || /[a-z]/.test(d.replace(/e-?\d/gi, ""))) erros.push(`${q}: ${campo} deve usar só M, L, C, Q e Z em coordenadas absolutas.`);
      if (!/^\s*M/.test(d)) erros.push(`${q}: ${campo} deve começar com M.`);
      const fora = pontosDoCaminho(d).filter(([x, y]) => Math.hypot(x - cx, y - cy) > raio + 0.5);
      if (fora.length) erros.push(`${q}: ${fora.length} ponto(s) de ${campo} fora da área útil do bastidor.`);
    }
    if (p.tipo === "regiao" && p.d) {
      const sub = p.d.split(/(?=M)/).filter(s => s.trim());
      if (sub.some(s => !/Z\s*$/i.test(s))) erros.push(`${q}: região com caminho que não fecha em Z.`);
      // largura aproximada (eixo curto) para conferir o ponto sugerido
      const curto = larguraNoEixo(pontosDoCaminho(p.d)) * mmPorUnidade;
      if (p.cheio === "cheio" && curto > 8) avisos.push(`${q}: tem cerca de ${curto.toFixed(0)} mm de largura; acima de 8 mm o ponto cheio fica frouxo, prefira longo-e-curto.`);
      if (curto < 1.5) avisos.push(`${q}: muito estreita (${curto.toFixed(1)} mm) para preencher; prefira uma linha.`);
    }
    if (p.tipo === "linha" && p.d && /Z\s*$/i.test(p.d)) avisos.push(`${q}: linha fechada em Z; se for para colorir, use "regiao".`);
  }
  const todos = r.pecas.flatMap(p => (p.d ? pontosDoCaminho(p.d) : []));
  if (todos.length) {
    const xs = todos.map(a => a[0]), ys = todos.map(a => a[1]);
    const lado = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
    const ocupa = lado / (2 * raio);
    if (ocupa < 0.6) avisos.push(`O desenho ocupa só ${(ocupa * 100).toFixed(0)}% do diâmetro útil; para o bastidor de ${r.diametroCm ?? 15} cm, o ideal fica entre 60% e 90%.`);
  }
  return { erros, avisos, mmPorUnidade };
}

if (require.main === module) {
  const r = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
  const { erros, avisos, mmPorUnidade } = validar(r);
  console.log(`escala: 1 unidade = ${mmPorUnidade?.toFixed(3)} mm`);
  for (const e of erros) console.log("ERRO  " + e);
  for (const a of avisos) console.log("AVISO " + a);
  console.log(erros.length ? `${erros.length} erro(s)` : "ok: nenhum erro");
  process.exit(erros.length ? 1 : 0);
}
module.exports = { validar };
