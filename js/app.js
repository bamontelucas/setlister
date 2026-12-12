// Setlister — SPA sem build. Telas: músicas, setlists, editor/impressão de setlist.
const $ = (sel, el = document) => el.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const norm = (s) => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

// Converte qualquer cor CSS (nome, rgb(), hex) para #rrggbb; null se inválida/vazia.
function colorToHex(c) {
  if (!c) return null;
  const el = document.createElement('div');
  el.style.color = '';
  el.style.color = c;
  document.body.appendChild(el);
  const v = getComputedStyle(el).color;
  el.remove();
  const m = v.match(/(\d+),\s*(\d+),\s*(\d+)/);
  if (!m) return null;
  return '#' + m.slice(1).map((n) => (+n).toString(16).padStart(2, '0')).join('');
}

// ---------- helpers de data ----------
function dateBR(iso) {
  const [y, m, d] = (iso || '').split('-');
  return y ? `${d}/${m}/${y}` : '';
}
function todayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// ---------- shell / status ----------
function renderStatus() {
  const el = $('#status');
  if (Store.mode === 'fs') {
    el.innerHTML = `<span class="dot ok"></span> Pasta <code>data/</code> conectada — alterações gravadas no repo` +
      ` <button id="btn-disconnect" class="link">desconectar</button>`;
    $('#btn-disconnect').onclick = async () => { await Store.disconnect(); route(); };
  } else {
    el.innerHTML = `<span class="dot warn"></span> Modo somente leitura — ` +
      `<button id="btn-connect" class="link">Conectar pasta data/…</button> ` +
      `<span class="hint">ou exporte os JSONs e commite em data/</span>` +
      (Store.dirtyCount ? ` <button id="btn-export" class="link">Exportar ${Store.dirtyCount} alteração(ões)</button>` : '');
    $('#btn-connect').onclick = async () => {
      try { await Store.connect(); route(); }
      catch (e) { if (e.name !== 'AbortError') alert('Não foi possível conectar: ' + e.message); }
    };
    const be = $('#btn-export');
    if (be) be.onclick = () => Store.exportDirty();
  }
}

// ---------- tela: músicas ----------
function viewMusics(root) {
  root.innerHTML = `
    <h1>Músicas</h1>
    <div class="toolbar">
      <input id="music-filter" type="search" placeholder="Filtrar por artista ou música…" style="flex:1">
      <span class="hint">${Store.musics.length} músicas</span>
    </div>
    <table class="grid">
      <thead><tr><th>Artista</th><th>Música</th><th>Afinação</th><th></th></tr></thead>
      <tbody id="music-rows"></tbody>
    </table>
    <h2>Nova música</h2>
    <div class="toolbar">
      <input id="new-artist" placeholder="Artista">
      <input id="new-title" placeholder="Nome da música">
      <input id="new-tuning" placeholder="Afinação" list="tunings">
      <button id="btn-add-music">Adicionar</button>
    </div>`;

  const tbody = $('#music-rows', root);
  const filter = $('#music-filter', root);
  const datalistTunings = document.createElement('datalist');
  datalistTunings.id = 'tunings';
  [...new Set(Store.musics.map((m) => m.tuning).filter(Boolean))].sort().forEach((t) => {
    const o = document.createElement('option'); o.value = t; datalistTunings.appendChild(o);
  });
  root.appendChild(datalistTunings);

  function row(m) {
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td><input class="cell" data-f="artist" value="${esc(m.artist)}"></td>
      <td><input class="cell" data-f="title" value="${esc(m.title)}"></td>
      <td><input class="cell" data-f="tuning" value="${esc(m.tuning)}" list="tunings"></td>
      <td class="actions"><button class="link danger" title="Excluir">✕</button></td>`;
    tr.querySelectorAll('input').forEach((inp) => {
      inp.addEventListener('change', () => {
        const f = inp.dataset.f;
        Store.updateMusic({ ...m, [f]: inp.value.trim() });
      });
    });
    tr.querySelector('.danger').onclick = () => {
      if (Store.deleteMusic(m.id)) tr.remove();
    };
    return tr;
  }

  function render() {
    const q = norm(filter.value);
    const list = Store.musics
      .filter((m) => !q || norm(m.artist).includes(q) || norm(m.title).includes(q))
      .sort((a, b) => a.artist.localeCompare(b.artist, 'pt-BR') || a.title.localeCompare(b.title, 'pt-BR'));
    tbody.innerHTML = '';
    list.forEach((m) => tbody.appendChild(row(m)));
  }
  filter.addEventListener('input', render);
  render();

  $('#btn-add-music', root).onclick = () => {
    const artist = $('#new-artist', root).value.trim();
    const title = $('#new-title', root).value.trim();
    if (!artist || !title) return;
    const dup = Store.musics.find((m) => norm(m.artist) === norm(artist) && norm(m.title) === norm(title));
    if (dup) { alert('Já existe uma música com esse artista e nome.'); return; }
    Store.addMusic({ artist, title, tuning: $('#new-tuning', root).value.trim() });
    $('#new-artist', root).value = $('#new-title', root).value = $('#new-tuning', root).value = '';
    render();
  };
}

// ---------- tela: lista de setlists ----------
function viewSetlists(root) {
  root.innerHTML = `
    <h1>Setlists</h1>
    <div class="toolbar">
      <input id="new-local" placeholder="Local (ex: Vitrola)">
      <input id="new-date" type="date" value="${todayISO()}">
      <button id="btn-new-setlist">+ Novo setlist</button>
    </div>
    <table class="grid">
      <thead><tr><th>Data</th><th>Local</th><th>Músicas</th><th>Extras</th><th></th></tr></thead>
      <tbody></tbody>
    </table>`;

  const tbody = $('tbody', root);
  function render() {
    tbody.innerHTML = '';
    for (const meta of Store.setlistsIndex) {
      const sl = Store.setlistById(meta.id);
      const entries = sl ? sl.entries : [];
      const nMusic = entries.filter((e) => e.type === 'music').length;
      const nExtra = entries.filter((e) => e.type === 'music' && e.extra).length;
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td>${dateBR(meta.date)}</td>
        <td>${esc(meta.local)}</td>
        <td>${nMusic}</td>
        <td>${nExtra}</td>
        <td class="actions">
          <a class="link" href="#/setlist/${meta.id}">abrir</a>
          <button class="link" data-act="dup">duplicar</button>
          <button class="link danger" data-act="del">excluir</button>
        </td>`;
      tr.querySelector('[data-act="dup"]').onclick = () => { Store.duplicateSetlist(meta.id); render(); };
      tr.querySelector('[data-act="del"]').onclick = () => { if (Store.deleteSetlist(meta.id)) render(); };
      tbody.appendChild(tr);
    }
  }
  render();

  $('#btn-new-setlist', root).onclick = () => {
    const local = $('#new-local', root).value.trim();
    const date = $('#new-date', root).value;
    if (!local || !date) { alert('Informe local e data.'); return; }
    const sl = Store.createSetlist({ local, date });
    location.hash = `#/setlist/${sl.id}`;
  };
}

// ---------- tela: editor de setlist ----------
let editSl = null;      // setlist sendo editado

function findOrCreateMusic(label) {
  const found = Store.musics.find((m) => Store.musicLabel(m).toLowerCase() === label.toLowerCase());
  if (found) return found;
  const sep = label.indexOf(' — ');
  if (sep < 0) return null;
  const artist = label.slice(0, sep).trim();
  const title = label.slice(sep + 3).trim();
  if (!artist || !title) return null;
  return Store.addMusic({ artist, title });
}

function entryRowHtml(e, idx, total) {
  if (e.type === 'separator') {
    return `
      <div class="ed-row separator" data-idx="${idx}" draggable="true">
        <input class="sep-label" value="${esc(e.label)}" placeholder="Separador (ex: -- intervalo --)">
        <span class="ed-btns">
          <button data-act="up" ${idx === 0 ? 'disabled' : ''}>↑</button>
          <button data-act="down" ${idx === total - 1 ? 'disabled' : ''}>↓</button>
          <button data-act="del" class="danger">✕</button>
        </span>
      </div>`;
  }
  const m = Store.musicById(e.musicId);
  const label = m ? Store.musicLabel(m) : `(música removida: ${e.musicId})`;
  const hex = colorToHex(e.color) || '#000000';
  return `
    <div class="ed-row" data-idx="${idx}" draggable="true">
      <span class="pos">${idx + 1}</span>
      <input class="music-pick" list="music-options" value="${esc(label)}" placeholder="Buscar música…">
      <input class="obs" value="${esc(e.obs)}" placeholder="obs">
      <span class="color-wrap">
        <input type="color" class="color-pick" value="${hex}" title="Cor (opcional)">
        <button class="link color-clear" title="Remover cor" ${e.color ? '' : 'hidden'}>✕</button>
      </span>
      <label class="extra-flag"><input type="checkbox" ${e.extra ? 'checked' : ''}> extra</label>
      <span class="ed-btns">
        <button data-act="up" ${idx === 0 ? 'disabled' : ''}>↑</button>
        <button data-act="down" ${idx === total - 1 ? 'disabled' : ''}>↓</button>
        <button data-act="del" class="danger">✕</button>
      </span>
    </div>`;
}

function renderPrintArea() {
  const sl = editSl;
  const area = $('#print-area');
  if (!sl || !area) return;
  const headerText = `${sl.local} - ${dateBR(sl.date)}`;
  let musicIdx = 0;
  const rows = [];
  const extras = [];
  const rowHtml = (e, cls, no) => {
    const m = Store.musicById(e.musicId);
    if (!m) return '';
    const border = e.color ? `style="border-color:${esc(e.color)};"` : '';
    const obsStyle = e.color ? `style="color:${esc(e.color)};"` : '';
    return `
      <div ${border}class="${cls}">
        <div class="no">${no}</div>
        <div class="artist">${esc(m.artist)}</div>
        <div class="title">${esc(m.title)}</div>
        <div ${obsStyle}class="obs">${esc(e.obs)}</div>
      </div>`;
  };
  for (const e of sl.entries) {
    if (e.type === 'separator') { rows.push(`<div class="separator">${esc(e.label)}</div>`); continue; }
    (e.extra ? extras : rows).push(rowHtml(e, e.extra ? 'extra' : 'row', e.extra ? '' : ++musicIdx));
  }
  let extraHtml = '';
  if (extras.length) {
    extraHtml = `<div class="extra-separator">extras</div>` + extras.join('');
  }
  area.innerHTML = `
    <header>${esc(headerText)}</header>
    <div id="print-header">
      <div>#</div><div>Artista</div><div>Música</div><div>OBS</div>
    </div>
    <div id="print-container">${rows.join('')}<div class="break"></div>${extraHtml}</div>`;
  document.title = headerText;
}

function bindEditor(root) {
  const sl = editSl;
  const listEl = $('#entry-list', root);
  const datalist = document.createElement('datalist');
  datalist.id = 'music-options';
  Store.musics.slice().sort((a, b) => Store.musicLabel(a).localeCompare(Store.musicLabel(b), 'pt-BR'))
    .forEach((m) => { const o = document.createElement('option'); o.value = Store.musicLabel(m); datalist.appendChild(o); });
  root.appendChild(datalist);

  // drag & drop para reordenar
  let dragIdx = null;
  let dropBefore = true;
  listEl.addEventListener('dragstart', (ev) => {
    const rowEl = ev.target.closest('.ed-row');
    if (!rowEl || ev.target.closest('input, button, label, a')) { ev.preventDefault(); return; }
    dragIdx = +rowEl.dataset.idx;
    ev.dataTransfer.effectAllowed = 'move';
    rowEl.classList.add('dragging');
  });
  listEl.addEventListener('dragend', () => {
    dragIdx = null;
    listEl.querySelectorAll('.dragging').forEach((r) => r.classList.remove('dragging'));
    listEl.querySelectorAll('.drop-before, .drop-after').forEach((r) => r.classList.remove('drop-before', 'drop-after'));
  });
  listEl.addEventListener('dragover', (ev) => {
    if (dragIdx === null) return;
    ev.preventDefault();
    const rowEl = ev.target.closest('.ed-row');
    if (!rowEl) return;
    const rect = rowEl.getBoundingClientRect();
    dropBefore = ev.clientY < rect.top + rect.height / 2;
    listEl.querySelectorAll('.drop-before, .drop-after').forEach((r) => r.classList.remove('drop-before', 'drop-after'));
    rowEl.classList.add(dropBefore ? 'drop-before' : 'drop-after');
  });
  listEl.addEventListener('drop', (ev) => {
    ev.preventDefault();
    if (dragIdx === null) return;
    const rowEl = ev.target.closest('.ed-row');
    if (!rowEl) return;
    let to = +rowEl.dataset.idx;
    if (!dropBefore) to += 1;
    const [moved] = sl.entries.splice(dragIdx, 1);
    if (to > dragIdx) to -= 1;
    sl.entries.splice(to, 0, moved);
    dragIdx = null;
    rerender();
  });

  function render() {
    listEl.innerHTML = sl.entries.map((e, i) => entryRowHtml(e, i, sl.entries.length)).join('');
    bindRows();
    renderPrintArea();
  }

  function rerender() {
    render();
    Store.saveSetlist(sl);
  }

  function bindRows() {
    listEl.querySelectorAll('.ed-row').forEach((rowEl) => {
      const idx = +rowEl.dataset.idx;
      const e = sl.entries[idx];
      const act = (a) => {
        if (a === 'del') sl.entries.splice(idx, 1);
        else if (a === 'up' && idx > 0) [sl.entries[idx - 1], sl.entries[idx]] = [sl.entries[idx], sl.entries[idx - 1]];
        else if (a === 'down' && idx < sl.entries.length - 1) [sl.entries[idx + 1], sl.entries[idx]] = [sl.entries[idx], sl.entries[idx + 1]];
        else return;
        rerender();
      };
      rowEl.querySelectorAll('.ed-btns button').forEach((b) => (b.onclick = () => act(b.dataset.act)));

      if (e.type === 'separator') {
        rowEl.querySelector('.sep-label').addEventListener('change', (ev) => {
          e.label = ev.target.value.trim();
          Store.saveSetlist(sl); renderPrintArea();
        });
        return;
      }

      const pick = rowEl.querySelector('.music-pick');
      pick.addEventListener('change', () => {
        const label = pick.value.trim();
        const m = label ? findOrCreateMusic(label) : null;
        if (m) {
          e.musicId = m.id;
          if (!e.obs) e.obs = m.tuning || '';
          pick.value = Store.musicLabel(m);
          rowEl.querySelector('.obs').value = e.obs;
        }
        Store.saveSetlist(sl); renderPrintArea();
      });
      rowEl.querySelector('.obs').addEventListener('change', (ev) => { e.obs = ev.target.value; Store.saveSetlist(sl); renderPrintArea(); });
      const colorPick = rowEl.querySelector('.color-pick');
      colorPick.addEventListener('input', () => {
        e.color = colorPick.value;
        rowEl.querySelector('.color-clear').hidden = false;
        Store.saveSetlist(sl); renderPrintArea();
      });
      rowEl.querySelector('.color-clear').onclick = () => {
        e.color = undefined;
        colorPick.value = '#000000';
        rowEl.querySelector('.color-clear').hidden = true;
        Store.saveSetlist(sl); renderPrintArea();
      };
      rowEl.querySelector('.extra-flag input').addEventListener('change', (ev) => {
        e.extra = ev.target.checked; Store.saveSetlist(sl); renderPrintArea();
      });
    });
  }

  $('#btn-add-music-entry', root).onclick = () => {
    sl.entries.push({ type: 'music', musicId: '', obs: '', extra: false });
    rerender();
    const rows = listEl.querySelectorAll('.ed-row');
    rows[rows.length - 1]?.querySelector('.music-pick')?.focus();
  };
  $('#btn-add-separator', root).onclick = () => {
    sl.entries.push({ type: 'separator', label: '' });
    rerender();
  };
  $('#sl-local', root).addEventListener('change', (ev) => {
    sl.local = ev.target.value.trim(); Store.updateSetlistMeta(sl); renderPrintArea();
  });
  $('#sl-date', root).addEventListener('change', (ev) => {
    sl.date = ev.target.value; Store.updateSetlistMeta(sl); renderPrintArea();
  });
  $('#btn-print', root).onclick = () => window.print();
  $('#btn-dup', root).onclick = () => { const c = Store.duplicateSetlist(sl.id); if (c) location.hash = `#/setlist/${c.id}`; };
  $('#btn-del', root).onclick = () => {
    if (Store.deleteSetlist(sl.id)) location.hash = '#/setlists';
  };

  render();
}

function viewSetlist(root, id) {
  editSl = id === 'new' ? null : Store.setlistById(id);
  if (id !== 'new' && !editSl) { location.hash = '#/setlists'; return; }

  if (id === 'new') {
    const local = prompt('Local do show:');
    if (local === null) { location.hash = '#/setlists'; return; }
    const date = prompt('Data (AAAA-MM-DD):', todayISO());
    if (date === null) { location.hash = '#/setlists'; return; }
    const sl = Store.createSetlist({ local: local.trim() || 'Show', date: date || todayISO() });
    location.hash = `#/setlist/${sl.id}`;
    return;
  }

  root.innerHTML = `
    <div class="toolbar no-print">
      <a href="#/setlists" class="link">← setlists</a>
      <input id="sl-local" value="${esc(editSl.local)}" placeholder="Local">
      <input id="sl-date" type="date" value="${esc(editSl.date)}">
      <span class="spacer"></span>
      <button id="btn-add-music-entry">+ Música</button>
      <button id="btn-add-separator">+ Separador</button>
      <button id="btn-dup">Duplicar</button>
      <button id="btn-del" class="danger">Excluir</button>
      <button id="btn-print" class="primary">🖨 Imprimir</button>
    </div>
    <div id="entry-list" class="ed-list"></div>
    <div id="print-area" class="print-area"></div>`;
  bindEditor(root);
}

// ---------- router ----------
function route() {
  renderStatus();
  const root = $('#view');
  const hash = location.hash || '#/setlists';
  if (hash === '#/musicas') viewMusics(root);
  else if (hash === '#/setlists' || hash === '#/') viewSetlists(root);
  else if (hash.startsWith('#/setlist/')) viewSetlist(root, hash.slice('#/setlist/'.length));
  else { location.hash = '#/setlists'; return; }
  window.scrollTo(0, 0);
}

// ---------- boot ----------
(async function main() {
  await Store.init();
  Store.onChange(() => { renderStatus(); if (editSl) renderPrintArea(); });
  window.addEventListener('hashchange', route);
  route();
})();
