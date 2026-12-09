import { TILE, EDGE_DIRS, KANJI_LIST } from './config.js';
import { CUBE_TOPOLOGY } from './cube.js';

export class GameEngine {
  constructor(world, input, sound, callbacks = {}) {
    this.world = world;
    this.input = input;
    this.sound = sound;
    this.callbacks = callbacks;

    this.status = 'playing'; // 'playing' | 'cleared'
    this.paused = false;
    this.elapsedTime = 0;

    this.currentFaceId = world.start.faceId;
    this.player = {
      x: world.start.x + 0.5,
      y: world.start.y + 0.5,
      vx: 0,
      vy: 0,
      radius: 0.27,
    };

    // 各面の直近エントリー地点（落下・溶岩・捕獲復帰先）
    this.faceEntryPos = {};
    for (const f of world.faces) {
      const p = f.edgePortals.S.inner;
      this.faceEntryPos[f.id] = { x: p.x + 0.5, y: p.y + 0.5 };
    }
    this.faceEntryPos[world.start.faceId] = {
      x: world.start.x + 0.5,
      y: world.start.y + 0.5,
    };

    // 進行フラグ（復帰しても絶対に失われない）
    this.collectedKanji = new Set();
    this.ownedKeys = new Map(); // keyId -> keyDef
    this.discoveredTempleFaceName = null;
    this.isPurified = false; // 6文字揃いで画面が澄み渡る

    // 各種タイマー・演出状態
    this.introDuration = 1.25;
    this.introTimer = this.introDuration; // 開始時に右上からふよふよ降りてくる演出
    this.pingTimer = 0;                   // 着地・面移動直後の現在地ガイド波紋
    this.trail = [];                      // 魂の光の尾（トレイル）
    this.transitionTimer = 0;
    this.transitionDuration = 0.35;
    this.transitionLabel = '';
    this.needLeaveHole = false; // 穴ワープ・穴復帰後、完全に離れるまで再ワープ無効
    this.invulnTimer = 0; // 衆合復帰後の3秒無敵・引力無効など
    this.barrierCooldown = 0;
    this.doorMsgCooldown = 0;

    // 等活地獄：30秒周期の風
    this.windPeriod = 30.0;
    this.windTimer = this.windPeriod;
    this.windEffectTimer = 0;

    // 刻印・トースト・画面揺れ演出
    this.kanjiFlash = null; // { text, timer, maxTimer, isAllSix }
    this.toast = null;      // { text, timer, tone }
    this.shakeTimer = 0;
    this.purifyProgress = 0; // 0..1 で澄み渡りトーン補間
    this.temptPullVisual = 0; // 衆合地獄の誘惑強度（0..1）

    this.stats = {
      faceMoves: 0,
      holeWarps: 0,
      falls: 0,
      knockbacks: 0,
      captures: 0,
    };

    this.notifyHUD();
  }

  get currentFace() {
    return this.world.faces[this.currentFaceId];
  }

  showToast(text, duration = 2.4, tone = 'info') {
    this.toast = { text, timer: duration, maxTimer: duration, tone };
    if (this.callbacks.onToast) {
      this.callbacks.onToast(text, tone, Math.round(duration * 1000));
    }
  }

  notifyHUD() {
    if (this.callbacks.onHUDUpdate) {
      this.callbacks.onHUDUpdate(this.getHUDState());
    }
  }

  getHUDState() {
    const face = this.currentFace;
    return {
      faceId: face.id,
      faceName: face.name,
      faceDesc: face.desc,
      pattern: face.pattern,
      isTwoBlock: face.isTwoBlock,
      elapsedTime: this.elapsedTime,
      collectedKanji: Array.from(this.collectedKanji),
      ownedKeys: Array.from(this.ownedKeys.values()),
      discoveredTempleFaceName: this.discoveredTempleFaceName,
      isPurified: this.isPurified,
      windTimer: this.windTimer,
      invulnTimer: this.invulnTimer,
      status: this.status,
    };
  }

  update(dt) {
    if (this.status !== 'playing' || this.paused) return;

    const clampedDt = Math.min(dt, 0.05);

    // 開始時の降下演出中（着地してからタイマー開始）
    if (this.introTimer > 0) {
      this.introTimer = Math.max(0, this.introTimer - clampedDt);
      this.player.vx = 0;
      this.player.vy = 0;
      if (this.introTimer === 0) {
        this.pingTimer = 1.8;
        this.sound.playFaceTransition();
      }
      return;
    }

    this.elapsedTime += clampedDt;

    if (this.pingTimer > 0) this.pingTimer = Math.max(0, this.pingTimer - clampedDt);
    if (this.invulnTimer > 0) this.invulnTimer = Math.max(0, this.invulnTimer - clampedDt);
    if (this.barrierCooldown > 0) this.barrierCooldown = Math.max(0, this.barrierCooldown - clampedDt);
    if (this.doorMsgCooldown > 0) this.doorMsgCooldown = Math.max(0, this.doorMsgCooldown - clampedDt);
    if (this.shakeTimer > 0) this.shakeTimer = Math.max(0, this.shakeTimer - clampedDt);
    if (this.windEffectTimer > 0) this.windEffectTimer = Math.max(0, this.windEffectTimer - clampedDt);

    if (this.isPurified && this.purifyProgress < 1) {
      this.purifyProgress = Math.min(1, this.purifyProgress + clampedDt * 0.7);
    }

    if (this.kanjiFlash) {
      this.kanjiFlash.timer -= clampedDt;
      if (this.kanjiFlash.timer <= 0) this.kanjiFlash = null;
    }
    if (this.toast) {
      this.toast.timer -= clampedDt;
      if (this.toast.timer <= 0) this.toast = null;
    }

    // 等活地獄の30秒周期の風は常時進行
    this.updateTokatsuWind(clampedDt);

    // 面遷移演出中は移動をロック（軸混乱防止）
    if (this.transitionTimer > 0) {
      this.transitionTimer = Math.max(0, this.transitionTimer - clampedDt);
      this.player.vx = 0;
      this.player.vy = 0;
      return;
    }

    // 入力取得＆移動計算（ジャイロは傾きの大きさに応じてより速く転がる）
    const vec = this.input.getVector();
    const inputMag = Math.min(1, Math.hypot(vec.x, vec.y));
    const isGyro = vec.source === 'gyro';

    const accel = isGyro ? 28.0 : 18.0;
    const maxSpeed = isGyro ? (1.2 + inputMag * 6.0) : 4.8;
    const friction = isGyro ? 5.8 : 7.5;

    this.player.vx += vec.x * accel * clampedDt;
    this.player.vy += vec.y * accel * clampedDt;

    // 衆合地獄（面2）の美男美女による引力
    this.temptPullVisual = 0;
    if (this.currentFaceId === 2) {
      this.applyShugoTemptation(clampedDt);
    }

    // 摩擦減衰
    const damp = Math.exp(-friction * clampedDt);
    this.player.vx *= damp;
    this.player.vy *= damp;

    const speed = Math.hypot(this.player.vx, this.player.vy);
    if (speed > maxSpeed) {
      this.player.vx = (this.player.vx / speed) * maxSpeed;
      this.player.vy = (this.player.vy / speed) * maxSpeed;
    }

    // 扉の近接解錠チェック
    this.checkDoors();

    // 位置更新と壁・扉衝突解決
    this.moveAndCollide(clampedDt);

    // 魂の光の尾（トレイル）を更新
    const lastT = this.trail[this.trail.length - 1];
    if (!lastT || Math.hypot(this.player.x - lastT.x, this.player.y - lastT.y) > 0.07) {
      this.trail.push({ x: this.player.x, y: this.player.y });
      if (this.trail.length > 10) this.trail.shift();
    } else if (speed < 0.15 && this.trail.length > 0) {
      this.trail.shift();
    }

    // 面別ギミック更新
    if (this.currentFaceId === 0) {
      this.updateTokatsuEnemies(clampedDt);
    } else if (this.currentFaceId === 1) {
      this.checkKokujoRope();
    } else if (this.currentFaceId === 4) {
      this.checkShonetsuLava();
    }

    // アイテム・祠・お堂・穴・辺ポータルの判定
    this.checkPickupsAndGoals();
    this.checkHoleWarp();
    this.checkEdgePortals();
  }

  // セルがプレイヤーにとって壁（通行不可）か
  isSolidCell(face, cx, cy) {
    if (cx < 0 || cy < 0 || cx >= face.size || cy >= face.size) return true;
    if (face.grid[cy][cx] === TILE.WALL) return true;
    for (const d of face.doors) {
      if (!d.state.unlocked && d.x === cx && d.y === cy) return true;
    }
    return false;
  }

  moveAndCollide(dt) {
    const face = this.currentFace;
    const p = this.player;

    // X軸移動
    p.x += p.vx * dt;
    this.resolveCollisions(face, p);

    // Y軸移動
    p.y += p.vy * dt;
    this.resolveCollisions(face, p);
  }

  resolveCollisions(face, p) {
    const r = p.radius;
    const minX = Math.floor(p.x - r) - 1;
    const maxX = Math.floor(p.x + r) + 1;
    const minY = Math.floor(p.y - r) - 1;
    const maxY = Math.floor(p.y + r) + 1;

    for (let cy = minY; cy <= maxY; cy++) {
      for (let cx = minX; cx <= maxX; cx++) {
        if (!this.isSolidCell(face, cx, cy)) continue;
        const nearestX = Math.max(cx, Math.min(p.x, cx + 1));
        const nearestY = Math.max(cy, Math.min(p.y, cy + 1));
        const dx = p.x - nearestX;
        const dy = p.y - nearestY;
        const distSq = dx * dx + dy * dy;

        if (distSq < r * r) {
          const dist = Math.sqrt(distSq);
          if (dist > 0.0001) {
            const overlap = r - dist;
            p.x += (dx / dist) * overlap;
            p.y += (dy / dist) * overlap;
          } else {
            p.x += 0.02;
          }
        }
      }
    }
  }

  checkDoors() {
    const face = this.currentFace;
    const p = this.player;
    for (const d of face.doors) {
      if (d.state.unlocked) continue;
      const dist = Math.hypot(p.x - (d.x + 0.5), p.y - (d.y + 0.5));
      if (dist < 0.95) {
        if (this.ownedKeys.has(d.keyId)) {
          d.state.unlocked = true;
          this.sound.playUnlock();
          this.showToast(`${d.keyName}で境界の扉を開錠した！`, 2.2, 'key');
          this.notifyHUD();
        } else if (this.doorMsgCooldown <= 0) {
          this.doorMsgCooldown = 1.6;
          this.sound.playBarrier();
          this.showToast(`封印扉：『${d.keyName}』が必要だ`, 2.0, 'warn');
        }
      }
    }
  }

  // 1. 等活地獄：30秒周期の風と亡者復活
  updateTokatsuWind(dt) {
    this.windTimer -= dt;
    if (this.windTimer <= 0) {
      this.windTimer = this.windPeriod;
      this.windEffectTimer = 1.8;

      const f0 = this.world.faces[0];
      let revived = 0;
      for (const e of f0.enemies) {
        if (!e.alive) {
          // プレイヤーが等活地獄にいる場合、すぐ近くには復活させない（詰み・即死防止）
          if (this.currentFaceId === 0) {
            const distToHome = Math.hypot(e.homeX - this.player.x, e.homeY - this.player.y);
            if (distToHome < 2.4) {
              // 離れた床に復活させる
              const alt = this.findSafeRespawnNear(f0, this.player.x, this.player.y, 2.8);
              e.x = alt.x;
              e.y = alt.y;
            } else {
              e.x = e.homeX;
              e.y = e.homeY;
            }
          } else {
            e.x = e.homeX;
            e.y = e.homeY;
          }
          e.alive = true;
          revived++;
        }
      }

      if (this.currentFaceId === 0) {
        this.sound.playWind();
        this.showToast(
          revived > 0 ? '冷たい風が吹き、亡者たちが蘇った…！' : '等活の風が吹き抜けた…',
          2.4,
          'warn'
        );
      }
    }
  }

  findSafeRespawnNear(face, px, py, minDist) {
    for (let y = 1; y < face.size - 1; y++) {
      for (let x = 1; x < face.size - 1; x++) {
        if (face.grid[y][x] === TILE.FLOOR) {
          if (Math.hypot(x + 0.5 - px, y + 0.5 - py) >= minDist) {
            return { x: x + 0.5, y: y + 0.5 };
          }
        }
      }
    }
    return { x: 1.5, y: 1.5 };
  }

  // 6つの印が揃った瞬間：等活地獄の亡者が増員され、プレイヤーを追尾するようになる
  awakenTokatsuEnemies() {
    const f0 = this.world.faces[0];
    const extraCount = 4;
    const candidates = [];
    for (let y = 1; y < f0.size - 1; y++) {
      for (let x = 1; x < f0.size - 1; x++) {
        if (f0.grid[y][x] !== TILE.FLOOR) continue;
        if (this.currentFaceId === 0 && Math.hypot(x + 0.5 - this.player.x, y + 0.5 - this.player.y) < 3.0) {
          continue;
        }
        candidates.push({ x: x + 0.5, y: y + 0.5 });
      }
    }

    for (let i = 0; i < extraCount && candidates.length > 0; i++) {
      const idx = Math.floor(Math.random() * candidates.length);
      const pos = candidates.splice(idx, 1)[0];
      f0.enemies.push({
        id: f0.enemies.length,
        homeX: pos.x,
        homeY: pos.y,
        x: pos.x,
        y: pos.y,
        vx: 0,
        vy: 0,
        dirTimer: 0.4,
        alive: true,
        respawnPending: false,
        phase: Math.random() * Math.PI * 2,
      });
    }

    // 消えていた亡者も安全距離外で復活
    for (const e of f0.enemies) {
      if (!e.alive) {
        if (this.currentFaceId === 0 && Math.hypot(e.homeX - this.player.x, e.homeY - this.player.y) < 2.6) {
          const alt = this.findSafeRespawnNear(f0, this.player.x, this.player.y, 2.8);
          e.x = alt.x;
          e.y = alt.y;
        } else {
          e.x = e.homeX;
          e.y = e.homeY;
        }
        e.alive = true;
      }
    }
  }

  updateTokatsuEnemies(dt) {
    const face = this.world.faces[0];
    const baseSpeed = this.world.difficulty.deadSpeed;
    const chaseMode = this.isPurified;
    const speed = chaseMode ? baseSpeed * 1.15 : baseSpeed;

    for (const e of face.enemies) {
      if (!e.alive) continue;
      e.phase += dt * (chaseMode ? 5.2 : 3.5);

      if (chaseMode) {
        // 6つの印が揃った後はプレイヤーへ向かって追尾する
        const toPx = this.player.x - e.x;
        const toPy = this.player.y - e.y;
        const toDist = Math.hypot(toPx, toPy) || 0.001;
        e.vx = (toPx / toDist) * speed;
        e.vy = (toPy / toDist) * speed;

        // X・Y軸を個別に移動して壁沿いに回り込めるようにする
        const tryX = e.x + e.vx * dt;
        const cxX = Math.floor(tryX);
        const cyX = Math.floor(e.y);
        if (cxX > 0 && cyX > 0 && cxX < face.size - 1 && cyX < face.size - 1 && face.grid[cyX][cxX] === TILE.FLOOR) {
          e.x = tryX;
        }

        const tryY = e.y + e.vy * dt;
        const cxY = Math.floor(e.x);
        const cyY = Math.floor(tryY);
        if (cxY > 0 && cyY > 0 && cxY < face.size - 1 && cyY < face.size - 1 && face.grid[cyY][cxY] === TILE.FLOOR) {
          e.y = tryY;
        }
      } else {
        e.dirTimer -= dt;
        if (e.dirTimer <= 0) {
          e.dirTimer = 0.8 + Math.random() * 1.4;
          const angle = Math.random() * Math.PI * 2;
          e.vx = Math.cos(angle) * speed;
          e.vy = Math.sin(angle) * speed;
        }

        const nx = e.x + e.vx * dt;
        const ny = e.y + e.vy * dt;
        const cx = Math.floor(nx);
        const cy = Math.floor(ny);

        if (cx > 0 && cy > 0 && cx < face.size - 1 && cy < face.size - 1 && face.grid[cy][cx] === TILE.FLOOR) {
          e.x = nx;
          e.y = ny;
        } else {
          e.vx = -e.vx;
          e.vy = -e.vy;
          e.dirTimer = 0.25;
        }
      }

      // プレイヤー接触：ノックバック＋亡者は一時消滅（通行止め防止）
      const dx = this.player.x - e.x;
      const dy = this.player.y - e.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 0.52) {
        e.alive = false;
        const nxDir = dist > 0.001 ? dx / dist : 1;
        const nyDir = dist > 0.001 ? dy / dist : 0;
        this.player.vx = nxDir * 5.2;
        this.player.vy = nyDir * 5.2;
        this.shakeTimer = 0.25;
        this.stats.knockbacks++;
        this.sound.playKnockback();
        this.showToast('亡者に弾かれた！（亡者は一時消滅）', 1.7, 'warn');
      }
    }
  }

  // 2. 黒縄地獄：一本綱渡り判定
  checkKokujoRope() {
    if (this.invulnTimer > 0) return;
    const face = this.world.faces[1];
    const p = this.player;
    const cx = Math.floor(p.x);
    const cy = Math.floor(p.y);
    if (cx < 0 || cy < 0 || cx >= face.size || cy >= face.size) return;

    const tile = face.grid[cy][cx];
    if (tile === TILE.SAFE_PAD) return;

    if (tile === TILE.ABYSS) {
      this.returnToFaceEntry(1, '黒縄から踏み外した！入口へ戻される', 1.1);
      return;
    }

    if (tile === TILE.ROPE) {
      // 綱の形状（隣接するROPE/SAFE_PAD方向への線分）からの最短距離で厳密判定
      const lx = p.x - (cx + 0.5);
      const ly = p.y - (cy + 0.5);
      const halfW = this.world.difficulty.ropeHalfWidth;

      const isConn = (tx, ty) => {
        if (tx < 0 || ty < 0 || tx >= face.size || ty >= face.size) return false;
        const t = face.grid[ty][tx];
        return t === TILE.ROPE || t === TILE.SAFE_PAD;
      };

      const hasN = isConn(cx, cy - 1);
      const hasS = isConn(cx, cy + 1);
      const hasW = isConn(cx - 1, cy);
      const hasE = isConn(cx + 1, cy);

      let onRope = false;
      // 中心ノード付近
      if (Math.hypot(lx, ly) <= halfW * 1.15) onRope = true;
      // 各接続枝の上
      if (hasN && ly <= 0 && Math.abs(lx) <= halfW) onRope = true;
      if (hasS && ly >= 0 && Math.abs(lx) <= halfW) onRope = true;
      if (hasW && lx <= 0 && Math.abs(ly) <= halfW) onRope = true;
      if (hasE && lx >= 0 && Math.abs(ly) <= halfW) onRope = true;

      if (!onRope) {
        this.returnToFaceEntry(1, '一本綱から落ちた！黒縄地獄の入口へ戻される', 1.1);
      }
    }
  }

  // 3. 衆合地獄：美男美女による誘惑・引力ギミック
  applyShugoTemptation(dt) {
    const face = this.world.faces[2];
    const p = this.player;

    for (const t of face.temptresses) {
      t.phase += dt * 2.6;
      if (this.invulnTimer > 0) continue; // 復帰直後の無敵時間は引力完全無効

      const dx = t.x - p.x;
      const dy = t.y - p.y;
      const dist = Math.hypot(dx, dy);

      if (dist < 0.46) {
        // 捕獲 → 衆合地獄のエントリー地点に戻され、3秒間の引力無効/無敵付与
        this.stats.captures++;
        this.returnToFaceEntry(2, '煩悩に捕らわれた！入口へ戻される（3秒間・引力無効）', 3.0);
        return;
      }

      if (dist < t.radius) {
        const ratio = 1 - dist / t.radius;
        this.temptPullVisual = Math.max(this.temptPullVisual, ratio);
        const pull = t.pullStrength * (0.45 + ratio * 1.35);
        p.vx += (dx / dist) * pull * dt * 4.5;
        p.vy += (dy / dist) * pull * dt * 4.5;
      }
    }
  }

  // 5. （大）焦熱地獄：溶岩判定
  checkShonetsuLava() {
    if (this.invulnTimer > 0) return;
    const face = this.world.faces[4];
    const cx = Math.floor(this.player.x);
    const cy = Math.floor(this.player.y);
    if (cx < 0 || cy < 0 || cx >= face.size || cy >= face.size) return;

    if (face.grid[cy][cx] === TILE.LAVA) {
      this.returnToFaceEntry(4, '溶岩に触れた！焦熱地獄の入口へ戻される', 1.2);
    }
  }

  returnToFaceEntry(faceId, message, invulnSec) {
    const entry = this.faceEntryPos[faceId];
    this.player.x = entry.x;
    this.player.y = entry.y;
    this.player.vx = 0;
    this.player.vy = 0;
    this.trail = [];
    this.pingTimer = 1.4;
    this.invulnTimer = invulnSec;
    this.shakeTimer = 0.35;
    // エントリー地点が穴の上なら、離れるまで再ワープしない
    const f = this.world.faces[faceId];
    if (f && f.hole && Math.hypot(entry.x - (f.hole.x + 0.5), entry.y - (f.hole.y + 0.5)) < 0.8) {
      this.needLeaveHole = true;
    }
    this.stats.falls++;
    this.sound.playReturn();
    this.showToast(message, 2.5, 'danger');
    this.notifyHUD();
  }

  // 鍵・祠・お堂の判定
  checkPickupsAndGoals() {
    const face = this.currentFace;
    const p = this.player;

    // 鍵の取得
    if (face.keyItem && !face.keyItem.collected) {
      const dist = Math.hypot(p.x - (face.keyItem.x + 0.5), p.y - (face.keyItem.y + 0.5));
      if (dist < 0.55) {
        face.keyItem.collected = true;
        this.ownedKeys.set(face.keyItem.id, face.keyItem);
        this.sound.playKey();
        this.showToast(`『${face.keyItem.name}』を手に入れた！`, 2.6, 'key');
        this.notifyHUD();
      }
    }

    // 祠（南無阿弥陀仏）の取得
    if (face.shrine && !face.shrine.collected) {
      const dist = Math.hypot(p.x - (face.shrine.x + 0.5), p.y - (face.shrine.y + 0.5));
      if (dist < 0.58) {
        face.shrine.collected = true;
        this.collectedKanji.add(face.shrine.kanji);

        if (this.collectedKanji.size === KANJI_LIST.length) {
          // 6文字すべて揃った瞬間！
          this.isPurified = true;
          this.awakenTokatsuEnemies();
          this.sound.playAllSixComplete();
          this.kanjiFlash = {
            text: '南無阿弥陀仏',
            timer: 2.8,
            maxTimer: 2.8,
            isAllSix: true,
          };
          if (this.discoveredTempleFaceName) {
            this.showToast(`${this.discoveredTempleFaceName}のお堂へ向かえ`, 4.2, 'holy');
          } else {
            this.showToast('封印された『お堂』を探せ', 4.2, 'holy');
          }
        } else {
          this.sound.playShrine();
          this.kanjiFlash = {
            text: face.shrine.kanji,
            timer: 1.5,
            maxTimer: 1.5,
            isAllSix: false,
          };
          this.showToast(`祠に『${face.shrine.kanji}』の念が刻まれた（${this.collectedKanji.size}/6）`, 2.4, 'holy');
        }
        this.notifyHUD();
      }
    }

    // お堂（極楽往生ゴール）の判定
    if (face.temple) {
      const tx = face.temple.x + 0.5;
      const ty = face.temple.y + 0.5;
      const dist = Math.hypot(p.x - tx, p.y - ty);

      // 難易度別の発見判定：
      // 初級・中級（visible）は画面にお堂が表示されれば発見（阿鼻地獄は視界内に入った時、それ以外の面は面に入った瞬間）
      // 上級（touch）は接触するまで発見とみなさない
      const discoveryMode = this.world.difficulty.templeDiscoveryMode || 'visible';
      if (!face.temple.discovered && discoveryMode === 'visible') {
        const isVisibleOnScreen =
          face.id !== 5 || dist <= this.world.difficulty.abiVision * 0.92;
        if (isVisibleOnScreen) {
          face.temple.discovered = true;
          this.discoveredTempleFaceName = face.name;
          this.showToast(`『お堂』を発見！（${face.name}）`, 2.8, 'holy');
          this.notifyHUD();
        }
      }

      if (dist < 0.62) {
        if (!face.temple.discovered) {
          face.temple.discovered = true;
          this.discoveredTempleFaceName = face.name;
          this.notifyHUD();
        }

        if (this.collectedKanji.size < KANJI_LIST.length) {
          // 結界で入れない
          const dx = p.x - tx;
          const dy = p.y - ty;
          const d = Math.hypot(dx, dy) || 0.01;
          p.x = tx + (dx / d) * 0.72;
          p.y = ty + (dy / d) * 0.72;
          p.vx = (dx / d) * 3.0;
          p.vy = (dy / d) * 3.0;

          if (this.barrierCooldown <= 0) {
            this.barrierCooldown = 1.4;
            this.sound.playBarrier();
            this.showToast('まだ念が揃っていない', 2.4, 'warn');
          }
        } else {
          // 昇天クリア！
          this.status = 'cleared';
          this.player.vx = 0;
          this.player.vy = 0;
          this.sound.playAscension();
          this.notifyHUD();
          if (this.callbacks.onClear) {
            this.callbacks.onClear({
              elapsedTime: this.elapsedTime,
              stats: { ...this.stats },
              world: this.world,
            });
          }
        }
      }
    }
  }

  // 穴（他面への直通ワープ）
  checkHoleWarp() {
    const face = this.currentFace;
    if (!face.hole) {
      this.needLeaveHole = false;
      return;
    }

    const hx = face.hole.x + 0.5;
    const hy = face.hole.y + 0.5;
    const dist = Math.hypot(this.player.x - hx, this.player.y - hy);

    // ワープ・復帰直後は穴から完全に離れるまで再ワープを無効化
    if (this.needLeaveHole) {
      if (dist > 0.72) {
        this.needLeaveHole = false;
      }
      return;
    }

    if (dist < 0.36) {
      const targetFace = this.world.faces[face.hole.targetFaceId];
      if (!targetFace || !targetFace.hole) return;

      this.currentFaceId = targetFace.id;
      this.player.x = targetFace.hole.x + 0.5;
      this.player.y = targetFace.hole.y + 0.5;
      this.player.vx = 0;
      this.player.vy = 0;
      this.faceEntryPos[targetFace.id] = { x: this.player.x, y: this.player.y };
      this.needLeaveHole = true;
      this.trail = [];
      this.pingTimer = 1.5;
      this.transitionTimer = this.transitionDuration;
      this.transitionLabel = '';
      this.stats.holeWarps++;
      this.sound.playHoleWarp();
      this.showToast(`穴を抜け ${targetFace.name} へ移動した`, 3.5, 'key');
      this.notifyHUD();
    }
  }

  // 辺ポータル（隣接面への移動）
  checkEdgePortals() {
    const face = this.currentFace;
    const p = this.player;

    for (const dir of EDGE_DIRS) {
      const portal = face.edgePortals[dir];
      const bx = portal.border.x;
      const by = portal.border.y;

      const hit =
        (dir === 'N' && p.y < 0.65 && Math.abs(p.x - (bx + 0.5)) < 0.55) ||
        (dir === 'S' && p.y > face.size - 0.65 && Math.abs(p.x - (bx + 0.5)) < 0.55) ||
        (dir === 'W' && p.x < 0.65 && Math.abs(p.y - (by + 0.5)) < 0.55) ||
        (dir === 'E' && p.x > face.size - 0.65 && Math.abs(p.y - (by + 0.5)) < 0.55);

      if (hit) {
        // 境界扉が未解錠の場合は遷移しない（両面共有扉）
        const lockedDoor = face.doors.find((d) => !d.state.unlocked && d.dir === dir);
        if (lockedDoor) return;

        const target = CUBE_TOPOLOGY[face.id][dir];
        const nextFace = this.world.faces[target.face];
        const nextPortal = nextFace.edgePortals[target.edge];

        this.currentFaceId = nextFace.id;
        this.player.x = nextPortal.inner.x + 0.5;
        this.player.y = nextPortal.inner.y + 0.5;
        this.player.vx = 0;
        this.player.vy = 0;
        this.faceEntryPos[nextFace.id] = { x: this.player.x, y: this.player.y };
        this.needLeaveHole = false;
        this.trail = [];
        this.pingTimer = 1.4;
        this.transitionTimer = this.transitionDuration;
        this.transitionLabel = nextFace.name;
        this.stats.faceMoves++;
        this.sound.playFaceTransition();
        this.notifyHUD();
        return;
      }
    }
  }
}
