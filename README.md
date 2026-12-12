# Setlister

App web para montar setlists de banda — substitui o fluxo antigo de editar `setlist.xlsx`.
SPA em HTML/JS puro, sem build step. Online em [bamontelucas.github.io/setlister](https://bamontelucas.github.io/setlister/).

## Telas

- **Setlists** (`#/setlists`) — lista de shows (local + data), criar/duplicar/excluir
- **Músicas** (`#/musicas`) — cadastro do repertório (artista, música, afinação)
- **Setlist** (`#/setlist/<id>`) — editor com drag & drop, extras, separadores, cores e impressão A4

## Dados

Tudo em JSON commitado no repo, em `data/`:

- `data/musics.json` — `[{id, artist, title, tuning}]`
- `data/setlists/index.json` — `[{id, local, date}]`
- `data/setlists/<id>.json` — `{id, local, date, entries}` onde cada entry é
  `{type:"music", musicId, obs, extra, color?}` ou `{type:"separator", label}`

## Como salvar alterações

O GitHub Pages é somente leitura, então a escrita depende de onde você roda:

- **Localhost** (recomendado): rode `./start.sh` (ou `python3 -m http.server`), abra o app e clique em **"Conectar pasta data/…"** — o app grava os JSONs direto na pasta do repo. Depois é só `git commit && git push`.
- **GitHub Pages / sem conexão**: as edições ficam na memória e o botão **"Exportar N alteração(ões)"** baixa os JSONs alterados para você commitar manualmente.

## Desenvolvimento

```sh
python3 -m http.server 8000   # ou ./start.sh
```

- `js/store.js` — camada de dados (File System Access / fetch / export)
- `js/app.js` — router por hash + telas
- `css/app.css` — UI · `css/print.css` — layout A4 (só em `@media print`)
- `tools/migrate.py` — regenera `data/` dos `.xlsx` originais (em `tools/`).
  ⚠️ Sobrescreve `data/` do zero e desfaz todas as edições feitas no app.

Não há testes; verificação é manual (navegar pelas telas, imprimir um setlist).
