// Web Audio API による外部アセット不要の和風・地獄効果音シンセサイザー

export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.bgm = null;
    this.bgmEnabled = false;
    this.isPageActive = true;
    this._bindLifecycleEvents();
  }

  _bindLifecycleEvents() {
    const suspendAll = () => {
      this.isPageActive = false;
      if (this.bgm && !this.bgm.paused) {
        this.bgm.pause();
      }
      if (this.ctx && this.ctx.state === 'running') {
        this.ctx.suspend().catch(() => {});
      }
    };

    const resumeAll = () => {
      if (document.hidden) return;
      this.isPageActive = true;
      if (this.ctx && this.ctx.state === 'suspended' && !this.muted) {
        this.ctx.resume().catch(() => {});
      }
      if (this.bgm && this.bgmEnabled && !this.muted && this.bgm.paused) {
        this.bgm.play().catch(() => {});
      }
    };

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        suspendAll();
      } else {
        resumeAll();
      }
    });

    // LINE内蔵ブラウザ・iOS SafariのWebView対策（タブ閉じ・アプリ切替）
    window.addEventListener('pagehide', suspendAll);
    window.addEventListener('beforeunload', suspendAll);
    window.addEventListener('blur', suspendAll);
    window.addEventListener('focus', resumeAll);
    window.addEventListener('pageshow', resumeAll);
  }

  _ensureBgm() {
    if (!this.bgm) {
      this.bgm = new Audio(encodeURI('./地獄のビート.mp3'));
      this.bgm.loop = true;
      this.bgm.volume = 0.45;
      this.bgm.preload = 'auto';
    }
    return this.bgm;
  }

  setBgmEnabled(enabled) {
    this.bgmEnabled = !!enabled;
    const bgm = this._ensureBgm();
    if (this.bgmEnabled && !this.muted) {
      bgm.play().catch(() => {});
    } else {
      bgm.pause();
    }
  }

  unlock() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    if (this.bgmEnabled && !this.muted && this.bgm && this.bgm.paused) {
      this.bgm.play().catch(() => {});
    }
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.bgm) {
      if (this.muted) {
        this.bgm.pause();
      } else if (this.bgmEnabled) {
        this.bgm.play().catch(() => {});
      }
    }
    return this.muted;
  }

  _canPlay() {
    return !this.muted && this.ctx && this.ctx.state === 'running';
  }

  _tone(freq, startOffset, duration, type = 'sine', gainPeak = 0.14, endFreq = null) {
    if (!this._canPlay()) return;
    const now = this.ctx.currentTime + startOffset;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
    }
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  // 祠で1文字刻印
  playShrine() {
    this.unlock();
    // おりん風の澄んだ倍音
    this._tone(587.33, 0, 0.9, 'sine', 0.16);
    this._tone(1174.66, 0, 0.7, 'sine', 0.08);
    this._tone(1760.0, 0.02, 0.55, 'triangle', 0.05);
  }

  // 6文字すべて揃った瞬間の澄んだ効果音
  playAllSixComplete() {
    this.unlock();
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5, 1567.98];
    notes.forEach((f, idx) => {
      this._tone(f, idx * 0.09, 1.4, 'sine', 0.14);
      this._tone(f * 2, idx * 0.09, 0.9, 'triangle', 0.04);
    });
  }

  // 結界で弾かれる音
  playBarrier() {
    this.unlock();
    this._tone(180, 0, 0.25, 'sawtooth', 0.1, 110);
    this._tone(270, 0.04, 0.22, 'triangle', 0.08, 160);
  }

  // 鍵取得
  playKey() {
    this.unlock();
    this._tone(659.25, 0, 0.18, 'triangle', 0.14);
    this._tone(987.77, 0.09, 0.32, 'sine', 0.15);
  }

  // 扉の解錠
  playUnlock() {
    this.unlock();
    this._tone(330, 0, 0.12, 'square', 0.07);
    this._tone(440, 0.08, 0.18, 'triangle', 0.1);
    this._tone(660, 0.16, 0.3, 'sine', 0.12);
  }

  // 穴ワープ
  playHoleWarp() {
    this.unlock();
    this._tone(420, 0, 0.32, 'sine', 0.14, 110);
    this._tone(210, 0.15, 0.35, 'triangle', 0.12, 520);
  }

  // 面遷移
  playFaceTransition() {
    this.unlock();
    this._tone(280, 0, 0.18, 'sine', 0.08, 390);
  }

  // 等活地獄：30秒周期の風
  playWind() {
    this.unlock();
    if (!this._canPlay()) return;
    const duration = 1.1;
    const bufferSize = Math.floor(this.ctx.sampleRate * duration);
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * 0.5;
    }

    const noise = this.ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    const now = this.ctx.currentTime;
    filter.frequency.setValueAtTime(240, now);
    filter.frequency.exponentialRampToValueAtTime(920, now + 0.45);
    filter.frequency.exponentialRampToValueAtTime(220, now + duration);
    filter.Q.value = 2.8;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.18, now + 0.3);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    noise.start(now);
  }

  // 亡者ノックバック
  playKnockback() {
    this.unlock();
    this._tone(160, 0, 0.2, 'sawtooth', 0.12, 70);
  }

  // 落下・溶岩・捕獲によるエントリー復帰
  playReturn() {
    this.unlock();
    this._tone(340, 0, 0.35, 'sawtooth', 0.1, 85);
    this._tone(220, 0.08, 0.35, 'sine', 0.1, 60);
  }

  // 昇天クリア
  playAscension() {
    this.unlock();
    const chord = [523.25, 659.25, 783.99, 987.77, 1046.5, 1318.5, 1567.98, 2093.0];
    chord.forEach((f, idx) => {
      this._tone(f, idx * 0.11, 2.2, 'sine', 0.13);
    });
  }
}
