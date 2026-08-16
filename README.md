# Shipyard

양산형 게임 3종 + 운영 지표 대시보드.

**목적은 게임을 파는 게 아니다.** 출시부터 정산까지 파이프라인 전체를 직접 통과해보고,
찐 게임을 만들 때 만날 허들을 미리 겪어보는 것이다.

→ **[플랫폼별 출시 허들 문서](docs/platform-hurdles.md)** — 비용·기간·진짜 벽

---

## 게임 3종

각각 다른 수익 모델을 하나씩 물고 있다. 같은 코어 위에 얹혀 있다.

| | 게임 | 모델 | 배우는 것 |
|---|---|---|---|
| A | **Neon Dodge** | 광고 | 필레이트 / eCPM / 리워드 완주율. 광고를 어디에 박아야 안 도망가는가 |
| B | **Orb Forge** | 인앱결제 | 시간 게이트가 매출로 바뀌는 지점. 소모성 vs 영구 아이템 |
| C | **Glyph Lock** | 유료 판매 | 데모 경계, 위시리스트, 환불 처리, 30% 수수료의 무게 |

---

## 구조

```
core/               공용 코어 — 이 4파일을 3개 게임이 공유한다
  engine.js         캔버스 루프 · 입력 · 씬 · 즉시모드 UI
  store.js          저장 계층. 웹/모바일/Steam을 같은 인터페이스로 감싼다
  telemetry.js      퍼널 계측. 실제 퍼블리셔 지표와 같은 스키마
  monetize.js       수익화 어댑터. 실제 SDK로 갈아끼우는 지점
  ui.js             광고/상점 오버레이

games/              게임당 파일 2개 (index.html + game.js)
ops/dashboard.html  운영 대시보드 — 퍼널 · 수익 시뮬레이터 · 이벤트 로그
tools/smoke.mjs     Playwright 자동 검증 (22개 체크)
docs/               플랫폼 허들 문서
```

**4번째 게임을 추가하는 비용 = game.js 하나.** 그게 "양산형"의 실제 의미다.

의존성 0개, 이미지 에셋 0개, 빌드 스텝 0개. 전체 약 60KB.
(CrazyGames의 SDK 포함 50MB 제한 대비 1/800)

---

## 실행

```bash
python3 -m http.server 8000
# → http://localhost:8000
```

검증:
```bash
npm i -D playwright
node tools/smoke.mjs     # 3개 게임 구동 + 이벤트 발생 + 스크린샷
```

---

## 수익화 어댑터를 실제 SDK로 바꾸기

게임 코드는 "광고 보여줘"만 말한다. 어떤 네트워크인지는 `core/monetize.js`만 안다.
바꿀 곳은 파일 맨 아래 `createMonetization()` 하나다.

| 대상 | 갈아끼울 구현 |
|---|---|
| CrazyGames | `window.CrazyGames.SDK.ad.requestAd(...)` |
| Google Play (Capacitor) | `@capacitor-community/admob` |
| Google Play 결제 | 네이티브 빌링 브리지 |
| Steam | `steamworks.js` (광고 없음, 전면 판매) |

계측도 같다. `Telemetry.addSink(fn)`에 GA4나 Firebase를 꽂으면 게임 코드는 안 건드린다.

---

## 지금 들어있는 숫자는 가짜가 아니다

`MockAdNetwork`의 필레이트 92%, 리워드 eCPM $10~25, 지역 배수 ×0.35(Tier 2),
`MockBilling`의 결제 실패율 6% — 전부 실제 관측 범위에서 가져왔다.
그래서 개발자 계정을 만들기 **전에** "광고 100번 띄우면 얼마인지"를 체감할 수 있다.

대시보드의 시뮬레이터에서 DAU를 바꿔보면 세 모델이 갈라지는 지점이 보인다:
**광고는 양이 필요하고, 유료 판매는 도달이 필요하다.**
