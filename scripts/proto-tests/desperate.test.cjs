// 拼了（12-08 定）：门血掉到两成以下冒出红色按钮，点一件宝物砸掉，鬼全震退；一夜一次；砸掉的刷新也回不来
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
  try {
    await page.goto(pathToFileURL(path.join(ROOT, entry)).href);
    await page.getByRole('button', { name: '开始', exact: true }).click();
    await page.evaluate(async () => {
      Object.assign(G, { day: 3, guideOff: true, allFeatures: true, time: CFG.dusk,
        treasures: [{ n: '古玉', v: 90 }, { n: '夜明珠', v: 140 }], personalTreasures: [{ n: '玉佩', v: 30 }] });
      await save(); render();
    });
    await page.locator('[data-a=night]').click();
    await page.locator('[data-a=manual]').click();
    await page.locator('#nsvg').waitFor();
    // 先让鬼走近；门血还高时没有「拼了」
    await page.evaluate(() => { cancelAnimationFrame(raf); for (let i = 0; i < 160; i++) nightStep(.05); });
    assert.equal(await page.locator('.desperate').count(), 0);
    await page.evaluate(() => { N.door = N.doorMax * 0.15; nightStep(.05); });
    const buttons = await page.locator('[data-smash]').allInnerTexts();
    // 最便宜的在前；自己身上的写明「自己的」
    assert.deepEqual(buttons.map(t => t.split('\n')[0]), ['砸玉佩', '砸古玉', '砸夜明珠']);
    assert.match(buttons[0], /自己的/);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'page overflow');
    await page.locator('#scene').screenshot({ path: path.join(OUT, `desperate-${width}.png`) });
    const before = await page.evaluate(() => N.ghosts.map(g => [g.id, g.y, g.hp, g.max]));
    assert.ok(before.length > 0, '场上有鬼');
    await page.locator('[data-smash]', { hasText: '砸古玉' }).click();
    const after = await page.evaluate(() => Object.fromEntries(N.ghosts.map(g => [g.id, [g.y, g.hp]])));
    for (const [id, y, hp, max] of before) {
      if (!after[id]) continue; // 被震散了
      assert.equal(after[id][0], Math.max(96, y - 160), '往后震退');
      assert.equal(Math.round(hp - after[id][1]), Math.round(max * 0.35), '各掉三成五的血');
    }
    assert.deepEqual(await page.evaluate(() => [G.treasures.map(t => t.n), G.personalTreasures.map(t => t.n), N.desperateUsed]), [['夜明珠'], ['玉佩'], true]);
    assert.equal(await page.locator('.desperate').count(), 0);
    // 一夜只能拼一次
    await page.evaluate(() => { N.door = N.doorMax * 0.1; nightStep(.05); });
    assert.equal(await page.locator('.desperate').count(), 0);
    // 砸掉的刷新也回不来
    await page.reload();
    assert.deepEqual(await page.evaluate(() => G.treasures.map(t => t.n)), ['夜明珠']);
    assert.deepEqual(errors, []);
    console.log(`PASS ${width}×${height} 门血两成以下才冒出拼了、最便宜的在前、砸了鬼全震退掉三成五的血、一夜一次、刷新也回不来`);
  } finally { await page.close(); }
}

(async () => {
  const browser = await chromium.launch();
  try {
    await run(browser, 390, 844, 'docs/proto/loop/index.html');
    await run(browser, 320, 640, 'prototype/loop.html');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
