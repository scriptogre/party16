// Run with Node, playwright-core, CHROMIUM and a clean build 806 games folder.
// Original game files are read only. Test writes use temporary browser storage.
const {chromium} = require('playwright-core');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const recipes = require('../src/changes.json');

async function test() {
  const [html, games] = process.argv.slice(2);
  assert(html && games, 'Expected Party16.html and a clean games directory');
  const browser = await chromium.launch({executablePath: process.env.CHROMIUM});
  try {
    const page = await browser.newPage({serviceWorkers: 'block'});
    const requests = [];
    await page.route('**/*', route => {
      requests.push(route.request().url());
      if (requests.length === 1) return route.fulfill({path: html, contentType: 'text/html'});
      return route.abort();
    });
    await page.addInitScript(() => {
      window.showDirectoryPicker = () => navigator.storage.getDirectory();
    });
    await page.goto('https://party16.test/');
    for (const {name} of recipes) {
      const data = fs.readFileSync(path.join(games, name)).toString('base64');
      await page.evaluate(async ({name, data}) => {
        const parts = name.split('/');
        const file = parts.pop();
        let dir = await navigator.storage.getDirectory();
        for (const part of parts) dir = await dir.getDirectoryHandle(part, {create: true});
        const handle = await dir.getFileHandle(file, {create: true});
        const writer = await handle.createWritable();
        await writer.write(Uint8Array.from(atob(data), c => c.charCodeAt(0)));
        await writer.close();
      }, {name, data});
    }
    async function run(id, message) {
      if (id !== 'choose') {
        assert(await page.isDisabled('#' + id));
        await page.check('#closed');
      }
      await page.click('#' + id);
      await page.waitForFunction(() => !document.getElementById('choose').disabled);
      assert.match(await page.innerText('#status'), message);
    }
    await run('choose', /14 files match/);
    assert.equal(await page.evaluate(async () => {
      const root = await navigator.storage.getDirectory();
      return (await Array.fromAsync(root.keys())).length;
    }), 2);
    await run('apply', /Installed and verified/);
    await run('choose', /Party16 is installed/);
    await run('restore', /Originals restored/);
    await run('choose', /14 files match/);
    await page.evaluate(() => {
      const create = FileSystemFileHandle.prototype.createWritable;
      let n = 0;
      FileSystemFileHandle.prototype.createWritable = function (...args) {
        if (++n === 5) throw Error('Simulated write failure');
        return create.apply(this, args);
      };
    });
    await run('apply', /Rolled back all changes/);
    await run('choose', /14 files match/);
    await page.evaluate(async () => {
      const root = await navigator.storage.getDirectory();
      const parent = await root.getDirectoryHandle('MicGame');
      const handle = await parent.getFileHandle('settings.json');
      const stream = await handle.createWritable();
      await stream.write('different version');
      await stream.close();
    });
    await run('apply', /Unsupported or modified/);
    assert.deepEqual(requests, ['https://party16.test/']);
    console.log('Read-only check, install, restore, rollback, version guard and offline checks passed.');
  } finally {
    await browser.close();
  }
}
test().catch(error => { console.error(error); process.exitCode = 1; });
