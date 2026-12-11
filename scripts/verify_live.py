#!/usr/bin/env python3
"""아이키 v1.1.5 라이브(uuyt556-ux.github.io/aikey) 검증 — 캐시 무력화 포함

- 라이브 자원이 v1.1.5로 올라갔는지(서비스워커 캐시 갱신 포함)
- 웹 모드 회귀: 계좌이체·이용권 코드 흐름
- 플레이 모드: 상품 카드 3종·코드 UI 숨김·구매 복원 버튼
- 플레이 모드 + Digital Goods 목: 7일 무료 체험 결제 → 프리미엄

실행:
  LD_LIBRARY_PATH=/workspace/work/pw-libs/usr/lib/x86_64-linux-gnu \
    python3 scripts/verify_live.py
"""
import sys

from playwright.sync_api import sync_playwright

LIVE = "https://uuyt556-ux.github.io/aikey/"
CHROME = "/workspace/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome"
results = []

MOCK_JS = open("/workspace/work/aikey-iap/scripts/mock_dg.js").read() if False else None


def check(name, ok, detail=""):
    results.append((name, bool(ok), detail))
    print(("PASS  " if ok else "FAIL  ") + name + (("  — " + str(detail)) if detail else ""), flush=True)


MOCK = r"""
(() => {
  const monthlyOffers = [
    { basePlanId: "monthly-base", offerId: null, offerToken: "base-monthly-token",
      pricingPhases: { pricingPhaseList: [
        { priceAmountMicros: "4900000000", billingPeriod: "P1M", billingCycleCount: 0 } ] } },
    { basePlanId: "monthly-base", offerId: "free-trial-7d", offerToken: "trial-7d-token",
      pricingPhases: { pricingPhaseList: [
        { priceAmountMicros: "0", billingPeriod: "P7D", billingCycleCount: 1 },
        { priceAmountMicros: "4900000000", billingPeriod: "P1M", billingCycleCount: 0 } ] } }
  ];
  const catalog = {
    aikey_pass_monthly: { itemId: "aikey_pass_monthly", title: "아이키 프리미엄 (월간)",
      price: { currency: "KRW", value: "4900" }, subscriptionOfferDetails: monthlyOffers, freeTrialPeriod: "" },
    aikey_pass_yearly: { itemId: "aikey_pass_yearly", title: "아이키 프리미엄 (1년)",
      price: { currency: "KRW", value: "29000" } },
    aikey_pass_lifetime: { itemId: "aikey_pass_lifetime", title: "아이키 프리미엄 (평생)",
      price: { currency: "KRW", value: "69000" } }
  };
  window.__mock = { acks: [], purchases: [] };
  window.__mockPurchases = [];
  window.getDigitalGoodsService = () => Promise.resolve({
    getDetails(ids) { return Promise.resolve(ids.filter(i => catalog[i]).map(i => catalog[i])); },
    listPurchases() { return Promise.resolve(window.__mockPurchases); },
    acknowledge(t, ty) { window.__mock.acks.push([t, ty]); return Promise.resolve(); }
  });
  window.PaymentRequest = class {
    constructor(m, d) { window.__mock.purchases.push({ sku: (m[0].data || {}).sku, data: m[0].data, total: d.total }); }
    show() {
      return Promise.resolve({ details: { purchaseToken: "live-mock-token" },
        complete() { return Promise.resolve(); } });
    }
  };
})();
"""


def open_page(browser, url, mock=False):
    ctx = browser.new_context(viewport={"width": 390, "height": 844}, is_mobile=True,
                              has_touch=True, locale="ko-KR")
    page = ctx.new_page()
    errors = []
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.on("pageerror", lambda e: errors.append("pageerror: " + str(e)))
    if mock:
        page.add_init_script(MOCK)
    page.goto(url, wait_until="load")
    page.wait_for_timeout(1200)
    if page.locator("#splashSkip").is_visible():
        page.click("#splashSkip")
        page.wait_for_timeout(500)
    return ctx, page, errors


def main():
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=CHROME, args=["--no-sandbox"])

        # ── 1. 웹 모드 ──
        ctx, page, errors = open_page(browser, LIVE + "?cb=web1")
        check("라이브 웹: 콘솔 오류 없음", not errors, errors[:3])
        check("라이브 웹: 버전 1.1.5", page.evaluate("__aikey.version") == "1.1.5",
              page.evaluate("__aikey.version"))
        check("라이브 웹: 화면 버전 문구", page.locator("#appVersion").inner_text() == "1.1.5")
        check("라이브 웹: 플레이 모드 아님", page.evaluate("__aikey.play") is False)
        page.wait_for_timeout(2500)   # 서비스워커 등록·캐시 갱신 대기
        check("라이브 웹: SW 캐시 v1.1.5", page.evaluate("""async () => {
            if (!('caches' in window)) return 'no-caches';
            const keys = await caches.keys();
            return keys.join(',');
        }""") .find("aikey-v1.1.5") >= 0, page.evaluate("""async () => {
            const keys = await caches.keys(); return keys.join(',');
        }"""))
        check("라이브 웹: billing.js 로드", page.evaluate("!!window.AKBilling"))
        page.evaluate("__aikey.go('settings')")
        page.wait_for_timeout(600)
        check("라이브 웹: 요금제 카드 3개(data-plan)", page.locator("#planList [data-plan]").count() == 3,
              page.locator("#planList").inner_text()[:80])
        check("라이브 웹: 이용권 코드 입력창 보임", page.locator("#voucherInput").is_visible())
        check("라이브 웹: 구매 복원 버튼 숨김", page.locator("#btnRestorePurchases").is_hidden())
        page.click('[data-plan="year"]')
        page.wait_for_timeout(400)
        check("라이브 웹: 결제 모달 계좌 안내", page.locator("#payWeb").is_visible()
              and "3333-06-3329778" in page.locator("#payBackdrop").inner_text())
        check("라이브 웹: 연간 금액 29,000", page.locator("#payAmount").inner_text() == "29,000")
        page.click("#payClose")
        page.screenshot(path="/workspace/work/aikey-iap/scripts/live-web-settings.png")

        # 캐시 무력화: 새로고침해도 v1.1.5
        page.reload(wait_until="load")
        page.wait_for_timeout(1500)
        check("라이브 웹: 새로고침 후에도 1.1.5", page.evaluate("__aikey.version") == "1.1.5")
        ctx.close()

        # ── 2. 플레이 모드(결제 API 없음) ──
        ctx, page, errors = open_page(browser, LIVE + "?channel=play&cb=p1")
        check("라이브 플레이(API 없음): 콘솔 오류 없음", not errors, errors[:3])
        check("라이브 플레이(API 없음): 플레이 모드", page.evaluate("__aikey.play") is True)
        check("라이브 플레이(API 없음): 레거시 무료", page.evaluate("__aikey.isPremium()") is True)
        page.evaluate("__aikey.go('settings')")
        page.wait_for_timeout(600)
        check("라이브 플레이(API 없음): 상품 카드 3종", page.locator("#planList [data-sku]").count() == 3,
              page.locator("#planList").inner_text()[:120])
        check("라이브 플레이(API 없음): 코드 입력 숨김", page.locator("#voucherInput").is_hidden())
        check("라이브 플레이(API 없음): 구매 복원 버튼", page.locator("#btnRestorePurchases").is_visible())
        check("라이브 플레이(API 없음): 계좌 금액 DOM 숨김", page.evaluate(
            "document.querySelector('#payWeb').hidden === true"))
        page.evaluate("__aikey.go('habit')")
        page.wait_for_timeout(500)
        check("라이브 플레이: 탭 이동 후 channel=play 유지", "channel=play" in page.url, page.url)
        page.screenshot(path="/workspace/work/aikey-iap/scripts/live-play-nosupport.png")
        ctx.close()

        # ── 3. 플레이 모드 + Digital Goods 목 ──
        ctx, page, errors = open_page(browser, LIVE + "?channel=play&cb=p2", mock=True)
        check("라이브 플레이(목): 콘솔 오류 없음", not errors, errors[:3])
        check("라이브 플레이(목): 무료 회원 시작", page.evaluate("__aikey.isPremium()") is False)
        page.evaluate("__aikey.go('settings')")
        page.wait_for_timeout(800)
        monthly = page.locator('#planList [data-sku="aikey_pass_monthly"]')
        check("라이브 플레이(목): 7일 무료 체험 문구", "7일 무료 체험" in monthly.inner_text(), monthly.inner_text())
        check("라이브 플레이(목): 연간 29,000", "29,000" in page.locator('#planList [data-sku="aikey_pass_yearly"]').inner_text())
        page.click('#planList [data-sku="aikey_pass_monthly"]')
        page.wait_for_timeout(400)
        page.click("#btnPlayBuy")
        page.wait_for_timeout(1600)
        check("라이브 플레이(목): 체험 오퍼 토큰 전달",
              page.evaluate("(window.__mock.purchases[0].data||{}).offerToken") == "trial-7d-token",
              page.evaluate("JSON.stringify(window.__mock.purchases)"))
        check("라이브 플레이(목): 결제 후 프리미엄", page.evaluate("__aikey.isPremium()") is True)
        check("라이브 플레이(목): 이용권 play 모드", page.evaluate("__aikey.state.pass.mode") == "play")
        page.reload(wait_until="load")
        page.wait_for_timeout(1200)
        check("라이브 플레이(목): 새로고침 후 유지", page.evaluate("__aikey.isPremium()") is True)
        page.screenshot(path="/workspace/work/aikey-iap/scripts/live-play-member.png")
        ctx.close()

    print("\n%d/%d PASS" % (sum(1 for _, ok, _ in results if ok), len(results)))
    bad = [r for r in results if not r[1]]
    if bad:
        print("실패 항목:")
        for n, _, d in bad:
            print(" -", n, d)
    return 0 if not bad else 1


if __name__ == "__main__":
    sys.exit(main())
