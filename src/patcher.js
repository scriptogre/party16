'use strict';
const get = id => document.getElementById(id);
const files = JSON.parse(get('recipes').textContent);
const backupName = 'Party16 Backup 806';
const choose = get('choose'), apply = get('apply'), restore = get('restore');
const closed = get('closed');
let selection, busy = false;

function show(message, tone = '') {
  get('status').textContent = message;
  get('status').dataset.tone = tone;
}

function updateButtons() {
  const count = selection?.count ?? 0;
  apply.hidden = !selection || count !== 0;
  restore.hidden = !count;
  choose.disabled = busy;
  choose.textContent = selection ? 'Choose another folder' : 'Choose game folder';
  choose.classList.toggle('secondary', !!selection);
  get('confirm').hidden = !selection;
  closed.disabled = busy;
  restore.disabled = apply.disabled = busy || !closed.checked;
}

async function hash(data) {
  const sum = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(sum), b => b.toString(16).padStart(2, '0')).join('');
}

async function transform(bytes, stream) {
  const result = new Blob([bytes]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(result).arrayBuffer());
}

async function convert(bytes, compress) {
  if (bytes[0] !== 67 || bytes[1] !== 87 || bytes[2] !== 83) return bytes;
  // Keep the eight-byte CWS header. Only the body uses zlib.
  const stream = compress ? new CompressionStream('deflate') : new DecompressionStream('deflate');
  const body = await transform(bytes.subarray(8), stream);
  const result = new Uint8Array(body.length + 8);
  result.set(bytes.subarray(0, 8));
  result.set(body, 8);
  return result;
}

function decode(text) {
  return Uint8Array.from(atob(text), c => c.charCodeAt(0));
}

async function makePatch(recipe, bytes) {
  const input = await convert(bytes, false);
  const output = new Uint8Array(recipe.size);
  const steps = await transform(decode(recipe.steps), new DecompressionStream('gzip'));
  let pos = 0;
  for (const [source, length, skip, changes] of JSON.parse(new TextDecoder().decode(steps))) {
    output.set(input.subarray(source, source + length), pos);
    if (changes) {
      const diff = decode(changes);
      for (let i = 0; i < diff.length; i++) output[pos + skip + i] += diff[i];
    }
    pos += length;
  }
  if (pos !== output.length || await hash(output) !== recipe.after) throw Error(`Invalid patch: ${recipe.name}`);
  const packed = await convert(output, true);
  if (await hash(await convert(packed, false)) !== recipe.after) throw Error('Compression check failed.');
  return packed;
}

async function findGames(folder) {
  for (const path of [[], ['games'], ['game', 'games']]) {
    try {
      let dir = folder;
      for (const name of path) dir = await dir.getDirectoryHandle(name);
      await dir.getDirectoryHandle('MicGame');
      await dir.getDirectoryHandle('YouRuinedIt');
      return dir;
    } catch (e) {
      if (e.name !== 'NotFoundError') throw e;
    }
  }
  throw Error('Choose the games folder containing both MicGame and YouRuinedIt.');
}

async function read(handle) {
  const file = await handle.getFile();
  if (file.size > 16 * 1024 * 1024) throw Error(`Unexpected size: ${handle.name}`);
  return new Uint8Array(await file.arrayBuffer());
}

async function inspect(dir) {
  const items = [];
  for (const recipe of files) {
    const parts = recipe.name.split('/');
    const name = parts.pop();
    let parent = dir;
    for (const part of parts) parent = await parent.getDirectoryHandle(part);
    const handle = await parent.getFileHandle(name);
    const bytes = await read(handle);
    const digest = await hash(bytes);
    const patched = digest !== recipe.before;
    if (patched) {
      let valid = false;
      try { valid = await hash(await convert(bytes, false)) === recipe.after; } catch { /* Not a supported CWS. */ }
      if (!valid) throw Error(`Unsupported or modified file: ${recipe.name}. Only matching build 806 files work.`);
    }
    items.push({handle, recipe, bytes, digest, patched});
  }
  return {dir, items, count: items.filter(item => item.patched).length};
}

async function write(handle, bytes, expected) {
  const stream = await handle.createWritable();
  try {
    await stream.write(bytes);
    if (await hash(await read(handle)) !== expected) throw Error(`Another program changed ${handle.name}.`);
    await stream.close();
  } catch (e) {
    await stream.abort().catch(() => {});
    throw e;
  }
  if (await hash(await read(handle)) !== await hash(bytes)) throw Error(`Write check failed: ${handle.name}`);
}

async function getBackup(folder, item, installing) {
  const name = item.recipe.name.replaceAll('/', '_') + '.bak';
  let file;
  try {
    file = await folder.getFileHandle(name);
  } catch (e) {
    if (e.name !== 'NotFoundError' || !installing) throw e;
    file = await folder.getFileHandle(name, {create: true});
    await write(file, item.bytes, await hash(new Uint8Array()));
  }
  const original = await read(file);
  if (await hash(original) !== item.recipe.before) throw Error(`Backup mismatch: ${name}. Keep your existing backup.`);
  return original;
}

async function changeFiles(restoring) {
  const {dir, count} = selection;
  if (await dir.requestPermission({mode: 'readwrite'}) !== 'granted') throw Error('Write permission is required.');
  show('Checking all 14 files again…');
  const current = await inspect(dir);
  if (current.count !== count) throw Error('The installation changed. Select the folder again.');
  const changes = current.items.filter(item => item.patched === restoring);
  show(restoring ? 'Verifying original files…' : 'Preparing and checking both games…');
  if (!restoring) for (const item of changes) item.next = await makePatch(item.recipe, item.bytes);
  const backup = await dir.getDirectoryHandle(backupName, {create: !restoring});
  for (const item of changes) {
    const original = await getBackup(backup, item, !restoring);
    if (restoring) item.next = original;
  }
  // All originals and replacements are verified before changing any game file.
  const started = [];
  try {
    for (const item of changes) {
      started.push(item);
      show(`${restoring ? 'Restoring' : 'Installing'} ${started.length} of ${changes.length}. Keep this tab open.`);
      await write(item.handle, item.next, item.digest);
    }
    if ((await inspect(dir)).count !== (restoring ? 0 : files.length)) throw Error('Final verification failed.');
  } catch (e) {
    let incomplete = false;
    for (const item of started.reverse()) {
      try {
        const now = await hash(await read(item.handle));
        if (now === item.digest) continue;
        if (now !== await hash(item.next)) { incomplete = true; continue; }
        await write(item.handle, item.bytes, now);
      } catch { incomplete = true; }
    }
    throw Error(incomplete ? `Stopped. Keep Jackbox closed. Check ${backupName} or verify game files with your store.`
                           : `Rolled back all changes. ${e.message}`);
  }
  show(restoring ? 'Originals restored and verified. You can start Jackbox.' :
    'Installed and verified. Open either game and set Settings → Max Players → 16 before creating a room.\nKeep games/Party16 Backup 806 to undo.', 'success');
}

async function run(action) {
  if (busy) return;
  busy = true;
  updateButtons();
  try {
    if (action === 'choose') {
      selection = null;
      const root = await window.showDirectoryPicker({mode: 'read'});
      show('Checking both games. No changes yet…');
      selection = await inspect(await findGames(root));
      const count = selection.count;
      if (!count) show('All 14 files match build 806. Close Jackbox before installing. This tool cannot check running apps.');
      else if (count === files.length) show('Party16 is installed. Restore only if this tool created your backup.');
      else show(`Partial install: ${count} of 14 files. Restore before trying again.`, 'error');
    } else {
      if (!closed.checked || !selection) throw Error('Close Jackbox and choose the folder again.');
      await changeFiles(action === 'restore');
      selection = null;
    }
  } catch (e) {
    selection = null;
    const message = e.name === 'NotFoundError' ? 'Game file or backup missing. Check the folder and game version.' :
      e.name === 'AbortError' && action === 'choose' ? 'No folder selected. Nothing changed.' : e.message;
    show(message, 'error');
  } finally {
    busy = false;
    closed.checked = false;
    updateButtons();
  }
}

if (window.showDirectoryPicker && window.CompressionStream && window.DecompressionStream && crypto.subtle) {
  choose.onclick = () => run('choose');
  apply.onclick = () => run('install');
  restore.onclick = () => run('restore');
  closed.onchange = updateButtons;
  window.addEventListener('beforeunload', e => {
    if (busy && selection) { e.preventDefault(); e.returnValue = true; }
  });
  updateButtons();
} else {
  get('actions').hidden = true;
  show('Download Party16.html and open it in a recent desktop version of Chrome or Edge. Phone browsers and Safari cannot write to your game folder.', 'error');
}
