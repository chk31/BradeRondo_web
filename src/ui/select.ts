/** 対戦前のカード選び画面 */
import { CARDS, HAND_SIZE, MAX_COPIES, countCards, deckError } from '../engine/cards.ts';
import { draftDone, draftPick, newDraft } from '../engine/pick.ts';
import type { Agent } from '../agents/types.ts';
import { bestDeck } from '../agents/deckbuild.ts';
import { cardHtml, show } from './dom.ts';

export type Exit = () => void;
const head = (title: string, sub: string) =>
  `<header class="bar"><button class="ghost" data-on="exit">← 戻る</button><div><h1>${title}</h1><p>${sub}</p></div></header>`;

/** 自由デッキ：全20種から同名2枚までで7枚 */
export function editDeck(title: string, initial: readonly number[], exit: Exit, save: (d: number[]) => void): Promise<number[]> {
  let deck = initial.slice();
  return new Promise(resolve => {
    const draw = () => {
      const n = countCards(deck);
      show(`${head(title, 'カードをタップで追加。同名は2枚まで')}
        <main class="grid">${CARDS.map((_, id) => cardHtml(id, { on: 'add', selected: n[id] > 0, dim: n[id] >= MAX_COPIES, count: n[id] ? `×${n[id]}` : '' })).join('')}</main>
        <footer class="tray"><div class="tray-cards">${deck.map((id, i) => cardHtml(id, { on: 'del', v: i, mini: true })).join('') || '<p class="muted">まだ選んでいません</p>'}</div>
          <div class="row"><span class="tally">${deck.length} / ${HAND_SIZE}</span><button data-on="clear" ${deck.length ? '' : 'disabled'}>空にする</button>
          <button class="primary" data-on="ok" ${deckError(deck) ? 'disabled' : ''}>この7枚に決定</button></div></footer>`, {
        exit,
        add: v => { if (deck.length < HAND_SIZE && n[+v] < MAX_COPIES) { deck.push(+v); deck.sort((a, b) => a - b); save(deck); draw(); } },
        del: v => { deck.splice(+v, 1); save(deck); draw(); },
        clear: () => { deck = []; save(deck); draw(); },
        ok: () => resolve(deck.slice()),
      });
    };
    draw();
  });
}

/** 配られた／ドラフトしたカードから7枚を選ぶ */
export function chooseSeven(title: string, pool: readonly number[], exit: Exit): Promise<number[]> {
  const cards = pool.slice().sort((a, b) => a - b);
  let on = new Set<number>();
  return new Promise(resolve => {
    const draw = () => show(`${head(title, `${cards.length}枚から${HAND_SIZE}枚を選んでください`)}
      <main class="grid">${cards.map((id, i) => cardHtml(id, { on: 'toggle', v: i, selected: on.has(i), dim: on.size >= HAND_SIZE && !on.has(i) })).join('')}</main>
      <footer class="tray"><div class="row"><span class="tally">${on.size} / ${HAND_SIZE}</span><button data-on="auto">おまかせ</button>
      <button class="primary" data-on="ok" ${on.size === HAND_SIZE ? '' : 'disabled'}>この7枚で対戦</button></div></footer>`, {
      exit,
      toggle: v => { if (on.has(+v)) on.delete(+v); else if (on.size < HAND_SIZE) on.add(+v); draw(); },
      auto: () => {
        on = new Set();
        for (const id of bestDeck(cards)) on.add(cards.findIndex((c, i) => c === id && !on.has(i)));
        draw();
      },
      ok: () => resolve([...on].map(i => cards[i])),
    });
    draw();
  });
}

/** ドラフト。0番が人間、1番が CPU。 */
export async function runDraft(cpu: Agent, exit: Exit): Promise<[number[], number[]]> {
  let d = newDraft(Math.random);
  while (!draftDone(d)) {
    const pack = d.packs[0].slice().sort((a, b) => a - b);
    const mine = await new Promise<number>(resolve => {
      let sel = -1;
      const draw = () => show(`${head(`ドラフト ${d.picks[0].length + 1}枚目`, '1枚取ると、残りのパックを相手と交換します')}
        <main class="grid">${pack.map((id, i) => cardHtml(id, { on: 'sel', v: i, selected: sel === i })).join('')}</main>
        <footer class="tray"><div class="tray-cards">${d.picks[0].map(id => cardHtml(id, { mini: true })).join('') || '<p class="muted">取ったカードがここに並びます</p>'}</div>
        <div class="row"><span class="tally">${d.picks[0].length} / 10</span><button class="primary" data-on="ok" ${sel < 0 ? 'disabled' : ''}>${sel < 0 ? 'カードを選択' : `${CARDS[pack[sel]].name}を取る`}</button></div></footer>`, {
        exit, sel: v => { sel = +v; draw(); }, ok: () => resolve(pack[sel]),
      });
      draw();
    });
    d = draftPick(d, [mine, await cpu.draft(d.packs[1], d.picks[1])]);
  }
  return d.picks;
}
