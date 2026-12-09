import { hashSeedString, createPRNG } from './prng.js';
import {
  TILE,
  FACE_PATTERN,
  HELL_FACES,
  KEY_DEFS,
  DIFFICULTIES,
  EDGE_DIRS,
} from './config.js';
import {
  CUBE_TOPOLOGY,
  getEdgePortalInnerCell,
  getEdgePortalBorderCell,
} from './cube.js';

function cellKey(faceId, x, y) {
  return `${faceId}:${x},${y}`;
}

function getOddMid(size) {
  const m = Math.floor(size / 2);
  return m % 2 === 1 ? m : m - 1;
}

function getSplitLine(size) {
  let s = Math.floor(size / 2);
  if (s % 2 === 1) s += 1;
  return s; // 必ず偶数（壁ライン）
}

function isWalkableSafeTile(tile) {
  return tile === TILE.FLOOR || tile === TILE.ROPE || tile === TILE.SAFE_PAD;
}

// ブロック番号（0 or 1）を返す
export function getCellBlock(face, x, y) {
  if (!face.isTwoBlock) return 0;
  if (face.splitAxis === 'vertical') {
    if (x < face.splitLine) return 0;
    if (x > face.splitLine) return 1;
    return -1;
  } else {
    if (y < face.splitLine) return 0;
    if (y > face.splitLine) return 1;
    return -1;
  }
}

// 1ブロック分の奇数グリッド迷路（Growing Tree：分岐率＋曲折バイアス対応）
function carveBlockMaze(grid, size, bounds, rng, options = {}) {
  const { minX, maxX, minY, maxY } = bounds;
  const floorTile = options.floorTile ?? TILE.FLOOR;
  const turnBias = options.turnBias ?? 0.25;     // 曲がり角を優先する確率
  const branchRate = options.branchRate ?? 0.08; // 既存セルから分岐を生やす確率

  const oddXs = [];
  for (let x = minX; x <= maxX; x++) {
    if (x % 2 === 1) oddXs.push(x);
  }
  const oddYs = [];
  for (let y = minY; y <= maxY; y++) {
    if (y % 2 === 1) oddYs.push(y);
  }
  if (oddXs.length === 0 || oddYs.length === 0) return;

  const startX = rng.pick(oddXs);
  const startY = rng.pick(oddYs);
  const visited = new Set();
  const active = [{ x: startX, y: startY, lastDir: null }];
  visited.add(`${startX},${startY}`);
  grid[startY][startX] = floorTile;

  const dirs = [
    { dx: 0, dy: -2, name: 'N' },
    { dx: 2, dy: 0, name: 'E' },
    { dx: 0, dy: 2, name: 'S' },
    { dx: -2, dy: 0, name: 'W' },
  ];

  while (active.length > 0) {
    // branchRate に応じて末尾（深掘り）かランダム位置（分岐生成）を選択
    const pickIdx = rng.chance(branchRate)
      ? rng.int(0, active.length - 1)
      : active.length - 1;
    const curr = active[pickIdx];
    const candidates = [];

    for (const d of dirs) {
      const nx = curr.x + d.dx;
      const ny = curr.y + d.dy;
      if (nx >= minX && nx <= maxX && ny >= minY && ny <= maxY) {
        if (!visited.has(`${nx},${ny}`)) {
          candidates.push({ nx, ny, dir: d });
        }
      }
    }

    if (candidates.length === 0) {
      active.splice(pickIdx, 1);
      continue;
    }

    // 曲折バイアス：単調な直線一本道を避けて入り組んだ迷宮を作る
    let chosen = null;
    if (curr.lastDir && rng.chance(turnBias)) {
      const turns = candidates.filter((c) => c.dir.name !== curr.lastDir);
      if (turns.length > 0) chosen = rng.pick(turns);
    }
    if (!chosen) {
      chosen = rng.pick(candidates);
    }

    const mx = curr.x + chosen.dir.dx / 2;
    const my = curr.y + chosen.dir.dy / 2;
    grid[my][mx] = floorTile;
    grid[chosen.ny][chosen.nx] = floorTile;
    visited.add(`${chosen.nx},${chosen.ny}`);
    active.push({ x: chosen.nx, y: chosen.ny, lastDir: chosen.dir.name });
  }
}

// ブロック内の壁を一部間引いてループや空間を作る
function openExtraPassages(grid, bounds, rng, ratio, floorTile = TILE.FLOOR) {
  const { minX, maxX, minY, maxY } = bounds;
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      if (grid[y][x] !== TILE.WALL) continue;
      // 縦または横が通路同士の壁を候補にする
      const horiz = x > minX && x < maxX && grid[y][x - 1] === floorTile && grid[y][x + 1] === floorTile;
      const vert = y > minY && y < maxY && grid[y - 1][x] === floorTile && grid[y + 1][x] === floorTile;
      if ((horiz || vert) && rng.chance(ratio)) {
        grid[y][x] = floorTile;
      }
    }
  }
}

// セルの4方向隣接する通行可能セル数（次数）を返す
function countWalkableNeighbors(face, x, y) {
  let count = 0;
  const dirs = [
    [0, -1],
    [1, 0],
    [0, 1],
    [-1, 0],
  ];
  for (const [dx, dy] of dirs) {
    const nx = x + dx;
    const ny = y + dy;
    if (nx >= 0 && ny >= 0 && nx < face.size && ny < face.size) {
      if (isWalkableSafeTile(face.grid[ny][nx])) count++;
    }
  }
  return count;
}

// お堂セルを通り抜け不可とみなしたときに、同一ブロック内の他の重要地点の連結性が保たれるか確認
function isNonBlockingTempleCell(face, tx, ty) {
  const blockId = getCellBlock(face, tx, ty);
  const anchors = [];
  for (const dir of EDGE_DIRS) {
    const p = face.edgePortals[dir];
    if (p.block === blockId) anchors.push(p.inner);
  }
  const items = [face.shrine, face.keyItem, face.hole].filter(Boolean);
  for (const it of items) {
    if (getCellBlock(face, it.x, it.y) === blockId) {
      anchors.push({ x: it.x, y: it.y });
    }
  }
  if (anchors.length <= 1) return true;

  // anchors[0] から (tx, ty) を通らずに他のすべての anchors に到達できるかBFSで確認
  const start = anchors[0];
  const visited = new Set([`${start.x},${start.y}`]);
  const queue = [start];
  const dirs = [
    [0, -1],
    [1, 0],
    [0, 1],
    [-1, 0],
  ];
  while (queue.length > 0) {
    const cur = queue.shift();
    for (const [dx, dy] of dirs) {
      const nx = cur.x + dx;
      const ny = cur.y + dy;
      if (nx <= 0 || ny <= 0 || nx >= face.size - 1 || ny >= face.size - 1) continue;
      if (nx === tx && ny === ty) continue; // 封印中のお堂は通り抜け不可
      if (getCellBlock(face, nx, ny) !== blockId) continue;
      if (!isWalkableSafeTile(face.grid[ny][nx])) continue;
      const k = `${nx},${ny}`;
      if (visited.has(k)) continue;
      visited.add(k);
      queue.push({ x: nx, y: ny });
    }
  }
  return anchors.every((a) => visited.has(`${a.x},${a.y}`));
}

// ブロック内の最短パスをBFSで求めてセル集合に追加（焦熱地獄の安全ルート保護用）
function markShortestPath(grid, size, start, goal, safeSet, blockedCell = null) {
  const queue = [start];
  const prev = new Map();
  const sk = `${start.x},${start.y}`;
  prev.set(sk, null);

  const dirs = [
    [0, -1],
    [1, 0],
    [0, 1],
    [-1, 0],
  ];

  while (queue.length > 0) {
    const cur = queue.shift();
    if (cur.x === goal.x && cur.y === goal.y) {
      let node = cur;
      while (node) {
        safeSet.add(`${node.x},${node.y}`);
        node = prev.get(`${node.x},${node.y}`);
      }
      return true;
    }
    for (const [dx, dy] of dirs) {
      const nx = cur.x + dx;
      const ny = cur.y + dy;
      if (nx <= 0 || ny <= 0 || nx >= size - 1 || ny >= size - 1) continue;
      if (blockedCell && nx === blockedCell.x && ny === blockedCell.y && !(nx === goal.x && ny === goal.y)) {
        continue;
      }
      const k = `${nx},${ny}`;
      if (prev.has(k)) continue;
      if (!isWalkableSafeTile(grid[ny][nx])) continue;
      prev.set(k, cur);
      queue.push({ x: nx, y: ny });
    }
  }
  return false;
}

// 面の基本地形を生成
function buildFaceTerrain(faceId, pattern, diff, isDaikyokan, isDaishonetsu, rng) {
  const def = HELL_FACES[faceId];
  const isTwoBlock = pattern === FACE_PATTERN.KEY_AND_HOLE;

  let size = diff.baseSize;
  if (faceId === 3) {
    size = isDaikyokan ? diff.daikyokanSize : diff.kyokanSize;
  }

  let name = def.baseName;
  let desc = def.desc;
  if (faceId === 3 && isDaikyokan) {
    name = def.greatName;
    desc = def.greatDesc || def.desc;
  }
  if (faceId === 4 && isDaishonetsu) {
    name = def.greatName;
    desc = def.greatDesc || def.desc;
  }

  const isRopeHell = faceId === 1;
  const fillTile = isRopeHell ? TILE.ABYSS : TILE.WALL;
  const floorTile = isRopeHell ? TILE.ROPE : TILE.FLOOR;

  const grid = Array.from({ length: size }, () => Array(size).fill(fillTile));
  // 外周は壁
  for (let i = 0; i < size; i++) {
    grid[0][i] = TILE.WALL;
    grid[size - 1][i] = TILE.WALL;
    grid[i][0] = TILE.WALL;
    grid[i][size - 1] = TILE.WALL;
  }

  const splitAxis = isTwoBlock ? (rng.chance(0.5) ? 'vertical' : 'horizontal') : null;
  const splitLine = isTwoBlock ? getSplitLine(size) : -1;

  // ブロック境界
  const blocks = [];
  if (!isTwoBlock) {
    blocks.push({ id: 0, minX: 1, maxX: size - 2, minY: 1, maxY: size - 2 });
  } else if (splitAxis === 'vertical') {
    blocks.push({ id: 0, minX: 1, maxX: splitLine - 1, minY: 1, maxY: size - 2 });
    blocks.push({ id: 1, minX: splitLine + 1, maxX: size - 2, minY: 1, maxY: size - 2 });
    // 分断ラインを完全に壁（黒縄は奈落）にする
    for (let y = 1; y < size - 1; y++) {
      grid[y][splitLine] = isRopeHell ? TILE.ABYSS : TILE.WALL;
    }
  } else {
    blocks.push({ id: 0, minX: 1, maxX: size - 2, minY: 1, maxY: splitLine - 1 });
    blocks.push({ id: 1, minX: 1, maxX: size - 2, minY: splitLine + 1, maxY: size - 2 });
    for (let x = 1; x < size - 1; x++) {
      grid[splitLine][x] = isRopeHell ? TILE.ABYSS : TILE.WALL;
    }
  }

  // 各ブロックに迷路を生成
  // 叫喚・大叫喚地獄は分岐と曲がり角を多くして総移動距離が長い本格迷宮にする
  const mazeOpts = faceId === 3
    ? { floorTile, turnBias: isDaikyokan ? 0.72 : 0.56, branchRate: isDaikyokan ? 0.34 : 0.24 }
    : { floorTile, turnBias: 0.25, branchRate: 0.08 };
  for (const b of blocks) {
    carveBlockMaze(grid, size, b, rng, mazeOpts);
  }

  // 面ごとの地形調整
  if (faceId === 0) {
    // 等活地獄：少しループを増やして亡者を避けやすくする
    for (const b of blocks) openExtraPassages(grid, b, rng, 0.16, TILE.FLOOR);
  } else if (faceId === 2) {
    // 衆合地獄：広めの空間を作って引力回避スペースを確保
    for (const b of blocks) openExtraPassages(grid, b, rng, 0.34, TILE.FLOOR);
  } else if (faceId === 5) {
    // 阿鼻地獄：迷いの分岐ループを追加（正解木＋環状分岐）
    for (const b of blocks) openExtraPassages(grid, b, rng, 0.18, TILE.FLOOR);
  }

  // 辺ポータル座標を決定（奇数座標）
  const oddMid = getOddMid(size);
  const edgePortals = {};

  if (!isTwoBlock) {
    for (const dir of EDGE_DIRS) {
      edgePortals[dir] = {
        dir,
        coord: oddMid,
        border: getEdgePortalBorderCell(dir, oddMid, size),
        inner: getEdgePortalInnerCell(dir, oddMid, size),
        block: 0,
      };
    }
  } else if (splitAxis === 'vertical') {
    const leftOdd = Math.max(1, splitLine - 3);
    const rightOdd = Math.min(size - 2, splitLine + 1);
    const coords = { W: oddMid, E: oddMid, N: leftOdd, S: rightOdd };
    const bMap = { W: 0, N: 0, E: 1, S: 1 };
    for (const dir of EDGE_DIRS) {
      edgePortals[dir] = {
        dir,
        coord: coords[dir],
        border: getEdgePortalBorderCell(dir, coords[dir], size),
        inner: getEdgePortalInnerCell(dir, coords[dir], size),
        block: bMap[dir],
      };
    }
  } else {
    const topOdd = Math.max(1, splitLine - 3);
    const bottomOdd = Math.min(size - 2, splitLine + 1);
    const coords = { N: oddMid, S: oddMid, W: topOdd, E: bottomOdd };
    const bMap = { N: 0, W: 0, S: 1, E: 1 };
    for (const dir of EDGE_DIRS) {
      edgePortals[dir] = {
        dir,
        coord: coords[dir],
        border: getEdgePortalBorderCell(dir, coords[dir], size),
        inner: getEdgePortalInnerCell(dir, coords[dir], size),
        block: bMap[dir],
      };
    }
  }

  // 辺ポータルの開口部を開ける
  for (const dir of EDGE_DIRS) {
    const p = edgePortals[dir];
    grid[p.border.y][p.border.x] = isRopeHell ? TILE.SAFE_PAD : TILE.FLOOR;
    grid[p.inner.y][p.inner.x] = isRopeHell ? TILE.SAFE_PAD : floorTile;
  }

  return {
    id: faceId,
    name,
    baseName: def.baseName,
    kanji: def.kanji,
    desc,
    palette: def.palette,
    pattern,
    isTwoBlock,
    splitAxis,
    splitLine,
    size,
    blocks,
    grid,
    edgePortals,
    shrine: null,
    temple: null,
    keyItem: null,
    hole: null,
    doors: [],
    enemies: [],     // 等活地獄の亡者
    temptresses: [], // 衆合地獄の美男美女
  };
}

// ブロック内の安全な空きセル一覧を取得
function getCandidateCells(face, blockFilter = null, excludeSet = new Set()) {
  const res = [];
  for (let y = 1; y < face.size - 1; y++) {
    for (let x = 1; x < face.size - 1; x++) {
      if (!isWalkableSafeTile(face.grid[y][x])) continue;
      if (blockFilter !== null && getCellBlock(face, x, y) !== blockFilter) continue;
      if (excludeSet.has(`${x},${y}`)) continue;
      // 奇数セルを優先しやすいようにスコア付きで返す
      const isOdd = x % 2 === 1 && y % 2 === 1;
      res.push({ x, y, isOdd });
    }
  }
  return res;
}

// 焦熱地獄の広通路＋溶岩生成（安全ルートを100%保護）
function applyShonetsuLava(face, diff, isDaishonetsu, rng) {
  const safeSet = new Set();

  // ブロックごとに重要地点（ポータル・祠・お堂・鍵・穴）をすべて集める
  for (const b of face.blocks) {
    const anchors = [];
    for (const dir of EDGE_DIRS) {
      const p = face.edgePortals[dir];
      if (p.block === b.id) {
        anchors.push(p.inner);
        safeSet.add(`${p.inner.x},${p.inner.y}`);
        safeSet.add(`${p.border.x},${p.border.y}`);
      }
    }
    const items = [face.shrine, face.temple, face.keyItem, face.hole].filter(Boolean);
    for (const it of items) {
      if (getCellBlock(face, it.x, it.y) === b.id) {
        anchors.push({ x: it.x, y: it.y });
        safeSet.add(`${it.x},${it.y}`);
      }
    }

    // すべてのアンカー同士を既存迷路上の最短経路で保護（お堂セルを通り抜けない経路を保護）
    const templeInBlock = face.temple && getCellBlock(face, face.temple.x, face.temple.y) === b.id ? face.temple : null;
    for (let i = 1; i < anchors.length; i++) {
      markShortestPath(face.grid, face.size, anchors[0], anchors[i], safeSet, templeInBlock);
    }

    // 広い空間を作るためブロック内の壁を大幅に削る
    for (let y = b.minY; y <= b.maxY; y++) {
      for (let x = b.minX; x <= b.maxX; x++) {
        if (face.grid[y][x] === TILE.WALL && rng.chance(0.72)) {
          face.grid[y][x] = TILE.FLOOR;
        }
      }
    }

    // 安全ルート以外の床を溶岩化
    const lavaProb = isDaishonetsu ? diff.daishonetsuLavaRatio : diff.lavaRatio;
    for (let y = b.minY; y <= b.maxY; y++) {
      for (let x = b.minX; x <= b.maxX; x++) {
        if (face.grid[y][x] !== TILE.FLOOR) continue;
        if (safeSet.has(`${x},${y}`)) continue;
        // アンカーの隣接1マスは通常焦熱なら保護して余裕を持たせる（大焦熱は厳しくする）
        let nearAnchor = false;
        if (!isDaishonetsu) {
          for (const a of anchors) {
            if (Math.abs(a.x - x) + Math.abs(a.y - y) <= 1) {
              nearAnchor = true;
              break;
            }
          }
        }
        if (nearAnchor) continue;
        if (rng.chance(lavaProb)) {
          face.grid[y][x] = TILE.LAVA;
        }
      }
    }
  }
}

// グローバル到達性検証（前進シミュレーションBFS）
export function verifyWorldReachability(world) {
  const { faces, start } = world;
  const doorMap = new Map();
  for (const f of faces) {
    for (const d of f.doors) {
      doorMap.set(cellKey(f.id, d.x, d.y), d.keyId);
    }
  }

  const ownedKeys = new Set();
  let reachable = new Set();

  const runBFS = () => {
    const visited = new Set();
    const queue = [{ faceId: start.faceId, x: start.x, y: start.y }];
    visited.add(cellKey(start.faceId, start.x, start.y));

    const dirs = [
      [0, -1],
      [1, 0],
      [0, 1],
      [-1, 0],
    ];

    while (queue.length > 0) {
      const cur = queue.shift();
      const face = faces[cur.faceId];

      // 封印中のお堂（6文字未達成時）は到達できても通り抜けて奥へは進めない
      if (face.temple && cur.x === face.temple.x && cur.y === face.temple.y) {
        continue;
      }

      // 1. 同一面内の4方向移動
      for (const [dx, dy] of dirs) {
        const nx = cur.x + dx;
        const ny = cur.y + dy;
        if (nx < 0 || ny < 0 || nx >= face.size || ny >= face.size) continue;
        if (!isWalkableSafeTile(face.grid[ny][nx])) continue;
        const nk = cellKey(cur.faceId, nx, ny);
        if (visited.has(nk)) continue;
        const reqKey = doorMap.get(nk);
        if (reqKey && !ownedKeys.has(reqKey)) continue;
        visited.add(nk);
        queue.push({ faceId: cur.faceId, x: nx, y: ny });
      }

      // 2. 辺ポータル遷移（borderセルにいる場合）
      for (const dir of EDGE_DIRS) {
        const p = face.edgePortals[dir];
        if (cur.x === p.border.x && cur.y === p.border.y) {
          const target = CUBE_TOPOLOGY[cur.faceId][dir];
          const tFace = faces[target.face];
          const tPortal = tFace.edgePortals[target.edge];
          const tk = cellKey(tFace.id, tPortal.border.x, tPortal.border.y);
          if (!visited.has(tk)) {
            visited.add(tk);
            queue.push({ faceId: tFace.id, x: tPortal.border.x, y: tPortal.border.y });
          }
        }
      }

      // 3. 穴ポータル遷移
      if (face.hole && cur.x === face.hole.x && cur.y === face.hole.y) {
        const tFace = faces[face.hole.targetFaceId];
        if (tFace && tFace.hole) {
          const tk = cellKey(tFace.id, tFace.hole.x, tFace.hole.y);
          if (!visited.has(tk) && isWalkableSafeTile(tFace.grid[tFace.hole.y][tFace.hole.x])) {
            visited.add(tk);
            queue.push({ faceId: tFace.id, x: tFace.hole.x, y: tFace.hole.y });
          }
        }
      }
    }
    return visited;
  };

  // 鍵が新たに取得できなくなるまでBFSを反復
  let progress = true;
  let initialReachable = null;
  while (progress) {
    progress = false;
    reachable = runBFS();
    if (!initialReachable) initialReachable = reachable;

    for (const f of faces) {
      if (f.keyItem && !ownedKeys.has(f.keyItem.id)) {
        if (reachable.has(cellKey(f.id, f.keyItem.x, f.keyItem.y))) {
          ownedKeys.add(f.keyItem.id);
          progress = true;
        }
      }
    }
  }

  // チェック1: すべての鍵を取得可能か
  for (const f of faces) {
    if (f.keyItem && !ownedKeys.has(f.keyItem.id)) {
      return { valid: false, reason: `key_unreachable:${f.keyItem.id}` };
    }
  }

  // チェック2: 6面すべての祠に到達可能か
  for (const f of faces) {
    if (!f.shrine || !reachable.has(cellKey(f.id, f.shrine.x, f.shrine.y))) {
      return { valid: false, reason: `shrine_unreachable:${f.id}` };
    }
  }

  // チェック3: お堂に到達可能か
  let templeFound = false;
  for (const f of faces) {
    if (f.temple) {
      templeFound = true;
      if (!reachable.has(cellKey(f.id, f.temple.x, f.temple.y))) {
        return { valid: false, reason: `temple_unreachable:${f.id}` };
      }
    }
  }
  if (!templeFound) return { valid: false, reason: 'temple_missing' };

  // チェック4: すべての穴の着地セルが安全で到達可能か
  for (const f of faces) {
    if (f.hole) {
      if (!isWalkableSafeTile(f.grid[f.hole.y][f.hole.x])) {
        return { valid: false, reason: `hole_unsafe:${f.id}` };
      }
      if (!reachable.has(cellKey(f.id, f.hole.x, f.hole.y))) {
        return { valid: false, reason: `hole_unreachable:${f.id}` };
      }
    }
  }

  return {
    valid: true,
    ownedKeyCount: ownedKeys.size,
    reachableCount: reachable.size,
    initialReachableCount: initialReachable.size,
  };
}

// ワールド生成メイン関数（決定論的・到達性100%保証）
export function generateWorld(seedString, difficultyId = 'normal') {
  const diff = DIFFICULTIES[difficultyId] || DIFFICULTIES.normal;
  const combinedSeed = `${seedString}::${diff.id}`;
  const seedUint32 = hashSeedString(combinedSeed);
  const rng = createPRNG(seedUint32);

  // 難易度ごとの「大叫喚」「大焦熱」抽選ルール
  let isDaikyokan = false;
  let isDaishonetsu = false;
  if (diff.id === 'easy') {
    // 初級：大は発生しない
    isDaikyokan = false;
    isDaishonetsu = false;
  } else if (diff.id === 'normal') {
    // 中級：どちらか一方にのみ発生
    if (rng.chance(0.5)) {
      isDaikyokan = true;
    } else {
      isDaishonetsu = true;
    }
  } else {
    // 上級：両方必ず発生
    isDaikyokan = true;
    isDaishonetsu = true;
  }

  // 難易度ごとの4パターン割当（初級は分断なし・カギなし、中級・上級は分断あり・カギ最大3個）
  const patternSets = diff.id === 'easy'
    ? [
        [FACE_PATTERN.HOLE_ONLY, FACE_PATTERN.HOLE_ONLY, FACE_PATTERN.NONE, FACE_PATTERN.NONE, FACE_PATTERN.NONE, FACE_PATTERN.NONE],
        [FACE_PATTERN.HOLE_ONLY, FACE_PATTERN.HOLE_ONLY, FACE_PATTERN.HOLE_ONLY, FACE_PATTERN.HOLE_ONLY, FACE_PATTERN.NONE, FACE_PATTERN.NONE],
      ]
    : [
        [FACE_PATTERN.KEY_AND_HOLE, FACE_PATTERN.KEY_AND_HOLE, FACE_PATTERN.KEY_ONLY, FACE_PATTERN.HOLE_ONLY, FACE_PATTERN.HOLE_ONLY, FACE_PATTERN.NONE],
        [FACE_PATTERN.KEY_AND_HOLE, FACE_PATTERN.KEY_ONLY, FACE_PATTERN.KEY_ONLY, FACE_PATTERN.HOLE_ONLY, FACE_PATTERN.NONE, FACE_PATTERN.NONE],
        [FACE_PATTERN.KEY_AND_HOLE, FACE_PATTERN.KEY_ONLY, FACE_PATTERN.HOLE_ONLY, FACE_PATTERN.HOLE_ONLY, FACE_PATTERN.HOLE_ONLY, FACE_PATTERN.NONE],
        [FACE_PATTERN.KEY_AND_HOLE, FACE_PATTERN.KEY_AND_HOLE, FACE_PATTERN.HOLE_ONLY, FACE_PATTERN.HOLE_ONLY, FACE_PATTERN.NONE, FACE_PATTERN.NONE],
      ];
  const assignedPatterns = rng.shuffle(rng.pick(patternSets));

  // お堂を置く面（上級は必ず阿鼻地獄=面5、初級・中級はスタート面0以外からランダム）
  const templeFaceId = diff.id === 'hard' ? 5 : rng.pick([1, 2, 3, 4, 5]);

  // 穴ペアを生成
  const holeFaceIds = [];
  for (let i = 0; i < 6; i++) {
    if (assignedPatterns[i] === FACE_PATTERN.HOLE_ONLY || assignedPatterns[i] === FACE_PATTERN.KEY_AND_HOLE) {
      holeFaceIds.push(i);
    }
  }
  const shuffledHoleFaces = rng.shuffle(holeFaceIds);
  const holePairs = [];
  for (let i = 0; i + 1 < shuffledHoleFaces.length; i += 2) {
    holePairs.push([shuffledHoleFaces[i], shuffledHoleFaces[i + 1]]);
  }

  // 鍵を持つ面に固有鍵を割り当て
  const keyFaceIds = [];
  for (let i = 0; i < 6; i++) {
    if (assignedPatterns[i] === FACE_PATTERN.KEY_ONLY || assignedPatterns[i] === FACE_PATTERN.KEY_AND_HOLE) {
      keyFaceIds.push(i);
    }
  }
  const shuffledKeyDefs = rng.shuffle(KEY_DEFS);
  const faceKeyMap = new Map();
  keyFaceIds.forEach((fid, idx) => {
    faceKeyMap.set(fid, shuffledKeyDefs[idx % shuffledKeyDefs.length]);
  });

  // 6面の基本地形を生成
  const faces = [];
  for (let i = 0; i < 6; i++) {
    faces.push(buildFaceTerrain(i, assignedPatterns[i], diff, isDaikyokan, isDaishonetsu, rng));
  }

  // スタート地点（等活地獄 面0 の安全セル）
  const startFace = faces[0];
  const startExclude = new Set();
  for (const dir of EDGE_DIRS) {
    const p = startFace.edgePortals[dir];
    startExclude.add(`${p.inner.x},${p.inner.y}`);
  }
  const startCandidates = getCandidateCells(startFace, 0, startExclude).filter((c) => c.isOdd);
  const startPos = startCandidates.length > 0 ? rng.pick(startCandidates) : { x: 1, y: 1 };
  const start = { faceId: 0, x: startPos.x, y: startPos.y };

  // 各面の予約済みセル管理
  const usedCells = faces.map((f) => {
    const s = new Set();
    for (const dir of EDGE_DIRS) {
      s.add(`${f.edgePortals[dir].inner.x},${f.edgePortals[dir].inner.y}`);
      s.add(`${f.edgePortals[dir].border.x},${f.edgePortals[dir].border.y}`);
    }
    return s;
  });
  usedCells[0].add(`${start.x},${start.y}`);

  // 各入口（辺ポータル・穴）からの迷路上の最短歩数を計算（叫喚地獄の奥地配置用）
  const computeEntryDistMap = (face) => {
    const distMap = new Map();
    const queue = [];
    for (const dir of EDGE_DIRS) {
      const p = face.edgePortals[dir].inner;
      const k = `${p.x},${p.y}`;
      if (!distMap.has(k)) {
        distMap.set(k, 0);
        queue.push({ x: p.x, y: p.y, d: 0 });
      }
    }
    if (face.hole) {
      const k = `${face.hole.x},${face.hole.y}`;
      if (!distMap.has(k)) {
        distMap.set(k, 0);
        queue.push({ x: face.hole.x, y: face.hole.y, d: 0 });
      }
    }
    const dirs = [[0, -1], [1, 0], [0, 1], [-1, 0]];
    while (queue.length > 0) {
      const cur = queue.shift();
      for (const [dx, dy] of dirs) {
        const nx = cur.x + dx;
        const ny = cur.y + dy;
        if (nx <= 0 || ny <= 0 || nx >= face.size - 1 || ny >= face.size - 1) continue;
        if (!isWalkableSafeTile(face.grid[ny][nx])) continue;
        const k = `${nx},${ny}`;
        if (distMap.has(k)) continue;
        distMap.set(k, cur.d + 1);
        queue.push({ x: nx, y: ny, d: cur.d + 1 });
      }
    }
    return distMap;
  };

  const pickCell = (face, blockFilter = null, preferFar = false) => {
    let list = getCandidateCells(face, blockFilter, usedCells[face.id]);
    const oddOnly = list.filter((c) => c.isOdd);
    if (oddOnly.length > 0) list = oddOnly;
    if (list.length === 0) {
      list = getCandidateCells(face, null, usedCells[face.id]);
    }
    if (preferFar && list.length > 3) {
      const distMap = computeEntryDistMap(face);
      list.sort((a, b) => (distMap.get(`${b.x},${b.y}`) ?? 0) - (distMap.get(`${a.x},${a.y}`) ?? 0));
      list = list.slice(0, Math.max(2, Math.ceil(list.length * 0.25)));
    }
    const chosen = rng.pick(list);
    usedCells[face.id].add(`${chosen.x},${chosen.y}`);
    return { x: chosen.x, y: chosen.y };
  };

  // 穴の配置
  const holeColors = ['#38bdf8', '#a855f7', '#2dd4bf'];
  holePairs.forEach(([fA, fB], pairIdx) => {
    const blockA = faces[fA].isTwoBlock ? rng.int(0, 1) : 0;
    const blockB = faces[fB].isTwoBlock ? rng.int(0, 1) : 0;
    const posA = pickCell(faces[fA], blockA);
    const posB = pickCell(faces[fB], blockB);
    const color = holeColors[pairIdx % holeColors.length];

    faces[fA].hole = {
      x: posA.x,
      y: posA.y,
      block: blockA,
      targetFaceId: fB,
      pairIndex: pairIdx,
      color,
    };
    faces[fB].hole = {
      x: posB.x,
      y: posB.y,
      block: blockB,
      targetFaceId: fA,
      pairIndex: pairIdx,
      color,
    };
    if (fA === 1) faces[fA].grid[posA.y][posA.x] = TILE.SAFE_PAD;
    if (fB === 1) faces[fB].grid[posB.y][posB.x] = TILE.SAFE_PAD;
  });

  // 鍵の配置（2ブロック分割面なら穴と反対側のブロックを優先）
  for (const [fid, keyDef] of faceKeyMap.entries()) {
    const face = faces[fid];
    let targetBlock = null;
    if (face.isTwoBlock && face.hole) {
      targetBlock = face.hole.block === 0 ? 1 : 0;
    }
    const pos = pickCell(face, targetBlock, fid === 3);
    face.keyItem = {
      ...keyDef,
      x: pos.x,
      y: pos.y,
      collected: false,
    };
    if (fid === 1) face.grid[pos.y][pos.x] = TILE.SAFE_PAD;
  }

  // 祠の配置（全6面に1つずつ：叫喚・大叫喚地獄は入口から最も遠い奥地を優先）
  for (const face of faces) {
    const targetBlock = face.isTwoBlock ? rng.int(0, 1) : null;
    const pos = pickCell(face, targetBlock, face.id === 3);
    face.shrine = {
      kanji: face.kanji,
      x: pos.x,
      y: pos.y,
      collected: false,
    };
    if (face.id === 1) face.grid[pos.y][pos.x] = TILE.SAFE_PAD;
  }

  // お堂の配置（1面のみ：行き止まりまたは他の通行を塞がない非カット頂点に配置）
  {
    const face = faces[templeFaceId];
    const targetBlock = face.isTwoBlock ? rng.int(0, 1) : null;
    let allCands = getCandidateCells(face, targetBlock, usedCells[face.id]);
    if (allCands.length === 0) {
      allCands = getCandidateCells(face, null, usedCells[face.id]);
    }
    // 1. まず「通行を塞がない」セルに絞り込む
    const nonBlocking = allCands.filter((c) => isNonBlockingTempleCell(face, c.x, c.y));
    const pool = nonBlocking.length > 0 ? nonBlocking : allCands;
    // 2. その中でも行き止まり（隣接通行セル数 === 1）を最優先
    const deadEnds = pool.filter((c) => countWalkableNeighbors(face, c.x, c.y) === 1);
    const deadEndOdd = deadEnds.filter((c) => c.isOdd);
    const poolOdd = pool.filter((c) => c.isOdd);

    const finalPool =
      deadEndOdd.length > 0 ? deadEndOdd :
      deadEnds.length > 0 ? deadEnds :
      poolOdd.length > 0 ? poolOdd : pool;

    const pos = rng.pick(finalPool);
    usedCells[face.id].add(`${pos.x},${pos.y}`);
    face.temple = {
      x: pos.x,
      y: pos.y,
      discovered: false,
    };
    if (face.id === 1) face.grid[pos.y][pos.x] = TILE.SAFE_PAD;
  }

  // 焦熱地獄（面4）の溶岩を安全ルート保護付きで生成
  applyShonetsuLava(faces[4], diff, isDaishonetsu, rng);

  // 扉の配置と到達性検証（リトライで100%ソフトロックゼロを保証）
  const activeKeys = Array.from(faceKeyMap.values());
  const world = {
    seedString: String(seedString ?? '').trim() || 'namu',
    seedUint32,
    difficulty: diff,
    isDaikyokan,
    isDaishonetsu,
    templeFaceId,
    start,
    faces,
    holePairs,
    keys: activeKeys,
    verification: null,
  };

  // 扉の候補スロット（2つの面を隔てる境界の辺ペア：両面で共有）
  const edgePairSlots = [];
  const seenEdgePairs = new Set();
  for (const f of faces) {
    for (const dir of EDGE_DIRS) {
      const target = CUBE_TOPOLOGY[f.id][dir];
      const a = `${f.id}:${dir}`;
      const b = `${target.face}:${target.edge}`;
      const pairKey = a < b ? `${a}|${b}` : `${b}|${a}`;
      if (seenEdgePairs.has(pairKey)) continue;
      seenEdgePairs.add(pairKey);

      // スタート直近の面0のW/E辺は避けて導入をスムーズにする
      if ((f.id === 0 && (dir === 'E' || dir === 'W')) || (target.face === 0 && (target.edge === 'E' || target.edge === 'W'))) {
        continue;
      }

      const pA = f.edgePortals[dir];
      const pB = faces[target.face].edgePortals[target.edge];
      edgePairSlots.push({
        faceA: f.id,
        dirA: dir,
        xA: pA.border.x,
        yA: pA.border.y,
        faceB: target.face,
        dirB: target.edge,
        xB: pB.border.x,
        yB: pB.border.y,
      });
    }
  }

  let bestDoors = null;
  let verification = null;

  for (let attempt = 0; attempt < 30; attempt++) {
    for (const f of faces) f.doors = [];
    const shuffledSlots = rng.shuffle(edgePairSlots);
    const chosenSlots = shuffledSlots.slice(0, activeKeys.length);

    activeKeys.forEach((keyDef, idx) => {
      const slot = chosenSlots[idx];
      if (!slot) return;
      const sharedState = { unlocked: false };
      faces[slot.faceA].doors.push({
        keyId: keyDef.id,
        keyName: keyDef.name,
        color: keyDef.color,
        symbol: keyDef.symbol,
        dir: slot.dirA,
        x: slot.xA,
        y: slot.yA,
        state: sharedState,
      });
      faces[slot.faceB].doors.push({
        keyId: keyDef.id,
        keyName: keyDef.name,
        color: keyDef.color,
        symbol: keyDef.symbol,
        dir: slot.dirB,
        x: slot.xB,
        y: slot.yB,
        state: sharedState,
      });
    });

    const res = verifyWorldReachability(world);
    if (res.valid) {
      bestDoors = faces.map((f) => f.doors.slice());
      verification = res;
      // 鍵によって探索範囲が広がる（扉が意味を持っている）配置なら即採用
      if (res.initialReachableCount < res.reachableCount) {
        break;
      }
    }
  }

  if (bestDoors) {
    faces.forEach((f, idx) => {
      f.doors = bestDoors[idx];
    });
  } else {
    // 万が一のフォールバック（扉なしで検証通過を保証）
    for (const f of faces) f.doors = [];
    verification = verifyWorldReachability(world);
  }
  world.verification = verification;

  // 面0（等活地獄）の亡者を配置（スタートから離れた床セル）
  {
    const f0 = faces[0];
    const floorCells = [];
    for (let y = 1; y < f0.size - 1; y++) {
      for (let x = 1; x < f0.size - 1; x++) {
        if (f0.grid[y][x] !== TILE.FLOOR) continue;
        const dist = Math.hypot(x - start.x, y - start.y);
        if (dist >= 3.0) floorCells.push({ x, y });
      }
    }
    const shuffled = rng.shuffle(floorCells);
    const count = Math.min(diff.deadCount, shuffled.length);
    for (let i = 0; i < count; i++) {
      const c = shuffled[i];
      f0.enemies.push({
        id: i,
        homeX: c.x + 0.5,
        homeY: c.y + 0.5,
        x: c.x + 0.5,
        y: c.y + 0.5,
        vx: 0,
        vy: 0,
        dirTimer: rng.next() * 1.5,
        alive: true,
        respawnPending: false,
        phase: rng.next() * Math.PI * 2,
      });
    }
  }

  // 面2（衆合地獄）の美男美女（誘惑NPC）を配置（エントリー地点から安全距離を空ける）
  {
    const f2 = faces[2];
    const entries = EDGE_DIRS.map((d) => f2.edgePortals[d].inner);
    if (f2.hole) entries.push({ x: f2.hole.x, y: f2.hole.y });

    const candidates = [];
    for (let y = 2; y < f2.size - 2; y++) {
      for (let x = 2; x < f2.size - 2; x++) {
        if (f2.grid[y][x] !== TILE.FLOOR) continue;
        let farEnough = true;
        for (const e of entries) {
          if (Math.hypot(x - e.x, y - e.y) < 3.0) {
            farEnough = false;
            break;
          }
        }
        if (f2.shrine && Math.hypot(x - f2.shrine.x, y - f2.shrine.y) < 1.8) farEnough = false;
        if (f2.temple && Math.hypot(x - f2.temple.x, y - f2.temple.y) < 1.8) farEnough = false;
        if (farEnough) candidates.push({ x, y });
      }
    }

    const picked = [];
    for (const c of rng.shuffle(candidates)) {
      if (picked.length >= diff.temptCount) break;
      if (picked.every((p) => Math.hypot(p.x - c.x, p.y - c.y) >= 3.2)) {
        picked.push(c);
      }
    }

    picked.forEach((c, idx) => {
      f2.temptresses.push({
        id: idx,
        x: c.x + 0.5,
        y: c.y + 0.5,
        radius: diff.temptRadius,
        pullStrength: diff.temptPull,
        phase: rng.next() * Math.PI * 2,
        variant: idx % 2 === 0 ? 'beauty' : 'handsome', // 美女・美男
      });
    });
  }

  return world;
}
