const SVG_NS = "http://www.w3.org/2000/svg";
const MODOS = new Set(["risco", "cores", "preenchido", "contorno"]);
const COR_HEX = /^#[a-fA-F0-9]{6}$/;

function criarSvg(tag, atributos) {
  const elemento = document.createElementNS(SVG_NS, tag);
  for (const [nome, valor] of Object.entries(atributos)) {
    elemento.setAttribute(nome, valor);
  }
  return elemento;
}

function texturaBordada(id, cor, ponto) {
  const textura = criarSvg("pattern", { id, width: 14, height: 14, patternUnits: "userSpaceOnUse" });
  textura.append(criarSvg("rect", { width: 14, height: 14, fill: cor }));
  if (ponto === "no-frances") {
    for (const [cx, cy] of [[3, 4], [10, 10]]) {
      textura.append(criarSvg("circle", { cx, cy, r: 2.3, fill: "none", stroke: "#FFFFFF", "stroke-opacity": 0.45 }));
    }
  } else {
    const desenho = ponto === "espinha-de-peixe"
      ? "M0 2 L7 7 L14 2 M0 9 L7 14 L14 9"
      : "M2 0 L2 9 M6 4 L6 14 M10 0 L10 11";
    textura.append(criarSvg("path", { d: desenho, fill: "none", stroke: "#FFFFFF", "stroke-opacity": 0.28, "stroke-width": 1 }));
  }
  return textura;
}

function renderizarRisco(svg, desenho, modo, paleta = {}) {
  if (!MODOS.has(modo)) throw new Error(`Modo inválido: ${modo}`);
  const bordado = modo === "preenchido" || modo === "contorno";
  const defs = criarSvg("defs", {});
  const prefixo = `bordado-${crypto.randomUUID()}`;
  const caminhos = desenho.pecas.flatMap((peca, indice) => {
    const cor = paleta[peca.id] ?? peca.cor;
    if (!COR_HEX.test(cor)) throw new Error(`Cor inválida na peça ${peca.id}`);
    const d = modo === "risco" ? (peca.risco ?? peca.d) : peca.d;
    if (!d) return [];
    const regiao = peca.tipo === "regiao";
    const ponto = modo === "contorno" ? peca.contorno : peca.cheio;
    const usarTextura = bordado && regiao && (modo === "preenchido" || ponto === "no-frances");
    let preenchimento = modo === "cores" && regiao ? cor : "none";
    let traco = bordado ? cor : "#202020";
    if (modo === "cores" && !regiao) traco = cor;
    if (usarTextura) {
      const id = `${prefixo}-${indice}`;
      defs.append(texturaBordada(id, cor, ponto));
      preenchimento = `url(#${id})`;
      traco = "none";
    }
    const atributos = { d, fill: preenchimento, "fill-rule": "evenodd", stroke: traco, "stroke-width": bordado ? 4 : 2,
      "stroke-linecap": "round", "stroke-linejoin": "round", "data-peca": peca.id };
    if (bordado && !usarTextura) atributos["stroke-dasharray"] = ponto === "haste" ? "8 1" : "5 2";
    return [criarSvg("path", atributos)];
  });
  svg.setAttribute("viewBox", desenho.viewBox.join(" "));
  svg.style.backgroundColor = bordado ? "#EEE5D5" : "#FFFFFF";
  svg.replaceChildren(defs, ...caminhos);
}
