import { TILE, EDGE_DIRS } from './config.js';
import { CUBE_TOPOLOGY } from './cube.js';

const SHORT_NAMES = ['等活', '黒縄', '衆合', '叫喚', '焦熱', '阿鼻'];

export class GameRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.time = 0;
  }

  resize() {
    const parent = this.canvas.parentElement;
    if (!parent) return;
    const rect = parent.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const size = Math.max(280, Math.floor(Math.min(rect.width, rect.height)));
    if (this.canvas.width !== size * dpr || this.canvas.height !== size * dpr) {
      this.canvas.width = size * dpr;
      this.canvas.height = size * dpr;
      this.canvas.style.width = `${size}px`;
      this.canvas.style.height = `${size}px`;
    }
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.viewSize = size;
  }

  render(engine, dt) {
    this.time += dt;
    this.resize();

    const ctx = this.ctx;
    const S = this.viewSize;
    const face = engine.currentFace;
    const gridN = face.size;

    // 外周ラベル分の余白を含めてセルサイズを計算
    const margin = 22;
    const boardSize = S - margin * 2;
    const tileSize = boardSize / gridN;
    const offsetX = margin;
    const offsetY = margin;

    ctx.save();

    // 画面揺れ演出
    if (engine.shakeTimer > 0) {
      const amp = engine.shakeTimer * 14;
      ctx.translate((Math.random() - 0.5) * amp, (Math.random() - 0.5) * amp);
    }

    // 背景
    ctx.fillStyle = face.palette.bg;
    ctx.fillRect(0, 0, S, S);

    // タイル描画
    for (let y = 0; y < gridN; y++) {
      for (let x = 0; x < gridN; x++) {
        const px = offsetX + x * tileSize;
        const py = offsetY + y * tileSize;
        const t = face.grid[y][x];

        if (t === TILE.WALL) {
          ctx.fillStyle = face.palette.wall;
          ctx.fillRect(px, py, tileSize + 0.5, tileSize + 0.5);
          ctx.fillStyle = face.palette.wallTop;
          ctx.fillRect(px + 1, py + 1, tileSize - 2, Math.max(2, tileSize * 0.22));
        } else if (t === TILE.FLOOR) {
          ctx.fillStyle = face.palette.floor;
          ctx.fillRect(px, py, tileSize + 0.5, tileSize + 0.5);
          ctx.strokeStyle = 'rgba(255,255,255,0.03)';
          ctx.lineWidth = 0.5;
          ctx.strokeRect(px, py, tileSize, tileSize);
        } else if (t === TILE.LAVA) {
          // 焦熱地獄のうねる溶岩
          const wave = Math.sin(this.time * 3.4 + x * 0.9 + y * 0.7) * 0.5 + 0.5;
          const r = 215 + Math.floor(wave * 40);
          const g = 45 + Math.floor(wave * 75);
          ctx.fillStyle = `rgb(${r},${g},12)`;
          ctx.fillRect(px, py, tileSize + 0.5, tileSize + 0.5);
          ctx.fillStyle = `rgba(255, 220, 80, ${0.15 + wave * 0.25})`;
          ctx.beginPath();
          ctx.arc(px + tileSize * 0.5, py + tileSize * 0.5, tileSize * (0.16 + wave * 0.12), 0, Math.PI * 2);
          ctx.fill();
        } else if (t === TILE.ABYSS) {
          // 黒縄地獄の奈落
          ctx.fillStyle = '#06060b';
          ctx.fillRect(px, py, tileSize + 0.5, tileSize + 0.5);
        } else if (t === TILE.SAFE_PAD) {
          ctx.fillStyle = '#2b2640';
          ctx.fillRect(px, py, tileSize + 0.5, tileSize + 0.5);
          ctx.strokeStyle = '#7c6ff0';
          ctx.lineWidth = 1;
          ctx.strokeRect(px + 1.5, py + 1.5, tileSize - 3, tileSize - 3);
        } else if (t === TILE.ROPE) {
          // 奈落背景＋一本綱
          ctx.fillStyle = '#06060b';
          ctx.fillRect(px, py, tileSize + 0.5, tileSize + 0.5);
          this.drawRopeTile(ctx, face, x, y, px, py, tileSize);
        }
      }
    }

    // 2ブロック分割の分断ライン強調
    if (face.isTwoBlock) {
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 70, 90, 0.75)';
      ctx.lineWidth = 2.5;
      ctx.setLineDash([5, 4]);
      if (face.splitAxis === 'vertical') {
        const lx = offsetX + (face.splitLine + 0.5) * tileSize;
        ctx.beginPath();
        ctx.moveTo(lx, offsetY + tileSize);
        ctx.lineTo(lx, offsetY + (gridN - 1) * tileSize);
        ctx.stroke();
      } else {
        const ly = offsetY + (face.splitLine + 0.5) * tileSize;
        ctx.beginPath();
        ctx.moveTo(offsetX + tileSize, ly);
        ctx.lineTo(offsetX + (gridN - 1) * tileSize, ly);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 辺ポータル（隣接面への目印と行き先ラベル）
    this.drawEdgePortals(ctx, engine, face, offsetX, offsetY, tileSize);

    // 穴（直通ワープ）
    if (face.hole) {
      this.drawHole(ctx, engine, face.hole, offsetX, offsetY, tileSize);
    }

    // 封印扉
    for (const d of face.doors) {
      if (!d.state.unlocked) {
        this.drawDoor(ctx, d, offsetX, offsetY, tileSize);
      }
    }

    // 固有鍵
    if (face.keyItem && !face.keyItem.collected) {
      this.drawKeyItem(ctx, face.keyItem, offsetX, offsetY, tileSize);
    }

    // 祠
    if (face.shrine) {
      this.drawShrine(ctx, face.shrine, offsetX, offsetY, tileSize);
    }

    // お堂（昇天ゴール）
    if (face.temple) {
      this.drawTemple(ctx, face.temple, engine.isPurified, offsetX, offsetY, tileSize);
    }

    // 衆合地獄：美男美女＆引力範囲・誘惑ライン
    if (face.id === 2) {
      this.drawTemptresses(ctx, engine, face, offsetX, offsetY, tileSize);
    }

    // 等活地獄：徘徊する亡者（6文字揃い後は追尾モード）
    if (face.id === 0) {
      this.drawTokatsuEnemies(ctx, face, engine.isPurified, offsetX, offsetY, tileSize);
    }

    // プレイヤー（魂の玉：イントロ降下演出・光の尾・着地波紋付き）
    this.drawPlayer(ctx, engine, offsetX, offsetY, tileSize, S);

    // 阿鼻地獄：視界制限マスク
    if (face.id === 5) {
      this.drawAbiDarkness(ctx, engine, offsetX, offsetY, tileSize, S);
    }

    // 等活地獄：30秒周期の風エフェクト
    if (face.id === 0 && engine.windEffectTimer > 0) {
      this.drawWindEffect(ctx, engine.windEffectTimer, S);
    }

    // 衆合地獄：誘惑されている時の画面端ピンクビネット
    if (face.id === 2 && engine.temptPullVisual > 0.05) {
      const grad = ctx.createRadialGradient(S / 2, S / 2, S * 0.25, S / 2, S / 2, S * 0.65);
      grad.addColorStop(0, 'rgba(255, 80, 170, 0)');
      grad.addColorStop(1, `rgba(255, 70, 160, ${0.38 * engine.temptPullVisual})`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, S, S);
    }

    // 6文字揃い後：画面全体の澄み渡りトーン演出
    if (engine.purifyProgress > 0) {
      const p = engine.purifyProgress;
      const g = ctx.createRadialGradient(S / 2, S / 2, S * 0.1, S / 2, S / 2, S * 0.72);
      g.addColorStop(0, `rgba(255, 250, 220, ${0.09 * p})`);
      g.addColorStop(1, `rgba(170, 230, 255, ${0.14 * p})`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, S, S);
    }

    // 祠刻印フラッシュ演出
    if (engine.kanjiFlash) {
      this.drawKanjiFlash(ctx, engine.kanjiFlash, S);
    }

    // 面遷移トランジション
    if (engine.transitionTimer > 0) {
      const ratio = engine.transitionTimer / engine.transitionDuration;
      const alpha = Math.sin(ratio * Math.PI);
      ctx.fillStyle = `rgba(8, 6, 12, ${Math.min(0.88, alpha * 0.92)})`;
      ctx.fillRect(0, 0, S, S);
      ctx.fillStyle = '#fde68a';
      ctx.font = `700 ${Math.round(S * 0.055)}px "Hiragino Mincho ProN", "Yu Mincho", serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(engine.transitionLabel, S / 2, S / 2);
    }

    ctx.restore();
  }

  drawRopeTile(ctx, face, x, y, px, py, tileSize) {
    const isConn = (tx, ty) => {
      if (tx < 0 || ty < 0 || tx >= face.size || ty >= face.size) return false;
      const t = face.grid[ty][tx];
      return t === TILE.ROPE || t === TILE.SAFE_PAD;
    };
    const cx = px + tileSize / 2;
    const cy = py + tileSize / 2;
    const w = Math.max(4, tileSize * 0.24);

    ctx.strokeStyle = '#c49a6c';
    ctx.lineWidth = w;
    ctx.lineCap = 'round';
    ctx.beginPath();
    if (isConn(x, y - 1)) { ctx.moveTo(cx, cy); ctx.lineTo(cx, py); }
    if (isConn(x, y + 1)) { ctx.moveTo(cx, cy); ctx.lineTo(cx, py + tileSize); }
    if (isConn(x - 1, y)) { ctx.moveTo(cx, cy); ctx.lineTo(px, cy); }
    if (isConn(x + 1, y)) { ctx.moveTo(cx, cy); ctx.lineTo(px + tileSize, cy); }
    ctx.stroke();

    // 縄のハイライト繊維
    ctx.strokeStyle = '#f3d5a5';
    ctx.lineWidth = Math.max(1.5, w * 0.35);
    ctx.stroke();
  }

  drawEdgePortals(ctx, engine, face, ox, oy, ts) {
    ctx.save();
    ctx.font = `700 ${Math.max(9, Math.round(ts * 0.34))}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (const dir of EDGE_DIRS) {
      const p = face.edgePortals[dir];
      const target = CUBE_TOPOLOGY[face.id][dir];
      const tFace = engine.world.faces[target.face];
      const lockedDoor = face.doors.find((d) => !d.state.unlocked && d.dir === dir);
      const label = lockedDoor ? `🔒${SHORT_NAMES[tFace.id]}` : SHORT_NAMES[tFace.id];

      const bx = ox + (p.border.x + 0.5) * ts;
      const by = oy + (p.border.y + 0.5) * ts;

      // ポータル開口の淡い光（未解錠扉がある場合は扉自体を描画するため非表示）
      if (!lockedDoor) {
        ctx.fillStyle = 'rgba(253, 224, 71, 0.24)';
        ctx.fillRect(ox + p.border.x * ts + 2, oy + p.border.y * ts + 2, ts - 4, ts - 4);
      }

      // 外側に面名ラベル
      let lx = bx;
      let ly = by;
      if (dir === 'N') ly = oy - 11;
      if (dir === 'S') ly = oy + face.size * ts + 11;
      if (dir === 'W') lx = ox - 11;
      if (dir === 'E') lx = ox + face.size * ts + 11;

      ctx.fillStyle = lockedDoor ? lockedDoor.color : '#e5e7eb';
      if (dir === 'W' || dir === 'E') {
        ctx.save();
        ctx.translate(lx, ly);
        ctx.rotate(dir === 'W' ? -Math.PI / 2 : Math.PI / 2);
        ctx.fillText(label, 0, 0);
        ctx.restore();
      } else {
        ctx.fillText(label, lx, ly);
      }
    }
    ctx.restore();
  }

  drawHole(ctx, engine, hole, ox, oy, ts) {
    const cx = ox + (hole.x + 0.5) * ts;
    const cy = oy + (hole.y + 0.5) * ts;
    const r = ts * 0.4;

    ctx.save();
    // 渦巻きオーラ
    const grad = ctx.createRadialGradient(cx, cy, r * 0.1, cx, cy, r * 1.15);
    grad.addColorStop(0, '#020617');
    grad.addColorStop(0.6, hole.color);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 1.15, 0, Math.PI * 2);
    ctx.fill();

    // 回転リング
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.72, this.time * 2.5, this.time * 2.5 + Math.PI * 1.3);
    ctx.stroke();

    // 行き先ラベル
    const destName = SHORT_NAMES[hole.targetFaceId];
    ctx.fillStyle = '#e0f2fe';
    ctx.font = `700 ${Math.max(8, Math.round(ts * 0.28))}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`穴:${destName}`, cx, cy - ts * 0.55);
    ctx.restore();
  }

  drawDoor(ctx, door, ox, oy, ts) {
    const px = ox + door.x * ts;
    const py = oy + door.y * ts;
    ctx.save();
    ctx.fillStyle = '#1f1722';
    ctx.fillRect(px + 1, py + 1, ts - 2, ts - 2);
    ctx.strokeStyle = door.color;
    ctx.lineWidth = 2.5;
    ctx.strokeRect(px + 2.5, py + 2.5, ts - 5, ts - 5);

    // クロス鎖
    ctx.beginPath();
    ctx.moveTo(px + 3, py + 3);
    ctx.lineTo(px + ts - 3, py + ts - 3);
    ctx.moveTo(px + ts - 3, py + 3);
    ctx.lineTo(px + 3, py + ts - 3);
    ctx.strokeStyle = 'rgba(255,255,255,0.28)';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    ctx.fillStyle = door.color;
    ctx.font = `700 ${Math.max(10, Math.round(ts * 0.45))}px serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(door.symbol, px + ts / 2, py + ts / 2);
    ctx.restore();
  }

  drawKeyItem(ctx, keyItem, ox, oy, ts) {
    const cx = ox + (keyItem.x + 0.5) * ts;
    const cy = oy + (keyItem.y + 0.5) * ts + Math.sin(this.time * 4) * 2.2;

    ctx.save();
    const glow = ctx.createRadialGradient(cx, cy, 1, cx, cy, ts * 0.48);
    glow.addColorStop(0, keyItem.color);
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(cx, cy, ts * 0.48, 0, Math.PI * 2);
    ctx.fill();

    // 鍵の頭と軸
    ctx.strokeStyle = '#ffffff';
    ctx.fillStyle = keyItem.color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx - ts * 0.12, cy, ts * 0.16, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(cx + ts * 0.04, cy);
    ctx.lineTo(cx + ts * 0.28, cy);
    ctx.lineTo(cx + ts * 0.28, cy + ts * 0.12);
    ctx.moveTo(cx + ts * 0.18, cy);
    ctx.lineTo(cx + ts * 0.18, cy + ts * 0.1);
    ctx.stroke();
    ctx.restore();
  }

  drawShrine(ctx, shrine, ox, oy, ts) {
    const cx = ox + (shrine.x + 0.5) * ts;
    const cy = oy + (shrine.y + 0.5) * ts;
    const pulse = 0.8 + Math.sin(this.time * 3.5) * 0.2;

    ctx.save();
    if (!shrine.collected) {
      const grad = ctx.createRadialGradient(cx, cy, 1, cx, cy, ts * 0.62 * pulse);
      grad.addColorStop(0, 'rgba(253, 224, 71, 0.8)');
      grad.addColorStop(1, 'rgba(253, 224, 71, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, ts * 0.62 * pulse, 0, Math.PI * 2);
      ctx.fill();
    }

    // 祠の台座
    ctx.fillStyle = shrine.collected ? 'rgba(120, 140, 160, 0.35)' : 'rgba(250, 204, 21, 0.25)';
    ctx.strokeStyle = shrine.collected ? '#64748b' : '#fde047';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(cx - ts * 0.36, cy - ts * 0.36, ts * 0.72, ts * 0.72, 4);
    ctx.fill();
    ctx.stroke();

    // 漢字
    ctx.fillStyle = shrine.collected ? '#94a3b8' : '#fef9c3';
    ctx.font = `700 ${Math.max(12, Math.round(ts * 0.52))}px "Hiragino Mincho ProN", "Yu Mincho", serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(shrine.kanji, cx, cy + 1);
    ctx.restore();
  }

  drawTemple(ctx, temple, isPurified, ox, oy, ts) {
    const cx = ox + (temple.x + 0.5) * ts;
    const cy = oy + (temple.y + 0.5) * ts;
    const pulse = 0.85 + Math.sin(this.time * 4) * 0.15;

    ctx.save();
    // 封印 or 解放オーラ
    const auraColor = isPurified ? 'rgba(253, 230, 138, 0.85)' : 'rgba(168, 85, 247, 0.7)';
    const grad = ctx.createRadialGradient(cx, cy, 2, cx, cy, ts * 0.75 * pulse);
    grad.addColorStop(0, auraColor);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, ts * 0.75 * pulse, 0, Math.PI * 2);
    ctx.fill();

    // お堂の屋根
    ctx.fillStyle = isPurified ? '#fef08a' : '#c084fc';
    ctx.beginPath();
    ctx.moveTo(cx - ts * 0.42, cy - ts * 0.05);
    ctx.lineTo(cx, cy - ts * 0.42);
    ctx.lineTo(cx + ts * 0.42, cy - ts * 0.05);
    ctx.closePath();
    ctx.fill();

    // お堂の柱・本体
    ctx.fillStyle = isPurified ? '#fffbeb' : '#3b0764';
    ctx.fillRect(cx - ts * 0.28, cy - ts * 0.05, ts * 0.56, ts * 0.36);

    // 結界リング（未解放時）
    if (!isPurified) {
      ctx.strokeStyle = '#e879f9';
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.arc(cx, cy, ts * 0.48, this.time, this.time + Math.PI * 2);
      ctx.stroke();
    }

    ctx.fillStyle = isPurified ? '#78350f' : '#f5d0fe';
    ctx.font = `700 ${Math.max(9, Math.round(ts * 0.28))}px serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('堂', cx, cy + ts * 0.14);
    ctx.restore();
  }

  drawTokatsuEnemies(ctx, face, isChaseMode, ox, oy, ts) {
    ctx.save();
    for (const e of face.enemies) {
      if (!e.alive) continue;
      const cx = ox + e.x * ts;
      const cy = oy + e.y * ts + Math.sin(e.phase) * 2;
      const r = ts * 0.28;

      const grad = ctx.createRadialGradient(cx, cy, 1, cx, cy, r * (isChaseMode ? 1.9 : 1.6));
      if (isChaseMode) {
        grad.addColorStop(0, 'rgba(254, 202, 202, 0.95)');
        grad.addColorStop(0.55, 'rgba(220, 38, 38, 0.72)');
        grad.addColorStop(1, 'rgba(220, 38, 38, 0)');
      } else {
        grad.addColorStop(0, 'rgba(186, 230, 253, 0.9)');
        grad.addColorStop(0.55, 'rgba(244, 63, 94, 0.55)');
        grad.addColorStop(1, 'rgba(244, 63, 94, 0)');
      }
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, r * (isChaseMode ? 1.9 : 1.6), 0, Math.PI * 2);
      ctx.fill();

      // 亡者の顔シルエット
      ctx.fillStyle = isChaseMode ? '#fecaca' : '#e2e8f0';
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.72, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = isChaseMode ? '#991b1b' : '#0f172a';
      ctx.beginPath();
      ctx.arc(cx - r * 0.24, cy - r * 0.1, r * 0.15, 0, Math.PI * 2);
      ctx.arc(cx + r * 0.24, cy - r * 0.1, r * 0.15, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  drawTemptresses(ctx, engine, face, ox, oy, ts) {
    const px = ox + engine.player.x * ts;
    const py = oy + engine.player.y * ts;

    ctx.save();
    for (const t of face.temptresses) {
      const cx = ox + t.x * ts;
      const cy = oy + t.y * ts;
      const radPx = t.radius * ts;

      // 引力範囲の波紋（視覚的に分かりやすく表現）
      const ringPhase = (this.time * 0.8 + t.phase) % 1;
      const grad = ctx.createRadialGradient(cx, cy, ts * 0.2, cx, cy, radPx);
      grad.addColorStop(0, 'rgba(255, 80, 170, 0.36)');
      grad.addColorStop(0.7, 'rgba(236, 72, 153, 0.12)');
      grad.addColorStop(1, 'rgba(236, 72, 153, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, radPx, 0, Math.PI * 2);
      ctx.fill();

      // 吸い込まれる方向の収縮リング
      ctx.strokeStyle = `rgba(255, 130, 200, ${0.45 * ringPhase})`;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(cx, cy, radPx * (1 - ringPhase), 0, Math.PI * 2);
      ctx.stroke();

      // 範囲境界の点線
      ctx.strokeStyle = 'rgba(255, 120, 190, 0.25)';
      ctx.setLineDash([4, 4]);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(cx, cy, radPx, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      // プレイヤーが引力範囲内なら誘惑ラインを表示
      const dist = Math.hypot(engine.player.x - t.x, engine.player.y - t.y);
      if (dist < t.radius && engine.invulnTimer <= 0) {
        ctx.strokeStyle = 'rgba(255, 100, 185, 0.7)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(px, py);
        ctx.stroke();
      }

      // 美男美女コア
      ctx.fillStyle = t.variant === 'beauty' ? '#f472b6' : '#c084fc';
      ctx.beginPath();
      ctx.arc(cx, cy, ts * 0.34, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#fdf2f8';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.fillStyle = '#ffffff';
      ctx.font = `700 ${Math.max(9, Math.round(ts * 0.34))}px serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(t.variant === 'beauty' ? '美' : '艶', cx, cy + 1);
    }
    ctx.restore();
  }

  drawPlayer(ctx, engine, ox, oy, ts, S) {
    const p = engine.player;
    const targetX = ox + p.x * ts;
    const targetY = oy + p.y * ts;
    const baseR = p.radius * ts;

    ctx.save();

    // 1. 開始時の「右上からふよふよ地獄へ降りてくる」演出
    if (engine.introTimer > 0) {
      const progress = 1 - engine.introTimer / engine.introDuration; // 0..1
      const ease = 1 - Math.pow(1 - progress, 2.2);
      const startX = S + 18;
      const startY = -18;

      const wobble = Math.sin(progress * Math.PI * 3.5) * (1 - progress) * 40;
      const curX = startX + (targetX - startX) * ease + wobble;
      const curY = startY + (targetY - startY) * ease + Math.cos(progress * Math.PI * 2.5) * (1 - progress) * 14;
      const r = baseR * (1 + (1 - ease) * 0.6);

      // 着地予定地点の淡い目標リング
      ctx.strokeStyle = `rgba(103, 232, 249, ${0.25 + progress * 0.55})`;
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.arc(targetX, targetY, baseR * (2.2 - ease * 0.9), 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      // 降下中のふよふよ残像（視線を誘導）
      for (let i = 1; i <= 5; i++) {
        const tp = Math.max(0, progress - i * 0.045);
        const te = 1 - Math.pow(1 - tp, 2.2);
        const tw = Math.sin(tp * Math.PI * 3.5) * (1 - tp) * 40;
        const tx = startX + (targetX - startX) * te + tw;
        const ty = startY + (targetY - startY) * te + Math.cos(tp * Math.PI * 2.5) * (1 - tp) * 14;
        ctx.fillStyle = `rgba(103, 232, 249, ${(1 - i / 6) * 0.45})`;
        ctx.beginPath();
        ctx.arc(tx, ty, r * (1 - i * 0.14), 0, Math.PI * 2);
        ctx.fill();
      }

      this._drawSoulSprite(ctx, curX, curY, r, engine.isPurified);
      ctx.restore();
      return;
    }

    // 2. 魂の光の尾（トレイル）
    if (engine.trail && engine.trail.length > 1) {
      const n = engine.trail.length;
      for (let i = 0; i < n; i++) {
        const pt = engine.trail[i];
        const ratio = (i + 1) / n;
        const tx = ox + pt.x * ts;
        const ty = oy + pt.y * ts;
        ctx.fillStyle = engine.isPurified
          ? `rgba(253, 224, 71, ${ratio * 0.32})`
          : `rgba(56, 189, 248, ${ratio * 0.34})`;
        ctx.beginPath();
        ctx.arc(tx, ty, baseR * (0.35 + ratio * 0.5), 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 3. 着地・面移動直後の現在地ガイド波紋（収縮リング）
    if (engine.pingTimer > 0) {
      const cycle = (this.time * 1.9) % 1;
      const alpha = Math.min(1, engine.pingTimer) * (1 - cycle * 0.85);
      const ringR = baseR * (1.2 + (1 - cycle) * 2.8);
      ctx.strokeStyle = engine.isPurified
        ? `rgba(254, 240, 138, ${alpha * 0.85})`
        : `rgba(103, 232, 249, ${alpha * 0.9})`;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(targetX, targetY, ringR, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 4. 自キャラ本体（亡者と明確に区別できる翡翠シアン／黄金の人魂）
    this._drawSoulSprite(ctx, targetX, targetY, baseR, engine.isPurified);

    // 無敵・引力無効バリア表示
    if (engine.invulnTimer > 0) {
      const blink = Math.sin(this.time * 18) * 0.3 + 0.7;
      ctx.strokeStyle = `rgba(56, 189, 248, ${blink})`;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(targetX, targetY, baseR * 1.65, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawSoulSprite(ctx, cx, cy, r, isPurified) {
    // 外側オーラ
    const aura = ctx.createRadialGradient(cx, cy, r * 0.15, cx, cy, r * 2.4);
    if (isPurified) {
      aura.addColorStop(0, 'rgba(255, 251, 235, 0.98)');
      aura.addColorStop(0.45, 'rgba(250, 204, 21, 0.65)');
      aura.addColorStop(1, 'rgba(250, 204, 21, 0)');
    } else {
      aura.addColorStop(0, 'rgba(224, 242, 254, 0.98)');
      aura.addColorStop(0.45, 'rgba(34, 211, 238, 0.68)');
      aura.addColorStop(1, 'rgba(14, 165, 233, 0)');
    }
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 2.4, 0, Math.PI * 2);
    ctx.fill();

    // ゆらめく人魂の上部炎
    const sway = Math.sin(this.time * 7.5) * r * 0.25;
    ctx.fillStyle = isPurified ? 'rgba(254, 240, 138, 0.9)' : 'rgba(103, 232, 249, 0.9)';
    ctx.beginPath();
    ctx.moveTo(cx - r * 0.68, cy - r * 0.1);
    ctx.quadraticCurveTo(cx + sway, cy - r * 1.75, cx + r * 0.68, cy - r * 0.1);
    ctx.closePath();
    ctx.fill();

    // コア本体
    ctx.fillStyle = isPurified ? '#fffbeb' : '#ecfeff';
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.92, 0, Math.PI * 2);
    ctx.fill();

    // 明確な輪郭リング（亡者と一目で識別）
    ctx.strokeStyle = isPurified ? '#facc15' : '#22d3ee';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 1.05, 0, Math.PI * 2);
    ctx.stroke();
  }

  drawAbiDarkness(ctx, engine, ox, oy, ts, S) {
    const px = ox + engine.player.x * ts;
    const py = oy + engine.player.y * ts;
    const visRadius = engine.world.difficulty.abiVision * ts;

    ctx.save();
    const grad = ctx.createRadialGradient(px, py, visRadius * 0.25, px, py, visRadius);
    grad.addColorStop(0, 'rgba(3, 5, 10, 0)');
    grad.addColorStop(0.65, 'rgba(3, 5, 10, 0.82)');
    grad.addColorStop(1, 'rgba(2, 4, 8, 0.985)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, S, S);
    ctx.restore();
  }

  drawWindEffect(ctx, timer, S) {
    ctx.save();
    const alpha = Math.min(0.6, timer / 1.2);
    ctx.strokeStyle = `rgba(224, 242, 254, ${alpha})`;
    ctx.lineWidth = 2;
    for (let i = 0; i < 14; i++) {
      const y = ((i * 73 + this.time * 260) % S);
      const x = ((i * 131 + this.time * 520) % (S + 160)) - 80;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + 70, y - 16);
      ctx.stroke();
    }
    ctx.restore();
  }

  drawKanjiFlash(ctx, flash, S) {
    const progress = 1 - flash.timer / flash.maxTimer;
    const alpha = progress < 0.2 ? progress / 0.2 : Math.max(0, 1 - (progress - 0.2) / 0.8);
    const scale = 0.85 + progress * 0.3;

    ctx.save();
    ctx.translate(S / 2, S / 2);
    ctx.scale(scale, scale);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    if (flash.isAllSix) {
      ctx.fillStyle = `rgba(254, 249, 195, ${alpha * 0.22})`;
      ctx.beginPath();
      ctx.arc(0, 0, S * 0.44, 0, Math.PI * 2);
      ctx.fill();

      // 南無阿弥陀仏を縦に並べて荘厳に描画
      const chars = Array.from(flash.text);
      const fontSize = Math.round(S * 0.105);
      const stepY = fontSize * 1.15;
      const startY = -((chars.length - 1) * stepY) / 2;

      ctx.shadowColor = '#fde047';
      ctx.shadowBlur = 24;
      ctx.fillStyle = `rgba(255, 251, 235, ${alpha})`;
      ctx.font = `700 ${fontSize}px "Hiragino Mincho ProN", "Yu Mincho", serif`;
      chars.forEach((ch, idx) => {
        ctx.fillText(ch, 0, startY + idx * stepY);
      });
    } else {
      ctx.shadowColor = '#facc15';
      ctx.shadowBlur = 20;
      ctx.fillStyle = `rgba(254, 240, 138, ${alpha})`;
      ctx.font = `700 ${Math.round(S * 0.24)}px "Hiragino Mincho ProN", "Yu Mincho", serif`;
      ctx.fillText(flash.text, 0, 0);
    }
    ctx.restore();
  }
}
