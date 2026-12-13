#!/usr/bin/env python3
"""아이키 v1.1.6 — Google Play 인앱결제(billing.js) 로컬 검사

- 웹 모드(?channel 없음): 계좌이체·이용권 코드 흐름이 그대로인지
- 플레이 앱 모드(?channel=play, 결제 API 없는 환경): 레거시 무료·상품 카드·안내·게이트
- 플레이 앱 모드 + Digital Goods API 목: 결제(무료 체험 오퍼) → 적용 → 복원 → 환불 동기화
- 주소의 ?channel=play 가 탭 이동 후에도 유지되는지(웹 모드로 되돌아가는 결함 회귀)
- 기존 기능 회귀(성장곡선·기록 저장·리포트·백업)

실행:
  LD_LIBRARY_PATH=/workspace/work/pw-libs/usr/lib/x86_64-linux-gnu \
    python3 scripts/test_play_billing.py
"""
import http.server
import socketserver
import threading

from playwright.sync_api import sync_playwright

ROOT = "/workspace/work/aikey-proxy"
PORT = 8891
CHROME = "/workspace/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome"
results = []


def check(name, ok, detail=""):
    results.append((name, bool(ok), detail))
    print(("PASS  " if ok else "FAIL  ") + name + (("  — " + str(detail)) if detail else ""), flush=True)


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=ROOT, **kw)

    def log_message(self, *a):
        pass


def serve():
    socketserver.TCPServer.allow_reuse_address = True
    httpd = socketserver.TCPServer(("127.0.0.1", PORT), Handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd


MOCK_JS = r"""
(() => {
  const variant = window.__MOCK_VARIANT || "offers";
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
      price: { currency: "KRW", value: "4900" },
      subscriptionOfferDetails: variant === "flat" ? undefined : monthlyOffers,
      freeTrialPeriod: variant === "flat" ? "P7D" : "" },
    aikey_pass_yearly: { itemId: "aikey_pass_yearly", title: "아이키 프리미엄 (1년)",
      price: { currency: "KRW", value: "29000" } },
    aikey_pass_lifetime: { itemId: "aikey_pass_lifetime", title: "아이키 프리미엄 (평생)",
      price: { currency: "KRW", value: "69000" } }
  };
  window.__mock = { acks: [], purchases: [], attempts: [] };
  window.__mockPurchases = [];
  const svc = {
    getDetails(ids) { return Promise.resolve(ids.filter(i => catalog[i]).map(i => catalog[i])); },
    listPurchases(opts) {
      if (variant === "list-error") return Promise.reject(new Error("billing service unavailable"));
      return Promise.resolve(window.__mockPurchases.filter(p => !opts || !opts.type ||
        (opts.type === "subs") === String(p.itemId).includes("monthly")));
    },
    acknowledge(token, type) { window.__mock.acks.push([token, type]); return Promise.resolve(); }
  };
  window.getDigitalGoodsService = () => Promise.resolve(svc);
  window.PaymentRequest = class {
    constructor(methods, details) {
      this.methods = methods; this.details = details;
      const data = methods[0].data || {};
      window.__mock.purchases.push({ sku: data.sku, data: data, total: details.total });
      window.__mock.attempts.push(data);
    }
    show() {
      const data = this.methods[0].data || {};
      if (variant === "cancel") {
        const err = new Error("The user aborted a request."); err.name = "AbortError";
        return Promise.reject(err);
      }
      if (variant === "reject-token" && data.offerToken) {
        const err = new Error("Unknown offerToken for subscription aikey_pass_monthly");
        err.name = "OperationError";
        return Promise.reject(err);
      }
      return Promise.resolve({
        details: { purchaseToken: "mock-token-" + Date.now() },
        complete(r) { window.__mock.completed = r; return Promise.resolve(); }
      });
    }
  };
})();
"""

ALPHA = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
SALT = "AIKEY-2026-GROWTH"


def voucher_code(prefix, payload):
    """app.js vCheck(FNV-1a 32bit) 와 같은 규칙으로 유효 코드를 만듭니다."""
    text = "AK|%s|%s|%s" % (prefix, payload, SALT)
    h = 2166136261
    for ch in text:
        h ^= ord(ch)
        h = (h * 16777619) & 0xFFFFFFFF
    return "AK-%s-%s%s%s" % (prefix, payload, ALPHA[h % 32], ALPHA[(h >> 5) % 32])


def new_page(browser, url, mock=False, variant="offers"):
    ctx = browser.new_context(viewport={"width": 390, "height": 844}, is_mobile=True,
                              has_touch=True, locale="ko-KR")
    page = ctx.new_page()
    errors = []
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.on("pageerror", lambda e: errors.append("pageerror: " + str(e)))
    if mock:
        page.add_init_script("window.__MOCK_VARIANT = %r;" % variant)
        page.add_init_script(MOCK_JS)
    page.goto(url, wait_until="load")
    page.wait_for_timeout(900)
    try:
        if page.locator("#splashSkip").is_visible():
            page.click("#splashSkip")
            page.wait_for_timeout(500)
    except Exception:
        pass
    return ctx, page, errors


def main():
    httpd = serve()
    base = "http://127.0.0.1:%d/index.html" % PORT
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=CHROME, args=["--no-sandbox"])

        # ── 1. 웹 모드: 계좌이체·이용권 코드 그대로 ──
        ctx, page, errors = new_page(browser, base)
        check("웹: 콘솔 오류 없음", not errors, errors[:3])
        check("웹: 버전 표시 1.1.5", page.evaluate("__aikey.version") == "1.1.6",
              page.evaluate("__aikey.version"))
        check("웹: 화면 버전 문구", page.locator("#appVersion").inner_text() == "1.1.6")
        check("웹: 플레이 모드 아님", page.evaluate("__aikey.play") is False)
        check("웹: 무료 회원", page.evaluate("__aikey.isPremium()") is False)
        page.evaluate("__aikey.go('settings')")
        page.wait_for_timeout(500)
        check("웹: 요금제 카드 3개(data-plan)", page.locator("#planList [data-plan]").count() == 3,
              page.locator("#planList").inner_text()[:80])
        check("웹: 스토어 상품 카드 없음", page.locator("#planList [data-sku]").count() == 0)
        check("웹: 이용권 코드 입력창 보임", page.locator("#voucherInput").is_visible())
        check("웹: 구매 복원 버튼 숨김", page.locator("#btnRestorePurchases").is_hidden())
        check("웹: 결제 모달은 계좌 안내", page.evaluate(
            "document.querySelector('#payWeb').hidden === false && document.querySelector('#payPlay').hidden === true"))
        # 계좌이체 모달
        page.click('[data-plan="month"]')
        page.wait_for_timeout(300)
        check("웹: 결제 모달 열림", page.locator("#payBackdrop").is_visible())
        check("웹: 결제 모달이 계좌 안내", page.locator("#payWeb").is_visible() and "3333-06-3329778"
              in page.locator("#payBackdrop").inner_text(), page.locator("#bankAccount").inner_text())
        check("웹: 계좌 금액 4,900", page.locator("#payAmount").inner_text() == "4,900")
        check("웹: 모달 제목 '이용권 결제'", page.locator("#payTitle").inner_text() == "이용권 결제")
        page.click("#payClose")
        page.wait_for_timeout(200)
        check("웹: 모달 닫힘", page.locator("#payBackdrop").is_hidden())
        # 이용권 코드 등록
        code = voucher_code("M", "K7M")
        page.fill("#voucherInput", code)
        page.click("#btnVoucher")
        page.wait_for_timeout(500)
        check("웹: 코드 등록 → 프리미엄", page.evaluate("__aikey.isPremium()") is True, code)
        check("웹: 이용권 표시", "프리미엄" in page.locator("#passPill").inner_text(),
              page.locator("#passPill").inner_text())
        check("웹: 코드 등록 메시지", "활성화" in page.locator("#voucherMsg").inner_text(),
              page.locator("#voucherMsg").inner_text())
        check("웹: 이용권 설명", "1개월" in page.locator("#passDesc").inner_text(),
              page.locator("#passDesc").inner_text())
        page.fill("#voucherInput", code)
        page.click("#btnVoucher")
        page.wait_for_timeout(300)
        check("웹: 같은 코드 재사용 차단", "이미 등록" in page.locator("#voucherMsg").inner_text(),
              page.locator("#voucherMsg").inner_text())
        page.reload(wait_until="load")
        page.wait_for_timeout(800)
        check("웹: 새로고침 후 이용권 유지", page.evaluate("__aikey.isPremium()") is True)

        # 잘못된 코드
        page.evaluate("localStorage.removeItem('aikey.pass'); location.reload();")
        page.wait_for_load_state("load")
        page.wait_for_timeout(900)
        page.evaluate("__aikey.go('settings')")
        page.wait_for_timeout(400)
        page.fill("#voucherInput", "AK-M-K7MAA")
        page.click("#btnVoucher")
        page.wait_for_timeout(300)
        check("웹: 잘못된 코드 거부", page.evaluate("__aikey.isPremium()") is False
              and "다시 확인" in page.locator("#voucherMsg").inner_text(),
              page.locator("#voucherMsg").inner_text())

        # 기존 기능 회귀 — 샘플 홈·성장곡선·기록 저장·리포트
        page.evaluate("__aikey.go('home')")
        page.wait_for_timeout(500)
        check("웹: 첫 실행 온보딩 보임", page.locator("#emptyOnboard").is_visible())
        page.click("#btnSample")
        page.wait_for_timeout(900)
        check("웹: 샘플 홈 렌더", page.locator("#homeBody").is_visible()
              and page.locator("#view-home .metric").count() > 0,
              page.locator("#view-home .metric").count())
        check("웹: 성장곡선 SVG 그려짐", page.evaluate(
            "document.querySelectorAll('#view-home svg path, #view-home svg polyline').length > 4"),
            page.evaluate("document.querySelectorAll('#view-home svg path, #view-home svg polyline').length"))
        page.evaluate("__aikey.go('record')")
        page.wait_for_timeout(500)
        before = page.evaluate("__aikey.state.records.length")
        page.fill("#recH", "118.4")
        page.click("#btnSaveRec")
        page.wait_for_timeout(600)
        check("웹: 기록 저장", page.evaluate("__aikey.state.records.length") == before + 1,
              "%s → %s" % (before, page.evaluate("__aikey.state.records.length")))
        page.evaluate("__aikey.go('home')")
        page.wait_for_timeout(500)
        page.click("#btnReport")
        page.wait_for_timeout(900)
        check("웹: 진료 리포트 열림", page.locator("#reportBackdrop").is_visible()
              and page.evaluate("(document.querySelector('#reportImg').src||'').startsWith('data:image/png')"))
        ctx.close()

        # ── 2. 플레이 모드(결제 API 없는 브라우저) ──
        ctx, page, errors = new_page(browser, base + "?channel=play")
        check("플레이(API 없음): 콘솔 오류 없음", not errors, errors[:3])
        check("플레이(API 없음): 플레이 모드 판정", page.evaluate("__aikey.play") is True)
        check("플레이(API 없음): channel-play 클래스", page.evaluate(
            "document.documentElement.classList.contains('channel-play')"))
        # 결제 모듈이 없는 예전 앱(v1.0.x·v1.1.1)은 잠그지 않고 업데이트 안내만
        check("플레이(API 없음): 레거시 무료 유지", page.evaluate("__aikey.isPremium()") is True)
        page.evaluate("__aikey.go('settings')")
        page.wait_for_timeout(500)
        check("플레이(API 없음): 상품 카드 3종", page.locator("#planList [data-sku]").count() == 3,
              page.locator("#planList").inner_text()[:120])
        check("플레이(API 없음): 계좌 요금제 카드 없음", page.locator("#planList [data-plan]").count() == 0)
        check("플레이(API 없음): 이용권 카드 보임", page.locator("#passCard").is_visible())
        check("플레이(API 없음): 이용권 코드 입력창 숨김", page.locator("#voucherInput").is_hidden())
        check("플레이(API 없음): 구매 복원 버튼 보임", page.locator("#btnRestorePurchases").is_visible())
        check("플레이(API 없음): 결제 모달은 Play 안내", page.evaluate(
            "document.querySelector('#payWeb').hidden === true && document.querySelector('#payPlay').hidden === false"))
        check("플레이(API 없음): 계좌·예금주 DOM 노출 없음", "3333-06-3329778" not in page.locator("#payPlay").inner_text()
              and "이원철" not in page.locator("#payPlay").inner_text())
        check("플레이(API 없음): 이용권 제목 바뀜", "아이키 프리미엄" in page.locator("#passCard h3").inner_text(),
              page.locator("#passCard h3").inner_text())
        page.click('[data-sku="aikey_pass_monthly"]')
        page.wait_for_timeout(400)
        check("플레이(API 없음): 카드 누르면 Play 결제 모달", page.locator("#payBackdrop").is_visible()
              and page.locator("#payTitle").inner_text() == "Google Play 결제",
              page.locator("#payTitle").inner_text())
        check("플레이(API 없음): 결제 버튼 비활성 안내", page.locator("#btnPlayBuy").is_disabled()
              and "플레이스토어" in page.locator("#btnPlayBuy").inner_text(), page.locator("#btnPlayBuy").inner_text())
        check("플레이(API 없음): 업데이트 안내", "업데이트" in page.locator("#playPurchaseNote").inner_text(),
              page.locator("#playPurchaseNote").inner_text())
        page.click("#payClose")
        # 탭 이동 후에도 ?channel=play 유지 (예전 결함 회귀)
        page.evaluate("__aikey.go('habit')")
        page.wait_for_timeout(500)
        check("플레이: 탭 이동 후 주소에 channel=play 유지", "channel=play" in page.url, page.url)
        page.reload(wait_until="load")
        page.wait_for_timeout(900)
        check("플레이: 새로고침해도 플레이 모드", page.evaluate("__aikey.play") is True)
        check("플레이: 새로고침 후 해시 보존", page.url.endswith("#habit"), page.url)
        page.screenshot(path="/workspace/work/aikey-iap/scripts/shot-play-nosupport.png", full_page=False)
        ctx.close()

        # ── 3. 플레이 모드 + Digital Goods 목 ──
        ctx, page, errors = new_page(browser, base + "?channel=play", mock=True)
        check("플레이(목): 콘솔 오류 없음", not errors, errors[:3])
        check("플레이(목): 결제 준비됨 → 무료 회원으로 시작", page.evaluate("__aikey.isPremium()") is False)
        check("플레이(목): 레거시 무료 아님", page.evaluate("__aikey.playFree()") is False)
        page.evaluate("__aikey.go('settings')")
        page.wait_for_timeout(600)
        monthly = page.locator('#planList [data-sku="aikey_pass_monthly"]')
        check("플레이(목): Play 가격 표시", "4,900" in monthly.inner_text(), monthly.inner_text())
        check("플레이(목): 7일 무료 체험 문구", "7일 무료 체험" in monthly.inner_text(), monthly.inner_text())
        check("플레이(목): 체험 문구는 월간 카드만", page.locator("#planList .p-trial").count() == 1,
              page.locator("#planList .p-trial").count())
        check("플레이(목): 연간 가격", "29,000" in page.locator('#planList [data-sku="aikey_pass_yearly"]').inner_text())
        check("플레이(목): 평생 가격", "69,000" in page.locator('#planList [data-sku="aikey_pass_lifetime"]').inner_text())
        check("플레이(목): 무료 안내 문구", "Google Play에서 프리미엄" in page.locator("#passDesc").inner_text(),
              page.locator("#passDesc").inner_text())
        check("플레이(목): 사진 무료 한도 표시", "(무료 30장까지)" in page.locator("#dataSummary").inner_text(),
              page.locator("#dataSummary").inner_text())
        page.locator('#planList [data-sku="aikey_pass_monthly"]').scroll_into_view_if_needed()
        page.screenshot(path="/workspace/work/aikey-iap/scripts/shot-play-plan-trial.png")

        # 결제 (월간 · 무료 체험 오퍼)
        page.click('#planList [data-sku="aikey_pass_monthly"]')
        page.wait_for_timeout(400)
        check("플레이(목): 모달 금액", page.locator("#payPlayAmount").inner_text() == "4,900원",
              page.locator("#payPlayAmount").inner_text())
        check("플레이(목): 모달 무료 체험 안내", "7일 무료 체험" in page.locator("#payPlayNote").inner_text(),
              page.locator("#payPlayNote").inner_text())
        check("플레이(목): 결제 버튼 활성", page.locator("#btnPlayBuy").is_enabled())
        page.click("#btnPlayBuy")
        page.wait_for_timeout(1400)
        check("플레이(목): 결제창 sku", page.evaluate("(window.__mock.purchases[0]||{}).sku") == "aikey_pass_monthly",
              page.evaluate("JSON.stringify(window.__mock.purchases)"))
        check("플레이(목): 결제창 금액 4,900", page.evaluate(
            "((window.__mock.purchases[0]||{}).total||{}).amount.value") == "4900")
        check("플레이(목): 무료 체험 오퍼 토큰 전달",
              page.evaluate("((window.__mock.purchases[0]||{}).data||{}).offerToken") == "trial-7d-token",
              page.evaluate("JSON.stringify(window.__mock.purchases)"))
        check("플레이(목): 구매 승인(acknowledge) 1회", len(page.evaluate("window.__mock.acks")) == 1,
              page.evaluate("JSON.stringify(window.__mock.acks)"))
        check("플레이(목): 결제 완료 처리", page.evaluate("String(window.__mock.completed)") == "success")
        check("플레이(목): 결제 후 프리미엄", page.evaluate("__aikey.isPremium()") is True)
        check("플레이(목): 결제 모달 닫힘", page.locator("#payBackdrop").is_hidden())
        check("플레이(목): 이용권 모드 play", page.evaluate("__aikey.state.pass.mode") == "play")
        check("플레이(목): 이용권 sku 기록", page.evaluate("__aikey.state.pass.sku") == "aikey_pass_monthly")
        check("플레이(목): 이용권 plan=month", page.evaluate("__aikey.state.pass.plan") == "month")
        check("플레이(목): 만료일 약 1개월 뒤", page.evaluate(
            "Math.round((new Date(__aikey.state.pass.expiresAt).getTime()-Date.now())/86400000)") >= 27,
            page.evaluate("__aikey.state.pass.expiresAt"))
        check("플레이(목): 이용권 표시 프리미엄", "프리미엄" in page.locator("#passPill").inner_text(),
              page.locator("#passPill").inner_text())
        check("플레이(목): 토스트 안내", "아이키 프리미엄" in page.locator("#toast").inner_text(),
              page.locator("#toast").inner_text())
        page.screenshot(path="/workspace/work/aikey-iap/scripts/shot-play-member.png", full_page=False)

        # 새로고침 유지
        page.reload(wait_until="load")
        page.wait_for_timeout(900)
        check("플레이(목): 새로고침 후 유지", page.evaluate("__aikey.isPremium()") is True)

        # 구매 복원 (같은 구매 → 기간 그대로)
        page.evaluate("""() => {
            const s = __aikey.state.pass;
            window.__mockPurchases = [{ itemId: 'aikey_pass_monthly', purchaseToken: s.purchaseToken,
                                        purchaseTime: new Date().toISOString() }];
        }""")
        page.evaluate("__aikey.go('settings')")
        page.wait_for_timeout(400)
        exp1 = page.evaluate("__aikey.state.pass.expiresAt")
        page.click("#btnRestorePurchases")
        page.wait_for_timeout(1400)
        check("플레이(목): 같은 구매 복원은 기간 그대로", page.evaluate("__aikey.state.pass.expiresAt") == exp1,
              "%s vs %s" % (exp1, page.evaluate("__aikey.state.pass.expiresAt")))
        check("플레이(목): 복원 후에도 프리미엄", page.evaluate("__aikey.isPremium()") is True)

        # 평생 상품 결제
        page.click('[data-sku="aikey_pass_lifetime"]')
        page.wait_for_timeout(400)
        check("플레이(목): 평생 상품은 체험 문구 없음", "무료 체험" not in page.locator("#payPlayNote").inner_text(),
              page.locator("#payPlayNote").inner_text())
        page.click("#btnPlayBuy")
        page.wait_for_timeout(1400)
        check("플레이(목): 평생 결제 → 만료 없음", page.evaluate("__aikey.state.pass.expiresAt") is None,
              page.evaluate("JSON.stringify(__aikey.state.pass)"))
        check("플레이(목): 평생 상품은 오퍼 토큰 없이 결제", page.evaluate(
            "Object.keys((window.__mock.attempts[window.__mock.attempts.length-1]||{})).join(',')") == "sku",
            page.evaluate("JSON.stringify(window.__mock.attempts)"))
        check("플레이(목): 이용권 설명 평생", "평생" in page.locator("#passDesc").inner_text(),
              page.locator("#passDesc").inner_text())

        # 환불·해지 동기화 — Play 구매 내역이 비면 기기 이용권도 무료로
        page.evaluate("window.__mockPurchases = []")
        page.click("#btnRestorePurchases")
        page.wait_for_timeout(1400)
        check("환불 동기화: 무료 회원으로 전환", page.evaluate("__aikey.isPremium()") is False,
              page.evaluate("JSON.stringify(__aikey.state.pass)"))
        check("환불 동기화: 안내 토스트",
              page.locator("#toast").inner_text() == "Google Play에 활성 이용권이 없어 무료 회원으로 돌아왔어요",
              page.locator("#toast").inner_text())
        page.reload(wait_until="load")
        page.wait_for_timeout(900)
        check("환불 동기화: 새로고침 후에도 무료", page.evaluate("__aikey.isPremium()") is False)
        ctx.close()

        # ── 4. 결제 취소 · 오퍼 토큰 거부 재시도 ──
        ctx, page, errors = new_page(browser, base + "?channel=play", mock=True, variant="cancel")
        check("취소: 콘솔 오류 없음", not errors, errors[:3])
        page.evaluate("__aikey.go('settings')")
        page.wait_for_timeout(400)
        page.click('[data-sku="aikey_pass_monthly"]')
        page.wait_for_timeout(400)
        page.click("#btnPlayBuy")
        page.wait_for_timeout(1000)
        check("취소: 결제 취소 안내", page.locator("#toast").inner_text() == "결제를 취소했어요",
              page.locator("#toast").inner_text())
        check("취소: 무료 유지", page.evaluate("__aikey.isPremium()") is False)
        ctx.close()

        ctx, page, errors = new_page(browser, base + "?channel=play", mock=True, variant="reject-token")
        check("오퍼거부: 콘솔 오류 없음", not errors, errors[:3])
        page.evaluate("__aikey.go('settings')")
        page.wait_for_timeout(400)
        page.click('[data-sku="aikey_pass_monthly"]')
        page.wait_for_timeout(400)
        page.click("#btnPlayBuy")
        page.wait_for_timeout(1600)
        check("오퍼거부: 오퍼 토큰 없이 1회 재시도", page.evaluate(
            "window.__mock.attempts.length===2 && !window.__mock.attempts[1].offerToken"),
            page.evaluate("JSON.stringify(window.__mock.attempts)"))
        check("오퍼거부: 재시도로 결제 완료", page.evaluate("__aikey.isPremium()") is True)
        ctx.close()

        # ── 5. TWA 브리지 평탄화(freeTrialPeriod) 응답 ──
        ctx, page, errors = new_page(browser, base + "?channel=play", mock=True, variant="flat")
        check("평탄화: 콘솔 오류 없음", not errors, errors[:3])
        page.evaluate("__aikey.go('settings')")
        page.wait_for_timeout(400)
        check("평탄화: 체험 기간 문구는 표시",
              "7일 무료 체험" in page.locator('#planList [data-sku="aikey_pass_monthly"]').inner_text(),
              page.locator('#planList [data-sku="aikey_pass_monthly"]').inner_text())
        page.click('[data-sku="aikey_pass_monthly"]')
        page.wait_for_timeout(400)
        page.click("#btnPlayBuy")
        page.wait_for_timeout(1200)
        check("평탄화: 오퍼 토큰 없이 결제", page.evaluate(
            "Object.keys((window.__mock.attempts[0]||{})).join(',')") == "sku",
            page.evaluate("JSON.stringify(window.__mock.attempts)"))
        check("평탄화: 결제 완료", page.evaluate("__aikey.isPremium()") is True)
        ctx.close()

        # ── 6. 구매 내역 조회 실패 시 기존 이용권 유지 ──
        ctx, page, errors = new_page(browser, base + "?channel=play", mock=True, variant="list-error")
        page.evaluate("""() => {
            localStorage.setItem('aikey.pass', JSON.stringify({plan:'year', mode:'play',
              sku:'aikey_pass_yearly', purchaseToken:'tok-x', activatedAt:new Date().toISOString(),
              expiresAt:new Date(Date.now()+300*86400000).toISOString()}));
            location.reload();
        }""")
        page.wait_for_load_state("load")
        page.wait_for_timeout(900)
        page.evaluate("__aikey.go('settings')")
        page.wait_for_timeout(400)
        page.click("#btnRestorePurchases")
        page.wait_for_timeout(1400)
        check("조회실패: 기존 이용권 유지", page.evaluate("__aikey.isPremium()") is True
              and page.evaluate("__aikey.state.pass.sku") == "aikey_pass_yearly",
              page.evaluate("JSON.stringify(__aikey.state.pass)"))
        check("조회실패: 안내 토스트", "마치지 못했어요" in page.locator("#toast").inner_text(),
              page.locator("#toast").inner_text())
        ctx.close()

        # ── 7. Digital Goods API 만 있고 주소에 channel 이 없어도 플레이 모드 ──
        ctx, page, errors = new_page(browser, base, mock=True)
        check("API 판정: 콘솔 오류 없음", not errors, errors[:3])
        check("API 판정: 플레이 모드 자동 인식", page.evaluate("__aikey.play") is True)
        page.evaluate("__aikey.go('settings')")
        page.wait_for_timeout(500)
        check("API 판정: 상품 카드 3종", page.locator("#planList [data-sku]").count() == 3)
        check("API 판정: 이용권 코드 숨김", page.locator("#voucherInput").is_hidden())
        ctx.close()

        # ── 8. 사진 30장 한도 게이트(플레이 무료 회원) ──
        ctx, page, errors = new_page(browser, base + "?channel=play", mock=True)
        page.evaluate("""() => {
            const photos = [];
            for (let i = 0; i < 30; i++) photos.push({id: 'p' + i, pid: 'x', date: '2026-01-01',
              src: 'data:image/png;base64,iVBORw0KGgo=', note: ''});
            localStorage.setItem('aikey.state.v1', JSON.stringify({
              profiles: [{id:'x', name:'첫째', sex:'male', birth:'2020-01-01'}], current: 'x',
              records: [], habits: {}, photos: photos, settings: {}}));
            location.reload();
        }""")
        page.wait_for_load_state("load")
        page.wait_for_timeout(1000)
        check("사진 한도: 무료 회원 유지", page.evaluate("__aikey.isPremium()") is False)
        page.evaluate("__aikey.go('family')")
        page.wait_for_timeout(600)
        page.click("#btnAddPhoto")
        page.wait_for_timeout(500)
        check("사진 한도: 30장에서 추가 차단", page.locator("#photoSheet").is_hidden()
              and "30장" in page.locator("#toast").inner_text(), page.locator("#toast").inner_text())
        # 이용권이 있으면 열린다
        page.evaluate("""() => {
            localStorage.setItem('aikey.pass', JSON.stringify({plan:'life', mode:'play',
              sku:'aikey_pass_lifetime', purchaseToken:'tok-y', activatedAt:new Date().toISOString(),
              expiresAt:null}));
            location.reload();
        }""")
        page.wait_for_load_state("load")
        page.wait_for_timeout(1000)
        check("사진 한도: 프리미엄이면 프리미엄 판정", page.evaluate("__aikey.isPremium()") is True)
        page.evaluate("__aikey.go('family')")
        page.wait_for_timeout(600)
        page.click("#btnAddPhoto")
        page.wait_for_timeout(500)
        check("사진 한도: 프리미엄은 사진 시트 열림", page.locator("#photoSheet").is_visible())
        ctx.close()

    print("\n%d/%d PASS" % (sum(1 for _, ok, _ in results if ok), len(results)))
    bad = [r for r in results if not r[1]]
    if bad:
        print("실패 항목:")
        for n, _, d in bad:
            print(" -", n, d)
    httpd.shutdown()
    return 0 if not bad else 1


if __name__ == "__main__":
    raise SystemExit(main())
