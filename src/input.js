// ジャイロセンサー（iOS requestPermission / キャリブレーション / スムージング / デッドゾーン）
// + キーボード（WASD / 矢印）+ タッチ仮想スティック フォールバック

export class InputManager {
  constructor() {
    this.mode = 'keyboard'; // 'gyro' | 'keyboard'
    this.gyroSupported = typeof window !== 'undefined' && 'DeviceOrientationEvent' in window;
    this.gyroActive = false;

    // ジャイロ生値・ゼロ点・平滑化値
    this.rawBeta = 0;
    this.rawGamma = 0;
    this.zeroBeta = 28; // スマホを軽く傾けて持つデフォルト基準
    this.zeroGamma = 0;
    this.hasFirstReading = false;
    this.smoothX = 0;
    this.smoothY = 0;

    // チューニング値
    this.deadzone = 0.07;
    this.maxTiltDeg = 30;
    this.smoothing = 0.24;

    // キーボード状態
    this.keys = new Set();

    // タッチドラッグによる仮想傾き（スマホ非ジャイロ時の補助）
    this.touchOrigin = null;
    this.touchVec = { x: 0, y: 0 };

    this._onOrientation = this._onOrientation.bind(this);
    this._onKeyDown = this._onKeyDown.bind(this);
    this._onKeyUp = this._onKeyUp.bind(this);

    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
  }

  async enableGyro() {
    if (!this.gyroSupported) {
      return { ok: false, message: 'この端末はジャイロセンサー非対応です（キーボード／タッチ操作を使用）' };
    }
    try {
      if (typeof DeviceOrientationEvent.requestPermission === 'function') {
        const perm = await DeviceOrientationEvent.requestPermission();
        if (perm !== 'granted') {
          return { ok: false, message: 'ジャイロ権限が許可されませんでした' };
        }
      }
      window.addEventListener('deviceorientation', this._onOrientation, true);
      this.gyroActive = true;
      this.mode = 'gyro';
      this.hasFirstReading = false;
      return { ok: true, message: 'ジャイロ操作を有効化しました' };
    } catch (err) {
      return { ok: false, message: `ジャイロ有効化エラー: ${err.message}` };
    }
  }

  disableGyro() {
    window.removeEventListener('deviceorientation', this._onOrientation, true);
    this.gyroActive = false;
    this.mode = 'keyboard';
    this.smoothX = 0;
    this.smoothY = 0;
  }

  resetSmoothing() {
    this.smoothX = 0;
    this.smoothY = 0;
  }

  calibrate() {
    if (this.hasFirstReading) {
      this.zeroBeta = this.rawBeta;
      this.zeroGamma = this.rawGamma;
      this.smoothX = 0;
      this.smoothY = 0;
      return true;
    }
    return false;
  }

  _onOrientation(ev) {
    if (ev.beta === null || ev.gamma === null) return;
    this.rawBeta = ev.beta;
    this.rawGamma = ev.gamma;

    if (!this.hasFirstReading) {
      this.zeroBeta = ev.beta;
      this.zeroGamma = ev.gamma;
      this.hasFirstReading = true;
    }
  }

  _onKeyDown(ev) {
    const code = ev.code;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyW', 'KeyA', 'KeyS', 'KeyD'].includes(code)) {
      if (document.activeElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName)) {
        return;
      }
      ev.preventDefault();
      this.keys.add(code);
    }
  }

  _onKeyUp(ev) {
    this.keys.delete(ev.code);
  }

  bindTouchCanvas(canvas) {
    const getPos = (e) => {
      const t = e.touches ? e.touches[0] : e;
      return { x: t.clientX, y: t.clientY };
    };

    canvas.addEventListener('touchstart', (e) => {
      if (this.gyroActive) return;
      this.touchOrigin = getPos(e);
      this.touchVec = { x: 0, y: 0 };
    }, { passive: true });

    canvas.addEventListener('touchmove', (e) => {
      if (this.gyroActive || !this.touchOrigin) return;
      const p = getPos(e);
      const dx = p.x - this.touchOrigin.x;
      const dy = p.y - this.touchOrigin.y;
      const maxDist = 56;
      const len = Math.hypot(dx, dy);
      if (len > 4) {
        const scale = Math.min(1, len / maxDist);
        this.touchVec.x = (dx / len) * scale;
        this.touchVec.y = (dy / len) * scale;
      } else {
        this.touchVec = { x: 0, y: 0 };
      }
    }, { passive: true });

    const endTouch = () => {
      this.touchOrigin = null;
      this.touchVec = { x: 0, y: 0 };
    };
    canvas.addEventListener('touchend', endTouch, { passive: true });
    canvas.addEventListener('touchcancel', endTouch, { passive: true });
  }

  // 正規化された傾きベクトル { x, y } (-1..1) を返す
  getVector() {
    // キーボード入力が押されていれば常に優先（PCテスト・併用が快適）
    let kx = 0;
    let ky = 0;
    if (this.keys.has('ArrowLeft') || this.keys.has('KeyA')) kx -= 1;
    if (this.keys.has('ArrowRight') || this.keys.has('KeyD')) kx += 1;
    if (this.keys.has('ArrowUp') || this.keys.has('KeyW')) ky -= 1;
    if (this.keys.has('ArrowDown') || this.keys.has('KeyS')) ky += 1;

    if (kx !== 0 || ky !== 0) {
      const len = Math.hypot(kx, ky);
      return { x: kx / len, y: ky / len, source: 'keyboard' };
    }

    // タッチ仮想傾き
    if (Math.abs(this.touchVec.x) > 0.05 || Math.abs(this.touchVec.y) > 0.05) {
      return { x: this.touchVec.x, y: this.touchVec.y, source: 'touch' };
    }

    // ジャイロ入力
    if (this.gyroActive && this.hasFirstReading) {
      let dGamma = this.rawGamma - this.zeroGamma;
      let dBeta = this.rawBeta - this.zeroBeta;

      // 横画面回転の基本補正
      const angle = (screen.orientation && screen.orientation.angle) || window.orientation || 0;
      let tx = dGamma;
      let ty = dBeta;
      if (angle === 90) {
        tx = dBeta;
        ty = -dGamma;
      } else if (angle === -90 || angle === 270) {
        tx = -dBeta;
        ty = dGamma;
      }

      let nx = Math.max(-1, Math.min(1, tx / this.maxTiltDeg));
      let ny = Math.max(-1, Math.min(1, ty / this.maxTiltDeg));

      // ローパススムージング
      this.smoothX += (nx - this.smoothX) * this.smoothing;
      this.smoothY += (ny - this.smoothY) * this.smoothing;

      const mag = Math.hypot(this.smoothX, this.smoothY);
      if (mag < this.deadzone) {
        return { x: 0, y: 0, source: 'gyro' };
      }
      const adj = Math.min(1, (mag - this.deadzone) / (1 - this.deadzone));
      // 18°（adj ≈ 0.57）まで緩やかに立ち上がり、18°〜30°で一気に加速する滑らかな2段階カーブ
      const knee = (18 / this.maxTiltDeg - this.deadzone) / (1 - this.deadzone);
      let curved;
      if (adj <= knee) {
        const t = adj / knee;
        curved = 0.29 * Math.pow(t, 1.35);
      } else {
        const u = (adj - knee) / (1 - knee);
        curved = 0.29 + 0.71 * (0.4 * u + 0.6 * u * u);
      }
      return {
        x: (this.smoothX / mag) * curved,
        y: (this.smoothY / mag) * curved,
        source: 'gyro',
      };
    }

    return { x: 0, y: 0, source: 'none' };
  }
}
