#!/usr/bin/env python3
"""아이키 v1.1.7 — 본인 키 경로 모델 우선순위 회귀 검사 (Gemini 응답은 모킹)

배경 (2026-12 실측, 하루담과 같은 결과)
  · gemini-2.5-flash-lite·2.0-flash·2.5-flash 는 새 키에 404
    ("no longer available to new users").
  · gemini-3.5-flash-lite·gemini-flash-lite-latest 가 0.7~0.9초로 가장 빠르다.
  · 예전 후보는 [성공 모델, 3.8-flash(503), 2.5-flash-lite(404), 2.0-flash(404)] 로,
    첫 호출이 사실상 3.8-flash 한 번에 걸려 있었다.

검사
  A. 후보 첫 자리가 3.x lite — 5개, 예전 세대·gemini-4 계열은 후보에 없음
  B. 모델 목록 조회 실패 → 정적 후보(FALLBACK) 첫 자리도 3.x lite
  C. 첫 후보 404 → 다음 후보로 coach 성공
  D. 어떤 모델이 400 "invalid argument" → 치명 오류가 아니라 다음 모델로
  E. 전부 429 → 앱이 쓰는 부드러운 안내(규칙 기반) 유지
  F. 본인 키 없이 이용권(프록시)만 있으면 프록시로만 부른다
  G. 검진표 사진 경로(scanSheet)도 같은 후보 순서·같은 폴백을 쓴다

실행:
  LD_LIBRARY_PATH=/workspace/work/pw-libs/usr/lib/x86_64-linux-gnu \\
    python3 scripts/test_models_v117.py
"""
import base64
import http.server
import json
import os
import socketserver
import threading

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = 8905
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


COACH_JSON = {
    "headline": "잘 크고 있어요",
    "summary": "또래 평균보다 조금 크고, 최근 6개월 성장 속도가 좋습니다.",
    "points": ["수면 9시간 유지", "주 3회 줄넘기"],
    "habit": {"sleep": "좋음", "food": "보통", "exercise": "부족"},
    "nextStep": "잠들기 30분 전 화면 끄기",
}

MODELS = {"models": [
    {"name": "models/gemini-4-neon", "supportedGenerationMethods": ["generateContent"]},
    {"name": "models/gemini-3.8-flash", "supportedGenerationMethods": ["generateContent"]},
    {"name": "models/gemini-3.7-flash", "supportedGenerationMethods": ["generateContent"]},
    {"name": "models/gemini-3.6-flash", "supportedGenerationMethods": ["generateContent"]},
    {"name": "models/gemini-3.5-flash-lite", "supportedGenerationMethods": ["generateContent"]},
    {"name": "models/gemini-3.1-flash-lite", "supportedGenerationMethods": ["generateContent"]},
    {"name": "models/gemini-flash-lite-latest", "supportedGenerationMethods": ["generateContent"]},
    {"name": "models/gemini-2.5-flash-lite", "supportedGenerationMethods": ["generateContent"]},
    {"name": "models/gemini-2.0-flash", "supportedGenerationMethods": ["generateContent"]},
]}

MSG_400 = "Request contains an invalid argument."


def envelope(obj):
    return {"candidates": [{"content": {"parts": [{"text": json.dumps(obj, ensure_ascii=False)}]},
                            "finishReason": "STOP"}]}


def ok_body():
    return json.dumps(envelope(COACH_JSON), ensure_ascii=False)


def err_body(status, msg):
    return json.dumps({"error": {"code": status, "message": msg}})


def new_page(browser, handler, models=MODELS):
    ctx = browser.new_context(viewport={"width": 390, "height": 844}, locale="ko-KR",
                              timezone_id="Asia/Seoul")
    page = ctx.new_page()
    errors, calls = [], []
    page.on("pageerror", lambda e: errors.append("pageerror: " + str(e)))

    def route_handler(route):
        u = route.request.url
        if "/v1beta/models" in u and ":generateContent" not in u:
            if models is None:
                route.fulfill(status=500, content_type="application/json", body='{"error":{"code":500}}')
            else:
                route.fulfill(status=200, content_type="application/json", body=json.dumps(models))
            return
        if ":generateContent" in u:
            body = {}
            try:
                body = json.loads(route.request.post_data or "{}")
            except Exception:
                pass
            model = u.split("/models/")[1].split(":generateContent")[0]
            calls.append({"model": model, "body": body})
            handler(route, u, body, calls)
            return
        route.continue_()

    page.route("**generativelanguage.googleapis.com/**", route_handler)
    page.goto("http://127.0.0.1:%d/scripts/harness_ai.html" % PORT)
    page.wait_for_function("typeof window.AKGemini === 'object'", timeout=10000)
    return page, calls, errors


KEY = "AIzaTESTKEY000000000000000000000000000"
CTX = {"child": {"name": "예솔", "sex": "F", "ageMonths": 60, "height": 112.5, "weight": 19.2}}


def main():
    httpd = serve()
    with sync_playwright() as p:
        b = p.chromium.launch()

        def all_ok(route, u, body, calls):
            route.fulfill(status=200, content_type="application/json", body=ok_body())

        # A. 후보 순서
        page, calls, errors = new_page(b, all_ok)
        c = page.evaluate("async ({key}) => { localStorage.clear(); sessionStorage.clear();"
                          "const r = await AKGemini.candidates(key); return r.list; }", {"key": KEY})
        check("A1 후보 첫 자리가 3.x lite", c and c[0] == "gemini-3.5-flash-lite", c[:1])
        check("A2 후보는 5개", len(c) == 5, len(c))
        check("A3 예전 세대(2.5-flash-lite·2.0-flash)는 후보에 없음",
              not any(x in c for x in ("gemini-2.5-flash-lite", "gemini-2.0-flash")), c)
        check("A4 gemini-4 계열은 후보에 없음", not any(x.startswith("gemini-4") for x in c), c)
        check("A5 페이지 오류 없음", not errors, errors)
        page.close()

        # B. 목록 실패 → 정적 후보
        page, calls, errors = new_page(b, all_ok, models=None)
        fb = page.evaluate("async ({key}) => { localStorage.clear(); sessionStorage.clear();"
                           "const r = await AKGemini.candidates(key); return r.list; }", {"key": KEY})
        check("B1 목록 실패해도 3.x lite 가 첫 후보", fb and fb[0] == "gemini-3.5-flash-lite", fb[:2])
        check("B2 정적 후보에도 후보가 채워짐", len(fb) >= 4, len(fb))
        page.close()

        # C. 첫 후보 404 → 다음 모델로 성공
        def first_404(route, u, body, calls):
            if len(calls) == 1:
                route.fulfill(status=404, content_type="application/json",
                              body=err_body(404, "This model models/gemini-3.5-flash-lite is no longer available."))
            else:
                route.fulfill(status=200, content_type="application/json", body=ok_body())

        page, calls, errors = new_page(b, first_404)
        r = page.evaluate("""async ({key,ctx}) => {
            localStorage.clear(); sessionStorage.clear();
            try { const r = await AKGemini.coach(key, ctx); return {model: r.model, headline: r.data && r.data.headline}; }
            catch (e) { return {err: e.message}; }
        }""", {"key": KEY, "ctx": CTX})
        check("C1 404 뒤 다음 후보로 성공", r.get("headline") == COACH_JSON["headline"], r)
        check("C2 404 는 한 번만 소비", len(calls) == 2, [x["model"] for x in calls])
        page.close()

        # D. 400 invalid argument → 다음 모델로
        def first_400(route, u, body, calls):
            if len(calls) == 1:
                route.fulfill(status=400, content_type="application/json", body=err_body(400, MSG_400))
            else:
                route.fulfill(status=200, content_type="application/json", body=ok_body())

        page, calls, errors = new_page(b, first_400)
        d = page.evaluate("""async ({key,ctx}) => {
            localStorage.clear(); sessionStorage.clear();
            try { const r = await AKGemini.coach(key, ctx); return {model: r.model, headline: r.data && r.data.headline}; }
            catch (e) { return {err: e.message}; }
        }""", {"key": KEY, "ctx": CTX})
        check("D1 400 invalid argument 뒤 다음 모델로 성공", d.get("headline") == COACH_JSON["headline"], d)
        check("D2 후보를 두 개 이상 시도", len(calls) >= 2, [x["model"] for x in calls])
        page.close()

        # E. 전부 429 → 부드러운 안내
        def all_429(route, u, body, calls):
            route.fulfill(status=429, content_type="application/json",
                          body=err_body(429, "You exceeded your current quota"))

        page, calls, errors = new_page(b, all_429)
        e = page.evaluate("""async ({key,ctx}) => {
            localStorage.clear(); sessionStorage.clear();
            try { await AKGemini.coach(key, ctx); return {err: ''}; }
            catch (err) { return {err: err.message, kind: err.kind}; }
        }""", {"key": KEY, "ctx": CTX})
        check("E1 전부 429 → 규칙 기반 안내 유지", "규칙 기반" in (e.get("err") or ""), e)
        page.close()

        # F. 프록시 경로
        page = b.new_context(viewport={"width": 390, "height": 844}, locale="ko-KR").new_page()
        hit = []
        page.route("**generativelanguage.googleapis.com/**",
                   lambda route: hit.append(route.request.url) or route.fulfill(status=500, body="{}"))
        page.goto("http://127.0.0.1:%d/scripts/harness_ai.html" % PORT)
        page.wait_for_function("typeof window.AKGemini === 'object'", timeout=10000)
        env_text = json.dumps(envelope(COACH_JSON), ensure_ascii=False)
        f = page.evaluate("""async ({env,ctx}) => {
            window.AKProxy = { ready: () => true, post: async () =>
                ({ ok: true, status: 200, json: { text: env, model: 'proxy' } }) };
            try { const r = await AKGemini.coach('', ctx); return {model: r.model, headline: r.data && r.data.headline}; }
            catch (e) { return {err: e.message}; }
        }""", {"env": env_text, "ctx": CTX})
        check("F1 프록시 경로로 성공", f.get("model") == "proxy" and f.get("headline") == COACH_JSON["headline"], f)
        check("F2 프록시일 때 Gemini 직접 호출 없음", len(hit) == 0, hit)
        page.close()

        # G. 검진표 사진 경로
        page, calls, errors = new_page(b, all_ok)
        img = "data:image/png;base64," + base64.b64encode(b"\x89PNG\r\n\x1a\n" + b"\x00" * 32).decode()
        g = page.evaluate("""async ({key,img}) => {
            localStorage.clear(); sessionStorage.clear();
            try { const r = await AKGemini.scanSheet(key, img); return {model: r.model, headline: r.data && r.data.headline}; }
            catch (e) { return {err: e.message}; }
        }""", {"key": KEY, "img": img})
        check("G1 사진 경로도 첫 후보(3.x lite)로 성공",
              g.get("headline") == COACH_JSON["headline"] and calls and calls[0]["model"] == "gemini-3.5-flash-lite", g)
        check("G2 사진이 요청에 실려 나감",
              bool(calls) and "inline" in json.dumps(calls[0]["body"]).lower(), "")
        page.close()

        b.close()
    httpd.shutdown()

    ok = sum(1 for _, o, _ in results if o)
    print("\n%d/%d 통과" % (ok, len(results)))
    if ok != len(results):
        raise SystemExit(1)


if __name__ == "__main__":
    main()
