# Semente do conteúdo

O que a dona editou no FloraIA dentro do Claude (botão **Editar app**), exportado em 10/12/2026:

- `conteudo/biblioteca.json`: riscos escondidos, excluídos, renomeados, ordem, Comece por aqui e riscos novos.
- `conteudo/textos.json`: textos trocados (`t`) e fotos trocadas ou removidas (`img`).
- `assets/<id>.<ext>`: imagens e PDFs enviados pelo editor. O nome é o mesmo id usado em `/_blob/<id>` dentro do conteúdo.

O servidor carrega a semente na primeira vez que sobe (só o que o banco ainda não tem; nunca sobrescreve edições feitas depois). Para trazer uma exportação nova do Claude, troque estes arquivos e apague as linhas correspondentes das tabelas `conteudo` e `assets` do banco, ou rode com um banco novo.
