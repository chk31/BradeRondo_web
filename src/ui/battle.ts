/** 対戦画面。0番が人間、1番が CPU。 */
import type { Agent } from '../agents/types.ts';
import { A, describeAction } from '../engine/actions.ts';
import { C, CARDS, isAttack, isResponse } from '../engine/cards.ts';
import {
  applyAction, baseDamage, cloneState, costLeft, legalActions, newGame, viewFor, type GameState, type PlayerState,
} from '../engine/game.ts';
import { cardBack, cardHtml, esc, show } from './dom.ts';

const ME = 0, CPU = 1;
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));

export interface BattleOpts {
  agent: Agent;
  decks: [number[], number[]];
  first: 0 | 1;
  exit: () => void;
  again: () => void;
}

export async function runBattle(o: BattleOpts): Promise<void> {
  const log: { p: number; t: string }[] = [];
  const emit = (t: string, p: 0 | 1) => { log.push({ p, t }); };
  const s = newGame(o.decks, o.first, emit);
  let alive = true;
  let selected: number | null = null;
  let error = '';
  let choose: ((a: number) => void) | null = null;

  const leave = () => {
    if (s.phase !== 'over' && !error && !confirm('対戦をやめて戻りますか？')) return;
    alive = false;
    o.exit();
  };
  const draw = () => {
    if (!alive) return;
    show(render(s, log, selected, !!choose, o.agent.name, error), {
      exit: leave,
      again: () => { alive = false; o.again(); },
      pick: v => { selected = selected === +v ? null : +v; draw(); },
      act: v => { const f = choose; choose = null; selected = null; f?.(+v); },
    });
    const l = document.querySelector('.log ol');
    if (l) l.scrollTop = l.scrollHeight;
  };

  draw();
  while (alive && s.phase !== 'over') {
    let a: number;
    if (s.actor === ME) {
      a = await new Promise<number>(r => { choose = r; draw(); });
    } else {
      try {
        [a] = await Promise.all([o.agent.act(viewFor(s, CPU), legalActions(s)), wait(s.phase === 'main' ? 750 : 450)]);
      } catch (e) {
        error = `CPUの実行に失敗しました：${(e as Error).message}`;
        draw();
        return;
      }
    }
    if (!alive) return;
    applyAction(s, a, emit);
    draw();
  }
}

const bar = (p: PlayerState) => `<div class="life"><span>LIFE</span><strong>${p.life}</strong><i><b style="width:${(p.life / 15) * 100}%"></b></i></div>`;
const plus = (n: number) => (n ? `<em>+${n}</em>` : '');

function panel(p: PlayerState, name: string, turn: boolean, back: boolean): string {
  const area: string[] = [];
  if (p.poison) area.push(`<span class="chip bad" title="ターン開始時にライフを失う">毒 ×${p.poison}</span>`);
  if (p.glow) area.push(`<span class="chip good" title="ダメージを±1できる">燐光 ×${p.glow}</span>`);
  if (p.bulls) area.push(`<span class="chip good" title="自分のターン開始時に攻撃力10で攻撃">牛人 ×${p.bulls}</span>`);
  for (const id of p.sealed) area.push(`<span class="chip bad" title="同名カードを使用できない">封印：${CARDS[id].name}</span>`);
  if (p.hasBeat) area.push('<span class="chip" title="1度だけ使えるコスト+1">鼓動法</span>');
  return `<section class="player ${turn ? 'active' : ''}">
    <div class="stats"><h2>${esc(name)}${turn ? '<small>手番</small>' : ''}</h2>${bar(p)}
      <dl><div class="atk"><dt>攻撃</dt><dd>${p.atk}${plus(p.tempAtk)}</dd></div><div class="vol"><dt>ボルテージ</dt><dd>${p.vol}${plus(p.extraCost)}</dd></div><div class="def"><dt>防御</dt><dd>${p.def}${plus(p.tempDef)}</dd></div></dl></div>
    <div class="area">${area.join('')}${back ? `<span class="chip">手札 ${p.hand.length}枚</span>` : ''}${p.discard.length ? `<details><summary class="chip">捨て札 ${p.discard.length}</summary><p>${p.discard.map(id => CARDS[id].name).join('、')}</p></details>` : ''}</div>
  </section>`;
}

const field = (p: PlayerState, mine: boolean) => p.play.map(c =>
  c.up ? cardHtml(c.card, { mini: true }) : mine ? `<div class="facedown">${cardHtml(c.card, { mini: true })}<span>伏せ</span></div>` : cardBack).join('');

const btn = (a: number, label: string, primary = false) => `<button class="${primary ? 'primary' : ''}" data-on="act" data-v="${a}">${label}</button>`;

function preview(s: GameState, id: number): string {
  if (!isAttack(id)) return '';
  const t = cloneState(s);
  const h = t.players[ME].hand;
  h.splice(h.indexOf(id), 1);
  t.attack = { card: id, bull: false, nullified: false, diamond: false, agates: 0, dmg: 0, stage: 'hit' };
  return ` <b>見込みダメージ ${baseDamage(t)}</b>`;
}

function prompt(s: GameState, sel: number | null, ready: boolean): string {
  if (!ready) return `<p class="muted">${s.actor === CPU ? '相手の行動中…' : ''}</p>`;
  const legal = legalActions(s);
  const p = s.players[ME];
  const left = costLeft(p);
  const atk = s.attack ? (s.attack.bull ? '牛人の牛豪腕' : CARDS[s.attack.card].name) : '';
  const cards = (ids: number[]) => `<div class="choices">${ids.map(id => cardHtml(id, { on: 'act', v: A.SELECT + id })).join('')}</div>`;
  const targets = legal.filter(a => a >= A.SELECT).map(a => a - A.SELECT);
  const simple = (text: string) => `<p>${text}</p><div class="row">${legal.map(a => btn(a, describeAction(a, s.phase), a !== A.PASS)).join('')}</div>`;
  switch (s.phase) {
    case 'main': {
      const guards = legal.filter(a => a > A.GUARD && a <= A.GUARD + 9);
      const card = sel === null ? '<p class="muted">手札のカードを選ぶと効果を確認して使えます</p>'
        : `<div class="use"><p><strong>${CARDS[sel].name}</strong>（コスト${CARDS[sel].cost}）${CARDS[sel].text}${preview(s, sel)}</p>${legal.includes(sel)
          ? btn(sel, isResponse(sel) ? '伏せる（1コスト）' : '使用する', true)
          : `<button disabled>${p.sealed.includes(sel) ? '封印されている' : 'コスト不足'}</button>`}</div>`;
      return `<div class="costline"><span>残りコスト</span><strong>${left}</strong><span>/ ${p.vol + p.extraCost}</span></div>${card}
        <div class="breath">${btn(A.HEAT, '加熱法 <small>1コスト 攻撃+1</small>').replace('<button', legal.includes(A.HEAT) ? '<button' : '<button disabled')}
        ${legal.includes(A.BEAT) ? btn(A.BEAT, '鼓動法 <small>コスト+1</small>') : ''}
        <span class="guard"><span>加護法 <small>防御をXにする</small></span>${guards.map(a => btn(a, String(a - A.GUARD))).join('') || `<small>${p.guardUsed ? '使用済み' : 'コスト不足'}</small>`}</span></div>
        <div class="row end">${btn(A.END, 'ターン終了', left === 0)}</div>`;
    }
    case 'respond': {
      const dmg = baseDamage(s);
      return `<p>相手の<strong>${atk}</strong>（見込み${dmg}ダメージ）。レスポンスしますか？</p>${cards(targets)}<div class="row">${btn(A.PASS, 'レスポンスしない')}</div>`;
    }
    case 'pearl': return simple(`霧紡ぎのパール：1コスト支払わないと<strong>${atk}</strong>が無効化されます（残り${left}コスト）`);
    case 'glow': return simple(`${s.attack!.stage === 'cost' ? `${atk}の代償で${s.turn === ME ? 'あなた' : '相手'}が` : `<strong>${atk}</strong>で${s.turn === ME ? '相手' : 'あなた'}が`}${s.attack!.dmg}ダメージを受けます。燐光を使いますか？`);
    case 'reveal': return `<p>意志砕きの鉈：公開する手札を選んでください（${s.revealed.length + 1}/3枚目）</p>${s.revealed.length ? `<p class="muted">公開済み：${s.revealed.map(id => CARDS[id].name).join('、')}</p>` : ''}${cards(targets)}`;
    case 'discard': return `<p>意志砕きの鉈：捨てさせるカードを選んでください</p>${cards(targets)}`;
    case 'repeat': return simple(`<strong>${CARDS[C.dance].name}</strong>をもう一度使用しますか？（残り${left}コスト）`);
    default: return '';
  }
}

function render(s: GameState, log: { p: number; t: string }[], sel: number | null, ready: boolean, cpuName: string, error: string): string {
  const [me, cpu] = s.players;
  const main = ready && s.phase === 'main';
  const bottom = error ? `<div class="result"><p class="error">${esc(error)}</p><div class="row"><button data-on="exit">トップへ戻る</button></div></div>`
    : s.phase === 'over'
      ? `<div class="result"><h2 class="${s.winner === ME ? 'win' : 'lose'}">${s.winner === ME ? '勝利' : '敗北'}</h2><p>${s.turnNo}ターン目に決着</p><p class="muted">相手の残り手札：${cpu.hand.concat(cpu.play.map(c => c.card)).map(id => CARDS[id].name).join('、') || 'なし'}</p><div class="row"><button data-on="exit">トップへ戻る</button><button class="primary" data-on="again">もう一度</button></div></div>`
      : prompt(s, sel, ready);
  return `<div class="battle">
    <div class="board">
      ${panel(cpu, `CPU：${cpuName}`, s.turn === CPU, true)}
      <section class="field"><div class="lane" aria-label="相手のプレイエリア">${field(cpu, false)}</div><div class="lane" aria-label="自分のプレイエリア">${field(me, true)}</div></section>
      ${panel(me, 'あなた', s.turn === ME, false)}
      <section class="hand" aria-label="手札">${me.hand.map(id => cardHtml(id, main ? { on: 'pick', selected: sel === id, dim: !legalActions(s).includes(id) } : { dim: s.phase !== 'over' })).join('') || '<p class="muted">手札はありません</p>'}</section>
      <section class="prompt" aria-live="polite">${bottom}</section>
    </div>
    <aside class="log"><header><h2>ログ</h2><button class="ghost" data-on="exit">対戦をやめる</button></header>
      <ol>${log.map(l => `<li class="${l.t.startsWith('──') ? 'sep' : l.p === ME ? 'mine' : 'theirs'}"><span>${l.p === ME ? 'あなた' : '相手'}</span>${esc(l.t)}</li>`).join('')}</ol></aside>
  </div>`;
}
