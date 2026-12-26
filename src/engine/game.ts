/**
 * Blade Rondo ルールエンジン。
 * - DOM・乱数・時刻に依存しない。同じ初期状態と行動列からは必ず同じ結果になる。
 * - プレイヤーの選択が必要になるたびに止まり、`actor` の行動を `applyAction` で受け取って進む。
 */
import { A } from './actions.ts';
import { C, CARDS, N_CARDS, deckError, isAttack, isResponse } from './cards.ts';

export const MAX_LIFE = 15;
export const MAX_PARAM = 9;
/** 非公開カードを表すID（PlayerView でのみ現れる） */
export const HIDDEN = -1;

export type Phase =
  | 'main'     // 手番プレイヤーの行動
  | 'respond'  // 防御側が布石を表にするか
  | 'pearl'    // 攻撃側がパールに1コスト支払うか
  | 'glow'     // 燐光を使うか
  | 'reveal'   // 鉈：防御側が公開する手札を選ぶ
  | 'discard'  // 鉈：攻撃側が捨てさせるカードを選ぶ
  | 'repeat'   // 舞踏剣を再使用するか
  | 'over';

export interface PlayedCard { card: number; up: boolean }

export interface PlayerState {
  life: number;
  atk: number;
  def: number;
  vol: number;
  hand: number[];
  play: PlayedCard[];
  discard: number[];
  /** 自分に付与・召喚されているもの（セットエリア） */
  poison: number;
  glow: number;
  bulls: number;
  sealed: number[];
  /** このターンの状態 */
  spent: number;
  extraCost: number;
  tempAtk: number;
  tempDef: number;
  heatUsed: boolean;
  guardUsed: boolean;
  hasBeat: boolean;
  /** 相手に知られている所持枚数（カード種類ごと） */
  seen: number[];
}

export interface Attack {
  card: number;
  /** 牛人による攻撃か */
  bull: boolean;
  nullified: boolean;
  diamond: boolean;
  agates: number;
  /** 燐光で増減中のダメージ */
  dmg: number;
  /** 'cost' = 代償で攻撃側が受けるダメージ, 'hit' = 攻撃が防御側に与えるダメージ */
  stage: 'cost' | 'hit';
}

export interface GameState {
  players: [PlayerState, PlayerState];
  /** 手番プレイヤー */
  turn: 0 | 1;
  first: 0 | 1;
  turnNo: number;
  phase: Phase;
  /** 次に選択するプレイヤー */
  actor: 0 | 1;
  attack: Attack | null;
  /** 鉈で公開中のカード（防御側の手札に残ったまま） */
  revealed: number[];
  /** ターン開始時にまだ攻撃していない牛人の数 */
  pendingBulls: number;
  winner: 0 | 1 | null;
}

/** 一方のプレイヤーから見える情報だけを残した状態。相手の手札・伏せ札は HIDDEN になる。 */
export type PlayerView = GameState & { me: 0 | 1 };

export type Emit = (text: string, player: 0 | 1) => void;

const other = (p: 0 | 1): 0 | 1 => (p === 0 ? 1 : 0);

function newPlayer(deck: readonly number[], second: boolean): PlayerState {
  return {
    life: MAX_LIFE, atk: second ? 1 : 0, def: 0, vol: 0,
    hand: [...deck].sort((a, b) => a - b), play: [], discard: [],
    poison: 0, glow: 0, bulls: 0, sealed: [],
    spent: 0, extraCost: 0, tempAtk: 0, tempDef: 0, heatUsed: false, guardUsed: false, hasBeat: second,
    seen: new Array<number>(N_CARDS).fill(0),
  };
}

export function newGame(decks: readonly [readonly number[], readonly number[]], first: 0 | 1, emit?: Emit): GameState {
  for (const d of decks) {
    const e = deckError(d);
    if (e) throw new Error(e);
  }
  const s: GameState = {
    players: [newPlayer(decks[0], first !== 0), newPlayer(decks[1], first !== 1)],
    turn: first, first, turnNo: 0, phase: 'main', actor: first, attack: null, revealed: [], pendingBulls: 0, winner: null,
  };
  startTurn(s, first, emit);
  return s;
}

function clonePlayer(p: PlayerState): PlayerState {
  return {
    ...p, hand: p.hand.slice(), play: p.play.map(x => ({ card: x.card, up: x.up })), discard: p.discard.slice(),
    sealed: p.sealed.slice(), seen: p.seen.slice(),
  };
}

export function cloneState<T extends GameState>(s: T): T {
  return {
    ...s, players: [clonePlayer(s.players[0]), clonePlayer(s.players[1])],
    attack: s.attack ? { ...s.attack } : null, revealed: s.revealed.slice(),
  };
}

export function viewFor(s: GameState, me: 0 | 1): PlayerView {
  const v = cloneState(s);
  const opp = v.players[other(me)];
  opp.hand = opp.hand.map(() => HIDDEN);
  for (const c of opp.play) if (!c.up) c.card = HIDDEN;
  // 選んでいる途中の公開カードは、3枚揃うまで相手に見せない
  if (v.phase === 'reveal' && v.actor !== me) v.revealed = v.revealed.map(() => HIDDEN);
  return { ...v, me };
}

/** このターンにまだ使えるコスト */
export const costLeft = (p: PlayerState) => p.vol + p.extraCost - p.spent;

/** 燐光を適用する前の攻撃ダメージ */
export function baseDamage(s: GameState): number {
  const at = s.players[s.turn];
  const df = s.players[other(s.turn)];
  const { card, bull } = s.attack!;
  const defense = df.def + df.tempDef;
  if (bull) return Math.max(0, 10 - defense);
  switch (card) {
    case C.cosmos: return 1;
    case C.miasma: return 3;
    case C.hibiscus: return at.hand.length === 0 ? 6 : 3;
    case C.lupinus: return Math.ceil(df.life / 2);
    case C.lily: return df.life;
    case C.absolute: return at.atk + at.tempAtk;
    default: return Math.max(0, at.atk + at.tempAtk - defense);
  }
}

// ---------------------------------------------------------------- 合法手

const uniq = (xs: number[]) => [...new Set(xs)].sort((a, b) => a - b);

export function legalActions(s: GameState): number[] {
  const p = s.players[s.actor];
  switch (s.phase) {
    case 'main': {
      const left = costLeft(p);
      const out = uniq(p.hand).filter(id => id >= 0 && CARDS[id].cost <= left && !p.sealed.includes(id)).map(id => A.PLAY + id);
      if (!p.heatUsed && left >= 1) out.push(A.HEAT);
      if (p.hasBeat) out.push(A.BEAT);
      out.push(A.END);
      if (!p.guardUsed) for (let x = 1; x <= Math.min(MAX_PARAM, left); x++) out.push(A.GUARD + x);
      return out;
    }
    case 'respond':
      return [A.PASS, ...uniq(p.play.filter(c => !c.up && c.card >= 0).map(c => c.card)).map(id => A.SELECT + id)];
    case 'pearl':
    case 'repeat':
      return [A.PASS, A.CONFIRM];
    case 'glow':
      return s.attack!.dmg > 0 ? [A.PASS, A.GLOW_PLUS, A.GLOW_MINUS] : [A.PASS, A.GLOW_PLUS];
    case 'reveal': {
      const rest = p.hand.slice();
      for (const id of s.revealed) rest.splice(rest.indexOf(id), 1);
      return uniq(rest.filter(id => id >= 0)).map(id => A.SELECT + id);
    }
    case 'discard':
      return uniq(s.revealed).map(id => A.SELECT + id);
    case 'over':
      return [];
  }
}

// ---------------------------------------------------------------- 進行

/** 行動を適用し、次の選択が必要になるところまで進める（s を直接書き換える）。 */
export function applyAction(s: GameState, a: number, emit?: Emit): void {
  if (!legalActions(s).includes(a)) throw new Error(`不正な行動です: ${a} (phase=${s.phase})`);
  const p = s.players[s.actor];
  switch (s.phase) {
    case 'main': return mainAction(s, a, emit);
    case 'respond': return a === A.PASS ? hit(s, emit) : respond(s, a - A.SELECT, emit);
    case 'pearl':
      if (a === A.CONFIRM) {
        p.spent++;
        emit?.('1コスト支払い、パールの無効化を防いだ', s.actor);
        return askResponse(s, emit);
      }
      return nullify(s, emit);
    case 'glow': {
      if (a === A.PASS) return s.actor === s.turn ? askGlow(s, other(s.turn), emit) : dealDamage(s, emit);
      const d = a === A.GLOW_PLUS ? 1 : -1;
      p.glow--;
      p.discard.push(C.etude);
      s.attack!.dmg += d;
      emit?.(`〈燐光〉でダメージを${d > 0 ? '+1' : '-1'}した（${s.attack!.dmg}）`, s.actor);
      return askGlow(s, s.actor, emit);
    }
    case 'reveal':
      s.revealed.push(a - A.SELECT);
      return askReveal(s, emit);
    case 'discard': {
      const v = s.players[other(s.turn)];
      const id = a - A.SELECT;
      v.hand.splice(v.hand.indexOf(id), 1);
      v.discard.push(id);
      s.revealed = [];
      emit?.(`相手の${CARDS[id].name}を捨て札にした`, s.turn);
      return afterAttack(s, emit);
    }
    case 'repeat':
      if (a === A.CONFIRM) {
        p.spent++;
        emit?.('舞踏剣を1コストで再使用', s.actor);
        return beginAttack(s, C.dance, false, emit);
      }
      return endAttack(s, emit);
  }
}

function gameOver(s: GameState, loser: 0 | 1, emit?: Emit): void {
  s.winner = other(loser);
  s.phase = 'over';
  s.attack = null;
  s.revealed = [];
  emit?.('ライフが0になった', loser);
}

function gainVoltage(p: PlayerState, who: 0 | 1, emit?: Emit): void {
  if (p.vol < MAX_PARAM) {
    p.vol++;
  } else {
    p.life = Math.max(0, p.life - 1);
    emit?.('バースト！ ライフを1失った', who);
  }
}

function startTurn(s: GameState, who: 0 | 1, emit?: Emit): void {
  s.turn = s.actor = who;
  s.turnNo++;
  s.phase = 'main';
  const p = s.players[who];
  emit?.(`── ターン${s.turnNo} ──`, who);
  gainVoltage(p, who, emit);
  if (p.life === 0) return gameOver(s, who, emit);
  if (p.poison > 0) {
    p.life = Math.max(0, p.life - p.poison);
    emit?.(`〈毒〉でライフを${p.poison}失った`, who);
    if (p.life === 0) return gameOver(s, who, emit);
  }
  s.pendingBulls = p.bulls;
  nextBullOrMain(s, emit);
}

function nextBullOrMain(s: GameState, emit?: Emit): void {
  if (s.pendingBulls > 0) {
    s.pendingBulls--;
    emit?.('〈牛人〉の牛豪腕（攻撃力10）', s.turn);
    return beginAttack(s, C.cadenza, true, emit);
  }
  s.phase = 'main';
  s.actor = s.turn;
}

/** 相手に見えている同名カードの同時最大枚数を記録する */
function noteSeen(s: GameState, who: 0 | 1, id: number, alsoRevealed = 0): void {
  const p = s.players[who];
  const same = (x: number) => x === id;
  const visible = p.discard.filter(same).length + p.play.filter(c => c.up && c.card === id).length
    + p.sealed.filter(same).length
    + (id === C.etude ? p.glow : 0) + (id === C.cadenza ? p.bulls : 0)
    + (id === C.poison ? s.players[other(who)].poison : 0)
    + (id === C.agate ? s.players[other(who)].sealed.length : 0) + alsoRevealed;
  p.seen[id] = Math.max(p.seen[id], visible);
}

function mainAction(s: GameState, a: number, emit?: Emit): void {
  const me = s.turn;
  const p = s.players[me];
  if (a === A.END) return endTurn(s, emit);
  if (a === A.HEAT) {
    p.spent++;
    p.heatUsed = true;
    p.atk = Math.min(MAX_PARAM, p.atk + 1);
    emit?.(`加熱法：攻撃力${p.atk}`, me);
    return;
  }
  if (a === A.BEAT) {
    p.hasBeat = false;
    p.extraCost++;
    emit?.('鼓動法：このターン使えるコスト+1', me);
    return;
  }
  if (a >= N_CARDS) {
    const x = a - A.GUARD;
    p.spent += x;
    p.guardUsed = true;
    p.def = x;
    emit?.(`加護法：防御力${x}`, me);
    return;
  }
  const id = a - A.PLAY;
  p.spent += CARDS[id].cost;
  p.hand.splice(p.hand.indexOf(id), 1);
  if (isResponse(id)) {
    p.play.push({ card: id, up: false });
    emit?.('カードを1枚伏せた', me);
    return;
  }
  p.play.push({ card: id, up: true });
  noteSeen(s, me, id);
  emit?.(`${CARDS[id].name}を使用`, me);
  if (isAttack(id)) return beginAttack(s, id, false, emit);
  switch (id) {
    case C.etude:
      p.play.pop();
      p.glow++;
      break;
    case C.whisper:
      p.life = Math.min(MAX_LIFE, p.life + 4);
      break;
    case C.cantata:
      p.tempAtk += 2;
      break;
    case C.rondo:
      gainVoltage(p, me, emit);
      if (p.life === 0) return gameOver(s, me, emit);
      break;
    case C.cadenza:
      p.play.pop();
      p.bulls++;
      break;
  }
}

function beginAttack(s: GameState, card: number, bull: boolean, emit?: Emit): void {
  s.attack = { card, bull, nullified: false, diamond: false, agates: 0, dmg: 0, stage: 'hit' };
  if (card === C.miasma) {
    s.attack.stage = 'cost';
    s.attack.dmg = 3;
    return askGlow(s, s.turn, emit);
  }
  askResponse(s, emit);
}

function askResponse(s: GameState, emit?: Emit): void {
  const d = other(s.turn);
  const canRespond = s.attack!.card !== C.dark && s.players[d].play.some(c => !c.up);
  if (!canRespond) return hit(s, emit);
  s.phase = 'respond';
  s.actor = d;
}

function respond(s: GameState, id: number, emit?: Emit): void {
  const d = s.actor;
  const p = s.players[d];
  const at = s.attack!;
  p.play.find(c => !c.up && c.card === id)!.up = true;
  noteSeen(s, d, id);
  emit?.(`レスポンス：${CARDS[id].name}`, d);
  switch (id) {
    case C.diamond: at.diamond = true; break;
    case C.rutile: p.tempDef += 3; break;
    case C.agate: at.agates++; break;
    case C.pearl:
      if (costLeft(s.players[s.turn]) < 1) return nullify(s, emit);
      s.phase = 'pearl';
      s.actor = s.turn;
      return;
  }
  askResponse(s, emit);
}

function nullify(s: GameState, emit?: Emit): void {
  s.attack!.nullified = true;
  emit?.('攻撃は無効化された', s.turn);
  afterAttack(s, emit);
}

function hit(s: GameState, emit?: Emit): void {
  s.attack!.stage = 'hit';
  s.attack!.dmg = baseDamage(s);
  askGlow(s, s.turn, emit);
}

function askGlow(s: GameState, who: 0 | 1, emit?: Emit): void {
  if (s.players[who].glow > 0) {
    s.phase = 'glow';
    s.actor = who;
    return;
  }
  if (who === s.turn) return askGlow(s, other(s.turn), emit);
  dealDamage(s, emit);
}

function dealDamage(s: GameState, emit?: Emit): void {
  const at = s.attack!;
  const target = at.stage === 'cost' ? s.turn : other(s.turn);
  const v = s.players[target];
  v.life = Math.max(0, v.life - at.dmg);
  emit?.(at.stage === 'cost' ? `代償で${at.dmg}ダメージを受けた` : `${at.dmg}ダメージを受けた`, target);
  if (at.stage === 'cost') {
    if (v.life === 0) return gameOver(s, target, emit);
    return askResponse(s, emit);
  }
  if (v.life === 0 && !at.diamond) return gameOver(s, target, emit);
  // 「追加」は1ダメージ以上を与えたときだけ処理する
  if (at.dmg > 0 && !at.bull) {
    if (at.card === C.poison) {
      const me = s.players[s.turn];
      me.play.splice(me.play.findIndex(c => c.up && c.card === C.poison), 1);
      v.poison++;
      emit?.('〈毒〉を付与された', target);
    } else if (at.card === C.hatchet && v.hand.length > 0) {
      return askReveal(s, emit);
    }
  }
  afterAttack(s, emit);
}

function askReveal(s: GameState, emit?: Emit): void {
  const d = other(s.turn);
  const v = s.players[d];
  if (v.hand.length <= 3) s.revealed = v.hand.slice();
  if (s.revealed.length < Math.min(3, v.hand.length)) {
    s.phase = 'reveal';
    s.actor = d;
    return;
  }
  for (const id of new Set(s.revealed)) {
    if (id >= 0) noteSeen(s, d, id, s.revealed.filter(x => x === id).length);
  }
  emit?.(`手札を公開：${s.revealed.map(id => CARDS[id]?.name ?? '？').join('、')}`, d);
  s.phase = 'discard';
  s.actor = s.turn;
}

function afterAttack(s: GameState, emit?: Emit): void {
  const at = s.attack!;
  const d = other(s.turn);
  const me = s.players[s.turn];
  const v = s.players[d];
  if (v.life === 0) {
    v.life = 2; // ここに来るのはダイヤモンドを使ったときだけ
    emit?.('ダイヤモンドの効果でライフ2で復活した', d);
  }
  if (at.agates > 0) {
    // 攻撃カード（牛人ならカデンツァ）をアゲートの下へ移す
    if (at.bull) {
      me.bulls--;
    } else {
      const i = me.play.findIndex(c => c.up && c.card === at.card);
      if (i >= 0) me.play.splice(i, 1);
      else if (at.card === C.poison) v.poison--;
    }
    me.sealed.push(at.card);
    v.play.splice(v.play.findIndex(c => c.up && c.card === C.agate), 1);
    emit?.(`${CARDS[at.card].name}が〈封印〉された`, s.turn);
  } else if (at.card === C.dance && !at.nullified && costLeft(me) >= 1) {
    s.phase = 'repeat';
    s.actor = s.turn;
    return;
  }
  endAttack(s, emit);
}

function endAttack(s: GameState, emit?: Emit): void {
  s.attack = null;
  nextBullOrMain(s, emit);
}

function endTurn(s: GameState, emit?: Emit): void {
  const p = s.players[s.turn];
  const o = s.players[other(s.turn)];
  const keep: PlayedCard[] = [];
  for (const c of p.play) {
    if (!c.up) keep.push(c);
    else if (CARDS[c.card].limited) p.discard.push(c.card);
    else p.hand.push(c.card);
  }
  p.play = keep;
  // 相手が前のターンに伏せた布石：使ったものは捨て札、残りは手札に戻る
  for (const c of o.play) (c.up ? o.discard : o.hand).push(c.card);
  o.play = [];
  for (const q of [p, o]) {
    q.hand.sort((a, b) => a - b);
    q.spent = q.extraCost = q.tempAtk = q.tempDef = 0;
    q.heatUsed = q.guardUsed = false;
  }
  startTurn(s, other(s.turn), emit);
}
