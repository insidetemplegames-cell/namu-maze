import { KANJI_LIST, DIFFICULTIES } from './config.js?v=14';
import { generateWorld } from './generator.js?v=14';
import { InputManager } from './input.js?v=14';
import { SoundEngine } from './audio.js?v=14';
import { GameEngine } from './engine.js?v=14';
import { GameRenderer } from './renderer.js?v=14';
import {
  getBestRecord,
  saveClearRecord,
  listRecentRecords,
  formatTime,
} from './storage.js?v=14';

const PRESET_SEEDS = ['南無阿弥陀仏', '極楽浄土', '地獄巡り', '無間', 'kumonoito', 'enma-777'];
const GYRO_GUIDE_SKIP_KEY = 'namu_maze_skip_gyro_guide_v1';

class App {
  constructor() {
    this.input = new InputManager();
    this.sound = new SoundEngine();
    this.canvas = document.getElementById('game-canvas');
    this.renderer = new GameRenderer(this.canvas);
    this.input.bindTouchCanvas(this.canvas);

    this.engine = null;
    this.world = null;
    this.rafId = null;
    this.lastTime = 0;
    this.pendingGyroAction = 'start'; // 'start' | 'toggle'

    this.dom = {
      bgmConfirmOverlay: document.getElementById('bgm-confirm-overlay'),
      btnBgmYes: document.getElementById('btn-bgm-yes'),
      btnBgmNo: document.getElementById('btn-bgm-no'),
      titleOverlay: document.getElementById('title-overlay'),
      gyroGuideOverlay: document.getElementById('gyro-guide-overlay'),
      gyroGuideSkip: document.getElementById('gyro-guide-skip'),
      btnGyroGuideOk: document.getElementById('btn-gyro-guide-ok'),
      settingsOverlay: document.getElementById('settings-overlay'),
      settingsTime: document.getElementById('settings-time'),
      settingsSeed: document.getElementById('settings-seed'),
      settingsGoal: document.getElementById('settings-goal'),
      settingsKanjiRow: document.getElementById('settings-kanji-row'),
      settingsTemple: document.getElementById('settings-temple'),
      btnSettingsResume: document.getElementById('btn-settings-resume'),
      btnSettingsTitle: document.getElementById('btn-settings-title'),
      confirmRetryOverlay: document.getElementById('confirm-retry-overlay'),
      btnConfirmRetryCancel: document.getElementById('btn-confirm-retry-cancel'),
      btnConfirmRetryOk: document.getElementById('btn-confirm-retry-ok'),
      lyricsOverlay: document.getElementById('lyrics-overlay'),
      btnTitleLyrics: document.getElementById('btn-title-lyrics'),
      btnSettingsLyrics: document.getElementById('btn-settings-lyrics'),
      btnLyricsClose: document.getElementById('btn-lyrics-close'),
      clearOverlay: document.getElementById('clear-overlay'),
      seedInput: document.getElementById('seed-input'),
      randomSeedBtn: document.getElementById('random-seed-btn'),
      difficultySelect: document.getElementById('difficulty-select'),
      seedPreviewBest: document.getElementById('seed-preview-best'),
      recentRecordsList: document.getElementById('recent-records-list'),
      startBtn: document.getElementById('start-btn'),
      startGyroBtn: document.getElementById('start-gyro-btn'),

      hudFaceName: document.getElementById('hud-face-name'),
      hudFaceConcept: document.getElementById('hud-face-concept'),
      hudGoalBar: document.getElementById('hud-goal-bar'),
      hudTimer: document.getElementById('hud-timer'),
      hudBest: document.getElementById('hud-best'),
      hudKanjiRow: document.getElementById('hud-kanji-row'),
      hudTempleMemo: document.getElementById('hud-temple-memo'),
      hudKeysRow: document.getElementById('hud-keys-row'),
      toastEl: document.getElementById('game-toast'),

      btnGyroToggle: document.getElementById('btn-gyro-toggle'),
      btnCalibrate: document.getElementById('btn-calibrate'),
      btnBgmToggle: document.getElementById('btn-bgm-toggle'),
      btnSeToggle: document.getElementById('btn-se-toggle'),
      btnMenu: document.getElementById('btn-menu'),
      btnRetry: document.getElementById('btn-retry'),

      clearTime: document.getElementById('clear-time'),
      clearBestBadge: document.getElementById('clear-best-badge'),
      clearSeedInfo: document.getElementById('clear-seed-info'),
      clearStats: document.getElementById('clear-stats'),
      btnClearRetry: document.getElementById('btn-clear-retry'),
      btnClearTitle: document.getElementById('btn-clear-title'),
    };

    this.bindUI();
    this.refreshTitlePreview();
  }

  bindUI() {
    this.dom.btnBgmYes.addEventListener('click', () => {
      this.sound.unlock();
      this.sound.setBgmEnabled(true);
      this.updateAudioButtons();
      this.dom.bgmConfirmOverlay.classList.add('hidden');
    });

    this.dom.btnBgmNo.addEventListener('click', () => {
      this.sound.unlock();
      this.sound.setBgmEnabled(false);
      this.updateAudioButtons();
      this.dom.bgmConfirmOverlay.classList.add('hidden');
    });

    this.dom.btnTitleLyrics.addEventListener('click', () => {
      this.dom.lyricsOverlay.classList.remove('hidden');
    });

    this.dom.btnSettingsLyrics.addEventListener('click', () => {
      this.dom.lyricsOverlay.classList.remove('hidden');
    });

    this.dom.btnLyricsClose.addEventListener('click', () => {
      this.dom.lyricsOverlay.classList.add('hidden');
    });

    this.dom.seedInput.addEventListener('input', () => this.refreshTitlePreview());
    this.dom.difficultySelect.addEventListener('change', () => this.refreshTitlePreview());

    this.dom.randomSeedBtn.addEventListener('click', () => {
      const base = PRESET_SEEDS[Math.floor(Math.random() * PRESET_SEEDS.length)];
      const num = Math.floor(Math.random() * 900 + 100);
      this.dom.seedInput.value = `${base}-${num}`;
      this.refreshTitlePreview();
    });

    this.dom.startBtn.addEventListener('click', () => {
      this.sound.unlock();
      this.startGame(false);
    });

    this.dom.startGyroBtn.addEventListener('click', async () => {
      this.sound.unlock();
      let skipGuide = false;
      try {
        skipGuide = localStorage.getItem(GYRO_GUIDE_SKIP_KEY) === '1';
      } catch {
        skipGuide = false;
      }

      if (!skipGuide) {
        this.pendingGyroAction = 'start';
        this.dom.gyroGuideSkip.checked = false;
        this.dom.titleOverlay.classList.add('hidden');
        this.dom.gyroGuideOverlay.classList.remove('hidden');
        return;
      }

      const res = await this.input.enableGyro();
      this.showToast(res.message, res.ok ? 'info' : 'warn');
      this.updateGyroButtons();
      this.startGame(res.ok);
    });

    this.dom.btnGyroGuideOk.addEventListener('click', async () => {
      this.sound.unlock();
      if (this.dom.gyroGuideSkip.checked) {
        try {
          localStorage.setItem(GYRO_GUIDE_SKIP_KEY, '1');
        } catch {
          // 無視
        }
      }
      this.dom.gyroGuideOverlay.classList.add('hidden');
      const res = await this.input.enableGyro();
      this.showToast(res.message, res.ok ? 'info' : 'warn');
      this.updateGyroButtons();
      if (this.pendingGyroAction === 'start') {
        this.startGame(res.ok);
      }
    });

    this.dom.btnGyroToggle.addEventListener('click', async () => {
      this.sound.unlock();
      if (this.input.gyroActive) {
        this.input.disableGyro();
        this.showToast('キーボード／タッチ操作に切替', 'info');
        this.updateGyroButtons();
      } else {
        let skipGuide = false;
        try {
          skipGuide = localStorage.getItem(GYRO_GUIDE_SKIP_KEY) === '1';
        } catch {
          skipGuide = false;
        }
        if (!skipGuide) {
          this.pendingGyroAction = 'toggle';
          this.dom.gyroGuideSkip.checked = false;
          this.dom.gyroGuideOverlay.classList.remove('hidden');
          return;
        }
        const res = await this.input.enableGyro();
        this.showToast(res.message, res.ok ? 'info' : 'warn');
        this.updateGyroButtons();
      }
    });

    this.dom.btnCalibrate.addEventListener('click', () => {
      if (this.input.calibrate()) {
        this.showToast('現在の傾きを基準としました', 'info');
      } else {
        this.showToast('ジャイロ操作がONのときに現在の傾きを基準にできます', 'warn');
      }
    });

    this.dom.btnBgmToggle.addEventListener('click', () => {
      this.sound.unlock();
      const on = this.sound.toggleBgm();
      this.updateAudioButtons();
      this.showToast(on ? 'BGM を ON にしました' : 'BGM を OFF にしました', 'info');
    });

    this.dom.btnSeToggle.addEventListener('click', () => {
      this.sound.unlock();
      const on = this.sound.toggleSe();
      this.updateAudioButtons();
      this.showToast(on ? '効果音（SE）を ON にしました' : '効果音（SE）を OFF にしました', 'info');
    });

    this.dom.btnMenu.addEventListener('click', () => {
      if (!this.engine || this.engine.status !== 'playing') return;
      this.openSettingsModal();
    });

    this.dom.btnSettingsResume.addEventListener('click', () => {
      this.closeSettingsModal();
    });

    this.dom.btnSettingsTitle.addEventListener('click', () => {
      this.closeSettingsModal();
      this.stopLoop();
      this.dom.clearOverlay.classList.add('hidden');
      this.dom.titleOverlay.classList.remove('hidden');
      this.refreshTitlePreview();
    });

    this.dom.btnRetry.addEventListener('click', () => {
      this.dom.confirmRetryOverlay.classList.remove('hidden');
    });

    this.dom.btnConfirmRetryCancel.addEventListener('click', () => {
      this.dom.confirmRetryOverlay.classList.add('hidden');
    });

    this.dom.btnConfirmRetryOk.addEventListener('click', () => {
      this.sound.unlock();
      this.dom.confirmRetryOverlay.classList.add('hidden');
      this.dom.settingsOverlay.classList.add('hidden');
      this.startGame(this.input.gyroActive);
    });

    this.dom.btnClearRetry.addEventListener('click', () => {
      this.sound.unlock();
      this.startGame(this.input.gyroActive);
    });

    this.dom.btnClearTitle.addEventListener('click', () => {
      this.dom.clearOverlay.classList.add('hidden');
      this.dom.titleOverlay.classList.remove('hidden');
      this.refreshTitlePreview();
    });
  }

  updateGyroButtons() {
    this.dom.btnGyroToggle.textContent = this.input.gyroActive ? '📱 ジャイロON' : '⌨️ キー/タッチ';
  }

  updateAudioButtons() {
    this.dom.btnBgmToggle.textContent = this.sound.bgmEnabled ? '🎵 BGM: ON' : '🎵 BGM: OFF';
    this.dom.btnSeToggle.textContent = this.sound.seEnabled ? '🔔 SE: ON' : '🔔 SE: OFF';
  }

  refreshTitlePreview() {
    const seed = this.dom.seedInput.value.trim() || '南無阿弥陀仏';
    const diffId = this.dom.difficultySelect.value;
    const best = getBestRecord(seed, diffId);
    if (best) {
      this.dom.seedPreviewBest.textContent = `ローカルベスト: ${formatTime(best.bestTimeSec)}（クリア ${best.clearCount}回）`;
    } else {
      this.dom.seedPreviewBest.textContent = 'ローカルベスト: 未クリア';
    }

    const recent = listRecentRecords(5);
    this.dom.recentRecordsList.innerHTML = '';
    if (recent.length === 0) {
      this.dom.recentRecordsList.innerHTML = '<li class="muted">まだクリア記録がありません</li>';
    } else {
      for (const r of recent) {
        const li = document.createElement('li');
        const diffLabel = DIFFICULTIES[r.difficultyId]?.label || r.difficultyId;
        const tags = [
          r.isDaikyokan ? '大叫喚' : '',
          r.isDaishonetsu ? '大焦熱' : '',
        ].filter(Boolean).join('・');
        li.innerHTML = `<span><strong>${this.escapeHtml(r.seedString)}</strong> <small>(${diffLabel}${tags ? ' / ' + tags : ''})</small></span><span>${formatTime(r.bestTimeSec)}</span>`;
        li.addEventListener('click', () => {
          this.dom.seedInput.value = r.seedString;
          this.dom.difficultySelect.value = r.difficultyId;
          this.refreshTitlePreview();
        });
        this.dom.recentRecordsList.appendChild(li);
      }
    }
  }

  escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[c]));
  }

  startGame() {
    const seed = this.dom.seedInput.value.trim() || '南無阿弥陀仏';
    const diffId = this.dom.difficultySelect.value;

    this.world = generateWorld(seed, diffId);
    this.engine = new GameEngine(this.world, this.input, this.sound, {
      onHUDUpdate: (state) => this.updateHUD(state),
      onToast: (text, tone, durationMs) => this.showToast(text, tone, durationMs),
      onClear: (res) => this.handleClear(res),
    });

    const best = getBestRecord(seed, diffId);
    this.dom.hudBest.textContent = best ? formatTime(best.bestTimeSec) : '--:--.--';

    this.dom.titleOverlay.classList.add('hidden');
    this.dom.settingsOverlay.classList.add('hidden');
    this.dom.confirmRetryOverlay.classList.add('hidden');
    this.dom.clearOverlay.classList.add('hidden');
    this.updateGyroButtons();

    // シード抽選の告知
    const special = [];
    if (this.world.isDaikyokan) special.push('大叫喚地獄');
    if (this.world.isDaishonetsu) special.push('大焦熱地獄');
    const msg = special.length > 0
      ? `シード「${seed}」生成完了（抽選: ${special.join('・')}）`
      : `シード「${seed}」生成完了`;
    this.showToast(msg, 'info');

    this.stopLoop();
    this.lastTime = performance.now();
    const loop = (now) => {
      const dt = (now - this.lastTime) / 1000;
      this.lastTime = now;
      if (this.engine) {
        if (!this.engine.paused) {
          this.engine.update(dt);
          this.updateFastHUD();
        }
        this.renderer.render(this.engine, this.engine.paused ? 0 : dt);
      }
      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  stopLoop() {
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  openSettingsModal() {
    if (!this.engine) return;
    this.engine.paused = true;
    this.engine.player.vx = 0;
    this.engine.player.vy = 0;
    this.input.resetSmoothing();
    const state = this.engine.getHUDState();

    this.dom.settingsTime.textContent = formatTime(state.elapsedTime);
    this.dom.settingsSeed.textContent = `${this.world.seedString}（${this.world.difficulty.label}）`;
    this.dom.settingsGoal.textContent = state.isPurified
      ? (state.discoveredTempleFaceName ? `${state.discoveredTempleFaceName}のお堂へ` : 'お堂を探し出す')
      : `六つの印を集める（${state.collectedKanji.length}/6）`;

    this.dom.settingsKanjiRow.innerHTML = '';
    for (const ch of KANJI_LIST) {
      const span = document.createElement('span');
      const got = state.collectedKanji.includes(ch);
      span.className = `kanji-slot ${got ? 'lit' : ''} ${state.isPurified ? 'purified' : ''}`;
      span.textContent = ch;
      this.dom.settingsKanjiRow.appendChild(span);
    }

    this.dom.settingsTemple.textContent = state.discoveredTempleFaceName
      ? `済（${state.discoveredTempleFaceName}）`
      : '未';

    this.dom.settingsOverlay.classList.remove('hidden');
    this.updateAudioButtons();
  }

  closeSettingsModal() {
    this.dom.confirmRetryOverlay.classList.add('hidden');
    this.dom.settingsOverlay.classList.add('hidden');
    if (this.engine) {
      this.engine.player.vx = 0;
      this.engine.player.vy = 0;
      this.engine.invulnTimer = Math.max(this.engine.invulnTimer, 0.6);
      this.engine.paused = false;
    }
    this.input.resetSmoothing();
    this.lastTime = performance.now();
  }

  updateFastHUD() {
    if (!this.engine) return;
    this.dom.hudTimer.textContent = formatTime(this.engine.elapsedTime);
  }

  updateHUD(state) {
    this.dom.hudFaceName.textContent = state.faceName;
    this.dom.hudFaceConcept.textContent = state.faceDesc || '';

    // ゲーム目的の常時表示
    if (state.isPurified) {
      this.dom.hudGoalBar.textContent = state.discoveredTempleFaceName
        ? `目的：封印が解けた！${state.discoveredTempleFaceName}のお堂へ向かい極楽往生しよう`
        : '目的：封印が解けた！お堂を探し出して極楽往生しよう';
      this.dom.hudGoalBar.className = 'goal-bar goal-unlocked';
    } else {
      this.dom.hudGoalBar.textContent = `目的：六つの印を見つけてお堂へ向かおう（${state.collectedKanji.length}/6）`;
      this.dom.hudGoalBar.className = 'goal-bar';
    }

    // 南無阿弥陀仏 6文字の常時表示（取得済みが光る）
    this.dom.hudKanjiRow.innerHTML = '';
    for (const ch of KANJI_LIST) {
      const span = document.createElement('span');
      const got = state.collectedKanji.includes(ch);
      span.className = `kanji-slot ${got ? 'lit' : ''} ${state.isPurified ? 'purified' : ''}`;
      span.textContent = ch;
      this.dom.hudKanjiRow.appendChild(span);
    }

    // お堂発見状況
    if (state.discoveredTempleFaceName) {
      this.dom.hudTempleMemo.textContent = `お堂発見状況：済（${state.discoveredTempleFaceName}）`;
      this.dom.hudTempleMemo.className = `temple-memo ${state.isPurified ? 'unlocked' : 'found'}`;
    } else {
      this.dom.hudTempleMemo.textContent = 'お堂発見状況：未';
      this.dom.hudTempleMemo.className = 'temple-memo';
    }

    // 所持している固有鍵
    this.dom.hudKeysRow.innerHTML = '';
    if (state.ownedKeys.length === 0) {
      this.dom.hudKeysRow.innerHTML = '<span class="muted-key">鍵なし</span>';
    } else {
      for (const k of state.ownedKeys) {
        const chip = document.createElement('span');
        chip.className = 'key-chip';
        chip.style.borderColor = k.color;
        chip.style.color = k.color;
        chip.textContent = `🔑 ${k.name}`;
        this.dom.hudKeysRow.appendChild(chip);
      }
    }
  }

  showToast(text, tone = 'info', durationMs = 2800) {
    const el = this.dom.toastEl;
    el.textContent = text;
    el.className = `game-toast show tone-${tone}`;
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => {
      el.classList.remove('show');
    }, durationMs);
  }

  handleClear(res) {
    const { record, isNewBest } = saveClearRecord(
      this.world.seedString,
      this.world.difficulty.id,
      res.elapsedTime,
      {
        isDaikyokan: this.world.isDaikyokan,
        isDaishonetsu: this.world.isDaishonetsu,
      }
    );

    this.dom.hudBest.textContent = formatTime(record.bestTimeSec);
    this.dom.clearTime.textContent = formatTime(res.elapsedTime);
    this.dom.clearBestBadge.textContent = isNewBest ? '✨ NEW BEST TIME ✨' : `ベスト: ${formatTime(record.bestTimeSec)}`;

    const variants = [];
    if (this.world.isDaikyokan) variants.push('大叫喚地獄');
    if (this.world.isDaishonetsu) variants.push('大焦熱地獄');
    this.dom.clearSeedInfo.textContent =
      `シード: 「${this.world.seedString}」 / ${this.world.difficulty.label}` +
      (variants.length ? ` / ${variants.join('・')}` : '');

    this.dom.clearStats.textContent =
      `面移動: ${res.stats.faceMoves}回 / 穴ワープ: ${res.stats.holeWarps}回 / 復帰: ${res.stats.falls}回 / ノックバック: ${res.stats.knockbacks}回`;

    this.dom.clearOverlay.classList.remove('hidden');
  }
}

window.addEventListener('DOMContentLoaded', () => {
  new App();
});
