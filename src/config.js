// 6面の地獄定義・難易度・タイル種別・固有鍵定義

export const TILE = {
  WALL: 0,
  FLOOR: 1,
  LAVA: 2,
  ABYSS: 3,
  ROPE: 4,
  SAFE_PAD: 5,
};

export const FACE_PATTERN = {
  KEY_ONLY: 'KEY_ONLY',
  HOLE_ONLY: 'HOLE_ONLY',
  NONE: 'NONE',
  KEY_AND_HOLE: 'KEY_AND_HOLE', // このパターンのみ2ブロック分割
};

export const PATTERN_LABELS = {
  KEY_ONLY: '鍵あり',
  HOLE_ONLY: '穴あり',
  NONE: '標準',
  KEY_AND_HOLE: '鍵・穴（二分断）',
};

export const KANJI_LIST = ['南', '無', '阿', '弥', '陀', '仏'];

export const HELL_FACES = [
  {
    id: 0,
    baseName: '等活地獄',
    kanji: '南',
    desc: '亡者が徘徊する地獄。30秒ごとに風が吹き亡者が蘇る。',
    palette: {
      bg: '#160d10',
      wall: '#3a1f24',
      wallTop: '#562d35',
      floor: '#241519',
      accent: '#e05a6d',
    },
  },
  {
    id: 1,
    baseName: '黒縄地獄',
    kanji: '無',
    desc: '奈落の上の一本綱。踏み外すと入口へ戻される。',
    palette: {
      bg: '#090910',
      wall: '#1a1826',
      wallTop: '#2c2840',
      floor: '#12111d',
      accent: '#9f8cff',
    },
  },
  {
    id: 2,
    baseName: '衆合地獄',
    kanji: '阿',
    desc: '美男美女の誘惑が引き寄せる。捕まると入口へ戻される。',
    palette: {
      bg: '#1a0c18',
      wall: '#461e3f',
      wallTop: '#6b2c5f',
      floor: '#291326',
      accent: '#ff66b2',
    },
  },
  {
    id: 3,
    baseName: '叫喚地獄',
    greatName: '大叫喚地獄',
    kanji: '弥',
    desc: '分岐と迂回が入り組んだ長い迷宮。',
    greatDesc: '【大叫喚】さらに広大に入り組んだ果てなき迷宮。',
    palette: {
      bg: '#14110b',
      wall: '#3e331f',
      wallTop: '#604f30',
      floor: '#231d13',
      accent: '#eab308',
    },
  },
  {
    id: 4,
    baseName: '焦熱地獄',
    greatName: '大焦熱地獄',
    kanji: '陀',
    desc: '溶岩の広がる熱砂の迷宮。溶岩に触れると入口へ戻される。',
    greatDesc: '【大焦熱】溶岩が広がり安全路が狭まった灼熱の迷宮。',
    palette: {
      bg: '#1c0a06',
      wall: '#4b1a0e',
      wallTop: '#742815',
      floor: '#2e120b',
      accent: '#ff5722',
    },
  },
  {
    id: 5,
    baseName: '阿鼻地獄',
    kanji: '仏',
    desc: '光すら届かない闇の迷宮。',
    palette: {
      bg: '#050608',
      wall: '#1c222b',
      wallTop: '#2c3645',
      floor: '#0f1318',
      accent: '#38bdf8',
    },
  },
];

export const KEY_DEFS = [
  { id: 'enma', name: '閻魔のカギ', color: '#ff4d6d', symbol: '閻' },
  { id: 'sanzu', name: '三途のカギ', color: '#38bdf8', symbol: '途' },
  { id: 'goka', name: '業火のカギ', color: '#fb923c', symbol: '業' },
  { id: 'meifu', name: '冥府のカギ', color: '#c084fc', symbol: '冥' },
];

export const DIFFICULTIES = {
  easy: {
    id: 'easy',
    label: '初級（浅層）',
    baseSize: 11,
    kyokanSize: 13,
    daikyokanSize: 17,
    deadCount: 4,
    deadSpeed: 1.55,
    temptCount: 2,
    temptRadius: 2.5,
    temptPull: 2.1,
    abiVision: 3.1,
    ropeHalfWidth: 0.37,
    lavaRatio: 0.40,
    daishonetsuLavaRatio: 0.72,
    templeDiscoveryMode: 'visible', // 画面に表示されれば発見
  },
  normal: {
    id: 'normal',
    label: '中級（深層）',
    baseSize: 13,
    kyokanSize: 17,
    daikyokanSize: 21,
    deadCount: 6,
    deadSpeed: 1.95,
    temptCount: 3,
    temptRadius: 3.0,
    temptPull: 2.8,
    abiVision: 2.4,
    ropeHalfWidth: 0.31,
    lavaRatio: 0.50,
    daishonetsuLavaRatio: 0.82,
    templeDiscoveryMode: 'visible', // 画面に表示されれば発見
  },
  hard: {
    id: 'hard',
    label: '上級（無間）',
    baseSize: 15,
    kyokanSize: 19,
    daikyokanSize: 23,
    deadCount: 9,
    deadSpeed: 2.35,
    temptCount: 4,
    temptRadius: 3.4,
    temptPull: 3.4,
    abiVision: 1.95,
    ropeHalfWidth: 0.26,
    lavaRatio: 0.60,
    daishonetsuLavaRatio: 0.90,
    templeDiscoveryMode: 'touch', // 接触しないと発見とみなさない
  },
};

export const EDGE_DIRS = ['N', 'E', 'S', 'W'];

export const DIR_VECTORS = {
  N: { dx: 0, dy: -1 },
  E: { dx: 1, dy: 0 },
  S: { dx: 0, dy: 1 },
  W: { dx: -1, dy: 0 },
};
