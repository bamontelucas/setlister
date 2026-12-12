// Camada de dados: lê/grava os JSONs de data/.
// - Com File System Access (localhost/GitHub Pages): lê e grava direto na pasta do repo.
// - Sem suporte: carrega via fetch (somente leitura) e acumula alterações para exportar.
const Store = (() => {
  const musics = [];          // [{id, artist, title, tuning}]
  const setlistsIndex = [];   // [{id, local, date}]
  const setlists = new Map(); // id -> setlist object
  const deleted = new Set();  // arquivos removidos (id de setlist ou 'musics.json' etc.)
  const dirty = new Set();    // arquivos modificados: 'musics.json', 'index.json', '<setlistId>'

  let mode = 'loading';       // 'fs' | 'fetch' | 'loading'
  let fsDir = null;           // FileSystemDirectoryHandle da pasta data/
  let saveTimer = null;
  const listeners = new Set();

  // ---------- IndexedDB (guarda o handle da pasta) ----------
  function idb() {
    return new Promise((res, rej) => {
      const r = indexedDB.open('setlister', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('kv');
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
  }
  async function idbGet(k) {
    const db = await idb();
    return new Promise((res, rej) => {
      const t = db.transaction('kv').objectStore('kv').get(k);
      t.onsuccess = () => res(t.result);
      t.onerror = () => rej(t.error);
    });
  }
  async function idbSet(k, v) {
    const db = await idb();
    return new Promise((res, rej) => {
      const t = db.transaction('kv', 'readwrite').objectStore('kv').put(v, k);
      t.onsuccess = () => res();
      t.onerror = () => rej(t.error);
    });
  }
  async function idbDel(k) {
    const db = await idb();
    return new Promise((res, rej) => {
      const t = db.transaction('kv', 'readwrite').objectStore('kv').delete(k);
      t.onsuccess = () => res();
      t.onerror = () => rej(t.error);
    });
  }

  // ---------- helpers de arquivo ----------
  async function readJsonFs(dir, name) {
    const h = await dir.getFileHandle(name);
    const f = await h.getFile();
    return JSON.parse(await f.text());
  }
  async function writeJsonFs(dir, name, obj) {
    const h = await dir.getFileHandle(name, { create: true });
    const w = await h.createWritable();
    await w.write(JSON.stringify(obj, null, 2) + '\n');
    await w.close();
  }

  async function loadFromFs() {
    musics.length = 0;
    musics.push(...(await readJsonFs(fsDir, 'musics.json')));
    setlistsIndex.length = 0;
    setlistsIndex.push(...(await readJsonFs(await fsDir.getDirectoryHandle('setlists'), 'index.json')));
    setlists.clear();
    for (const meta of setlistsIndex) {
      try {
        setlists.set(meta.id, await readJsonFs(await fsDir.getDirectoryHandle('setlists'), `${meta.id}.json`));
      } catch {
        // arquivo faltando: ignora
      }
    }
  }

  async function loadFromFetch() {
    musics.length = 0;
    musics.push(...(await (await fetch('data/musics.json')).json()));
    setlistsIndex.length = 0;
    setlistsIndex.push(...(await (await fetch('data/setlists/index.json')).json()));
    setlists.clear();
    await Promise.all(setlistsIndex.map(async (meta) => {
      const sl = await (await fetch(`data/setlists/${meta.id}.json`)).json();
      setlists.set(meta.id, sl);
    }));
  }

  // ---------- init / conexão ----------
  async function init() {
    try {
      fsDir = await idbGet('dataDir');
    } catch { fsDir = null; }
    if (fsDir) {
      try {
        if ((await fsDir.queryPermission({ mode: 'readwrite' })) === 'granted') {
          await loadFromFs();
          mode = 'fs';
          emit();
          return mode;
        }
      } catch { /* handle inválido */ }
    }
    await loadFromFetch();
    mode = 'fetch';
    emit();
    return mode;
  }

  // Chamado por gesto do usuário (botão "Conectar pasta").
  async function connect() {
    if (!fsDir) {
      fsDir = await showDirectoryPicker({ mode: 'readwrite' });
      await fsDir.getFileHandle('musics.json'); // valida que é a pasta data/
      await idbSet('dataDir', fsDir);
    } else {
      const p = await fsDir.requestPermission({ mode: 'readwrite' });
      if (p !== 'granted') throw new Error('Permissão negada');
    }
    await loadFromFs();
    mode = 'fs';
    dirty.clear();
    deleted.clear();
    emit();
    return mode;
  }

  async function disconnect() {
    fsDir = null;
    await idbDel('dataDir').catch(() => {});
    await loadFromFetch();
    mode = 'fetch';
    dirty.clear();
    deleted.clear();
    emit();
    return mode;
  }

  // ---------- persistência ----------
  function scheduleSave() {
    emit();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(flush, 400);
  }

  async function flush() {
    if (mode !== 'fs' || (!dirty.size && !deleted.size)) { emit(); return; }
    const setlistsDir = await fsDir.getDirectoryHandle('setlists', { create: true });
    try {
      for (const d of deleted) {
        if (d === 'musics') continue;
        if (d === 'index') {
          // nunca deletamos o index
        } else {
          await setlistsDir.removeEntry(`${d}.json`).catch(() => {});
        }
      }
      for (const f of dirty) {
        if (f === 'musics.json') await writeJsonFs(fsDir, 'musics.json', musics);
        else if (f === 'index') await writeJsonFs(setlistsDir, 'index.json', setlistsIndex);
        else await writeJsonFs(setlistsDir, `${f}.json`, setlists.get(f));
      }
      dirty.clear();
      deleted.clear();
    } catch (e) {
      console.error('Falha ao salvar:', e);
    }
    emit();
  }

  // No modo fetch, baixa cada arquivo alterado para o usuário commitar.
  function exportDirty() {
    const files = new Map();
    for (const f of dirty) {
      if (f === 'musics.json') files.set('musics.json', musics);
      else if (f === 'index') files.set('setlists-index.json', setlistsIndex);
      else if (setlists.has(f)) files.set(`${f}.json`, setlists.get(f));
    }
    for (const [name, obj] of files) {
      const blob = new Blob([JSON.stringify(obj, null, 2) + '\n'], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    }
    dirty.clear();
    emit();
  }

  function markDirty(kind) {
    dirty.add(kind === 'index' ? 'index' : kind === 'musics' ? 'musics.json' : kind);
    scheduleSave();
  }

  // ---------- leituras ----------
  const musicById = (id) => musics.find((m) => m.id === id);
  const setlistById = (id) => setlists.get(id);
  const setlistMeta = (id) => setlistsIndex.find((s) => s.id === id);
  const musicLabel = (m) => (m ? `${m.artist} — ${m.title}` : '');

  // ---------- mutações ----------
  function addMusic({ artist, title, tuning = '' }) {
    const m = { id: `m${Date.now().toString(36)}`, artist: artist.trim(), title: title.trim(), tuning };
    musics.push(m);
    markDirty('musics');
    return m;
  }

  function updateMusic(m) {
    const i = musics.findIndex((x) => x.id === m.id);
    if (i >= 0) musics[i] = m;
    markDirty('musics');
  }

  function deleteMusic(id) {
    const used = [];
    for (const sl of setlists.values()) {
      const n = sl.entries.filter((e) => e.type === 'music' && e.musicId === id).length;
      if (n) used.push({ sl, n });
    }
    if (used.length && !confirm(`Esta música é usada em ${used.length} setlist(s). Remover as entradas também?`)) return false;
    const i = musics.findIndex((m) => m.id === id);
    if (i < 0) return false;
    musics.splice(i, 1);
    markDirty('musics');
    for (const { sl } of used) {
      sl.entries = sl.entries.filter((e) => !(e.type === 'music' && e.musicId === id));
      markDirty(sl.id);
    }
    return true;
  }

  function slugify(s) {
    return (s || 'setlist').normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'setlist';
  }

  function createSetlist({ local, date }) {
    const base = `${slugify(local)}-${date}`;
    let id = base, n = 2;
    while (setlists.has(id) || setlistsIndex.some((s) => s.id === id)) id = `${base}-${n++}`;
    const sl = { id, local, date, entries: [] };
    setlists.set(id, sl);
    setlistsIndex.unshift({ id, local, date });
    sortIndex();
    markDirty('index');
    markDirty(id);
    return sl;
  }

  function updateSetlistMeta(sl) {
    const meta = setlistMeta(sl.id);
    if (meta) { meta.local = sl.local; meta.date = sl.date; sortIndex(); markDirty('index'); }
    markDirty(sl.id);
  }

  function saveSetlist(sl) { markDirty(sl.id); }

  function deleteSetlist(id) {
    if (!confirm('Excluir este setlist?')) return false;
    setlists.delete(id);
    const i = setlistsIndex.findIndex((s) => s.id === id);
    if (i >= 0) setlistsIndex.splice(i, 1);
    markDirty('index');
    if (mode === 'fs') {
      deleted.add(id);
      dirty.delete(id);
      flush();
    } else {
      dirty.add(id); // no modo fetch não há como "deletar" via download; só remove do índice
    }
    emit();
    return true;
  }

  function duplicateSetlist(id) {
    const src = setlists.get(id);
    if (!src) return null;
    const copy = JSON.parse(JSON.stringify(src));
    const base = `${src.id}-copia`;
    let nid = base, n = 2;
    while (setlists.has(nid)) nid = `${base}-${n++}`;
    copy.id = nid;
    setlists.set(nid, copy);
    setlistsIndex.unshift({ id: nid, local: src.local, date: src.date });
    sortIndex();
    markDirty('index');
    markDirty(nid);
    return copy;
  }

  function sortIndex() {
    setlistsIndex.sort((a, b) => b.date.localeCompare(a.date) || a.local.localeCompare(b.local, 'pt-BR'));
  }

  function emit() {
    listeners.forEach((fn) => fn());
  }
  function onChange(fn) { listeners.add(fn); }

  return {
    init, connect, disconnect, flush, exportDirty,
    get mode() { return mode; },
    get fsConnected() { return !!fsDir; },
    get dirtyCount() { return dirty.size + deleted.size; },
    get hasFsHandle() { return !!fsDir; },
    get musics() { return musics; },
    get setlistsIndex() { return setlistsIndex; },
    musicById, setlistById, setlistMeta, musicLabel,
    addMusic, updateMusic, deleteMusic,
    createSetlist, updateSetlistMeta, saveSetlist, deleteSetlist, duplicateSetlist,
    onChange,
  };
})();
