import type { Loot } from './state';

/**
 * 天黑跑回家（12-08 定，刺激）：天黑了还在野外，鬼从后面追。猛点「跑」往家跑，背包越重跑得越慢；
 * 可以边跑边扔东西（扔掉的留在原地）。跑到家就逃掉了；被追上照旧：体力 −2、包里的东西丢掉（结伴丢一半）。
 * 按固定步长走、不用随机数：同一串点击重放出同一个结果（以后服务器能核对）。页面直接用这一份，不另写
 */
export const CHASE = {
  step: 0.05,
  /** 离家多远：基础 + 每分钟路程 */
  base: 60, perMinute: 0.6,
  /** 鬼一开始在身后多远 */
  headStart: 28,
  /** 点一下跑多远；背包每件让步子小一点，宝物算两件重；结伴步子大两成五 */
  stride: 3.2, weight: 0.08, treasureWeight: 2, buddyStride: 1.25,
  /** 鬼的速度（近郊、山林、禁地），越追越快 */
  ghostSpeed: [10, 13, 16] as readonly number[], accel: 0.6,
  /** 一步最多算几下（手再快也有上限） */
  maxRunsPerStep: 1,
} as const;

export type ChaseAction = { type: 'run' } | { type: 'drop'; index: number };

export interface ChaseState {
  t: number;
  pos: number;
  ghost: number;
  goal: number;
  ring: number;
  buddy: boolean;
  bag: Loot[];
  dropped: Loot[];
  over: boolean;
  result: 'home' | 'caught' | null;
}

export function chaseLoad(bag: readonly Loot[]): number {
  return bag.reduce((sum, item) => sum + (item.tre ? CHASE.treasureWeight : 1), 0);
}

/** 现在点一下能跑多远 */
export function chaseStride(c: Pick<ChaseState, 'bag' | 'buddy'>): number {
  return CHASE.stride * (c.buddy ? CHASE.buddyStride : 1) / (1 + CHASE.weight * chaseLoad(c.bag));
}

export function chaseGhostSpeed(c: Pick<ChaseState, 'ring' | 't'>): number {
  return (CHASE.ghostSpeed[c.ring] ?? CHASE.ghostSpeed[CHASE.ghostSpeed.length - 1]!) + CHASE.accel * c.t;
}

export function startChase(ring: number, walkMinutes: number, bag: readonly Loot[], buddy: boolean): ChaseState {
  return {
    t: 0, pos: 0, ghost: -CHASE.headStart, goal: CHASE.base + CHASE.perMinute * walkMinutes,
    ring, buddy, bag: bag.map(item => ({ ...item })), dropped: [], over: false, result: null,
  };
}

/** 推进一步。同一步里的操作按顺序：扔东西随时可以，「跑」一步最多算 maxRunsPerStep 下 */
export function chaseStep(c: ChaseState, actions: readonly ChaseAction[] = []): ChaseState {
  if (c.over) return c;
  let runs = 0;
  for (const action of actions) {
    if (action.type === 'drop') {
      if (Number.isInteger(action.index) && c.bag[action.index]) c.dropped.push(...c.bag.splice(action.index, 1));
    } else if (runs < CHASE.maxRunsPerStep) {
      runs++;
      c.pos += chaseStride(c);
    }
  }
  c.t += CHASE.step;
  c.ghost += chaseGhostSpeed(c) * CHASE.step;
  if (c.pos >= c.goal) { c.over = true; c.result = 'home'; }
  else if (c.ghost >= c.pos) { c.over = true; c.result = 'caught'; }
  return c;
}
