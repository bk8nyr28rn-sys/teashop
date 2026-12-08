import { describe, expect, it } from 'vitest';
import { CHASE, chaseLoad, chaseStep, chaseStride, startChase, type ChaseAction, type ChaseState } from '../../src/core/loop/chase';
import type { Loot } from '../../src/core/loop/state';

const items = (n: number, tre = 0): Loot[] => [
  ...Array.from({ length: n - tre }, () => ({ n: '柴' })),
  ...Array.from({ length: tre }, () => ({ n: '古玉', v: 90, tre: true as const })),
];

/** 一秒点 rate 下地跑；first 是第一步就做的事（比如扔东西） */
function run(c: ChaseState, rate: number, first: ChaseAction[] = []) {
  const log: ChaseAction[][] = [];
  let acc = 0;
  while (!c.over && c.t < 60) {
    const actions: ChaseAction[] = log.length ? [] : [...first];
    acc += rate * CHASE.step;
    if (acc >= 1) { acc -= 1; actions.push({ type: 'run' }); }
    log.push(actions);
    chaseStep(c, actions);
  }
  return log;
}

describe('天黑跑回家（12-08 定，刺激）', () => {
  it('不跑就被追上；离家越远、鬼越快', () => {
    const idle = startChase(1, 90, [], false);
    run(idle, 0);
    expect(idle.result).toBe('caught');
    expect(idle.t).toBeLessThan(3);
    expect(startChase(2, 126, [], false).goal).toBeGreaterThan(startChase(0, 51, [], false).goal);
  });

  it('背包越重步子越小，宝物算两件重；结伴步子大两成五', () => {
    expect(chaseLoad(items(4, 2))).toBe(6);
    const light = chaseStride(startChase(1, 90, items(1), false));
    const heavy = chaseStride(startChase(1, 90, items(6), false));
    expect(heavy).toBeLessThan(light);
    expect(chaseStride(startChase(1, 90, items(6), true)) / heavy).toBeCloseTo(CHASE.buddyStride, 6);
  });

  it('禁地背着 6 件（2 件宝物）一秒点 6 下跑不掉；一开头全扔了就跑掉了；扔掉的东西记着', () => {
    const greedy = startChase(2, 126, items(6, 2), false);
    run(greedy, 6);
    expect(greedy.result).toBe('caught');
    const wise = startChase(2, 126, items(6, 2), false);
    run(wise, 6, Array.from({ length: 6 }, (_, i) => ({ type: 'drop', index: 5 - i }) as ChaseAction));
    expect(wise.result).toBe('home');
    expect(wise.bag).toEqual([]);
    expect(wise.dropped).toHaveLength(6);
  });

  it('近郊宽松：背 6 件一秒点 5 下也能跑到家；一步最多算一下（手再快也有上限）', () => {
    const near = startChase(0, 51, items(6), false);
    run(near, 5);
    expect(near.result).toBe('home');
    const c = startChase(0, 51, [], false);
    chaseStep(c, [{ type: 'run' }, { type: 'run' }, { type: 'run' }]);
    expect(c.pos).toBeCloseTo(chaseStride(c), 6);
  });

  it('不用随机数：同一串点击重放出同一个结果', () => {
    const a = startChase(1, 90, items(4, 1), false);
    const log = run(a, 7, [{ type: 'drop', index: 3 }]);
    const b = startChase(1, 90, items(4, 1), false);
    for (const actions of log) chaseStep(b, actions);
    expect(b).toEqual(a);
  });
});
