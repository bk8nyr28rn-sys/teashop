// 世界还是武侠（12-01 定）：玩家自己能捏现代、奇幻的样子；电脑随机生成的路人、鬼、NPC 只用武侠的部件和正常肤色
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');
const { ROOT } = require('./lib.cjs');

const check = `(() => {
  const bad = (l) => Object.entries(NOT_IN_WORLD).some(([k, vs]) => vs.includes(l[k]));
  let hits = 0;
  for (let i = 0; i < 3000; i++) if (bad(GEN(i))) hits++;
  return { hits, playerCanPick: OPT.top.some(([k]) => k === 'hoodie') && OPT.head.some(([k]) => k === 'phones') };
})()`;

(async () => {
  const browser = await chromium.launch();
  try {
    for (const [entry, gen] of [
      ['docs/proto/loop/index.html', 'randomLook()'], ['prototype/loop.html', 'randomLook()'],
      ['docs/proto/coop/index.html', 'lookFromSeed(i + 1).look'], ['prototype/coop.html', 'lookFromSeed(i + 1).look'],
    ]) {
      const page = await browser.newPage();
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      await page.goto(pathToFileURL(path.join(ROOT, entry)).href);
      const r = await page.evaluate(check.replace('GEN(i)', gen.replace('i + 1', '(i + 1)')).replace('GEN', gen));
      assert.equal(r.hits, 0, `${entry} 随机生成了现代或奇幻的样子`);
      assert.equal(r.playerCanPick, true, '玩家自己仍然能选连帽衫、耳机');
      assert.deepEqual(errors, []);
      await page.close();
    }
    console.log('PASS 电脑随机生成的人（样机、一起守夜，网页版和离线版）只用武侠的部件和正常肤色；玩家自己仍能选新衣服');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
