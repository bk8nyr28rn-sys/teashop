// 禁地「再挖一铲」（12-08 定）：只在禁地；一铲一件，越挖宝物越多、出事越多；一天五铲；挖深了惹出来的更凶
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
  const sheet = () => page.locator('#sheet:not([hidden]) .card');
  try {
    await page.goto(pathToFileURL(path.join(ROOT, entry)).href);
    await page.getByRole('button', { name: '开始', exact: true }).click();
    // 第 3 天，人在古墓
    await page.evaluate(async () => {
      Object.assign(G, { day: 3, guideOff: true, allFeatures: true, phase: 'map', time: CFG.dayStart, bag: [] });
      fieldToday(); G.at = SPOTS.findIndex(sp => sp.name === '古墓'); G.target = null;
      await save(); render();
    });
    const dig = page.locator('[data-a=dig]');
    assert.match(await dig.innerText(), /再挖一铲 · 第 1 铲[\s\S]*挖出宝物 35%[\s\S]*出事 22%/);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'page overflow');
    await page.locator('#panel').screenshot({ path: path.join(OUT, `dig-${width}.png`) });
    // 这一铲：挖出宝物、没出事
    await page.evaluate(() => { const r = [0.01, 0, 0.99]; Math.random = () => r.length ? r.shift() : 0.99; });
    const time = await page.evaluate(() => G.time);
    await dig.click();
    assert.deepEqual(await page.evaluate(() => [G.bag.length, G.bag[0].tre, G.field.digs[G.at], G.time]), [1, true, 1, time + 20]);
    assert.match(await dig.innerText(), /第 2 铲[\s\S]*阴气 ●○○○○/);
    // 第 2 铲出事：惹出来的东西更凶
    await page.evaluate(() => { const r = [0.99, 0.5, 0.01, 0]; Math.random = () => r.length ? r.shift() : 0.5; });
    await dig.click();
    await sheet().waitFor();
    assert.match(await sheet().innerText(), /挖到第 2 铲，惊动了/);
    const odds = await sheet().locator('button').first().innerText();
    assert.match(odds, /打（成功率 3[0-9]%）/);
    await page.locator('#sheet button', { hasText: '跑' }).click();
    await page.locator('#sheet button', { hasText: '知道了' }).click();
    assert.equal(await page.evaluate(() => G.field.digDanger), 0);
    // 挖满五铲就到底了
    await page.evaluate(() => { G.field.digs[G.at] = 5; render(); });
    assert.match(await dig.innerText(), /今天挖到底了/);
    assert.equal(await dig.isDisabled(), true);
    // 近郊没有再挖一铲
    await page.evaluate(() => { G.at = SPOTS.findIndex(sp => sp.ring === 0); render(); });
    assert.equal(await dig.count(), 0);
    assert.deepEqual(errors, []);
    console.log(`PASS ${width}×${height} 禁地再挖一铲：写明第几铲、宝物和出事的机会；挖出宝物；出事更凶；五铲到底；近郊没有`);
  } finally { await page.close(); }
}

(async () => {
  const browser = await chromium.launch();
  try {
    await run(browser, 390, 844, 'docs/proto/loop/index.html');
    await run(browser, 320, 640, 'prototype/loop.html');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
