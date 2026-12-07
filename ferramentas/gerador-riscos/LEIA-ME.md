# Gerador de riscos originais (em teste)

| Arquivo | O que é |
| --- | --- |
| `prompt.md` | Prompt revisado do gerador, com as mudanças marcadas |
| `renderizador-original.js` | O código enviado pela Renata, sem mudanças |
| `renderizador.js` | O código revisado (Risco, Cores, Bordado preenchido e em contorno) |
| `validar.js` | Confere um risco gerado contra as regras do prompt: `node validar.js risco.json` |
| `exemplo.json` | Risco de teste (tulipa) escrito seguindo o prompt |
| `render.py` | Desenha os 4 modos num PNG para conferir: `python3 render.py renderizador.js exemplo.json saida.png` |

## O que mudou no renderizador

1. Não depende mais de `crypto.randomUUID`, que só existe em páginas seguras (https ou localhost). Sem isso, o app parava nos 4 modos ao ser aberto por http, por exemplo num celular na rede local.
2. As peças tampam o que está atrás. Antes, nos modos Risco e Contorno, as partes escondidas de uma peça apareciam por cima da peça da frente e seriam transferidas e bordadas por engano.
3. O modo Contorno usa o campo `risco`, então uma fronteira compartilhada é bordada uma vez só.
4. O círculo da área útil aparece tracejado nos modos Risco e Cores.
5. O aviso "Simulação digital, não é foto de peça bordada" aparece nos dois modos de bordado.
6. A textura do bordado é mais visível e segue a direção da forma, atravessando o lado curto. Agora existe o ponto "cheio" para formas pequenas.
7. Nós franceses em linhas aparecem como pontinhos, e não como tracejado.
8. O viewBox é conferido, e as espessuras acompanham o tamanho dele.
