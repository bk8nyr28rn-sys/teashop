import { describe, expect, it } from 'vitest';
import { manualRow, trapRow } from '../../scripts/loop-night-bot';
import { DOORS, TRAPS } from '../../src/core/loop/night-config';

// 固定种子回归。每格各跑 40 局；样机同期的 40 局另列在验收报告。
// 这些数记录当前的行为，产品调整难度时重新记录。12-01 加了连击和鬼王压轴后重新记录：
// 手慢的略难（鬼王血厚），手快的略易（连击加成），带路首夜更稳

describe('亲守五波的难度回归', () => {
  it.each([
    [1, 0, 0, 40, 40], [3, 0, 0, 32, 40], [3, 1, 1, 40, 40],
    [5, 0, 0, 5, 20], [5, 1, 1, 14, 26], [5, 2, 2, 24, 38], [5, 3, 3, 33, 40],
  ])('第 %i 天、门档 %i、%i 台弩机', (day, door, bows, wins3, wins4) => {
    expect(manualRow(day, door, bows, 3, 'smart').wins).toBe(wins3);
    expect(manualRow(day, door, bows, 4, 'smart').wins).toBe(wins4);
  });

  it('全开首夜只用剑仍是原版难度', () => {
    expect(manualRow(1, 0, 0, 4, 'sword').wins).toBe(13);
  });

  // 第三版带路首夜保证可用的起手本事，选择横扫时有一对并肩出现的恶鬼；第四版加了连击和鬼王压轴（第一晚半血）
  it.each([[1.5, 200], [2, 200], [3, 200], [4, 200]])(
    '带路首夜每秒 %i 下，固定 200 局守住 %i 局', (rate, wins) => {
      const r = manualRow(1, 0, 0, rate, 'firstNight', 200);
      expect(r.wins).toBe(wins);
      if (rate === 1.5) expect(100 * r.hpWhenWon!).toBeCloseTo(99.52, 2);
      if (rate === 2) expect(100 * r.hpWhenWon!).toBeCloseTo(100, 2);
    });
});

describe('零输入机关基线', () => {
  // 每一行按弩机数量 0 到 4 排列，每组依次为五种门。有鬼王以后（12-01），光靠机关不点很难守住第五波
  const day1 = [
    [0, 0, 0, 0, 9], [0, 0, 0, 0, 33], [0, 0, 0, 0, 40],
    [0, 0, 0, 0, 40], [0, 0, 0, 1, 40],
  ];
  const day2 = [
    [0, 0, 0, 0, 0], [0, 0, 0, 0, 0], [0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0], [0, 0, 0, 0, 7],
  ];
  it.each([1, 2, 3, 4, 5])('第 %i 天每项机关配置都跑 40 局', day => {
    for (const [door] of DOORS.entries()) {
      for (let bows = 0; bows <= TRAPS.crossbow.max; bows++) {
        expect(trapRow(day, door, bows, 0).wins).toBe(0);
        const expected = day === 1 ? day1[door]![bows] : day === 2 ? day2[door]![bows] : 0;
        expect(trapRow(day, door, bows, 1).wins).toBe(expected);
      }
    }
  });
});
