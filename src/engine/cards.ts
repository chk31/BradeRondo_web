/** 第1弾「Blade Rondo」の剣カード20種。添字がそのままカードIDになる。 */
export type Sym = 'phys' | 'magic' | 'support' | 'response';

export interface CardDef {
  no: number;
  key: string;
  name: string;
  cost: number;
  limited: boolean;
  sym: Sym;
  text: string;
}

const c = (no: number, key: string, name: string, cost: number, limited: boolean, sym: Sym, text: string): CardDef =>
  ({ no, key, name, cost, limited, sym, text });

export const CARDS: readonly CardDef[] = [
  c(1, 'slash', '斬撃剣', 1, false, 'phys', '物理攻撃。'),
  c(2, 'dance', '舞踏剣', 2, false, 'phys', '物理攻撃。攻撃の直後、1コストでこのカードを再使用できる（繰り返し可）。'),
  c(3, 'dark', '闇黒剣', 2, false, 'phys', '物理攻撃。レスポンスされない。'),
  c(4, 'poison', 'お気の毒の刃', 3, true, 'phys', '物理攻撃。追加：相手に〈毒〉を付与。毒はターン開始時にライフを1失わせる。'),
  c(5, 'hatchet', '意志砕きの鉈', 3, true, 'phys', '物理攻撃。追加：相手は手札3枚を選んで公開し、あなたはその中の1枚を捨て札にする。'),
  c(6, 'absolute', '絶対剣', 5, false, 'phys', '物理攻撃。相手の防御力を無視する。'),
  c(7, 'cosmos', 'イグノコスモス', 1, false, 'magic', '魔法攻撃(1)。'),
  c(8, 'miasma', 'ガウラミアズマ', 2, false, 'magic', '魔法攻撃(3)。代償：自分も3ダメージを受ける。'),
  c(9, 'hibiscus', 'フレアビスカス', 4, false, 'magic', '魔法攻撃(3)。自分の手札が0枚なら魔法攻撃(6)になる。'),
  c(10, 'lupinus', 'マナティックルピナス', 4, true, 'magic', '魔法攻撃(X)。Xは相手の現在ライフの半分（端数切り上げ）。'),
  c(11, 'lily', 'トリビュートリリィ', 8, true, 'magic', '魔法攻撃(X)。Xは相手の現在ライフと同じ。'),
  c(12, 'etude', '燐灯るエチュード', 1, true, 'support', '自分に〈燐光〉を付与。誰かがダメージを受けるとき、捨て札にしてそのダメージを+1か-1できる。'),
  c(13, 'whisper', '慈しむウィスパー', 2, true, 'support', 'ライフを4回復する。'),
  c(14, 'cantata', '陽光導くカンタータ', 2, true, 'support', 'ターン終了時まで、攻撃力+2。'),
  c(15, 'rondo', '加速するロンド', 3, true, 'support', 'ボルテージ+1。'),
  c(16, 'cadenza', '猛り狂うカデンツァ', 6, true, 'support', '召喚〈牛人〉。次の自分のターンから、ターン開始時に攻撃力10で物理攻撃する。'),
  c(17, 'diamond', '絶命棄却のダイヤモンド', 1, true, 'response', '物理/魔法にレスポンス。その攻撃でライフが0になったら、ライフ2で復活する。'),
  c(18, 'rutile', '月光のルチル', 1, true, 'response', '物理/魔法にレスポンス。ターン終了時まで防御力+3。'),
  c(19, 'agate', '封厄のアゲート', 1, true, 'response', '物理/魔法にレスポンス。攻撃終了後、そのカードを〈封印〉する。以後、相手は同名カードを使用できない。'),
  c(20, 'pearl', '霧紡ぎのパール', 1, true, 'response', '物理/魔法にレスポンス。相手が1コストを支払わなければ、その攻撃を無効化する。'),
];

export const N_CARDS = CARDS.length;
export const HAND_SIZE = 7;
export const MAX_COPIES = 2;

const idOf = (key: string) => CARDS.findIndex(x => x.key === key);

/** カードIDの名前付き定数 */
export const C = {
  slash: idOf('slash'), dance: idOf('dance'), dark: idOf('dark'), poison: idOf('poison'), hatchet: idOf('hatchet'),
  absolute: idOf('absolute'), cosmos: idOf('cosmos'), miasma: idOf('miasma'), hibiscus: idOf('hibiscus'),
  lupinus: idOf('lupinus'), lily: idOf('lily'), etude: idOf('etude'), whisper: idOf('whisper'), cantata: idOf('cantata'),
  rondo: idOf('rondo'), cadenza: idOf('cadenza'), diamond: idOf('diamond'), rutile: idOf('rutile'), agate: idOf('agate'),
  pearl: idOf('pearl'),
};

export const SYM_LABEL: Record<Sym, string> = { phys: '物理', magic: '魔法', support: '補助', response: '布石' };
export const isAttack = (id: number) => CARDS[id].sym === 'phys' || CARDS[id].sym === 'magic';
export const isResponse = (id: number) => CARDS[id].sym === 'response';

export function countCards(cards: readonly number[]): number[] {
  const n = new Array<number>(N_CARDS).fill(0);
  for (const id of cards) if (id >= 0) n[id]++;
  return n;
}

/** 対戦に使える7枚かどうか。問題があれば理由を返す。 */
export function deckError(deck: readonly number[]): string | null {
  if (deck.length !== HAND_SIZE) return `手札は${HAND_SIZE}枚にしてください（現在${deck.length}枚）`;
  if (deck.some(id => !Number.isInteger(id) || id < 0 || id >= N_CARDS)) return '不明なカードが含まれています';
  if (countCards(deck).some(n => n > MAX_COPIES)) return `同名カードは${MAX_COPIES}枚までです`;
  return null;
}
