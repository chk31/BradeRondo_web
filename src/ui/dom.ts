import { CARDS, SYM_LABEL } from '../engine/cards.ts';

export const root = document.querySelector<HTMLDivElement>('#app')!;

export const esc = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

type Handler = (value: string, el: HTMLElement) => void;
let handlers: Record<string, Handler> = {};

/** 画面を差し替える。data-on="名前" data-v="値" を持つ要素のクリックが handlers[名前] に届く。 */
export function show(html: string, h: Record<string, Handler>): void {
  const focus = document.activeElement as HTMLElement | null;
  const key = focus?.dataset.on ? [focus.dataset.on, focus.dataset.v ?? ''] : null;
  root.innerHTML = html;
  handlers = h;
  // 再描画してもキーボード操作の位置を失わないようにする
  if (key) root.querySelector<HTMLElement>(`[data-on="${key[0]}"][data-v="${CSS.escape(key[1])}"]`)?.focus({ preventScroll: true });
}

root.addEventListener('click', e => {
  const el = (e.target as HTMLElement).closest<HTMLElement>('[data-on]');
  if (el && !(el as HTMLButtonElement).disabled) handlers[el.dataset.on!]?.(el.dataset.v ?? '', el);
});

export interface CardOpts { on?: string; v?: string | number; selected?: boolean; dim?: boolean; count?: string; mini?: boolean }

export function cardHtml(id: number, o: CardOpts = {}): string {
  const c = CARDS[id];
  const cls = ['card', c.sym, o.selected && 'selected', o.dim && 'dim', o.mini && 'mini'].filter(Boolean).join(' ');
  const inner = `<span class="card-top"><span class="cost">${c.cost}</span><span class="sym">${SYM_LABEL[c.sym]}</span>${o.count ? `<span class="count">${o.count}</span>` : ''}${c.limited ? '<span class="lim" title="リミテッド：使うと捨て札">L</span>' : ''}</span>
    <span class="card-name">${c.name}</span>${o.mini ? '' : `<span class="card-text">${c.text}</span>`}`;
  return o.on
    ? `<button class="${cls}" data-on="${o.on}" data-v="${o.v ?? id}" aria-pressed="${!!o.selected}">${inner}</button>`
    : `<div class="${cls}" title="${esc(c.text)}">${inner}</div>`;
}

export const cardBack = '<div class="card mini back" aria-label="裏向きのカード"></div>';
