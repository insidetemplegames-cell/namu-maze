// Web Audio API による外部アセット不要の和風・地獄効果音シンセサイザー

export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.seEnabled = true;
    this.bgmBuffer = null;
    this.bgmLoading = false;
    this.bgmSource = null;
    this.bgmGain = null;
    this.bgmEnabled = false;
    this.isPageActive = true;
    this.deadmanTimer = null;
    this._bindLifecycleEvents();
  }

  _bindLifecycleEvents() {
    const suspendAll = () => {
      this.isPageActive = false;
      this._stopDeadmanSwitch();
      if (this.bgmGain && this.ctx) {
        const now = this.ctx.currentTime;
        this.bgmGain.gain.cancelScheduledValues(now);
        this.bgmGain.gain.setValueAtTime(0, now);
      }
      if (this.ctx && this.ctx.state === 'running') {
        this.ctx.suspend().catch(() => {});
      }
    };

    const resumeAll = () => {
      if (document.hidden) return;
      this.isPageActive = true;
      if (this.ctx && this.ctx.state === 'suspended' && (this.seEnabled || this.bgmEnabled)) {
        this.ctx.resume().catch(() => {});
      }
      if (this.bgmEnabled) {
        this._ensureBgmPlaying();
      }
    };

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        suspendAll();
      } else {
        resumeAll();
      }
    });

    // LINE内蔵ブラウザ・iOS SafariのWebView対策（タブ閉じ・アプリ切替・凍結）
    document.addEventListener('freeze', suspendAll);
    document.addEventListener('resume', resumeAll);
    window.addEventListener('pagehide', suspendAll);
    window.addEventListener('beforeunload', suspendAll);
    window.addEventListener('blur', suspendAll);
    window.addEventListener('focus', resumeAll);
    window.addEventListener('pageshow', resumeAll);
  }

  _startDeadmanSwitch() {
    this._stopDeadmanSwitch();
    const keepAlive = () => {
      if (!this.ctx || !this.bgmGain || !this.bgmEnabled || !this.isPageActive || document.hidden) {
        return;
      }
      const now = this.ctx.currentTime;
      const targetVol = 0.45;
      // 0.3秒ごとに「1.2秒後に自動消音」を上書きし続ける。
      // LINE内蔵ブラウザ等でJSが強制凍結されると上書きが止まり、約1秒後に確実に無音になる。
      this.bgmGain.gain.cancelScheduledValues(now);
      this.bgmGain.gain.setValueAtTime(targetVol, now);
      this.bgmGain.gain.setValueAtTime(targetVol, now + 0.85);
      this.bgmGain.gain.linearRampToValueAtTime(0.0001, now + 1.2);
    };
    keepAlive();
    this.deadmanTimer = setInterval(keepAlive, 300);
  }

  _stopDeadmanSwitch() {
    if (this.deadmanTimer) {
      clearInterval(this.deadmanTimer);
      this.deadmanTimer = null;
    }
  }

  async _loadBgmBuffer() {
    if (this.bgmBuffer || this.bgmLoading) return;
    this.bgmLoading = true;
    try {
      this.unlock();
      if (!this.ctx) return;
      const res = await fetch(encodeURI('./地獄のビート.mp3'));
      const arr = await res.arrayBuffer();
      this.bgmBuffer = await this.ctx.decodeAudioData(arr);
      if (this.bgmEnabled && this.isPageActive && !document.hidden) {
        this._startBgmNode();
      }
    } catch {
      // デコード失敗時は無視
    } finally {
      this.bgmLoading = false;
    }
  }

  _startBgmNode() {
    if (!this.ctx || !this.bgmBuffer) return;
    if (this.bgmSource) {
      this._startDeadmanSwitch();
      return;
    }
    const source = this.ctx.createBufferSource();
    source.buffer = this.bgmBuffer;
    source.loop = true;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.45, this.ctx.currentTime);

    source.connect(gain);
    gain.connect(this.ctx.destination);
    source.start(0);

    this.bgmSource = source;
    this.bgmGain = gain;
    this._startDeadmanSwitch();
  }

  _stopBgmNode() {
    this._stopDeadmanSwitch();
    if (this.bgmSource) {
      try {
        this.bgmSource.stop();
        this.bgmSource.disconnect();
      } catch {
        // すでに停止済み
      }
      this.bgmSource = null;
    }
    if (this.bgmGain) {
      try {
        this.bgmGain.disconnect();
      } catch {
        // 無視
      }
      this.bgmGain = null;
    }
  }

  _ensureBgmPlaying() {
    if (!this.bgmEnabled || !this.isPageActive || document.hidden) return;
    this.unlock();
    if (this.bgmBuffer) {
      this._startBgmNode();
    } else {
      this._loadBgmBuffer();
    }
  }

  setBgmEnabled(enabled) {
    this.bgmEnabled = !!enabled;
    if (this.bgmEnabled) {
      this._ensureBgmPlaying();
    } else {
      this._stopBgmNode();
    }
    return this.bgmEnabled;
  }

  toggleBgm() {
    return this.setBgmEnabled(!this.bgmEnabled);
  }

  setSeEnabled(enabled) {
    this.seEnabled = !!enabled;
    if (this.seEnabled) {
      this.unlock();
    }
    return this.seEnabled;
  }

  toggleSe() {
    return this.setSeEnabled(!this.seEnabled);
  }

  unlock() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended' && this.isPageActive) {
      this.ctx.resume().catch(() => {});
    }
  }

  _canPlay() {
    return this.seEnabled && this.ctx && this.ctx.state === 'running';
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
