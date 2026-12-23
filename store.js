/* Mes livres — stockage des livres dans le téléphone (IndexedDB) */
const Store = (() => {
  let dbp = null;
  function open() {
    if (dbp) return dbp;
    dbp = new Promise((ok, ko) => {
      const r = indexedDB.open('mes-livres', 1);
      r.onupgradeneeded = () => {
        const d = r.result;
        if (!d.objectStoreNames.contains('books')) d.createObjectStore('books', { keyPath: 'id' });
        if (!d.objectStoreNames.contains('files')) d.createObjectStore('files');
        if (!d.objectStoreNames.contains('state')) d.createObjectStore('state');
      };
      r.onsuccess = () => ok(r.result);
      r.onerror = () => ko(r.error);
    });
    return dbp;
  }
  async function tx(stores, mode, fn) {
    const d = await open();
    return new Promise((ok, ko) => {
      const t = d.transaction(stores, mode);
      let res;
      Promise.resolve(fn(t)).then(v => { res = v; });
      t.oncomplete = () => ok(res);
      t.onerror = () => ko(t.error);
      t.onabort = () => ko(t.error || new Error('abort'));
    });
  }
  const req = r => new Promise((ok, ko) => { r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); });

  const books = () => tx(['books'], 'readonly', t => req(t.objectStore('books').getAll()));
  const book = id => tx(['books'], 'readonly', t => req(t.objectStore('books').get(id)));
  const file = (id, path) => tx(['files'], 'readonly', t => req(t.objectStore('files').get(id + '/' + path)));
  const getState = id => tx(['state'], 'readonly', t => req(t.objectStore('state').get(id)));
  const setState = (id, v) => tx(['state'], 'readwrite', t => { t.objectStore('state').put(v, id); });

  async function remove(id) {
    const b = await book(id);
    await tx(['books', 'files', 'state'], 'readwrite', t => {
      t.objectStore('books').delete(id);
      t.objectStore('state').delete(id);
      for (const p of (b && b.files) || []) t.objectStore('files').delete(id + '/' + p);
    });
  }

  /* Lecture d'un .zip « stocké » (sans compression), sans tout charger en mémoire */
  async function readZip(blob) {
    const tailLen = Math.min(blob.size, 66000);
    const tail = new DataView(await blob.slice(blob.size - tailLen).arrayBuffer());
    let e = -1;
    for (let i = tailLen - 22; i >= 0; i--) if (tail.getUint32(i, true) === 0x06054b50) { e = i; break; }
    if (e < 0) throw new Error('Ce fichier n\'est pas un livre (zip illisible).');
    const n = tail.getUint16(e + 10, true), cdSize = tail.getUint32(e + 12, true), cdOff = tail.getUint32(e + 16, true);
    const cd = new DataView(await blob.slice(cdOff, cdOff + cdSize).arrayBuffer());
    const dec = new TextDecoder();
    const out = [];
    let p = 0;
    for (let k = 0; k < n; k++) {
      if (cd.getUint32(p, true) !== 0x02014b50) throw new Error('Livre abîmé.');
      const method = cd.getUint16(p + 10, true), size = cd.getUint32(p + 20, true);
      const nl = cd.getUint16(p + 28, true), xl = cd.getUint16(p + 30, true), cl = cd.getUint16(p + 32, true);
      const loc = cd.getUint32(p + 42, true);
      const name = dec.decode(new Uint8Array(cd.buffer, cd.byteOffset + p + 46, nl));
      p += 46 + nl + xl + cl;
      if (name.endsWith('/')) continue;
      if (method !== 0) throw new Error('Livre compressé : il faut un livre préparé pour l\'appli.');
      const lh = new DataView(await blob.slice(loc, loc + 30).arrayBuffer());
      const start = loc + 30 + lh.getUint16(26, true) + lh.getUint16(28, true);
      out.push({ name, blob: blob.slice(start, start + size) });
    }
    return out;
  }
  const TYPES = { json: 'application/json', svg: 'image/svg+xml', mp3: 'audio/mpeg', png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', m4a: 'audio/mp4' };

  async function importZip(f, progress) {
    const entries = await readZip(f);
    const bj = entries.find(x => x.name === 'book.json');
    if (!bj) throw new Error('Ce fichier n\'est pas un livre de l\'appli.');
    const meta = JSON.parse(await bj.blob.text());
    const id = meta.id || ('livre-' + Date.now());
    const old = await book(id);
    if (old) await tx(['files'], 'readwrite', t => { for (const p of old.files || []) t.objectStore('files').delete(id + '/' + p); });
    const paths = [];
    let i = 0;
    for (const x of entries) {
      const ext = x.name.split('.').pop().toLowerCase();
      // on recopie le contenu pour qu'il ne dépende plus du fichier choisi
      const data = new Blob([await x.blob.arrayBuffer()], { type: TYPES[ext] || 'application/octet-stream' });
      await tx(['files'], 'readwrite', t => { t.objectStore('files').put(data, id + '/' + x.name); });
      paths.push(x.name);
      progress && progress(++i / entries.length);
    }
    const rec = { id, title: meta.title || 'Livre', author: meta.author || '', cover: meta.cover || '', color: meta.color || '#0e6e7a', parts: (meta.tracks || []).length, files: paths, addedAt: Date.now() };
    await tx(['books'], 'readwrite', t => { t.objectStore('books').put(rec); });
    return rec;
  }
  async function persist() { try { if (navigator.storage && navigator.storage.persist) return await navigator.storage.persist(); } catch (e) {} return false; }
  return { books, book, file, remove, importZip, getState, setState, persist };
})();
