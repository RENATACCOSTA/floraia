// Renderizador dos riscos do gerador: Risco, Cores, Bordado preenchido e Bordado em contorno.
// Versão revisada a partir do código original (ver LEIA-ME.md, "O que mudou").
const SVG_NS = "http://www.w3.org/2000/svg";
const MODOS = new Set(["risco", "cores", "preenchido", "contorno"]);
const COR_HEX = /^#[a-fA-F0-9]{6}$/;
const PONTOS = new Set(["cheio", "longo-e-curto", "espinha-de-peixe", "no-frances", "haste", "atras", "corrido", "margarida", "nenhum", "corrente"]);
const TRACO = { haste: [8, 1], atras: [5, 2], corrido: [6, 6], corrente: [9, 2] };  // margarida: alça contínua
const FUNDO = { risco: "#FFFFFF", cores: "#FFFFFF", preenchido: "#EEE5D5", contorno: "#EEE5D5" };
const AVISO = "Simulação digital, não é foto de peça bordada";
let contador = 0;

function criarSvg(tag, atributos) {
  const elemento = document.createElementNS(SVG_NS, tag);
  for (const [nome, valor] of Object.entries(atributos)) elemento.setAttribute(nome, valor);
  return elemento;
}

function escurecer(hex, f) {
  const n = parseInt(hex.slice(1), 16);
  const c = [n >> 16, (n >> 8) & 255, n & 255].map(v => Math.round(v * f));
  return "#" + c.map(v => v.toString(16).padStart(2, "0")).join("");
}

// Textura do ponto. Linhas escuras e claras para dar relevo; a direção acompanha o eixo mais curto da forma.
function texturaBordada(id, cor, ponto, angulo) {
  const textura = criarSvg("pattern", {
    id, width: 12, height: 12, patternUnits: "userSpaceOnUse", patternTransform: `rotate(${angulo})`
  });
  textura.append(criarSvg("rect", { width: 12, height: 12, fill: cor }));
  const sombra = escurecer(cor, 0.78);
  if (ponto === "no-frances") {
    for (const [cx, cy] of [[3, 3], [9, 9]]) {
      textura.append(criarSvg("circle", { cx, cy, r: 2.6, fill: sombra }));
      textura.append(criarSvg("circle", { cx: cx - 0.7, cy: cy - 0.7, r: 1.2, fill: "#FFFFFF", "fill-opacity": 0.45 }));
    }
    return textura;
  }
  const desenhos = {
    "espinha-de-peixe": "M0 1 L6 6 L12 1 M0 7 L6 12 L12 7",
    "longo-e-curto": "M2 0 L2 8 M6 4 L6 12 M10 0 L10 9",
    "cheio": "M2 0 L2 12 M6 0 L6 12 M10 0 L10 12"
  };
  const d = desenhos[ponto] ?? desenhos.cheio;
  textura.append(criarSvg("path", { d, fill: "none", stroke: sombra, "stroke-opacity": 0.55, "stroke-width": 1.2 }));
  textura.append(criarSvg("path", { d, fill: "none", stroke: "#FFFFFF", "stroke-opacity": 0.35, "stroke-width": 0.6, transform: "translate(1 0)" }));
  return textura;
}

function validarDesenho(desenho) {
  if (!desenho || !Array.isArray(desenho.pecas)) throw new Error("O risco não tem a lista de peças.");
  if (!Array.isArray(desenho.viewBox) || desenho.viewBox.length !== 4 || !desenho.viewBox.every(Number.isFinite)) {
    throw new Error("viewBox precisa ter 4 números.");
  }
}

function renderizarRisco(svg, desenho, modo, paleta = {}) {
  if (!MODOS.has(modo)) throw new Error(`Modo inválido: ${modo}`);
  validarDesenho(desenho);
  const bordado = modo === "preenchido" || modo === "contorno";
  const defs = criarSvg("defs", {});
  const prefixo = `bordado-${++contador}-${Math.random().toString(36).slice(2, 8)}`;  // não depende de https
  const [x0, y0, w, h] = desenho.viewBox;
  const escala = w / 1000;  // espessuras pensadas para viewBox de 1000

  const caminhos = desenho.pecas.flatMap((peca, indice) => {
    const cor = paleta[peca.id] ?? peca.cor;
    if (!COR_HEX.test(cor ?? "")) throw new Error(`Cor inválida na peça ${peca.id}`);
    const regiao = peca.tipo === "regiao";
    const ponto = modo === "contorno" ? peca.contorno : peca.cheio;
    const semTextura = peca.cheio === "nenhum" || peca.cheio === "margarida";
    const textura = bordado && regiao && ((modo === "preenchido" && !semTextura) || ponto === "no-frances");
    if (!peca.d) return [];
    const out = [];

    if (regiao) {
      // Corpo da peça: tampa o que está atrás (as linhas escondidas não aparecem nem são bordadas).
      let fill = FUNDO[modo];
      if (modo === "cores") fill = cor;
      if (textura) {
        const id = `${prefixo}-${indice}`;
        defs.append(texturaBordada(id, cor, ponto, anguloCurto(peca.d)));
        fill = `url(#${id})`;
      }
      out.push(criarSvg("path", { d: peca.d, fill, "fill-rule": "evenodd", stroke: "none", "data-peca": peca.id }));
    }

    // Traço visível: o campo "risco" (fronteiras atribuídas a esta peça) ou o caminho inteiro.
    if (modo === "preenchido" && regiao && textura) {
      out.push(criarSvg("path", { d: peca.d, fill: "none", stroke: escurecer(cor, 0.82), "stroke-width": 1.2 * escala, "fill-rule": "evenodd" }));
      return out;
    }
    if (textura) return out;
    const traco = regiao ? (peca.risco ?? peca.d) : peca.d;
    const pontoTraco = modo === "preenchido" && regiao ? (peca.cheio === "margarida" ? "margarida" : peca.contorno) : ponto;
    if (!traco) return out;
    const atributos = {
      d: traco, fill: "none",
      stroke: modo === "risco" ? "#202020" : (modo === "cores" && regiao ? "#202020" : cor),
      "stroke-width": (bordado ? 4 : 2) * escala, "stroke-linecap": "round", "stroke-linejoin": "round", "data-peca": peca.id
    };
    if (bordado) {
      if (pontoTraco === "no-frances") { atributos["stroke-dasharray"] = `0 ${9 * escala}`; atributos["stroke-width"] = 6 * escala; }
      else if (TRACO[pontoTraco]) atributos["stroke-dasharray"] = TRACO[pontoTraco].map(v => v * escala).join(" ");
    } else if (modo === "risco" && pontoTraco === "corrido") {
      atributos["stroke-dasharray"] = `${10 * escala} ${7 * escala}`;  // o risco mostra o tracejado do ponto corrido
    }
    out.push(criarSvg("path", atributos));
    return out;
  });

  const extras = [];
  const raio = (desenho.areaUtil?.raio ?? 480) * escala, cx = x0 + w / 2, cy = y0 + h / 2;
  if (modo === "risco" || modo === "cores") {
    extras.push(criarSvg("circle", { cx, cy, r: raio, fill: "none", stroke: "#9A8A78", "stroke-width": 1.5 * escala, "stroke-dasharray": `${6 * escala} ${6 * escala}` }));
  }
  if (bordado) {
    const aviso = criarSvg("text", { x: cx, y: y0 + h - 8 * escala, "text-anchor": "middle", "font-size": 18 * escala, fill: "#7A6654", "font-family": "sans-serif" });
    aviso.textContent = AVISO;
    extras.push(aviso);
  }
  svg.setAttribute("viewBox", desenho.viewBox.join(" "));
  svg.style.backgroundColor = FUNDO[modo];
  svg.replaceChildren(defs, ...caminhos, ...extras);
}

// Ângulo (graus) que atravessa o lado curto da forma, a partir dos pontos do caminho.
function anguloCurto(d) {
  const nums = (d.match(/-?\d*\.?\d+/g) || []).map(Number);
  const pts = []; for (let i = 0; i + 1 < nums.length; i += 2) pts.push([nums[i], nums[i + 1]]);
  if (pts.length < 3) return 0;
  const mx = pts.reduce((s, p) => s + p[0], 0) / pts.length, my = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  let sxx = 0, syy = 0, sxy = 0;
  for (const [x, y] of pts) { sxx += (x - mx) ** 2; syy += (y - my) ** 2; sxy += (x - mx) * (y - my); }
  const eixoLongo = 0.5 * Math.atan2(2 * sxy, sxx - syy);  // direção principal
  return (eixoLongo * 180) / Math.PI;  // as linhas da textura são verticais: girar pelo eixo longo deixa os pontos atravessando o lado curto
}

if (typeof module !== "undefined") module.exports = { renderizarRisco, anguloCurto, PONTOS };
