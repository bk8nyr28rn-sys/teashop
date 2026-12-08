const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');
const { wrap } = require('./lib.cjs');

(async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, offline: true });
    await page.goto(pathToFileURL(wrap('loop')).href);
    await page.getByRole('button', { name: '开始', exact: true }).click();
    await page.locator('[data-a=night]').click();
    await page.locator('[data-a=manual]').click();
    await page.locator('[data-item]').first().waitFor();
    assert.equal(await page.locator('[data-item]').count(), 1);

    // 只加速等待和出剑，实际出怪、页面挑本事和第五波结算均走游戏入口。
    for (const [wave, count] of [3, 4, 6, 7, 9].entries()) {
      if (wave === 1) {
        const before = await page.evaluate(() => {
          while (N.ghosts.length < 2) nightStep(.05);
          return N.ghosts.slice(0, 2).map(g => g.hp);
        });
        const xy = await page.evaluate(() => {
          const svg = $('nsvg'), p = svg.createSVGPoint();
          Object.assign(p, ghostCenter(N.ghosts[0]));
          const screen = p.matrixTransform(svg.getScreenCTM());
          return {x: screen.x, y: screen.y};
        });
        await page.touchscreen.tap(xy.x, xy.y);
        const after = await page.evaluate(() => N.ghosts.slice(0, 2).map(g => g.hp));
        assert.ok(after[0] < before[0] && after[1] < before[1], '一剑让两只鬼同时掉血');
      }
      const spawned = await page.evaluate(() => {
        cancelAnimationFrame(raf);
        const seen = new Map(N.ghosts.map(g => [g.id, g.type]));
        for (let i = 0; i < 1500 && !N.picking && !N.over; i++) {
          nightStep(.05);
          for (const g of N.ghosts) seen.set(g.id, g.type);
          if (N.ghosts.length) autoHit();
        }
        return [...seen.values()];
      });
      // 最后一波压轴一只鬼王（第一晚只有一半的血，剑就能打）；它吼来的也是普通鬼
      const regular = spawned.filter(t => t !== 'king');
      assert.ok(regular.every(t => t === 'evil') && (wave < 4 ? regular.length === count : regular.length >= count), '第 ' + (wave + 1) + ' 波的实际敌阵');
      assert.equal(spawned.includes('king'), wave === 4, '第五波压轴鬼王');
      if (wave < 4) {
        const offer = await page.evaluate(() => N.offer);
        assert.ok(offer.every(id => !['qi','ear','eye','lampstr'].includes(id)));
        if (wave === 0) assert.deepEqual(offer, ['sweep', 'heavy', 'rain']);
        await page.locator('#sheet .perk').first().tap();
      }
    }
    // 连着打中有连击，舞台右上角写着几连斩
    assert.ok(await page.evaluate(() => N.bestCombo) >= 10, '连击');
    assert.match(await page.locator('#ncombo').textContent(), /连斩/);
    await page.getByRole('button', { name: '天亮了', exact: true }).click();
    await page.waitForFunction(() => G.day === 2);
    const [day, kills, held] = await page.evaluate(() => [G.day, G.kills, G.held]);
    assert.deepEqual([day, held], [2, 1]);
    assert.ok(kills >= 30, '29 只普通鬼加鬼王');
    console.log('PASS 带路首夜五波实际出生 3、4、6、7、9 只普通鬼，最后压轴鬼王；挑完四次本事后自然天亮');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
