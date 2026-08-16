/* NEON DODGE — 광고 수익형 표본 (A안)
 *
 * 수익 설계 의도:
 *   배너      : 상시 노출. eCPM 낮지만 노출량이 압도적 → 바닥 매출을 깔아준다.
 *   전면광고  : 3판마다. 유저가 제일 싫어하지만 단가가 배너의 20배.
 *   리워드    : 죽었을 때 "부활". 유저가 자발적으로 보고, 단가가 제일 높다.
 *               광고 매출의 정석은 리워드를 게임 루프에 얼마나 자연스럽게 박느냐다.
 *
 * 그래서 이 게임은 "죽는 게 아깝게" 설계됐다. 점수가 지수로 오르고,
 * 부활 한 번에 기록이 2배가 되니까 광고를 보고 싶어진다. 그게 전부다.
 */
import { Engine, G, rnd, clamp, hit } from '../../core/engine.js';
import { Telemetry } from '../../core/telemetry.js';
import { Store } from '../../core/store.js';
import { createMonetization } from '../../core/monetize.js';
import { UI } from '../../core/ui.js';

const GAME_ID = 'neon-dodge';
const { ads } = createMonetization({ ads: { geo: 'tier2' } });
Telemetry.init(GAME_ID);

const eng = new Engine(document.getElementById('cv'), { w: 420, h: 720, bg: '#070912' });
UI.banner('AD · 320×50 배너 — 상시 노출, eCPM $0.15~0.60');

let best = Store.get('sy:nd:best', 0);
let playsThisSession = 0;

/* ── 플레이 씬 ── */
const play = {
  enter(opts = {}) {
    if (!opts.revive) {
      this.p = { x: 210, y: 600, w: 26, h: 26, vx: 0 };
      this.obs = []; this.orbs = []; this.score = 0; this.speed = 190;
      this.usedRevive = false; this.trail = [];
      // invuln을 0으로 명시 초기화. undefined면 `undefined <= 0`이 false라
      // 충돌 판정문 전체가 죽는다 — 스모크 테스트로 잡은 실제 버그.
      this.invuln = 0;
      playsThisSession++;
      Telemetry.track('game_start', { play_index: playsThisSession });
    } else {
      // 부활: 화면 정리하고 무적 잠깐
      this.obs = []; this.invuln = 2.0;
      this.p.x = 210;
    }
    this.spawnT = 0;
  },

  update(dt) {
    const p = this.p, e = this.engine;

    // 입력: 포인터 추적 + 키보드. 모바일/데스크톱 동시 지원이 웹 배포의 최소 조건.
    if (e.pointer.down) p.vx += clamp((e.pointer.x - p.x) * 0.28, -34, 34);
    if (e.keys.has('ArrowLeft')) p.vx -= 30;
    if (e.keys.has('ArrowRight')) p.vx += 30;
    p.vx *= 0.86;
    p.x = clamp(p.x + p.vx * dt * 5, 16, 404 - p.w);

    this.trail.unshift({ x: p.x + p.w / 2, y: p.y + p.h / 2 });
    this.trail.length = 14;

    if (this.invuln > 0) this.invuln -= dt;

    // 난이도 램프: 점수가 오를수록 빨라진다. 죽음이 확실해야 부활 광고가 팔린다.
    this.speed += dt * 9;
    this.score += dt * this.speed * 0.06;

    this.spawnT -= dt;
    if (this.spawnT <= 0) {
      this.spawnT = clamp(0.62 - this.speed / 2600, 0.20, 0.62);
      const w = rnd(44, 118);
      this.obs.push({ x: rnd(16, 404 - w), y: -40, w, h: 18, hue: rnd(300, 360) });
      if (Math.random() < 0.22) this.orbs.push({ x: rnd(30, 380), y: -20, w: 14, h: 14 });
    }

    for (const o of this.obs) o.y += this.speed * dt;
    for (const o of this.orbs) o.y += this.speed * dt;
    this.obs = this.obs.filter((o) => o.y < 760);
    this.orbs = this.orbs.filter((o) => {
      if (hit(p, o)) { this.score += 25; return false; }
      return o.y < 760;
    });

    if (this.invuln <= 0 && this.obs.some((o) => hit(p, o))) {
      Telemetry.track('game_over', {
        score: Math.floor(this.score), revived: this.usedRevive,
        duration_s: +(this.score / 40).toFixed(1),
      });
      e.go('over', { score: Math.floor(this.score) });
    }
  },

  draw(c) {
    // 배경 그리드 — 에셋 없이 속도감을 만드는 가장 싼 방법
    c.strokeStyle = 'rgba(80,110,255,.10)'; c.lineWidth = 1;
    const off = (this.engine.t * this.speed * 0.5) % 40;
    for (let y = -40 + off; y < 720; y += 40) {
      c.beginPath(); c.moveTo(0, y); c.lineTo(420, y); c.stroke();
    }

    for (const o of this.obs) {
      G.round(c, o.x, o.y, o.w, o.h, 5, `hsl(${o.hue} 85% 62%)`);
      G.glow(c, o.x + o.w / 2, o.y + o.h / 2, 34, `hsla(${o.hue} 90% 60% / .22)`);
    }
    for (const o of this.orbs) {
      G.glow(c, o.x + 7, o.y + 7, 22, 'rgba(90,240,190,.35)');
      G.circle(c, o.x + 7, o.y + 7, 7, '#5af0be');
    }

    this.trail.forEach((t, i) => {
      G.circle(c, t.x, t.y, 11 - i * 0.7, `rgba(90,150,255,${0.16 - i * 0.011})`);
    });

    const p = this.p;
    const blink = this.invuln > 0 && Math.floor(this.engine.t * 12) % 2;
    if (!blink) {
      G.glow(c, p.x + 13, p.y + 13, 32, 'rgba(90,150,255,.42)');
      G.round(c, p.x, p.y, p.w, p.h, 7, '#6ea8ff');
    }

    G.text(c, Math.floor(this.score).toLocaleString(), 210, 52, { size: 40, weight: 800 });
    G.text(c, `BEST ${best.toLocaleString()}`, 210, 84, { size: 12, fill: '#5b658f' });
    if (this.invuln > 0) G.text(c, '무적', 210, 110, { size: 13, fill: '#5af0be' });
  },
};

/* ── 게임오버 씬: 여기가 매출이 발생하는 지점이다 ── */
const over = {
  enter(d) {
    this.score = d.score;
    this.newBest = d.score > best;
    if (this.newBest) best = Store.set('sy:nd:best', d.score);
    this.busy = false;

    // 전면광고: 3판마다 1회. 너무 잦으면 이탈, 너무 뜸하면 매출 0.
    // 이 숫자 하나를 튜닝하는 게 실제 운영 업무의 절반이다.
    if (playsThisSession % 3 === 0) {
      this.busy = true;
      UI.playAd(ads, 'interstitial', { title: '전면 광고 (3판마다)', seconds: 5 })
        .then(() => { this.busy = false; });
    }
  },

  update() {},

  draw(c) {
    G.text(c, this.newBest ? '신기록!' : 'GAME OVER', 210, 250,
      { size: 34, weight: 800, fill: this.newBest ? '#5af0be' : '#e8ecff' });
    G.text(c, this.score.toLocaleString(), 210, 310, { size: 56, weight: 800 });
    G.text(c, `BEST ${best.toLocaleString()}`, 210, 350, { size: 13, fill: '#5b658f' });

    if (this.busy) { G.text(c, '광고 로딩중…', 210, 430, { size: 14, fill: '#5b658f' }); return; }

    const p = this.engine.pointer;

    // 리워드 광고 = 이 게임 매출의 대부분. 부활은 "잃기 직전"에 제안해야 팔린다.
    if (!play.usedRevive) {
      if (G.button(c, p, { x: 70, y: 420, w: 280, h: 60, label: '▶ 광고 보고 부활', fill: '#7c4dff' })) {
        this.revive();
      }
      G.text(c, '리워드 광고 · eCPM $10~25 (전 포맷 중 최고가)', 210, 496,
        { size: 11, fill: '#5b658f' });
    }

    if (G.button(c, p, { x: 70, y: 530, w: 280, h: 54, label: '다시하기', fill: '#1e2440' })) {
      this.engine.go('play');
    }
    if (G.button(c, p, { x: 70, y: 596, w: 280, h: 46, label: '지표 대시보드', fill: '#161b2e', size: 15 })) {
      location.href = '../../ops/dashboard.html';
    }
  },

  async revive() {
    this.busy = true;
    Telemetry.track('revive_offered');
    const r = await UI.playAd(ads, 'rewarded', { title: '부활 광고', seconds: 5 });
    this.busy = false;
    if (r.rewarded) {
      Telemetry.track('revive_granted', { score: this.score });
      play.usedRevive = true;
      play.score = this.score;   // 점수를 이어받는 게 부활의 가치다
      this.engine.go('play', { revive: true });
    } else {
      Telemetry.track('revive_failed', { reason: r.reason || 'abandoned' });
      UI.toast('보상 조건 미충족 — 부활 없음');
    }
  },
};

/* ── 타이틀 ── */
const title = {
  update() {},
  draw(c) {
    G.glow(c, 210, 250, 150, 'rgba(90,150,255,.16)');
    G.text(c, 'NEON', 210, 226, { size: 62, weight: 800, fill: '#6ea8ff' });
    G.text(c, 'DODGE', 210, 286, { size: 62, weight: 800 });
    G.text(c, '광고 수익형 표본 · A안', 210, 336, { size: 13, fill: '#5b658f' });
    const p = this.engine.pointer;
    if (G.button(c, p, { x: 90, y: 420, w: 240, h: 62, label: '시작', fill: '#4f7cff' })) {
      this.engine.go('play');
    }
    G.text(c, '드래그 또는 ← → 로 이동', 210, 520, { size: 12, fill: '#4a5378' });
    if (G.button(c, p, { x: 110, y: 560, w: 200, h: 42, label: '지표 대시보드', fill: '#161b2e', size: 14 })) {
      location.href = '../../ops/dashboard.html';
    }
  },
};

eng.add('title', title).add('play', play).add('over', over).start('title');
