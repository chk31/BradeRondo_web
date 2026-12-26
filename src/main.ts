import './style.css';
import type { Agent } from './agents/types.ts';
import { loadOnnxAgent } from './agents/model.ts';
import { randomAgent } from './agents/random.ts';
import { ruleAgent } from './agents/rule.ts';
import { C, CARDS, deckError } from './engine/cards.ts';
import { deal, fullBox } from './engine/pick.ts';
import { shuffle } from './engine/rng.ts';
import { ENCODING_VERSION } from './ml/encode.ts';
import { runBattle } from './ui/battle.ts';
import { esc, root, show } from './ui/dom.ts';
import { chooseSeven, editDeck, runDraft } from './ui/select.ts';

type Mode = 'free' | 'pick' | 'draft';
interface Settings { mode: Mode; cpu: string; first: 'random' | 'me' | 'cpu'; cpuDeck: string; deck: number[]; customCpuDeck: number[] }

const PRESETS: Record<string, { name: string; deck: number[] }> = {
  phys: { name: '物理速攻', deck: [C.slash, C.slash, C.dance, C.dark, C.absolute, C.rutile, C.agate] },
  magic: { name: '魔法', deck: [C.cosmos, C.hibiscus, C.lupinus, C.lupinus, C.whisper, C.pearl, C.diamond] },
  control: { name: '鉈と毒', deck: [C.slash, C.dance, C.hatchet, C.poison, C.etude, C.agate, C.pearl] },
};
const MODES: Record<Mode, [string, string]> = {
  free: ['自由デッキ', '全20種から好きな7枚（同名2枚まで）で対戦'],
  pick: ['カードピック', '公式の通常ルール。配られた15枚から7枚を選んで対戦'],
  draft: ['ドラフト', '10枚のパックを交換しながら1枚ずつ取り、そこから7枚を選ぶ'],
};

const KEY = 'bladerondo:settings:v1';
const settings: Settings = { mode: 'pick', cpu: 'rule', first: 'random', cpuDeck: 'random', deck: PRESETS.phys.deck.slice(), customCpuDeck: PRESETS.magic.deck.slice() };
try {
  const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}');
  const okDeck = (d: unknown): d is number[] => Array.isArray(d) && d.length <= 7 && d.every(x => Number.isInteger(x) && x in CARDS);
  if (saved.mode in MODES) settings.mode = saved.mode;
  if (['random', 'me', 'cpu'].includes(saved.first)) settings.first = saved.first;
  if (typeof saved.cpu === 'string') settings.cpu = saved.cpu;
  if (typeof saved.cpuDeck === 'string') settings.cpuDeck = saved.cpuDeck;
  if (okDeck(saved.deck)) settings.deck = saved.deck;
  if (okDeck(saved.customCpuDeck)) settings.customCpuDeck = saved.customCpuDeck;
} catch { /* 保存内容が読めないときは初期設定で始める */ }
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* 保存できなくても対戦はできる */ } };

/** 相手の一覧。public/models/manifest.json に追記したモデルもここに並ぶ。 */
interface Opponent { id: string; name: string; note: string; load: () => Agent | Promise<Agent> }
const opponents: Opponent[] = [
  { id: 'rule', name: 'ふつう', note: 'ターン内の手順を先読みするCPU', load: () => ruleAgent() },
  { id: 'random', name: 'よわい', note: '使える手からランダムに選ぶCPU', load: () => ({ ...randomAgent(), name: 'よわい' }) },
];

async function loadManifest(): Promise<void> {
  const res = await fetch('./models/manifest.json');
  if (!res.ok) return;
  const m = await res.json() as { models: { id: string; name: string; note?: string; file: string; encodingVersion: number }[] };
  for (const x of m.models) {
    if (x.encodingVersion !== ENCODING_VERSION) {
      console.warn(`モデル ${x.id} は入力形式の版(${x.encodingVersion})が現在(${ENCODING_VERSION})と違うため使えません`);
      continue;
    }
    opponents.push({ id: `model:${x.id}`, name: x.name, note: x.note ?? '学習モデル', load: () => loadOnnxAgent(x.name, `./models/${x.file}`) });
  }
}

const radio = (on: string, v: string, cur: string, title: string, note: string) =>
  `<button class="option" role="radio" aria-checked="${v === cur}" data-on="${on}" data-v="${v}"><strong>${esc(title)}</strong><span>${esc(note)}</span></button>`;

function home(message = ''): void {
  if (!opponents.some(x => x.id === settings.cpu)) settings.cpu = 'rule';
  const decks: [string, string][] = [['random', 'ランダム'], ['mirror', '自分と同じ'], ...Object.entries(PRESETS).map(([k, v]) => [k, v.name] as [string, string]), ['custom', '自分で組む']];
  if (!decks.some(d => d[0] === settings.cpuDeck)) settings.cpuDeck = 'random';
  const set = (k: 'mode' | 'cpu' | 'first' | 'cpuDeck') => (v: string) => { (settings as unknown as Record<string, unknown>)[k] = v; save(); home(); };
  const seg = (on: string, cur: string, xs: [string, string][]) =>
    `<div class="seg" role="radiogroup">${xs.map(([v, t]) => `<button role="radio" aria-checked="${v === cur}" data-on="${on}" data-v="${v}">${t}</button>`).join('')}</div>`;
  show(`<main class="home">
    <header class="title"><h1>Blade Rondo</h1><p>七振りの剣で戦う対戦シミュレーター</p></header>
    ${message ? `<p class="error" role="alert">${esc(message)}</p>` : ''}
    <section><h2>遊び方</h2><div class="options" role="radiogroup">${(Object.keys(MODES) as Mode[]).map(m => radio('mode', m, settings.mode, ...MODES[m])).join('')}</div></section>
    <section><h2>対戦相手</h2><div class="options" role="radiogroup">${opponents.map(x => radio('cpu', x.id, settings.cpu, x.name, x.note)).join('')}</div>
      <label class="file">手元のモデル（.onnx）を読み込む<input type="file" id="model-file" accept=".onnx"></label></section>
    ${settings.mode === 'free' ? `<section><h2>相手のデッキ</h2>${seg('cpuDeck', settings.cpuDeck, decks)}</section>` : ''}
    <section><h2>先攻</h2>${seg('first', settings.first, [['random', 'ランダム'], ['me', 'あなた'], ['cpu', '相手']])}</section>
    <button class="primary start" data-on="start">${settings.mode === 'free' ? 'デッキを組む' : settings.mode === 'pick' ? 'カードを配る' : 'ドラフトを始める'}</button>
    <details class="rules"><summary>ルールの要点</summary><ul>
      <li>ライフは15。相手のライフを0にすれば勝ちです。</li>
      <li>ターン開始時にボルテージが1増え、その値までコストを使えます（毎ターン回復）。9で迎えるとバーストし、ライフを1失います。</li>
      <li>物理攻撃のダメージは「攻撃力 − 相手の防御力」。魔法攻撃は防御力を無視します。</li>
      <li>加熱法は1コストで攻撃力+1、加護法はXコストで防御力をXにします。どちらも1ターンに1回です。</li>
      <li>「L」のカードは使うと捨て札、それ以外はターン終了時に手札へ戻ります。</li>
      <li>布石は1コストで伏せ、相手の攻撃に合わせて使います。使わなければ手札に戻ります。</li>
      <li>後攻は攻撃力1で始まり、1度だけコストを1増やせる鼓動法を持ちます。</li></ul></details>
    <p class="muted credit">DOMINA GAMES「Blade Rondo」第1弾をもとにした非公式のファン制作です。</p>
  </main>`, { mode: set('mode'), cpu: set('cpu'), first: set('first'), cpuDeck: set('cpuDeck'), start: () => void start() });
}

root.addEventListener('change', async e => {
  const input = e.target as HTMLInputElement;
  const file = input.id === 'model-file' ? input.files?.[0] : undefined;
  if (!file) return;
  const name = file.name.replace(/\.onnx$/, '');
  try {
    const agent = await loadOnnxAgent(name, new Uint8Array(await file.arrayBuffer()));
    const id = `file:${file.name}`;
    const i = opponents.findIndex(x => x.id === id);
    if (i >= 0) opponents.splice(i, 1);
    opponents.push({ id, name, note: '読み込んだモデル（ページを閉じるまで）', load: () => agent });
    settings.cpu = id;
    home();
  } catch (err) {
    home(`モデルを読み込めませんでした：${(err as Error).message}`);
  }
});

async function start(): Promise<void> {
  const exit = () => home();
  let agent: Agent;
  try {
    show('<p class="loading">準備中…</p>', {});
    agent = await opponents.find(x => x.id === settings.cpu)!.load();
  } catch (e) {
    return home(`対戦相手を読み込めませんでした：${(e as Error).message}`);
  }
  let decks: [number[], number[]];
  if (settings.mode === 'free') {
    const mine = await editDeck('あなたのデッキ', settings.deck, exit, d => { settings.deck = d.slice(); save(); });
    const k = settings.cpuDeck;
    const cpu = k === 'custom' ? await editDeck('相手のデッキ', settings.customCpuDeck, exit, d => { settings.customCpuDeck = d.slice(); save(); })
      : k === 'mirror' ? mine.slice() : PRESETS[k]?.deck ?? await agent.buildDeck(shuffle(fullBox(), Math.random).slice(0, 15));
    decks = [mine, cpu];
  } else if (settings.mode === 'pick') {
    const [a, b] = deal(Math.random);
    decks = [await chooseSeven('カードピック', a, exit), await agent.buildDeck(b)];
  } else {
    const [a, b] = await runDraft(agent, exit);
    decks = [await chooseSeven('手札を選ぶ', a, exit), await agent.buildDeck(b)];
  }
  const bad = decks.map(deckError).find(Boolean);
  if (bad) return home(bad);
  const first = settings.first === 'random' ? (Math.random() < 0.5 ? 0 : 1) : settings.first === 'me' ? 0 : 1;
  scrollTo(0, 0);
  await runBattle({ agent, decks, first, exit, again: () => void start() });
}

home();
loadManifest().then(() => { if (root.querySelector('.home')) home(); }, e => console.warn('モデル一覧を読み込めませんでした', e));
