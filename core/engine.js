/* engine.js — 초경량 캔버스 엔진.
 * Unity/Godot을 안 쓴 이유: 이번 목표는 "게임 만들기"가 아니라 "출시 파이프라인 통과"다.
 * 엔진이 무거우면 빌드·용량·스토어 요구사항에서 시간을 다 잡아먹는다.
 * 이 파일 전체가 8KB 미만이고, 3개 게임이 이걸 공유한다. = 양산 가능한 구조.
 */

export class Engine {
  constructor(canvas, { w = 480, h = 800, bg = '#0b0d17' } = {}) {
    this.cv = canvas;
    this.ctx = canvas.getContext('2d');
    this.W = w; this.H = h; this.bg = bg;
    this.scenes = {}; this.scene = null;
    this.keys = new Set(); this.pointer = { x: 0, y: 0, down: false, justDown: false };
    this.running = false; this.t = 0; this.paused = false;
    this._fit();
    addEventListener('resize', () => this._fit());
    this._bindInput();
  }

  /* 화면 비율 유지 + DPR 대응. 모바일에서 흐릿하게 나오면 리뷰가 나빠진다. */
  _fit() {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const box = this.cv.parentElement.getBoundingClientRect();
    const s = Math.min(box.width / this.W, box.height / this.H);
    this.scale = s;
    this.cv.style.width = this.W * s + 'px';
    this.cv.style.height = this.H * s + 'px';
    this.cv.width = this.W * s * dpr;
    this.cv.height = this.H * s * dpr;
    this.ctx.setTransform(s * dpr, 0, 0, s * dpr, 0, 0);
  }

  _bindInput() {
    addEventListener('keydown', (e) => {
      if ([' ', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) e.preventDefault();
      if (!this.keys.has(e.key)) this._justKey = e.key;
      this.keys.add(e.key);
    });
    addEventListener('keyup', (e) => this.keys.delete(e.key));

    const pos = (e) => {
      const r = this.cv.getBoundingClientRect();
      const p = e.touches?.[0] || e;
      return { x: (p.clientX - r.left) / this.scale, y: (p.clientY - r.top) / this.scale };
    };
    const down = (e) => {
      Object.assign(this.pointer, pos(e), { down: true, justDown: true });
      e.preventDefault();
    };
    const move = (e) => { Object.assign(this.pointer, pos(e)); };
    const up = () => { this.pointer.down = false; };

    this.cv.addEventListener('mousedown', down);
    this.cv.addEventListener('mousemove', move);
    addEventListener('mouseup', up);
    this.cv.addEventListener('touchstart', down, { passive: false });
    this.cv.addEventListener('touchmove', move, { passive: false });
    addEventListener('touchend', up);
  }

  keyPressed(k) { const j = this._justKey === k; return j; }
  add(name, scene) { this.scenes[name] = scene; scene.engine = this; return this; }

  go(name, data) {
    this.scene?.exit?.();
    this.scene = this.scenes[name];
    this.scene.enter?.(data);
    return this.scene;
  }

  start(name) {
    this.go(name);
    this.running = true;
    let last = performance.now();
    const frame = (now) => {
      if (!this.running) return;
      const dt = Math.min((now - last) / 1000, 0.05); // 탭 전환 후 점프 방지
      last = now; this.t += dt;
      if (!this.paused) this.scene?.update?.(dt);
      this.ctx.fillStyle = this.bg;
      this.ctx.fillRect(0, 0, this.W, this.H);
      this.scene?.draw?.(this.ctx);
      this.pointer.justDown = false; this._justKey = null;
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }
}

/* ── 그리기 헬퍼. 이미지 에셋 0개로 게임을 만들기 위한 최소 도구 ── */
export const G = {
  rect(c, x, y, w, h, fill) { c.fillStyle = fill; c.fillRect(x, y, w, h); },

  round(c, x, y, w, h, r, fill) {
    c.fillStyle = fill; c.beginPath(); c.roundRect(x, y, w, h, r); c.fill();
  },

  circle(c, x, y, r, fill) {
    c.fillStyle = fill; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill();
  },

  text(c, s, x, y, { size = 20, fill = '#fff', align = 'center', weight = 600, font = 'system-ui' } = {}) {
    c.fillStyle = fill; c.textAlign = align; c.textBaseline = 'middle';
    c.font = `${weight} ${size}px ${font}`;
    c.fillText(s, x, y);
  },

  glow(c, x, y, r, color) {
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, color); g.addColorStop(1, 'transparent');
    c.fillStyle = g; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill();
  },

  /** 버튼 그리고 눌렸는지 반환. 즉시모드 UI — 상태관리 없이 UI를 쓰는 가장 싼 방법 */
  button(c, p, { x, y, w, h, label, fill = '#3b82f6', text = '#fff', size = 20 }) {
    const hit = p.x > x && p.x < x + w && p.y > y && p.y < y + h;
    G.round(c, x, y, w, h, 12, hit ? lighten(fill) : fill);
    G.text(c, label, x + w / 2, y + h / 2, { size, fill: text });
    return hit && p.justDown;
  },
};

function lighten(hex) {
  const n = parseInt(hex.slice(1), 16);
  const f = (v) => Math.min(255, Math.round(v * 1.25));
  return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
}

export const rnd = (a, b) => a + Math.random() * (b - a);
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const hit = (a, b) =>
  a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
