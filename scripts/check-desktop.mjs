import { _electron } from 'playwright';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
const profile=mkdtempSync(path.join(tmpdir(),'arcana-check-'));
for (let run=0;run<2;run++) {
  const app=await _electron.launch({ executablePath:process.argv[2],args:[...(process.argv[2]?[]:['.']),'--user-data-dir='+profile],timeout:12000 });
  try {
    const page=await app.firstWindow({timeout:8000});
    page.setDefaultTimeout(4000);
    page.on('pageerror',console.error);
    await page.waitForSelector('.local-status');
    console.log(await page.locator('.local-status').innerText());
    assert.equal(await page.evaluate(async()=> (await fetch('/api/search?q=')).status),400);
    if(!run) {
      await page.locator('[data-action=new]').first().click();
      await page.locator('#deck-form [name=name]').fill('Desktop rehearsal');
      await page.getByRole('button',{name:'Create deck',exact:true}).click();
      await page.waitForFunction(()=>window.arcana.readWorkspace());
      const sample = JSON.parse(await page.evaluate(()=>window.arcana.readWorkspace()));
      sample.decks[0].name='Imported rehearsal';
      await page.locator('[data-action=settings]').first().click();
      await page.locator('#settings-restore').click();
      await page.locator('#backup-file').setInputFiles({
        name:'sample.json', mimeType:'application/json', buffer:Buffer.from(JSON.stringify(sample))
      });
      await page.locator('#restore-apply').click();
      await page.waitForFunction(()=>JSON.parse(window.arcana.readWorkspace()).decks.length===2);
      assert.equal(await page.evaluate(async()=> (await fetch('/api/collection',{
        method:'POST', headers:{'Content-Type':'application/json'}, body:'{}'
      })).status),400);
    } else {
      assert.equal(await page.evaluate(()=>JSON.parse(window.arcana.readWorkspace()).decks[0].name),'Desktop rehearsal');
      assert.equal(await page.evaluate(()=>JSON.parse(window.arcana.readWorkspace()).decks[1].name),'Imported rehearsal');
      await page.getByText('Desktop rehearsal',{exact:true}).first().waitFor();
    }

  } finally { await app.close(); }
}
