import { describe, expect, it } from 'vitest';
import {
  applyNightAction, canDesperate, comboMult, ghostAt, ghostCenter, helpCandidates, nearestGhost, nightStep, perkAvailable, revealed, startNight, startWave, tapMult, waveCounts,
} from '../../src/core/loop/night.js';
import type { NightAction, NightGhost, NightState } from '../../src/core/loop/night.js';
import { COMBO, DESPERATE, DOORS, GHOSTS, KING, MULT, NIGHT, PERKS, type GhostType, type PerkId } from '../../src/core/loop/night-config.js';
import { AGE_FX, balanceAge } from '../../src/core/loop/base.js';
import { fight, inputs, newTrial, STEP_LIMIT, type Replay } from '../../scripts/loop-night-bot.js';

const setup = { day: 3, door: 1, bows: 0, trial: 2 };
const make = () => newTrial(setup);
const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

// 由真实出生的鬼构造边界场景。远处保留一个未到时间的真实出生记录，避免检查效果时切到选牌。
function encounter(n = make()) {
  while (!n.ghosts.length) nightStep(n);
  const base = n.ghosts[0]!;
  n.ghosts = [];
  n.spawns = [{ at: 999, wave: n.wave, type: 'evil' }];
  function add(type: GhostType, overrides: Partial<NightGhost> = {}) {
    const g: NightGhost = { ...base, type, id: 100 + n.ghosts.length, hp: 100, max: 100, x: 180,
      y: 345, k: 1, ox: 0, tx: 180, ty: 424, speed: 0, hit: GHOSTS[type].hit, state: 'walk', flash: 0, ...overrides };
    n.ghosts.push(g);
    return g;
  }
  return { n, add };
}

function choose(n: NightState, id: PerkId) {
  n.picking = true;
  n.offer = [id];
  applyNightAction(n, { type: 'perk', id });
}
function hit(n: NightState, g: NightGhost) { applyNightAction(n, { type: 'hit', id: g.id }); }

describe('五波、目标和动作', () => {
  it('五波按天和波数开放四种鬼，越往后越多', () => {
    expect(Array.from({ length: 5 }, (_, w) => waveCounts(1, w))).toEqual([
      { evil: 3, fly: 0, shade: 0, armor: 0 }, { evil: 4, fly: 1, shade: 0, armor: 0 },
      { evil: 5, fly: 1, shade: 0, armor: 0 }, { evil: 6, fly: 2, shade: 1, armor: 0 },
      { evil: 7, fly: 2, shade: 1, armor: 1 },
    ]);
    expect(waveCounts(5, 4)).toEqual({ evil: 8, fly: 3, shade: 3, armor: 2 });
    expect(waveCounts(3, 2).armor).toBe(1);
    expect(waveCounts(2, 0).shade).toBe(1);
  });

  it('只有本世首日、工具未开放的亲守用教学敌阵，护家神仍按第五天出鬼', () => {
    const firstNight = [3, 4, 6, 7, 9];
    for (const day of [1, 2, 3, 4, 5]) {
      const { house, person } = inputs({ day, door: 0, bows: 0 });
      for (const advancedItems of [false, true]) for (const guardian of [false, true]) {
        const night = startNight(house, person, { seed: 8, advancedItems, guardian });
        for (const [wave, evil] of firstNight.entries()) {
          if (wave > 0) { night.picking = true; startWave(night, wave); }
          const counts = { evil: 0, fly: 0, shade: 0, armor: 0 };
          // 第五波最后压轴一只鬼王，另外数
          const kings = night.spawns.filter(spawn => spawn.type === 'king').length;
          expect(kings).toBe(wave === 4 ? 1 : 0);
          for (const spawn of night.spawns) if (spawn.type !== 'king') counts[spawn.type]++;
          const expected = day === 1 && !advancedItems && !guardian
            ? { evil, fly: 0, shade: 0, armor: 0 } : waveCounts(guardian ? 5 : day, wave);
          expect(counts).toEqual(expected);
        }
      }
    }
  });

  it('版本 1 的首夜快照接着打时保留原来的混合鬼群', () => {
    const n = newTrial({ ...setup, day: 1 }, false);
    n.ruleVersion = 1;
    n.picking = true;
    startWave(n, 1);
    expect(n.spawns.filter(g => g.type === 'fly')).toHaveLength(1);
  });

  it('新版首夜只推荐能用的本事，旧版战斗快照沿用原候选', () => {
    const n = newTrial({ ...setup, day: 1 }, false);
    for (const id of ['ear', 'eye', 'qi'] as const) expect(perkAvailable(n, id)).toBe(false);
    n.ruleVersion = 2;
    for (const id of ['ear', 'eye', 'qi'] as const) expect(perkAvailable(n, id)).toBe(true);
    const later = make();
    expect(perkAvailable(later, 'qi')).toBe(true);
    expect(perkAvailable(later, 'ear')).toBe(true);
  });

  it('第一波在 1.5 秒开始并均匀排队，移动速度和血量按鬼种及天数计算', () => {
    const n = newTrial({ ...setup, day: 5 });
    expect(n.spawns.map(s => s.at)).toEqual(n.spawns.map((_, i) => 1.5 + i * 3.5 / n.spawns.length));
    for (let i = 0; i < 29; i++) nightStep(n);
    expect(n.ghosts).toHaveLength(0);
    nightStep(n);
    const g = n.ghosts[0]!;
    expect(g.max).toBeCloseTo(GHOSTS[g.type].hp * 1.8);
    expect(g.speed).toBeGreaterThanOrEqual(GHOSTS[g.type].speed * 0.85);
    expect(g.speed).toBeLessThanOrEqual(GHOSTS[g.type].speed * 1.15);
    const y = g.y;
    nightStep(n);
    expect(g.y - y).toBeCloseTo(g.speed * 0.05);
    n.ghosts = [];
    n.spawns = [];
    nightStep(n);
    applyNightAction(n, { type: 'perk', id: n.offer[0]! });
    while (!n.ghosts.length) nightStep(n);
    expect(n.ghosts[0]!.max).toBeCloseTo(GHOSTS[n.ghosts[0]!.type].hp * 1.8 * 1.06);
  });

  it('点坐标按最近中心判定，空处不耗攻击随机；空格可只选可见的最近目标', () => {
    const { n, add } = encounter();
    const a = add('evil', { x: 120, y: 220 }), b = add('fly', { x: 180, y: 230, ox: 10 });
    const shade = add('shade', { x: 260, y: 400 });
    expect(ghostAt(n, 190, 186)).toBe(b);
    expect(ghostAt(n, 226, 186)).toBeNull();
    expect(nearestGhost(n)).toBe(b);
    expect(nearestGhost(n, false)).toBe(shade);
    const rng = n.rngState;
    applyNightAction(n, { type: 'hitAt', x: 0, y: 0 });
    expect(n.rngState).toBe(rng);
    applyNightAction(n, { type: 'hitAt', ...ghostCenter(a) });
    expect(a.hp).toBeLessThan(a.max);
    expect(b.hp).toBe(b.max);
  });

  it('剑、弓、灯对每种鬼的基础倍率，重手 / 剑气 / 穿云箭按样机叠加', () => {
    const { n, add } = encounter();
    const kinds: GhostType[] = ['evil', 'fly', 'shade', 'armor'];
    const gs = kinds.map(t => add(t));
    const expected = [[1.5, 0.3, 1, 0.5], [0.9, 2, 0.9, 0.5], [0.6, 0.6, 1.5, 0.4]];
    for (const [i, item] of (['sword', 'bow', 'lamp'] as const).entries()) {
      applyNightAction(n, { type: 'item', item });
      expect(gs.map(g => tapMult(n, g))).toEqual(expected[i]);
      expect(kinds.map(k => MULT[item][k])).toEqual(expected[i]);
    }
    n.pk = { heavy: 2, qi: 1, pierce: 2 };
    applyNightAction(n, { type: 'item', item: 'bow' });
    expect(tapMult(n, gs[3]!)).toBeCloseTo(0.9 * 2.2 * 1.8);
    applyNightAction(n, { type: 'item', item: 'sword' });
    expect(tapMult(n, gs[1]!)).toBeCloseTo(1.3 * 1.8);
  });

  it('门口/半路/手中灯有不同显形边界，听声半伤后短暂显形', () => {
    const { n, add } = encounter();
    const g = add('shade');
    hit(n, g);
    expect(g.hp).toBe(100);
    n.pk.ear = 1;
    hit(n, g);
    expect(g.hp).toBe(95);
    expect(revealed(n, g)).toBeTruthy();
    for (let i = 0; i < 6; i++) nightStep(n);
    expect(revealed(n, g)).toBeFalsy();
    for (const [item, trap, eye, lampstr, y] of [
      ['lamp', 0, 0, 0, 150], ['sword', 1, 0, 0, 330], ['sword', 0, 1, 0, 240], ['sword', 0, 0, 1, 330],
    ] as const) {
      n.item = item; n.traps.lamp = trap; n.pk = { eye, lampstr }; g.y = y;
      expect(revealed(n, g)).toBeFalsy();
      g.y++;
      expect(revealed(n, g)).toBeTruthy();
    }
  });
});

describe('本事、机关和帮手', () => {
  it('三张不同的合法本事，停住战斗直到选牌；非堆叠、门血、带路和机关分别过滤', () => {
    const n = make();
    n.spawns = [];
    nightStep(n);
    expect(n.picking).toBe(true);
    expect(new Set(n.offer).size).toBe(3);
    expect(n.offer.every(id => perkAvailable(n, id))).toBe(true);
    const time = n.t;
    nightStep(n);
    applyNightAction(n, { type: 'perk', id: 'fix' });
    expect(n.picking).toBe(true);
    expect(n.t).toBe(time);
    const pick = n.offer[0]!;
    applyNightAction(n, { type: 'perk', id: pick });
    expect(n.pk[pick]).toBe(1);
    expect(n.wave).toBe(1);
    const limited = newTrial(setup, false);
    for (const id of ['pierce', 'burn', 'lampstr', 'bowplus', 'bowfast'] as const) expect(perkAvailable(limited, id)).toBe(false);
    applyNightAction(limited, { type: 'item', item: 'lamp' });
    expect(limited.item).toBe('sword');
    const fresh = make();
    expect(perkAvailable(fresh, 'bowfast')).toBe(false);
    fresh.traps.lamp = 1;
    expect(perkAvailable(fresh, 'lampstr')).toBe(false);
    expect(perkAvailable(fresh, 'fix')).toBe(false);
    fresh.door = fresh.doorMax * 0.8;
    expect(perkAvailable(fresh, 'fix')).toBe(true);
    for (const id of Object.keys(PERKS) as PerkId[]) {
      const init = newTrial({ ...setup, bows: 1 });
      init.door /= 2; init.pk[id] = 1;
      expect(perkAvailable(init, id), id).toBe(PERKS[id].stack);
    }
  });

  it('修门立刻加四成且不超上限；没有弩时连弩借一台，连弩叠加不会再送', () => {
    const n = make();
    n.door = 10;
    choose(n, 'fix');
    expect(n.door).toBeCloseTo(10 + 0.4 * n.doorMax);
    n.door = 0.79 * n.doorMax;
    choose(n, 'fix');
    expect(n.door).toBe(n.doorMax);
    choose(n, 'bowplus'); choose(n, 'bowplus');
    expect(n.bows).toHaveLength(1);
    expect(n.pk.bowplus).toBe(2);
  });

  it('祖传双弩首日照射；射程 y>150 且要可见，铁甲照扣 12，弩机各选离自己最近的目标', () => {
    const { n, add } = encounter(newTrial({ ...setup, day: 1, bows: 2 }, false));
    expect(n.bows).toHaveLength(2);
    const a = add('armor', { x: 40, y: 345, tx: 40, state: 'bash' });
    const b = add('evil', { x: 320, y: 345, tx: 320, state: 'bash' });
    const hidden = add('shade', { x: 40, y: 410, state: 'bash' });
    const far = add('fly', { x: 320, y: 150, state: 'bash' });
    n.bows.forEach(bow => { bow.cd = 0; });
    nightStep(n);
    expect([a.hp, b.hp, hidden.hp, far.hp]).toEqual([88, 88, 100, 100]);
    expect(n.bows.map(bow => bow.cd)).toEqual([1.4, 1.4]);
  });

  it('连弩多射目标，快弩每层冷却折半，最低 0.35 秒；找不到目标 0.2 秒再看', () => {
    const { n, add } = encounter(newTrial({ ...setup, bows: 1 }));
    const bow = n.bows[0]!;
    bow.cd = 0;
    nightStep(n);
    expect(bow.cd).toBe(0.2);
    const gs = [add('armor'), add('evil'), add('fly')];
    n.pk = { bowplus: 2, bowfast: 1 };
    bow.cd = 0; nightStep(n);
    expect(gs.map(g => g.hp)).toEqual([88, 88, 88]);
    expect(bow.cd).toBe(0.7);
    n.pk.bowfast = 4;
    bow.cd = 0; nightStep(n);
    expect(bow.cd).toBe(0.35);
  });

  it('镇宅符、定身符和护家神仅在 y>300 叠乘；到门后每秒攻击、按天与门栓减伤', () => {
    const { house, person } = inputs(setup);
    house.traps.talisman = 2;
    const { n, add } = encounter(startNight(house, person, { seed: 20, guardian: true }));
    const g = add('armor', { y: 300, speed: 100 });
    n.pk = { slow: 2, bolt: 2 };
    nightStep(n);
    expect(g.y).toBe(305);
    nightStep(n);
    expect(g.y - 305).toBeCloseTo(5 * 0.72 ** 2 * 0.7 ** 2 * 0.65);
    g.y = g.ty - 0.01;
    nightStep(n);
    expect(g.state).toBe('bash');
    g.bashT = 0.05;
    nightStep(n);
    const remaining = n.doorMax - 11 * (1 + 0.12 * 4) * 0.7 ** 2;
    expect(n.door).toBeCloseTo(remaining);
    for (let i = 0; i < 19; i++) nightStep(n);
    expect(n.door).toBeCloseTo(remaining);
    nightStep(n);
    expect(n.door).toBeLessThan(remaining);
  });

  it('横扫给近处可见的旁鬼一半伤害；剑雨第五杀触发且可连锁，不给被动击杀的 2 文', () => {
    const { n, add } = encounter();
    n.pk = { sweep: 1 };
    const a = add('evil', { x: 100 }), near = add('fly', { x: 169 }), far = add('evil', { x: 170 }), hidden = add('shade', { x: 100 });
    hit(n, a);
    expect([a.hp, near.hp, far.hp, hidden.hp]).toEqual([84, 92, 100, 100]);
    n.pk = { rain: 1, soul: 2, coins: 2 };
    n.door = n.doorMax - 15; n.rainCount = 4; a.hp = 1; hidden.hp = 10;
    hit(n, a);
    expect(n.kills).toBe(2);
    expect(n.coins).toBe(14);
    expect(n.door).toBe(n.doorMax - 3);
    expect(near.hp).toBe(77);
    expect(n.rainCount).toBe(1);
  });

  it('灯光烧鬼每半秒按层数扣血，仅作用于光圈中的鬼，手里换成剑便不烧', () => {
    const { n, add } = encounter();
    n.item = 'lamp'; n.pk = { burn: 2 }; n.burnT = 0.46;
    const close = add('shade', { y: 300, x: 140, state: 'bash' });
    const outside = add('evil', { y: 200, x: 360, state: 'bash' });
    nightStep(n);
    expect([close.hp, outside.hp]).toEqual([95, 100]);
    expect(n.burnT).toBe(0);
    n.item = 'sword'; n.burnT = 0.49;
    nightStep(n);
    expect(close.hp).toBe(95);
  });

  it('会心按层每次增加 25%，封顶 75%，伤害三倍；满血/受伤/重伤、年龄与护家神改变点伤', () => {
    for (const [day, hp, guardian, expected] of [
      [1, 3, false, 12], [3, 3, false, 15], [3, 2, false, 13], [3, 1, false, 9],
      [5, 3, false, 13], [5, 1, true, 15],
    ] as const) {
      const { house, person } = inputs({ ...setup, day });
      person.hp = hp; person.power = guardian ? 0.6 : 1;
      const { n, add } = encounter(startNight(house, person, { seed: 90, guardian }));
      const g = add('evil');
      hit(n, g);
      expect(100 - g.hp).toBe(expected);
    }
    const { n, add } = encounter();
    const g = add('evil', { hp: 50000 });
    const count = (stack: number) => {
      n.pk.crit = stack; n.rngState = 50;
      let crits = 0;
      for (let i = 0; i < 300; i++) {
        const before = g.hp;
        n.combo = 0;
        hit(n, g);
        const dmg = before - g.hp;
        expect([16, 47]).toContain(dmg);
        if (dmg === 47) crits++;
      }
      return crits;
    };
    const once = count(1), twice = count(2), thrice = count(3);
    expect(once).toBeGreaterThan(40); expect(once).toBeLessThan(110);
    expect(twice).toBeGreaterThan(once); expect(thrice).toBeGreaterThan(twice);
    expect(count(4)).toBe(thrice);
  });

  it('配偶和头两个后人按各自间隔攻击最近可见目标；护家神那夜配偶缺席', () => {
    const { house, person } = inputs(setup);
    const options = { seed: 19, spouse: true, childPowers: [1, 1.3, 9] };
    const { n, add } = encounter(startNight(house, person, options));
    expect(n.fam.map(({ dmg, rate }) => [dmg, rate])).toEqual([[6, 0.8], [4, 1.2], [5, 1.2]]);
    const near = add('evil', { y: 360 }), far = add('evil', { y: 200 }), hidden = add('shade', { y: 405 });
    n.fam.forEach(f => { f.cd = 0; });
    nightStep(n);
    expect([near.hp, far.hp, hidden.hp]).toEqual([85, 100, 100]);
    expect(n.fam.map(f => f.cd)).toEqual([0.8, 1.2, 1.2]);
    const guardian = startNight(house, person, { ...options, guardian: true });
    expect(guardian.d).toBe(5);
    expect(guardian.fam.map(f => f.dmg)).toEqual([4, 5]);
  });

  it('交情满 40 才能喊，取最高交情邻居，18 秒内一晚一次，帮手击杀不加手打纸钱', () => {
    const { house, person } = inputs(setup);
    person.friends.wang = 39;
    const noHelp = startNight(house, person, { seed: 1 });
    applyNightAction(noHelp, { type: 'help' });
    expect(noHelp.ally).toBeNull();
    person.friends.wang = 40; person.friends.li = 99;
    const gated = startNight(house, person, { seed: 1, helpEnabled: false });
    applyNightAction(gated, { type: 'help' });
    expect(gated.ally).toBeNull();
    const { n, add } = encounter(startNight(house, person, { seed: 1 }));
    applyNightAction(n, { type: 'help' });
    expect(n.ally).toMatchObject({ id: 'li', t: 18, cd: 0.4 });
    const g = add('armor', { hp: 12 });
    for (let i = 0; i < 9; i++) nightStep(n);
    expect(n.ghosts).not.toContain(g); expect(n.coins).toBe(0);
    expect(n.ally!.cd).toBeCloseTo(0.45, 1);
    for (let i = 0; i < 360; i++) nightStep(n);
    expect(n.ally).toBeNull();
    applyNightAction(n, { type: 'help' });
    expect(n.ally).toBeNull();
    n.spawns = []; n.wave = 4; nightStep(n);
    expect(n.result?.friendship).toEqual({ li: 1 });
    expect(person.friends.li).toBe(99);
  });

  it('喊谁自己挑：交情够的邻居和同族的人都能喊，族人不用交情、也不涨交情；一晚还是只能喊一次', () => {
    const { house, person } = inputs(setup);
    person.friends.wang = 40; person.friends.li = 10;
    const n = startNight(house, person, { seed: 1, kin: ['life-7', 'life-9'] });
    expect(helpCandidates(n)).toEqual(['wang', 'life-7', 'life-9']);
    // 交情不够的邻居挑不了
    applyNightAction(n, { type: 'help', id: 'li' });
    expect(n.ally).toBeNull();
    applyNightAction(n, { type: 'help', id: 'life-9' });
    expect(n).toMatchObject({ helper: 'life-9', ally: { id: 'life-9', t: 18 } });
    expect(helpCandidates(n)).toEqual([]);
    applyNightAction(n, { type: 'help', id: 'wang' });
    expect(n.ally!.id).toBe('life-9');
    expect(n.friendship).toEqual({});
    // 没有交情够的邻居，不挑就喊第一个族人；单机不给族人，和原来一样
    person.friends.wang = 0;
    const solo = startNight(house, person, { seed: 1, kin: ['life-7'] });
    applyNightAction(solo, { type: 'help' });
    expect(solo.helper).toBe('life-7');
    const alone = startNight(house, person, { seed: 1 });
    applyNightAction(alone, { type: 'help' });
    expect(alone.ally).toBeNull();
  });
});

describe('结算和回放', () => {
  it.each([false, true])('赢 / 输的收据只算差额，重走输入不重复扣家产（护家神 %s）', guardian => {
    for (const win of [false, true]) {
      const { house, person } = inputs(setup);
      const family = { ...house, chest: 109, treasures: [{ n: '玉', v: 32 }, { n: '珠', v: 80 }], store: { wood: 3 } };
      person.purse = 53;
      const before = copy([family, person]);
      const n = startNight(family, person, { seed: 7, guardian });
      n.wave = 4; n.spawns = []; n.door = win ? 8 : 0; n.coins = 24; n.kills = 6;
      nightStep(n);
      expect(n.result).toMatchObject({ won: win, door: win ? 8 : 0, doorMax: DOORS[1]!.hp, coins: 24, kills: 6,
        held: Number(!guardian && win), broken: Number(!guardian && !win), earnedMoney: win ? 24 : 0,
        creditedKills: win ? 6 : 0,
        purseLost: win ? 0 : Math.floor(53 * n.lootPlan.purseTenths / 10),
        chestLost: win ? 0 : Math.floor(109 * n.lootPlan.chestTenths / 10) });
      expect(n.result!.lostMoney).toBe(n.result!.purseLost + n.result!.chestLost);
      if (win) expect(n.result?.lostTreasure).toBeNull();
      else expect(n.result?.lostTreasure).toEqual(family.treasures[n.result!.lostTreasureIndex!]);
      const finish = copy(n);
      nightStep(n, [{ type: 'help' }, { type: 'item', item: 'bow' }]);
      expect(n).toEqual(finish);
      expect([family, person]).toEqual(before);
    }
  });

  it('同种子同输入重放全状态；波中 JSON 读回后动作记录、钱和战果一致；换脸仍得同一收据', () => {
    const sample = { ...setup, day: 5, door: 3, bows: 3, trial: 2 };
    const n = newTrial(sample);
    const log: Replay = [];
    const expected = fight(n, sample.trial, 4, 'smart', log);
    expect(n.result?.won).toBe(true);
    expect(expected.perks).toBe(4);
    function replay(cosmeticSeed?: number, restore = false) {
      let state = newTrial(sample, true, cosmeticSeed), cursor = 0, restored = false;
      for (let step = 1; step <= expected.steps; step++) {
        if (!state.picking) nightStep(state);
        if (log[cursor]?.step === step) {
          for (const action of log[cursor++]!.actions) applyNightAction(state, action);
        }
        if (restore && !restored && state.wave === 2 && state.ghosts.length >= 2) {
          state = copy(state);
          restored = true;
        }
      }
      expect(cursor).toBe(log.length);
      expect(restored).toBe(restore);
      return state;
    }
    expect(replay()).toEqual(n);
    expect(replay(undefined, true)).toEqual(n);
    const differentFaces = replay(987654);
    expect(differentFaces).not.toEqual(n);
    expect(differentFaces.result).toEqual(n.result);
    expect(expected.steps).toBeLessThan(STEP_LIMIT);
  });
});

describe('两个人一起打（11-28 定，爽度优先）', () => {
  it('援兵中途进来：下一波起鬼变多 1.5 倍；护家神的夜不来援兵；最多一个', () => {
    const { house, person } = inputs(setup);
    const solo = startNight(house, person, { seed: 4 });
    const duo = startNight(house, person, { seed: 4 });
    applyNightAction(duo, { type: 'join', by: 'kin-1', item: 'bow', power: 1.1 });
    applyNightAction(duo, { type: 'join', by: 'kin-2' });
    expect(duo.guests).toEqual([{ id: 'kin-1', item: 'bow', power: 1.1, hp: 3, d: 3 }]);
    // 这一波已经开始了，不变；下一波才变多
    expect(duo.spawns.length).toBe(solo.spawns.length);
    for (const n of [solo, duo]) { n.ghosts = []; n.spawns = []; nightStep(n); }
    expect(duo.picking).toBe(true);
    applyNightAction(duo, { type: 'perk', id: duo.offer[0]! });
    applyNightAction(duo, { type: 'perk', id: duo.offer[1]!, by: 'kin-1' });
    applyNightAction(solo, { type: 'perk', id: solo.offer[0]! });
    const counts = (n: NightState) => n.spawns.reduce((m, s) => ({ ...m, [s.type]: (m[s.type] ?? 0) + 1 }), {} as Record<string, number>);
    const a = counts(solo), b = counts(duo);
    for (const type of Object.keys(a)) expect(b[type]).toBe(Math.round(a[type]! * 1.5));
    const guard = startNight(house, person, { seed: 4, guardian: true });
    applyNightAction(guard, { type: 'join', by: 'kin-1' });
    expect(guard.guests ?? []).toEqual([]);
  });

  it('守住一波两个人各挑一个本事，都挑完才开下一波；不能叠的本事不能两个人都挑', () => {
    const { house, person } = inputs(setup);
    const n = startNight(house, person, { seed: 4 });
    applyNightAction(n, { type: 'join', by: 'kin-1' });
    n.ghosts = []; n.spawns = []; nightStep(n);
    const [first, second] = n.offer;
    applyNightAction(n, { type: 'perk', id: first! });
    expect(n.picking).toBe(true);
    // 主人挑过了，不能再挑；没进来的人挑不了
    applyNightAction(n, { type: 'perk', id: second! });
    applyNightAction(n, { type: 'perk', id: second!, by: 'stranger' });
    expect(n.wave).toBe(0);
    if (!PERKS[first!].stack) {
      applyNightAction(n, { type: 'perk', id: first!, by: 'kin-1' });
      expect(n.picking).toBe(true);
    }
    applyNightAction(n, { type: 'perk', id: second!, by: 'kin-1' });
    expect(n.wave).toBe(1);
    expect(n.pk[first!]).toBe(1);
    expect(n.pk[second!]).toBe(1);
  });

  it('援兵点鬼用他自己的家伙和强弱；援兵拿着灯，隐身鬼也现形', () => {
    const { house, person } = inputs(setup);
    const { n, add } = encounter(startNight(house, person, { seed: 4 }));
    const shade = add('shade', { y: 300 });
    expect(revealed(n, shade)).toBe(false);
    applyNightAction(n, { type: 'join', by: 'kin-1', item: 'lamp', power: 1 });
    expect(revealed(n, shade)).toBe(true);
    const evil = add('evil');
    applyNightAction(n, { type: 'item', item: 'sword', by: 'kin-1' });
    expect(n.item).toBe('sword');
    applyNightAction(n, { type: 'hit', id: evil.id, by: 'kin-1' });
    const byGuest = 100 - evil.hp;
    // 没进来的人点的不算
    applyNightAction(n, { type: 'hit', id: evil.id, by: 'stranger' });
    expect(100 - evil.hp).toBe(byGuest);
    expect(byGuest).toBe(Math.round(NIGHT.tap * 1.5 * AGE_FX[balanceAge(3)].dmg));
  });

  it('同一份记录重放两遍结果一样（服务器靠这个核对两个人一起打的夜）', () => {
    const { house, person } = inputs(setup);
    const run = () => {
      const n = startNight(house, person, { seed: 9 });
      for (let call = 0; call < 8000 && !n.over; call++) {
        const actions: NightAction[] = [];
        if (call === 40) actions.push({ type: 'join', by: 'kin-1', item: 'bow' });
        if (n.picking) {
          actions.push({ type: 'perk', id: n.offer[0]! });
          if (n.pickers?.includes('kin-1')) actions.push({ type: 'perk', id: n.offer.find(id => id !== n.offer[0] || PERKS[id].stack) ?? n.offer[1]!, by: 'kin-1' });
        } else {
          const g = nearestGhost(n, false);
          if (g) actions.push({ type: 'hit', id: g.id }, { type: 'hit', id: g.id, by: 'kin-1' });
        }
        nightStep(n, actions);
      }
      return n.result;
    };
    const a = run();
    expect(a).not.toBeNull();
    expect(run()).toEqual(a);
  });
});

describe('连击和合击（12-01 定，爽度）', () => {
  it('连着打中往上数，每满 5 连伤害 +8%，最多 +40%；隔太久从 1 数起；点空、点看不见的鬼就断', () => {
    expect([0, 4, 5, 10, 25, 99].map(comboMult)).toEqual([1, 1, 1.08, 1.16, 1.4, 1.4]);
    const { house, person } = inputs(setup);
    const { n, add } = encounter(startNight(house, person, { seed: 4 }));
    const g = add('evil', { hp: 50000 });
    const damage = () => { const before = g.hp; applyNightAction(n, { type: 'hit', id: g.id }); return before - g.hp; };
    const first = damage();
    for (let i = 0; i < 3; i++) damage();
    expect(n.combo).toBe(4);
    expect(damage()).toBe(Math.round(first * 1.08));
    n.t += COMBO.window + 0.01;
    damage();
    expect(n.combo).toBe(1);
    damage();
    applyNightAction(n, { type: 'hitAt', x: 5, y: 5 });
    expect(n.combo).toBe(0);
    expect(n.bestCombo).toBe(5);
  });

  it('一起打：两个人半秒内打中同一只鬼是合击，伤害翻倍；一个人连点不算', () => {
    const { house, person } = inputs(setup);
    const { n, add } = encounter(startNight(house, person, { seed: 4 }));
    applyNightAction(n, { type: 'join', by: 'kin-1', item: 'sword', power: person.power, hp: person.hp, day: person.day });
    const g = add('evil', { hp: 50000 });
    const damage = (by?: string) => { const before = g.hp; applyNightAction(n, { type: 'hit', id: g.id, ...(by ? { by } : {}) }); return before - g.hp; };
    const solo = damage();
    expect(damage()).toBe(solo);
    expect(n.joints ?? 0).toBe(0);
    expect(damage('kin-1')).toBe(Math.round(solo * 2));
    expect(n.joints).toBe(1);
    n.t += COMBO.jointWindow + 0.01;
    expect(damage()).toBe(solo);
  });
});

describe('鬼王压轴（12-01 定，刺激 + 爽）', () => {
  /** 直接跳到第五波，鬼一出来就清掉，只留鬼王 */
  function lastWave(options: Partial<Parameters<typeof startNight>[2]> = {}, day = 3) {
    const { house, person } = inputs({ ...setup, day });
    const n = startNight(house, person, { seed: 4, ...options });
    n.wave = 3; n.picking = true;
    startWave(n, 4);
    expect(n.wave).toBe(4);
    return n;
  }

  it('第五波的鬼出完再过一会儿鬼王登场：个子大、名字带「鬼王」；别的波没有', () => {
    const n = lastWave();
    const king = n.spawns.at(-1)!;
    expect(king.type).toBe('king');
    expect(king.at).toBeCloseTo(n.spawns.at(-2)!.at + KING.delay, 0);
    for (let i = 0; i < 400 && !n.ghosts.some(g => g.type === 'king'); i++) nightStep(n);
    const g = n.ghosts.find(g => g.type === 'king')!;
    expect(g).toMatchObject({ big: KING.size });
    expect(g.name).toMatch(/^鬼王·/);
    expect(g.max).toBeCloseTo(GHOSTS.king.hp * (1 + NIGHT.hpPerDay * 2) * (1 + NIGHT.hpPerWave * 4), 6);
  });

  it('活着每 6 秒吼来一只恶鬼；打散它多 20 文', () => {
    const n = lastWave();
    for (let i = 0; i < 400 && !n.ghosts.some(g => g.type === 'king'); i++) nightStep(n);
    n.ghosts = n.ghosts.filter(g => g.type === 'king');
    n.spawns = [];
    const king = n.ghosts[0]!;
    king.speed = 0;
    // 数一数过了几步冒出第一只、第二只（浮点累减，允许差两步）
    const until = (count: number) => {
      let i = 0;
      while (n.ghosts.filter(g => g.type === 'evil').length < count && i < 400) { nightStep(n); i++; }
      return i;
    };
    expect(Math.abs(until(1) - KING.summonFirst / NIGHT.step)).toBeLessThanOrEqual(2);
    expect(Math.abs(until(2) - KING.summonEvery / NIGHT.step)).toBeLessThanOrEqual(2);
    const coins = n.coins;
    king.hp = 1;
    applyNightAction(n, { type: 'hit', id: king.id });
    expect(n.coins - coins).toBe(NIGHT.weapon.playerCoins + KING.bounty);
  });

  it('规则版本 3 以前打到一半的夜：没有鬼王，也不算连击（服务器重放旧记录结果不变）', () => {
    const { house, person } = inputs(setup);
    const n = startNight(house, person, { seed: 4 });
    n.ruleVersion = 3;
    n.wave = 3; n.picking = true;
    startWave(n, 4);
    expect(n.spawns.some(sp => sp.type === 'king')).toBe(false);
    const { add } = encounter(n);
    const g = add('evil', { hp: 50000 });
    const hits = Array.from({ length: 12 }, () => { const before = g.hp; applyNightAction(n, { type: 'hit', id: g.id }); return before - g.hp; });
    expect(new Set(hits).size).toBe(1);
  });

  it('带路的第一晚鬼王只有一半的血；一起打时多一半', () => {
    const plain = lastWave({}, 1), guided = lastWave({ advancedItems: false }, 1);
    const duo = lastWave({}, 1);
    applyNightAction(duo, { type: 'join', by: 'kin-1' });
    for (const n of [plain, guided, duo]) for (let i = 0; i < 400 && !n.ghosts.some(g => g.type === 'king'); i++) nightStep(n);
    const hp = (n: NightState) => n.ghosts.find(g => g.type === 'king')!.max;
    expect(hp(guided) / hp(plain)).toBeCloseTo(KING.firstNight, 6);
    expect(hp(duo) / hp(plain)).toBeCloseTo(KING.coop, 6);
  });
});

describe('拼了（12-08 定，刺激）', () => {
  function brink(options: Partial<Parameters<typeof startNight>[2]> = {}) {
    const { house, person } = inputs(setup);
    house.treasures = [{ n: '古玉', v: 90 }, { n: '青铜剑', v: 110 }];
    const { n, add } = encounter(startNight(house, person, { seed: 4, ...options }));
    const near = add('evil', { y: 400, hp: 100, max: 100 });
    const king = add('armor', { y: 380, hp: 300, max: 300 });
    return { n, near, king };
  }

  it('门血到两成以下才能拼；砸一件：全场的鬼往后退一大截、各掉三成五的血；一夜一次', () => {
    const { n, near, king } = brink();
    expect(canDesperate(n)).toBe(false);
    applyNightAction(n, { type: 'desperate', index: 0 });
    expect(n.sacrificed ?? null).toBeNull();
    n.door = n.doorMax * DESPERATE.below;
    expect(canDesperate(n)).toBe(true);
    applyNightAction(n, { type: 'desperate', index: 1 });
    expect(n.sacrificed).toEqual({ n: '青铜剑', v: 110, from: 'shelf' });
    expect(n.treasures).toEqual([{ n: '古玉', v: 90 }]);
    expect(near.y).toBe(400 - DESPERATE.push);
    expect([100 - near.hp, 300 - king.hp]).toEqual([35, 105]);
    expect(canDesperate(n)).toBe(false);
    applyNightAction(n, { type: 'desperate', index: 0 });
    expect(n.relics).toEqual([{ n: '古玉', v: 90, from: 'shelf' }]);
  });

  it('只能砸给了的那些（房里还住着别的真人时只给自己的）；援兵、护家神、旧版本的夜都不能拼', () => {
    const own = brink({ relics: [{ n: '玉佩', v: 30, from: 'own' }] });
    own.n.door = 1;
    applyNightAction(own.n, { type: 'desperate', index: 0 });
    expect(own.n.sacrificed).toEqual({ n: '玉佩', v: 30, from: 'own' });
    expect(own.n.treasures).toHaveLength(2);
    const guest = brink();
    guest.n.door = 1;
    applyNightAction(guest.n, { type: 'join', by: 'kin-1' });
    applyNightAction(guest.n, { type: 'desperate', index: 0, by: 'kin-1' } as NightAction);
    expect(guest.n.desperateUsed ?? false).toBe(false);
    const guard = brink({ guardian: true });
    guard.n.door = 1;
    expect(canDesperate(guard.n)).toBe(false);
    const old = brink();
    old.n.door = 1; old.n.ruleVersion = 3;
    expect(canDesperate(old.n)).toBe(false);
  });

  it('砸掉的家里宝物，门破了也不会再被抢一次；结果里记着砸了哪件', () => {
    const { n } = brink();
    n.lootPlan = { ...n.lootPlan, treasureIndex: 0, treasure: { n: '古玉', v: 90 } };
    n.door = 1;
    applyNightAction(n, { type: 'desperate', index: 0 });
    n.ghosts = []; n.spawns = []; n.door = 0;
    nightStep(n);
    expect(n.result).toMatchObject({ won: false, lostTreasure: null, sacrificed: { n: '古玉', v: 90, from: 'shelf' } });
  });
});
