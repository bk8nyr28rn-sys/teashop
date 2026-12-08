// 天黑跑回家（12-08 定）：天黑了还在野外，猛点「跑」往家跑；背包越重越慢、可以边跑边扔；不跑就被追上；跑到一半刷新接着跑
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');
const { OUT, ROOT } = require('./lib.cjs');

async function run(browser, width, height, entry) {
  const page = await browser.newPage({ viewport: { width, height }, offline: true });
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  const at = (name, bag) => page.evaluate(async ([name, bag]) => {
    Object.assign(G, { day: 3, guideOff: true, allFeatures: true, phase: 'map', time: CFG.dusk, hp: 3, bag });
    fieldToday(); delete G.field.chase; G.at = SPOTS.findIndex(sp => sp.name === name); G.target = null;
    await save(); render();
  }, [name, bag]);
  const mash = async (perSecond, ms) => {
    for (let t = 0; t < ms && await page.locator('#chase-run').count(); t += 1000 / perSecond) {
      await page.locator('#chase-run').dispatchEvent('pointerdown').catch(() => {});
      await page.waitForTimeout(1000 / perSecond);
    }
  };
  try {
    await page.goto(pathToFileURL(path.join(ROOT, entry)).href);
    await page.getByRole('button', { name: '开始', exact: true }).click();

    // 近郊、背 3 件、猛点：跑回家，东西都在
    await at('河边', [{ n: '草药' }, { n: '草药' }, { n: '柴' }]);
    await page.locator('#chase-run').waitFor();
    assert.match(await page.locator('#panel').innerText(), /天黑了！快跑！[\s\S]*扔草药/);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'page overflow');
    await page.screenshot({ path: path.join(OUT, `chase-${width}.png`) });
    await mash(9, 20000);
    assert.equal(await page.locator('#sheet h2').innerText(), '跑回来了');
    assert.deepEqual(await page.evaluate(() => [G.phase, G.goods.草药, G.goods.柴]), ['home', 2, 1]);
    await page.locator('#sheet button', { hasText: '去守夜' }).click().catch(() => {});

    // 不跑：被追上，体力 −2，包里的东西丢了
    await page.evaluate(() => closeSheet());
    await at('松林', [{ n: '兽皮' }]);
    await page.locator('#chase-run').waitFor();
    await page.locator('#sheet h2', { hasText: '被追上了' }).waitFor({ timeout: 10000 });
    assert.deepEqual(await page.evaluate(() => [G.hp, G.goods.兽皮 || 0]), [1, 0]);
    await page.evaluate(() => closeSheet());

    // 边跑边扔：点哪件扔哪件；跑到一半刷新，从刚才的位置接着跑
    await at('古墓', [{ n: '古物' }, { n: '古玉', v: 90, tre: true }]);
    await page.locator('#chase-run').waitFor();
    await mash(9, 1200);
    await page.locator('[data-drop]', { hasText: '扔古玉' }).click();
    await mash(9, 1200);
    const before = await page.evaluate(() => [CH.c.bag.map(x => x.n), CH.c.dropped.map(x => x.n), CH.c.pos]);
    assert.deepEqual(before.slice(0, 2), [['古物'], ['古玉']]);
    await page.reload();
    await page.locator('#chase-run').waitFor();
    const after = await page.evaluate(() => [CH.c.bag.map(x => x.n), CH.c.pos]);
    assert.deepEqual(after[0], ['古物']);
    assert.ok(after[1] > 0 && after[1] <= before[2], '接着刚才存下的位置跑');
    assert.deepEqual(errors, []);
    console.log(`PASS ${width}×${height} 天黑跑回家：猛点跑回家东西都在、不跑被追上体力 −2 丢包、点哪件扔哪件、刷新接着跑`);
  } finally { await page.close(); }
}

(async () => {
  const browser = await chromium.launch();
  try {
    await run(browser, 390, 844, 'docs/proto/loop/index.html');
    await run(browser, 320, 640, 'prototype/loop.html');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
