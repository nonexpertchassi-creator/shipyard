/* GLYPH LOCK — 유료 판매형 표본 (C안)
 *
 * 광고도 없고 결제 창도 없다. 대신 벽이 하나 있다: 데모 6스테이지 이후는 유료.
 *
 * 이 모델의 경제학은 완전히 다르다:
 *   - 매출 = 판매량 × 가격 × (1 - 플랫폼수수료) × (1 - 환불률)
 *   - 유저 100만 명이 필요 없다. 1,000명이면 된다. 대신 **눈에 띄어야** 한다.
 *   - 그래서 Steam에서는 게임보다 상점 페이지(트레일러/스크린샷/위시리스트)가 더 중요하다.
 *   - 위시리스트 수 = 출시 첫 주 매출의 가장 강한 예측 변수다.
 *
 * 여기서 배울 허들: 데모 경계를 어디에 둘 것인가.
 *   너무 짧으면 사람들이 재미를 못 느끼고, 너무 길면 살 이유가 사라진다.
 *   아래 DEMO_LEVELS 한 줄이 그 전부다. 실제로도 그렇다.
 */
import { Engine, G } from '../../core/engine.js';
import { Telemetry } from '../../core/telemetry.js';
import { Store } from '../../core/store.js';
import { createMonetization } from '../../core/monetize.js';
import { UI } from '../../core/ui.js';

const GAME_ID = 'glyph-lock';
Telemetry.init(GAME_ID);

const DEMO_LEVELS = 6;   // ← 이 숫자가 전환율을 만든다
const CATALOG = {
  full_game: {
    name: 'GLYPH LOCK 정식판',
    desc: '60스테이지 전체 해금 · 영구 소유',
    price: 4.99, type: 'non_consumable',
  },
};
const { billing } = createMonetization({ billing: { platform: 'steam', catalog: CATALOG } });
const owned = () => billing.has('full_game');

const eng = new Engine(document.getElementById('cv'), { w: 420, h: 720, bg: '#0d0b06' });

const S = Store.get('sy:gl:save', null) || { level: 1, cleared: {}, moves: 0 };
const save = () => Store.set('sy:gl:save', S);
save();  // 첫 실행에도 세이브 파일이 존재하도록. 없으면 복원/이관 로직이 전부 깨진다.

/* ── 퍼즐 생성: 완성 상태에서 역으로 섞는다 → 항상 풀 수 있음이 보장된다 ── */
function sizeOf(n) { return Math.min(3 + Math.floor((n - 1) / 5), 6); }

function makeLevel(n) {
  const size = sizeOf(n);
  const g = Array(size * size).fill(true);
  const scramble = Math.min(2 + Math.floor(n * 0.8), size * size - 1);
  const seen = new Set();
  for (let i = 0; i < scramble; i++) {
    let idx;
    do { idx = Math.floor(Math.random() * size * size); } while (seen.has(idx));
    seen.add(idx);
    toggle(g, size, idx);
  }
  return { size, grid: g, par: seen.size };
}

function toggle(g, size, i) {
  const r = Math.floor(i / size), c = i % size;
  [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([dr, dc]) => {
    const nr = r + dr, nc = c + dc;
    if (nr >= 0 && nr < size && nc >= 0 && nc < size) g[nr * size + nc] = !g[nr * size + nc];
  });
}

/* ── 플레이 ── */
const play = {
  enter() {
    if (S.level > DEMO_LEVELS && !owned()) { this.engine.go('paywall'); return; }
    this.L = makeLevel(S.level);
    this.moves = 0; this.done = false; this.flash = 0;
    Telemetry.track('game_start', { level: S.level, size: this.L.size, par: this.L.par });
  },

  update(dt) {
    if (this.flash > 0) this.flash -= dt;
    const p = this.engine.pointer;
    if (this.done || !p.justDown) return;

    const { size } = this.L;
    const cell = Math.floor(300 / size);
    const ox = 210 - (cell * size) / 2, oy = 250;
    const c = Math.floor((p.x - ox) / cell), r = Math.floor((p.y - oy) / cell);
    if (c < 0 || c >= size || r < 0 || r >= size) return;

    toggle(this.L.grid, size, r * size + c);
    this.moves++; S.moves++;
    this.flash = 0.25;

    if (this.L.grid.every(Boolean)) {
      this.done = true;
      S.cleared[S.level] = Math.min(S.cleared[S.level] || 999, this.moves);
      Telemetry.track('level_clear', {
        level: S.level, moves: this.moves, par: this.L.par,
        optimal: this.moves <= this.L.par,
      });
      save();
    }
  },

  draw(c) {
    const p = this.engine.pointer;
    G.text(c, `STAGE ${S.level}`, 210, 52, { size: 30, weight: 800, fill: '#f5d98a' });
    G.text(c, owned() ? '정식판' : `데모 ${DEMO_LEVELS}스테이지 중 ${S.level}`, 210, 80,
      { size: 11, fill: '#6b5f3f' });
    G.text(c, `이동 ${this.moves} · 최소 ${this.L.par}`, 210, 104, { size: 13, fill: '#8a7a52' });

    const { size, grid } = this.L;
    const cell = Math.floor(300 / size);
    const ox = 210 - (cell * size) / 2, oy = 250;

    for (let i = 0; i < grid.length; i++) {
      const x = ox + (i % size) * cell, y = oy + Math.floor(i / size) * cell;
      const on = grid[i];
      if (on) G.glow(c, x + cell / 2, y + cell / 2, cell * 0.72, 'rgba(245,200,110,.22)');
      G.round(c, x + 4, y + 4, cell - 8, cell - 8, 10, on ? '#f5c86e' : '#1c1810');
      if (on) G.round(c, x + cell / 2 - 5, y + cell / 2 - 5, 10, 10, 3, '#7a5c14');
    }

    G.text(c, '칸을 누르면 십자 방향이 함께 뒤집힙니다', 210, 590, { size: 11.5, fill: '#6b5f3f' });
    G.text(c, '전부 밝히면 클리어', 210, 610, { size: 11.5, fill: '#6b5f3f' });

    if (this.done) {
      G.round(c, 40, 176, 340, 56, 12, 'rgba(34,197,94,.14)');
      G.text(c, this.moves <= this.L.par ? '완벽한 해법!' : '클리어', 210, 204,
        { size: 20, weight: 800, fill: '#4ade80' });
      if (G.button(c, p, { x: 90, y: 636, w: 240, h: 54, label: '다음 스테이지', fill: '#b45309' })) {
        S.level++; save(); this.engine.go('play');
      }
    } else {
      if (G.button(c, p, { x: 90, y: 636, w: 240, h: 54, label: '다시 섞기', fill: '#2a2110' })) {
        Telemetry.track('level_retry', { level: S.level, moves: this.moves });
        this.enter();
      }
    }
  },
};

/* ── 페이월: 유료 모델의 전부가 이 화면에 있다 ── */
const paywall = {
  enter() {
    Telemetry.track('paywall_hit', { level: S.level, total_moves: S.moves });
    Telemetry.track('store_open', { trigger: 'paywall' });
  },

  update() {},

  draw(c) {
    G.glow(c, 210, 220, 160, 'rgba(245,200,110,.10)');
    G.text(c, '데모가 끝났습니다', 210, 178, { size: 26, weight: 800, fill: '#f5d98a' });
    G.text(c, `${DEMO_LEVELS}스테이지까지 무료로 플레이했습니다`, 210, 210,
      { size: 13, fill: '#8a7a52' });

    G.round(c, 46, 246, 328, 150, 14, '#171308');
    G.text(c, 'GLYPH LOCK 정식판', 210, 280, { size: 18, weight: 800 });
    G.text(c, '60스테이지 · 6×6까지 확장 · 영구 소유', 210, 306, { size: 12, fill: '#8a7a52' });
    G.text(c, '$4.99', 210, 344, { size: 30, weight: 800, fill: '#f5c86e' });
    G.text(c, `Steam 수수료 30% → 개발자 실수령 $${(4.99 * 0.7).toFixed(2)}`, 210, 374,
      { size: 10.5, fill: '#6b5f3f' });

    const p = this.engine.pointer;
    if (G.button(c, p, { x: 46, y: 416, w: 328, h: 56, label: '구매하기', fill: '#b45309' })) {
      this.buy();
    }
    if (G.button(c, p, { x: 46, y: 482, w: 158, h: 46, label: '구매 복원', fill: '#241c0d', size: 14 })) {
      billing.restore().then((o) => UI.toast(`복원 ${Object.keys(o).length}건`));
    }
    if (G.button(c, p, { x: 216, y: 482, w: 158, h: 46, label: '위시리스트', fill: '#241c0d', size: 14 })) {
      Telemetry.track('wishlist_add');
      UI.toast('위시리스트 추가 — 출시 첫 주 매출의 최강 예측 변수');
    }
    if (G.button(c, p, { x: 46, y: 542, w: 328, h: 42, label: '데모 다시 플레이', fill: '#1a1509', size: 14 })) {
      S.level = 1; save(); this.engine.go('play');
    }
    if (G.button(c, p, { x: 110, y: 598, w: 200, h: 40, label: '지표 대시보드', fill: '#15110a', size: 13 })) {
      location.href = '../../ops/dashboard.html';
    }

    G.text(c, '환불 정책: Steam은 2주/2시간 이내 무조건 환불', 210, 664,
      { size: 10.5, fill: '#5c5236' });
    G.text(c, '→ 짧은 게임일수록 환불률이 치명적입니다', 210, 682,
      { size: 10.5, fill: '#5c5236' });
  },

  async buy() {
    const r = await billing.purchase('full_game');
    if (r.ok) {
      UI.toast(`구매 완료 · 실수령 $${r.net.toFixed(2)}`);
      this.engine.go('play');
    } else {
      UI.toast(`결제 실패: ${r.reason}`);
    }
  },
};

/* ── 타이틀 ── */
const title = {
  update() {},
  draw(c) {
    G.glow(c, 210, 230, 170, 'rgba(245,200,110,.12)');
    G.text(c, 'GLYPH', 210, 208, { size: 56, weight: 800, fill: '#f5c86e' });
    G.text(c, 'LOCK', 210, 264, { size: 56, weight: 800 });
    G.text(c, '유료 판매형 표본 · C안', 210, 312, { size: 12, fill: '#6b5f3f' });
    G.text(c, owned() ? '정식판 보유중' : `무료 데모 ${DEMO_LEVELS}스테이지`, 210, 338,
      { size: 13, fill: owned() ? '#4ade80' : '#8a7a52' });

    const p = this.engine.pointer;
    if (G.button(c, p, { x: 90, y: 400, w: 240, h: 60, label: '이어하기', fill: '#b45309' })) {
      this.engine.go('play');
    }
    if (G.button(c, p, { x: 90, y: 476, w: 240, h: 46, label: '상점 보기', fill: '#241c0d', size: 15 })) {
      this.engine.go('paywall');
    }
    if (G.button(c, p, { x: 110, y: 540, w: 200, h: 42, label: '지표 대시보드', fill: '#15110a', size: 14 })) {
      location.href = '../../ops/dashboard.html';
    }
    // 환불 시뮬레이션 — 지급했던 권리를 회수하는 코드가 없으면 실전에서 구멍이 난다
    if (owned() && G.button(c, p, { x: 110, y: 596, w: 200, h: 38, label: '환불 시뮬레이션', fill: '#3b1010', size: 13 })) {
      billing.refund('full_game');
      S.level = 1; save();
      UI.toast('환불 처리 — 정식판 권리 회수됨');
    }
  },
};

eng.add('title', title).add('play', play).add('paywall', paywall).start('title');
