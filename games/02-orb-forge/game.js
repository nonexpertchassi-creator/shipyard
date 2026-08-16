/* ORB FORGE — 인앱결제 수익형 표본 (B안)
 *
 * 이 게임의 진짜 주제는 "머지"가 아니라 시간 게이트다.
 *
 * IAP 매출은 재미에서 나오지 않는다. **마찰**에서 나온다. 구조는 늘 똑같다:
 *   1) 유저가 원하는 것을 만든다 (더 높은 등급의 오브)
 *   2) 그 앞에 시간을 놓는다 (에너지 10칸, 8초에 1칸 회복)
 *   3) 시간을 돈으로 건너뛸 수 있게 한다 (젬 → 에너지 즉시 충전)
 *
 * 소모성(consumable)   : 젬 팩. 반복 결제. 매출의 대부분이 여기서 나온다.
 * 영구(non-consumable) : 자동채집, 2배 부스트. 고래가 아닌 유저의 유일한 결제.
 *
 * 이걸 직접 만들어보면 왜 "무료 게임이 제일 비싼지"가 구조로 이해된다.
 * 그리고 찐 게임을 만들 때 이 마찰을 어디까지 쓸지 스스로 정할 수 있게 된다.
 */
import { Engine, G, clamp } from '../../core/engine.js';
import { Telemetry } from '../../core/telemetry.js';
import { Store } from '../../core/store.js';
import { createMonetization } from '../../core/monetize.js';
import { UI } from '../../core/ui.js';

const GAME_ID = 'orb-forge';
Telemetry.init(GAME_ID);

const CATALOG = {
  gems_small:  { name: '젬 120개',      desc: '소모성 · 에너지 6회 충전',  price: 0.99, type: 'consumable',     gems: 120 },
  gems_big:    { name: '젬 800개',      desc: '소모성 · 40% 보너스',       price: 4.99, type: 'consumable',     gems: 800 },
  auto_forge:  { name: '자동 제련',     desc: '영구 · 에너지 자동 소비',   price: 2.99, type: 'non_consumable' },
  double_rate: { name: '영구 2배',      desc: '영구 · 생산량 2배',         price: 5.99, type: 'non_consumable' },
};

const { billing } = createMonetization({
  billing: { platform: 'google_play', catalog: CATALOG },
});

const eng = new Engine(document.getElementById('cv'), { w: 420, h: 740, bg: '#0a0710' });

/* ── 세이브 ── */
const S = Store.get('sy:of:save', null) || {
  grid: Array(20).fill(0),  // 0=빈칸, n=등급
  essence: 0, gems: 30, energy: 10, lastTick: Date.now(), maxLevel: 1,
};
const ENERGY_MAX = 10, ENERGY_SEC = 8;

function save() { Store.set('sy:of:save', S); }

// 오프라인 에너지 회복. 이게 있어야 "내일 또 켠다" = 리텐션이 생긴다.
(function offlineRegen() {
  const secs = (Date.now() - S.lastTick) / 1000;
  S.energy = clamp(Math.floor(S.energy + secs / ENERGY_SEC), 0, ENERGY_MAX);
  S.lastTick = Date.now();
})();

const COLORS = ['#2a2038', '#8b5cf6', '#6366f1', '#0ea5e9', '#14b8a6',
                '#22c55e', '#eab308', '#f97316', '#ef4444', '#ec4899', '#f5d0fe'];
const rate = (lv) => (lv ? Math.pow(2, lv - 1) * 0.4 : 0);
const boost = () => (billing.has('double_rate') ? 2 : 1);

const GX = 30, GY = 250, CELL = 84, COLS = 4;
const cellRect = (i) => ({ x: GX + (i % COLS) * CELL, y: GY + Math.floor(i / COLS) * CELL });

const main = {
  enter() {
    this.drag = null; this.acc = 0; this.regen = 0; this.pop = {};
    Telemetry.track('game_start');
  },

  update(dt) {
    const e = this.engine, p = e.pointer;

    // 생산
    const perSec = S.grid.reduce((s, lv) => s + rate(lv), 0) * boost();
    S.essence += perSec * dt;

    // 에너지 회복
    this.regen += dt;
    if (this.regen >= ENERGY_SEC) {
      this.regen -= ENERGY_SEC;
      if (S.energy < ENERGY_MAX) S.energy++;
    }

    // 자동 제련 (영구 IAP의 효용 — 이게 있으면 게임이 근본적으로 편해진다)
    if (billing.has('auto_forge')) {
      this.acc += dt;
      if (this.acc > 2.5) { this.acc = 0; if (S.energy > 0 && this.freeCell() >= 0) this.forge(true); }
    }

    // 드래그 머지
    if (p.justDown) {
      const i = this.cellAt(p.x, p.y);
      if (i >= 0 && S.grid[i]) this.drag = { from: i, x: p.x, y: p.y };
    }
    if (this.drag) {
      this.drag.x = p.x; this.drag.y = p.y;
      if (!p.down) {
        const to = this.cellAt(p.x, p.y);
        if (to >= 0 && to !== this.drag.from) this.merge(this.drag.from, to);
        this.drag = null;
      }
    }

    S.lastTick = Date.now();
    if ((this._saveT = (this._saveT || 0) + dt) > 2) { this._saveT = 0; save(); }
  },

  cellAt(x, y) {
    const c = Math.floor((x - GX) / CELL), r = Math.floor((y - GY) / CELL);
    if (c < 0 || c >= COLS || r < 0 || r >= 5) return -1;
    return r * COLS + c;
  },

  freeCell() { return S.grid.indexOf(0); },

  forge(auto = false) {
    if (S.energy <= 0) {
      Telemetry.track('energy_blocked');   // ← 결제 압력이 발생한 순간. 제일 중요한 이벤트.
      if (!auto) this.offerEnergy();
      return;
    }
    const i = this.freeCell();
    if (i < 0) { UI.toast('칸이 없습니다 — 머지하세요'); return; }
    S.energy--;
    S.grid[i] = 1;
    this.pop[i] = 1;
    Telemetry.track('forge', { auto, energy_left: S.energy });
    save();
  },

  merge(a, b) {
    if (S.grid[a] !== S.grid[b] || !S.grid[a]) { UI.toast('같은 등급끼리만 합쳐집니다'); return; }
    const lv = S.grid[a] + 1;
    S.grid[b] = lv; S.grid[a] = 0; this.pop[b] = 1;
    Telemetry.track('merge', { level: lv });
    if (lv > S.maxLevel) {
      S.maxLevel = lv;
      Telemetry.track('level_record', { level: lv });
      UI.toast(`최고 등급 ${lv} 달성!`);
    }
    save();
  },

  /* 에너지가 0일 때 뜨는 창. 모든 F2P 게임의 심장. */
  offerEnergy() {
    Telemetry.track('store_open', { trigger: 'energy_empty' });
    const el = UI.dialog(`
      <h3>에너지가 없습니다</h3>
      <p class="sy-sub">${ENERGY_SEC}초에 1칸씩 회복됩니다. 다 차려면 약 ${ENERGY_MAX * ENERGY_SEC}초.<br>
      <b style="color:#e8ecff">기다리거나, 건너뛰거나.</b> — 이 두 선택지 사이의 간격이 곧 매출입니다.</p>
      <button class="sy-btn" id="gem">젬 20개로 즉시 충전 (보유 ${S.gems})</button>
      <button class="sy-btn ghost" id="shop">젬 구매하기</button>
      <button class="sy-btn ghost" id="wait">기다린다</button>
    `);
    el.querySelector('#gem').onclick = () => {
      if (S.gems < 20) { UI.toast('젬이 부족합니다'); return; }
      S.gems -= 20; S.energy = ENERGY_MAX; save();
      Telemetry.track('spend_hard_currency', { amount: 20, on: 'energy' });
      el.remove();
    };
    el.querySelector('#shop').onclick = () => { el.remove(); this.openStore('energy_empty'); };
    el.querySelector('#wait').onclick = () => {
      Telemetry.track('store_abandon', { trigger: 'energy_empty' });
      el.remove();
    };
  },

  openStore(trigger = 'manual') {
    Telemetry.track('store_open', { trigger });
    UI.store(billing, {
      title: '상점',
      note: '소모성은 반복 결제, 영구는 1회 결제입니다. ',
      onBuy: (sku) => {
        const it = CATALOG[sku];
        if (it.gems) { S.gems += it.gems; save(); }
        if (sku === 'auto_forge') UI.toast('자동 제련 활성화');
        if (sku === 'double_rate') UI.toast('생산량 2배 적용');
      },
    });
  },

  draw(c) {
    const p = this.engine.pointer;

    // 헤더
    G.text(c, 'ORB FORGE', 210, 40, { size: 26, weight: 800, fill: '#c4b5fd' });
    G.text(c, '인앱결제 수익형 표본 · B안', 210, 64, { size: 11, fill: '#5b4f78' });

    const perSec = S.grid.reduce((s, lv) => s + rate(lv), 0) * boost();
    G.round(c, 24, 88, 372, 62, 12, '#150f22');
    G.text(c, '에센스', 84, 108, { size: 11, fill: '#7c6e9e' });
    G.text(c, Math.floor(S.essence).toLocaleString(), 84, 130, { size: 21, weight: 800 });
    G.text(c, '초당', 210, 108, { size: 11, fill: '#7c6e9e' });
    G.text(c, perSec.toFixed(1) + (boost() > 1 ? ' ×2' : ''), 210, 130,
      { size: 21, weight: 800, fill: boost() > 1 ? '#eab308' : '#e8ecff' });
    G.text(c, '젬', 336, 108, { size: 11, fill: '#7c6e9e' });
    G.text(c, S.gems, 336, 130, { size: 21, weight: 800, fill: '#f0abfc' });

    // 에너지 바 — 이 게이지가 이 게임의 수익 엔진이다
    G.round(c, 24, 162, 372, 44, 11, '#150f22');
    G.text(c, '에너지', 56, 184, { size: 11, fill: '#7c6e9e' });
    for (let i = 0; i < ENERGY_MAX; i++) {
      G.round(c, 96 + i * 26, 175, 20, 18, 4, i < S.energy ? '#22c55e' : '#2a2038');
    }
    if (S.energy < ENERGY_MAX) {
      const left = Math.ceil(ENERGY_SEC - this.regen);
      G.text(c, `+1 in ${left}s`, 370, 184, { size: 10, fill: '#7c6e9e', align: 'right' });
    }

    // 그리드
    for (let i = 0; i < 20; i++) {
      const { x, y } = cellRect(i);
      G.round(c, x + 4, y + 4, CELL - 8, CELL - 8, 12, '#120d1c');
      const lv = S.grid[i];
      if (lv && !(this.drag && this.drag.from === i)) {
        const s = this.pop[i] ? 1 + this.pop[i] * 0.25 : 1;
        if (this.pop[i]) this.pop[i] = Math.max(0, this.pop[i] - 0.06);
        const r = (CELL / 2 - 12) * s;
        G.glow(c, x + CELL / 2, y + CELL / 2, r + 16, COLORS[Math.min(lv, 10)] + '44');
        G.circle(c, x + CELL / 2, y + CELL / 2, r, COLORS[Math.min(lv, 10)]);
        G.text(c, lv, x + CELL / 2, y + CELL / 2, { size: 20, weight: 800 });
      }
    }
    if (this.drag) {
      const lv = S.grid[this.drag.from];
      G.circle(c, this.drag.x, this.drag.y, 30, COLORS[Math.min(lv, 10)]);
      G.text(c, lv, this.drag.x, this.drag.y, { size: 20, weight: 800 });
    }

    // 액션
    const canForge = S.energy > 0;
    if (G.button(c, p, {
      x: 30, y: 676, w: 220, h: 52,
      label: canForge ? `제련 (에너지 1)` : '에너지 없음',
      fill: canForge ? '#7c3aed' : '#3f2d5c',
    })) this.forge();

    if (G.button(c, p, { x: 262, y: 676, w: 128, h: 52, label: '상점', fill: '#1e1630' })) {
      this.openStore('button');
    }

    G.text(c, `최고 등급 ${S.maxLevel} · 같은 오브를 끌어서 합치세요`, 210, 654,
      { size: 11, fill: '#5b4f78' });
  },
};

eng.add('main', main).start('main');

// 상단 우측 대시보드 링크
document.getElementById('dash').onclick = () => (location.href = '../../ops/dashboard.html');
