/* monetize.js — 수익화 어댑터.
 *
 * 핵심 설계: 게임 코드는 "광고 보여줘"만 말한다. 그게 AdMob인지 Unity Ads인지
 * CrazyGames SDK인지는 여기서만 안다. 이걸 분리 안 하면 플랫폼 하나 늘 때마다
 * 게임 로직을 헤집게 되고, 그게 양산이 안 되는 이유가 된다.
 *
 * 지금 들어있는 건 MockAdNetwork / MockBilling 이다. 가짜지만 숫자는 가짜가 아니다.
 * 필레이트, eCPM 분포, 로딩 지연, 결제 실패율 전부 실제 업계 관측치 범위로 잡았다.
 * 그래서 "광고 100번 띄우면 얼마 버는지"를 계정 만들기 전에 체감할 수 있다.
 *
 * 실제 SDK로 갈아끼우는 지점은 파일 맨 아래 ADAPTERS 한 줄이다.
 */

import { Telemetry } from './telemetry.js';
import { Store } from './store.js';

/* ─────────────────────────── 광고 ─────────────────────────── */

/* 2024~2026년 모바일 광고 관측 범위. 지역(GEO)이 매출을 3~10배 가른다.
 * 이게 "한국 인디가 미국 유저 못 잡으면 돈이 안 되는" 구조적 이유다. */
const ECPM_TABLE = {
  // format:  [tier1 최소, tier1 최대]  (US/UK/JP 등)
  banner:       [0.15, 0.60],
  interstitial: [4.00, 12.00],
  rewarded:     [10.00, 25.00],   // 리워드가 압도적으로 비싸다. 유저가 자발적으로 보니까.
};
const GEO_MULTIPLIER = { tier1: 1.0, tier2: 0.35, tier3: 0.12 };

function rand(a, b) { return a + Math.random() * (b - a); }

export class MockAdNetwork {
  constructor(opts = {}) {
    this.geo = opts.geo || 'tier2';        // 기본을 tier2로 둔 건 비관적 기준선이 안전해서
    this.fillRate = opts.fillRate ?? 0.92;  // 요청해도 8%는 광고가 안 온다. 실제로 그렇다.
    this.latencyMs = opts.latencyMs ?? 700; // 로딩 지연 — UX를 죽이는 진짜 원인
    this.ctr = opts.ctr ?? 0.02;
    this.name = 'mock';
  }

  /** 광고를 미리 당겨둔다. 실전에선 이걸 안 하면 "광고 안 뜸" 버그로 리뷰가 박살난다. */
  async preload(format) {
    Telemetry.track('ad_request', { format, network: this.name });
    await sleep(this.latencyMs);
    const filled = Math.random() < this.fillRate;
    if (filled) Telemetry.track('ad_fill', { format, network: this.name });
    else Telemetry.track('ad_nofill', { format, network: this.name });
    return filled;
  }

  /**
   * @returns {Promise<{shown:boolean, rewarded:boolean, revenue:number, reason?:string}>}
   * rewarded 광고는 "끝까지 봐야" 보상이다. 중간 이탈 = 매출도 보상도 없음.
   */
  async show(format, { onClose } = {}) {
    const filled = await this.preload(format);
    if (!filled) return { shown: false, rewarded: false, revenue: 0, reason: 'no_fill' };

    const [lo, hi] = ECPM_TABLE[format] || ECPM_TABLE.banner;
    const revenue = (rand(lo, hi) * GEO_MULTIPLIER[this.geo]) / 1000; // 노출 1회당

    Telemetry.track('ad_impression', {
      format, network: this.name, geo: this.geo, revenue_usd: revenue,
    });
    if (Math.random() < this.ctr) Telemetry.track('ad_click', { format, network: this.name });

    onClose?.();
    // 리워드 광고 완주율은 대략 85~95%. 나머지는 스킵/이탈.
    const completed = format !== 'rewarded' || Math.random() < 0.9;
    if (format === 'rewarded') {
      Telemetry.track(completed ? 'ad_reward' : 'ad_reward_abandoned', { network: this.name });
    }
    return { shown: true, rewarded: completed, revenue };
  }
}

/* ─────────────────────────── 결제 ─────────────────────────── */

/* 플랫폼 수수료. 이 숫자가 "왜 개인 개발자가 웹으로 도망가는지"를 설명한다. */
export const PLATFORM_CUT = {
  google_play: 0.30,   // 연 매출 100만 달러 이하면 15%
  google_play_small: 0.15,
  app_store: 0.30,
  app_store_small: 0.15,
  steam: 0.30,         // 1000만 달러 넘으면 25%, 5000만 넘으면 20%
  itch: 0.10,          // 기본값이 개발자 설정 — 0%도 가능
  web_direct: 0.029,   // Stripe 등 결제 대행 수수료만 (+ 고정 $0.30)
};

export class MockBilling {
  constructor(opts = {}) {
    this.platform = opts.platform || 'google_play';
    this.catalog = opts.catalog || {};
    this.failRate = opts.failRate ?? 0.06;  // 결제 실패는 생각보다 흔하다: 잔액, 카드, 지역
    this.latencyMs = opts.latencyMs ?? 900;
  }

  cut() {
    return PLATFORM_CUT[this.platform] ?? 0.30;
  }

  owned() {
    return Store.get('sy:entitlements', {});
  }

  has(sku) {
    return !!this.owned()[sku];
  }

  /** 실제 결제 흐름: 의도 → 플랫폼 다이얼로그 → 영수증 → 서버 검증 → 지급 */
  async purchase(sku) {
    const item = this.catalog[sku];
    if (!item) return { ok: false, reason: 'unknown_sku' };

    Telemetry.track('purchase_intent', { sku, price_usd: item.price });
    await sleep(this.latencyMs);

    if (Math.random() < this.failRate) {
      const reason = pick(['payment_declined', 'user_cancelled', 'network_error']);
      Telemetry.track('purchase_fail', { sku, reason });
      return { ok: false, reason };
    }

    // 영수증 검증. 이걸 클라이언트에서만 하면 100% 해킹당한다.
    // 실전에선 서버가 Google/Apple API로 재검증해야 한다. 여기선 형태만 남긴다.
    const receipt = {
      sku, platform: this.platform, ts: Date.now(),
      token: 'mock_' + Math.random().toString(36).slice(2),
    };
    const verified = await this.verify(receipt);
    if (!verified) {
      Telemetry.track('purchase_fail', { sku, reason: 'verification_failed' });
      return { ok: false, reason: 'verification_failed' };
    }

    const net = item.price * (1 - this.cut());
    Telemetry.track('purchase_success', {
      sku, price_usd: item.price, revenue_usd: net,
      platform_cut: this.cut(), type: item.type,
    });

    if (item.type === 'non_consumable') {
      const e = this.owned();
      e[sku] = { at: Date.now(), receipt };
      Store.set('sy:entitlements', e);
    }
    return { ok: true, item, net, receipt };
  }

  /** 서버 검증 자리. 지금은 통과시키지만 이 함수의 존재가 설계의 핵심이다. */
  async verify(_receipt) {
    await sleep(120);
    return true;
  }

  /** 환불. 스토어가 개발자 동의 없이 처리하고 통보만 온다. 지급했던 걸 회수해야 한다. */
  refund(sku) {
    const e = this.owned();
    delete e[sku];
    Store.set('sy:entitlements', e);
    Telemetry.track('refund', { sku });
  }

  /** 기기 변경/재설치 시 구매 복원. 없으면 앱스토어 심사에서 반려된다. */
  async restore() {
    await sleep(400);
    Telemetry.track('restore_purchases', { count: Object.keys(this.owned()).length });
    return this.owned();
  }
}

/* ───────────────────── 실제 SDK로 갈아끼우는 지점 ───────────────────── */
/*
 * 아래 팩토리 하나만 바꾸면 게임 코드는 그대로다. 실제 구현체 예시:
 *
 *   CrazyGames  → window.CrazyGames.SDK.ad.requestAd('rewarded', {...})
 *   AdMob(웹뷰) → Capacitor 플러그인 @capacitor-community/admob
 *   Google Play → @capacitor/google-play-billing 또는 네이티브 브리지
 *   Steam       → steamworks.js (전면 판매라 광고 자체가 없음)
 */
export function createMonetization(config = {}) {
  return {
    ads: new MockAdNetwork(config.ads),
    billing: new MockBilling(config.billing),
  };
}

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
function pick(a) { return a[Math.floor(Math.random() * a.length)]; }
