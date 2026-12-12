# Setlister

SPA em HTML/JS puro (sem build) para montar setlists de banda. Dados em JSONs commitados em `data/` — funciona no GitHub Pages (somente leitura + exportação) e em localhost (grava direto na pasta via File System Access API).

## Estrutura

- `index.html` — shell (topbar + `#view`)
- `js/store.js` — camada de dados: File System Access / fetch / export de JSONs sujos
- `js/app.js` — router por hash + telas (`#/setlists`, `#/musicas`, `#/setlist/<id>`)
- `css/app.css` — UI; `css/print.css` — layout A4 só em `@media print`
- `data/musics.json` — `[{id, artist, title, tuning}]`
- `data/setlists/index.json` — `[{id, local, date}]`; `data/setlists/<id>.json` — `{id, local, date, entries}` (entries: `music` ou `separator`)
- `tools/migrate.py` — regenera `data/` a partir dos `.xlsx` (stdlib only): `python3 tools/migrate.py`

## Rodar localmente

```sh
python3 -m http.server 8000
# abrir http://localhost:8000 — clique em "Conectar pasta data/…" e selecione a pasta data/
```

## Verificação

Não há testes. Verificar manualmente: listar setlists, abrir um, imprimir (Ctrl+P) e conferir o layout A4.
