# Formato único da biblioteca de riscos

Todo risco visível na biblioteca tem: card em bastidor (`previa`), **Como pode ficar** (`simulacao`), **Cores** (`cor_preenchido`, quando difere da simulação), **Risco** em alta (`risco`) e **PDF A4 1:1** com régua de 5 cm (`pdf`).

- `botanica.py SRC OUT`: Coleção Botânica. Vetoriza o recorte de traço (155 px) com potrace, troca o aro quebrado por um círculo limpo (r=480 no viewBox 1000 → 14,5 cm), grava o risco PNG 1200 px, o mapa de cores (regiões fechadas do risco, com a cor mediana da prancha colorida) e o molde A4.
- `bordado.py OUT3 SAIDA`: "Como pode ficar" pelo motor de pontos (`/motor`): regiões em ponto cheio (largas em longo e curto), traço em ponto haste marrom.
- `cartao.py ENTRADA SAIDA [foto]`: card no estilo dos bastidores da Coleção Botânica, para os riscos do Ateliê Flora.

Limitações: o traço vem de um recorte pequeno, então detalhes finos (texturas, pontilhados) saem simplificados; o mapa de cores pode errar em partes de contorno aberto. Revise antes de vender.
Testes: `python3 plataforma/testes/biblioteca_formato.py PASTA_APP`.
