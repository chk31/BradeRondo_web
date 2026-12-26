import { describe, expect, it } from 'vitest';
import { A } from '../src/engine/actions.ts';
import { C } from '../src/engine/cards.ts';
import { HIDDEN, applyAction, legalActions, newGame, viewFor, type GameState, type PlayerState } from '../src/engine/game.ts';
import { deal, draftDone, draftPick, isSubset, newDraft } from '../src/engine/pick.ts';
import { makeRng } from '../src/engine/rng.ts';
import { randomAgent } from '../src/agents/random.ts';
import { ruleAgent } from '../src/agents/rule.ts';
import { bestDeck } from '../src/agents/deckbuild.ts';
import { encodeMask, encodeView, OBS_SIZE } from '../src/ml/encode.ts';
import { makeDecks, playGame } from '../scripts/match.ts';

const FILL = [C.slash, C.dance, C.dark, C.absolute, C.cosmos, C.miasma, C.hibiscus];

/** プレイヤー0が先攻・手番の局面を作る */
function setup(me: Partial<PlayerState>, opp: Partial<PlayerState> = {}): GameState {
  const s = newGame([FILL, FILL], 0);
  Object.assign(s.players[0], { vol: 9, ...me });
  Object.assign(s.players[1], opp);
  return s;
}
const run = (s: GameState, ...as: number[]) => { for (const a of as) applyAction(s, a); return s; };
const set = (...cards: number[]) => cards.map(card => ({ card, up: false }));
const guard = (x: number) => A.GUARD + x;
const sel = (c: number) => A.SELECT + c;

describe('準備とターン', () => {
  it('初期値：ライフ15、先攻はボルテージ1、後攻は攻撃力1と鼓動法を持つ', () => {
    const s = newGame([FILL, FILL], 0);
    expect(s.players[0]).toMatchObject({ life: 15, atk: 0, def: 0, vol: 1, hasBeat: false });
    expect(s.players[1]).toMatchObject({ life: 15, atk: 1, def: 0, vol: 0, hasBeat: true });
    run(s, A.END, A.BEAT, A.HEAT, guard(1));
    expect(s.players[1]).toMatchObject({ vol: 1, atk: 2, def: 1, hasBeat: false });
    expect(legalActions(s)).toEqual([A.END]);
  });
  it('呼吸法は1ターンに1回ずつ。加護法は加算でなく上書き', () => {
    const s = setup({ def: 5 });
    run(s, A.HEAT, guard(3));
    expect(s.players[0].def).toBe(3);
    expect(legalActions(s)).not.toContain(A.HEAT);
    expect(legalActions(s)).not.toContain(guard(1));
  });
  it('ボルテージ9でターンを迎えるとバーストでライフを失う', () => {
    const s = setup({}, { vol: 9 });
    run(s, A.END);
    expect(s.players[1]).toMatchObject({ vol: 9, life: 14 });
  });
  it('リミテッドは捨て札、それ以外は手札に戻る', () => {
    const s = setup({ hand: [C.cosmos, C.whisper], life: 5 });
    run(s, C.cosmos, C.whisper);
    expect(s.players[0].life).toBe(9);
    run(s, A.END);
    expect(s.players[0].hand).toEqual([C.cosmos]);
    expect(s.players[0].discard).toEqual([C.whisper]);
  });
  it('同名3枚や枚数違いは拒否する', () => {
    expect(() => newGame([[0, 0, 0, 1, 2, 3, 4], FILL], 0)).toThrow();
    expect(() => newGame([[0, 1], FILL], 0)).toThrow();
  });
});

describe('攻撃カード', () => {
  it('物理は攻撃力−防御力、絶対剣は防御無視', () => {
    const s = setup({ hand: [C.slash, C.absolute], atk: 5 }, { def: 3 });
    run(s, C.slash);
    expect(s.players[1].life).toBe(13);
    run(s, C.absolute);
    expect(s.players[1].life).toBe(8);
  });
  it('舞踏剣はコストがある限り1コストで繰り返せる', () => {
    const s = setup({ hand: [C.dance], atk: 1, vol: 4 });
    run(s, C.dance, A.CONFIRM, A.CONFIRM);
    expect(s.players[1].life).toBe(12);
    expect(s.phase).toBe('main');
  });
  it('闇黒剣はレスポンスされない', () => {
    const s = setup({ hand: [C.dark], atk: 2 }, { play: set(C.rutile) });
    run(s, C.dark);
    expect(s.players[1].life).toBe(13);
  });
  it('ガウラミアズマは自分も3ダメージ。先に自分が0になれば負け', () => {
    const s = setup({ hand: [C.miasma] });
    run(s, C.miasma);
    expect([s.players[0].life, s.players[1].life]).toEqual([12, 12]);
    expect(run(setup({ hand: [C.miasma], life: 3 }, { life: 1 }), C.miasma).winner).toBe(1);
  });
  it('フレアビスカスは手札0枚で6点（伏せ札は手札に数えない）', () => {
    expect(run(setup({ hand: [C.hibiscus, C.slash] }), C.hibiscus).players[1].life).toBe(12);
    expect(run(setup({ hand: [C.hibiscus, C.pearl] }), C.pearl, C.hibiscus).players[1].life).toBe(9);
  });
  it('ルピナスは半分（切り上げ）、リリィは全部', () => {
    expect(run(setup({ hand: [C.lupinus] }), C.lupinus).players[1].life).toBe(7);
    expect(run(setup({ hand: [C.lily] }), C.lily).winner).toBe(0);
  });
  it('毒はダメージを与えたときだけ付与され、毎ターン1失わせる', () => {
    const s = run(setup({ hand: [C.poison], atk: 1 }), C.poison, A.END);
    expect(s.players[1]).toMatchObject({ poison: 1, life: 13 });
    expect(s.players[0].discard).toEqual([]);
    const t = run(setup({ hand: [C.poison], atk: 1 }, { def: 1 }), C.poison, A.END);
    expect(t.players[1].poison).toBe(0);
    expect(t.players[0].discard).toEqual([C.poison]);
  });
  it('鉈：相手が3枚公開し、1枚を捨てさせる', () => {
    const s = setup({ hand: [C.hatchet], atk: 1 });
    run(s, C.hatchet, sel(C.slash), sel(C.dance));
    expect(viewFor(s, 0).revealed).toEqual([HIDDEN, HIDDEN]);
    run(s, sel(C.hibiscus));
    expect(s).toMatchObject({ phase: 'discard', actor: 0 });
    run(s, sel(C.hibiscus));
    expect(s.players[1].hand).not.toContain(C.hibiscus);
    expect(s.players[1].hand).toHaveLength(6);
    expect(s.players[1].seen[C.slash]).toBe(1);
  });
});

describe('補助カード', () => {
  it('燐光は0ダメージを1にして追加効果を起動できる', () => {
    const s = setup({ hand: [C.etude, C.poison], atk: 0 });
    run(s, C.etude, C.poison, A.GLOW_PLUS);
    expect(s.players[1]).toMatchObject({ life: 14, poison: 1 });
    expect(s.players[0]).toMatchObject({ glow: 0, discard: [C.etude] });
  });
  it('防御側も燐光でダメージを減らせる', () => {
    const s = setup({ hand: [C.cosmos] }, { glow: 1 });
    run(s, C.cosmos);
    expect(s).toMatchObject({ phase: 'glow', actor: 1 });
    run(s, A.GLOW_MINUS);
    expect(s.players[1].life).toBe(15);
  });
  it('カンタータはそのターンだけ、ロンドは永続', () => {
    const s = setup({ hand: [C.cantata, C.rondo, C.slash], atk: 1, vol: 6 });
    run(s, C.cantata, C.rondo, C.slash);
    expect(s.players[1].life).toBe(12);
    run(s, A.END);
    expect(s.players[0]).toMatchObject({ tempAtk: 0, vol: 7 });
  });
  it('牛人は次の自分のターンから攻撃力10で殴る', () => {
    const s = run(setup({ hand: [C.cadenza] }, { def: 4 }), C.cadenza, A.END);
    expect(s.players[1].life).toBe(15);
    run(s, A.END);
    expect(s.players[1].life).toBe(9);
    expect(s).toMatchObject({ turn: 0, phase: 'main' });
  });
});

describe('布石カード', () => {
  it('伏せ札は相手から見えず、使わなければ相手のターン終了時に戻る', () => {
    const s = setup({ hand: [C.pearl] });
    run(s, C.pearl, A.END);
    const v = viewFor(s, 1);
    expect(v.players[0].play).toEqual([{ card: HIDDEN, up: false }]);
    run(s, A.END);
    expect(s.players[0].hand).toEqual([C.pearl]);
  });
  it('ルチルはターン終了まで防御+3', () => {
    const s = setup({ hand: [C.slash, C.dance], atk: 4 }, { play: set(C.rutile) });
    run(s, C.slash, sel(C.rutile), C.dance, A.PASS);
    expect(s.players[1].life).toBe(13);
    run(s, A.END);
    expect(s.players[1]).toMatchObject({ tempDef: 0, discard: [C.rutile] });
  });
  it('ダイヤモンドは致死ダメージからライフ2で復活', () => {
    const s = setup({ hand: [C.lily] }, { play: set(C.diamond) });
    run(s, C.lily, sel(C.diamond));
    expect(s.players[1].life).toBe(2);
    expect(s.winner).toBeNull();
  });
  it('パール：払えば通り、払わない・払えないなら無効', () => {
    const mk = (vol: number) => run(setup({ hand: [C.lupinus], vol }, { play: set(C.pearl) }), C.lupinus, sel(C.pearl));
    expect(run(mk(5), A.CONFIRM).players[1].life).toBe(7);
    expect(run(mk(5), A.PASS).players[1].life).toBe(15);
    expect(mk(4)).toMatchObject({ phase: 'main', players: [{}, { life: 15 }] });
  });
  it('アゲート：攻撃は通るが、同名カードが以後使えず舞踏剣の再使用もできない', () => {
    const s = setup({ hand: [C.dance, C.dance], atk: 2 }, { play: set(C.agate) });
    run(s, C.dance, sel(C.agate));
    expect(s.players[1].life).toBe(13);
    expect(s.phase).toBe('main');
    expect(s.players[0].sealed).toEqual([C.dance]);
    expect(legalActions(s)).not.toContain(C.dance);
    run(s, A.END);
    expect(s.players[0].hand).toEqual([C.dance]);
    expect(s.players[1].discard).toEqual([]);
  });
  it('アゲートで牛人を封印すると場から消える', () => {
    const s = setup({ bulls: 1 }, { def: 9, hand: [C.agate], vol: 5 });
    run(s, A.END, C.agate, A.END, sel(C.agate));
    expect(s.players[0]).toMatchObject({ bulls: 0, sealed: [C.cadenza] });
  });
});

describe('カード選び', () => {
  it('15枚ずつ配り、選んだ7枚は配られた中に収まる', () => {
    const [a, b] = deal(makeRng(3));
    expect([a.length, b.length]).toEqual([15, 15]);
    expect(isSubset(bestDeck(a), a)).toBe(true);
  });
  it('ドラフトは各10枚取る', () => {
    let d = newDraft(makeRng(4));
    const all = [...d.packs[0], ...d.packs[1]].sort();
    while (!draftDone(d)) d = draftPick(d, [d.packs[0][0], d.packs[1][0]]);
    expect(d.picks.map(p => p.length)).toEqual([10, 10]);
    expect([...d.picks[0], ...d.picks[1]].sort()).toEqual(all);
  });
});

describe('通し対戦', () => {
  it('ランダム対戦400回が必ず決着し、カード総数と数値範囲・情報の秘匿が保たれる', async () => {
    const rng = makeRng(7);
    const ag = [randomAgent(rng), randomAgent(rng)] as [ReturnType<typeof randomAgent>, ReturnType<typeof randomAgent>];
    for (let g = 0; g < 400; g++) {
      const s = await playGame(ag, await makeDecks('random', ag, rng), (g % 2) as 0 | 1, (v, legal, a) => {
        expect(legal).toContain(a);
        const [p, o] = [v.players[v.me], v.players[1 - v.me]];
        if (o.hand.some(c => c !== HIDDEN) || o.play.some(c => !c.up && c.card !== HIDDEN)) throw new Error('非公開情報が見えている');
        for (const [x, y] of [[p, o], [o, p]]) {
          const n = x.hand.length + x.play.length + x.discard.length + x.glow + x.bulls + x.sealed.length + y.poison + y.sealed.length;
          if (n !== 7) throw new Error(`カード枚数が${n}枚`);
          if (x.life < 0 || x.life > 15 || x.atk > 9 || x.def > 9 || x.vol > 9) throw new Error('数値が範囲外');
        }
        const obs = encodeView(v);
        if (obs.length !== OBS_SIZE || !obs.every(Number.isFinite)) throw new Error('観測ベクトルが不正');
      });
      expect(s.winner).not.toBeNull();
    }
  });
  it('ルールベースCPUはランダムに大きく勝ち越す', async () => {
    const rng = makeRng(8);
    const ag = [ruleAgent(rng), randomAgent(rng)] as [ReturnType<typeof ruleAgent>, ReturnType<typeof randomAgent>];
    let w = 0;
    for (let g = 0; g < 40; g++) if ((await playGame(ag, await makeDecks('random', ag, rng), (g % 2) as 0 | 1)).winner === 0) w++;
    expect(w).toBeGreaterThan(32);
  });
  it('マスクは合法手だけ1になる', () => {
    const s = newGame([FILL, FILL], 0);
    const m = encodeMask(legalActions(s));
    expect([...m].flatMap((x, i) => (x ? [i] : []))).toEqual([...legalActions(s)].sort((a, b) => a - b));
  });
});
