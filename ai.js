/* ============================================================
   아이키 AiKey — Gemini 연결 (사용자 본인 API 키 · 선택 사항)
   · 키가 없어도 앱은 규칙 기반으로 100% 동작
   · 후보 5개: 성공 모델 → 3.x lite(2026-12 실측 0.7~0.9초) → 3.6-flash → 최신 3.x flash → flash 별칭
     (2.5-flash-lite·2.0-flash 는 새 키에 404 — 옛 키용으로만 남김, v1.1.7)
   · 429 / 5xx / timeout / 네트워크 오류 / 모델 사라짐 → 모두 다음 모델로 폴백
   · 요청 1건 8초 상한 · 전체 20초 상한 · 성공 모델 7일 기억
   · 본인 키가 없고 이용권(프리미엄)이 있으면 서버 프록시로 AI를 쓴다 (v1.1.6)
     - 본인 키가 있으면 언제나 본인 키를 먼저 쓴다
   · 사용자 화면에는 상태 코드 없이 부드러운 안내만
   ============================================================ */
(function (global) {
  'use strict';

  var BASE = 'https://generativelanguage.googleapis.com/v1beta';
  var TIMEOUT = 8000;        /* 요청 1건 상한 */
  var DEADLINE = 20000;      /* 한 번의 AI 요청 전체 상한 */
  var MAX_TRY = 5;
  var CACHE_KEY = 'aikey.models';
  var GOOD_KEY = 'aikey.modelGood';
  var TTL = 6 * 60 * 60 * 1000;          /* 모델 목록 6시간 캐시 */
  var GOOD_TTL = 7 * 24 * 60 * 60 * 1000; /* 성공 모델 7일 기억 */

  /* 목록 조회가 실패해도 시도할 정적 후보 (2026-12 실측 순서 — 빠른 것부터) */
  var HARD = ['gemini-2.5-flash-lite', 'gemini-2.0-flash'];   /* 옛 키에서만 살아 있는 예전 세대 */
  var FALLBACK = ['gemini-3.5-flash-lite', 'gemini-flash-lite-latest', 'gemini-3.6-flash',
    'gemini-flash-latest'].concat(HARD);
  var SKIP = /(tts|image|imagen|embedding|embed|vision|learnlm|aqa|veo|native-audio|audio)/i;

  var MSG = {
    busy: 'AI 연결이 잠시 안 돼 규칙 기반으로 정리했어요.',
    key: 'API 키가 맞지 않는 것 같아요. 설정에서 키를 다시 확인해 주세요.',
    net: '인터넷 연결이 잠시 끊겼어요. 규칙 기반으로 정리했어요.',
    none: '지금은 AI를 쓰기 어려워 규칙 기반으로 정리했어요.',
    limit: '오늘 무료 AI 사용 횟수를 다 썼어요. 내일 다시 쓰시거나, 설정에서 내 Gemini 키를 넣으면 바로 무제한으로 쓸 수 있어요.',
    proxyAuth: '이용권 AI 연결을 확인하지 못했어요. 앱을 최신 버전으로 업데이트한 뒤 다시 시도해 주세요.'
  };

  function sget(k) { try { return JSON.parse(sessionStorage.getItem(k)); } catch (e) { return null; } }
  function sset(k, v) { try { sessionStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function lget(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }
  function lset(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function fp(key) { return String(key || '').slice(-6); }

  /* ── 키 없는 AI (프록시) ─────────────────────────────────
     proxy.js 가 배포 주소를 채우면 ready() 가 true 다. 본인 키가 없을 때만 쓴다. */
  function proxyOn() {
    try { return !!(global.AKProxy && global.AKProxy.ready && global.AKProxy.ready()); } catch (e) { return false; }
  }
  async function proxyCall(body, opts) {
    if (!proxyOn()) throw friendlyError('none');
    var ms = Math.max(8000, (opts && opts.ms ? opts.ms : TIMEOUT) + 8000);
    var r = null;
    try { r = await global.AKProxy.post(body, { timeout: ms }); }
    catch (e) { throw friendlyError('net'); }
    var st = (r && r.status) || 0;
    var code = (r && r.json && r.json.error && r.json.error.code) || '';
    if (r && r.ok && r.json && typeof r.json.text === 'string') {
      return { model: r.json.model || 'proxy', text: r.json.text, tried: [], viaProxy: true, quota: r.json.quota || null };
    }
    if (st === 429) {
      var e1 = friendlyError(code === 'DAILY_LIMIT' ? 'none' : 'busy');
      e1.message = code === 'DAILY_LIMIT' ? MSG.limit : 'AI 요청이 잠시 몰려 응답하지 않아요. 잠시 후 다시 시도해 주세요.';
      e1.kind = code === 'DAILY_LIMIT' ? 'limit' : 'busy';
      throw e1;
    }
    if (st === 401 || st === 403) {
      var e2 = friendlyError('key');
      e2.message = MSG.proxyAuth;
      e2.kind = 'proxyAuth';
      throw e2;
    }
    if (st === 413) { var e3 = friendlyError('none'); e3.message = '녹음·사진이 너무 커요. 조금 작게 다시 시도해 주세요.'; throw e3; }
    throw friendlyError('busy');
  }

  function rank(id) {
    var n = String(id || '').replace(/^models\//, '');
    var s = 0;
    var m = n.match(/^gemini-(\d+)(?:\.(\d+))?/);
    if (m) s += Number(m[1]) * 100 + Number(m[2] || 0) * 10;
    else if (/^gemini/.test(n)) s += 60;
    if (/flash-lite/.test(n)) s += 9;
    else if (/flash/.test(n)) s += 12;
    else if (/pro/.test(n)) s += 5;
    if (/latest/.test(n)) s += 3;
    if (/preview|experimental|exp-|thinking/.test(n)) s -= 15;
    return s;
  }

  function pick(list) {
    var seen = {}, out = [];
    (list || []).forEach(function (m) {
      var id = String((m && m.name) || '').replace(/^models\//, '');
      if (!id || seen[id] || SKIP.test(id)) return;
      var methods = (m && m.supportedGenerationMethods) || [];
      if (methods.indexOf('generateContent') === -1) return;
      seen[id] = true;
      out.push({ id: id, s: rank(id) });
    });
    out.sort(function (a, b) { return b.s - a.s; });
    return out.map(function (x) { return x.id; });
  }

  function fetchWithTimeout(url, opts, ms) {
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer;
    var o = Object.assign({}, opts || {});
    if (ctrl) o.signal = ctrl.signal;
    var p = fetch(url, o).then(function (res) { clearTimeout(timer); return res; }, function (err) {
      clearTimeout(timer); throw err;
    });
    var t = new Promise(function (_, reject) {
      timer = setTimeout(function () {
        if (ctrl) ctrl.abort();
        reject(new Error('timeout'));
      }, Math.max(200, ms || TIMEOUT));
    });
    return Promise.race([p, t]);
  }

  async function discover(key, force) {
    var f = fp(key);
    var c = sget(CACHE_KEY);
    if (!force && c && c.fp === f && c.list && c.list.length && (Date.now() - (c.t || 0)) < TTL) return c.list;
    var found = [];
    try {
      var token = '';
      for (var page = 0; page < 2; page++) {
        var url = BASE + '/models?pageSize=1000&key=' + encodeURIComponent(key) +
          (token ? '&pageToken=' + encodeURIComponent(token) : '');
        var res = await fetchWithTimeout(url, { method: 'GET' }, 6000);
        if (!res.ok) break;
        var json = await res.json();
        found = found.concat(pick(json.models));
        token = json.nextPageToken || '';
        if (!token) break;
      }
    } catch (e) { /* 목록 실패 → 정적 후보 */ }
    if (found.length) sset(CACHE_KEY, { t: Date.now(), fp: f, list: found });
    return found;
  }

  /* 후보 5개 — 성공 모델, 3.x lite, 3.6-flash, 최신 3.x flash, flash 별칭.
     2026-12 실측: 3.x lite(3.5-flash-lite·flash-lite-latest)가 0.7~0.9초로 가장 빠르고,
     2.5-flash-lite·2.0-flash·2.5-flash 는 새 키에 404('no longer available to new users'),
     3.8-flash 는 503(혼잡), 3.7-flash 는 40초 넘게 지연. (v1.1.7) */
  async function candidates(key) {
    var f = fp(key);
    var good = lget(GOOD_KEY);
    var goodId = (good && good.fp === f && (Date.now() - (good.t || 0)) < GOOD_TTL) ? good.id : '';
    var found = await discover(key, false);

    function pick3(kindWord) {
      var re = new RegExp('^gemini-3\\.[0-9]+-' + kindWord + '$');
      for (var i = 0; i < found.length; i++) {
        if (re.test(found[i]) && !/preview|experimental/.test(found[i])) return found[i];
      }
      for (var j = 0; j < found.length; j++) {
        if (new RegExp('^gemini-[34]').test(found[j]) && found[j].indexOf(kindWord) !== -1) return found[j];
      }
      return '';
    }
    var lite3 = pick3('flash-lite') || 'gemini-3.5-flash-lite';
    var flash3 = pick3('flash');
    var gen3 = lite3;

    var list = [], seen = {};
    [goodId, lite3, 'gemini-flash-lite-latest', 'gemini-3.6-flash', flash3, 'gemini-flash-latest'].forEach(function (id) {
      id = String(id || '').replace(/^models\//, '');
      if (!id || seen[id]) return;
      seen[id] = true;
      list.push(id);
    });

    /* 목록을 새로 받아 볼 때를 대비한 전체 후보 — 예전 세대는 맨 뒤 */
    var all = [], seen2 = {};
    [goodId, lite3, 'gemini-flash-lite-latest'].concat(found, ['gemini-3.6-flash', flash3, 'gemini-flash-latest']).concat(HARD).forEach(function (id) {
      if (!id || seen2[id]) return;
      seen2[id] = true;
      all.push(id);
    });

    return { list: list.slice(0, MAX_TRY), all: all.slice(0, 12), gen3: gen3, goodId: goodId };
  }

  function errText(txt) {
    try { var j = JSON.parse(txt); return (j.error && j.error.message) || ''; } catch (e) { return ''; }
  }
  function modelGone(status, msg) {
    if (status === 404) return true;
    if (status !== 400) return false;
    return /no longer available|not found|not supported|does not exist|unsupported model|is not available|is not supported/i.test(msg || '');
  }
  /* 화면에 보여 줄 안내 — 상태 코드는 넣지 않는다 */
  function apiError(status, txt) {
    var msg = errText(txt);
    if (status === 401) return MSG.key;
    if (status === 403) return MSG.key;
    if (status === 400 && /API key not valid|API_KEY_INVALID|invalid api key|api key/i.test(msg)) return MSG.key;
    if (status === 429) return MSG.busy;
    if (status >= 500) return MSG.busy;
    return MSG.busy;
  }
  function isKeyMsg(m) { return m === MSG.key; }
  function friendlyError(kind, tried) {
    var e = new Error(MSG[kind] || MSG.none);
    e.kind = kind;
    e.tried = tried || [];
    return e;
  }

  /* 429 · 5xx · timeout · 네트워크 · 모델 사라짐 → 다음 후보로 자동 폴백 */
  async function tryModels(key, body, models, opts) {
    /* 키 없는 AI — 본인 키가 없을 때만 프록시로 (모델 폴백은 서버가 한다) */
    if (opts && opts.proxy) return proxyCall(body, opts);
    var deadline = (opts && opts.deadline) || (Date.now() + DEADLINE);
    var tried = [], lastStatus = 0, lastMsg = '', netFail = false, keyFail = false;

    for (var i = 0; i < models.length; i++) {
      var model = models[i];
      var left = deadline - Date.now();
      if (left < 600) break; /* 전체 상한 → 남은 모델은 건너뜀 */
      tried.push(model);
      var res, txt;
      try {
        res = await fetchWithTimeout(BASE + '/models/' + encodeURIComponent(model) + ':generateContent?key=' + encodeURIComponent(key), {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
        }, Math.min(TIMEOUT, left));
      } catch (e) {
        /* timeout / 끊김 / CORS → 다음 모델 */
        netFail = true;
        lastMsg = (e && e.message === 'timeout') ? 'timeout' : 'net';
        continue;
      }
      try { txt = await res.text(); } catch (e2) { netFail = true; lastMsg = 'net'; continue; }
      if (res.ok) {
        lset(GOOD_KEY, { fp: fp(key), id: model, t: Date.now() });
        return { model: model, text: txt, tried: tried };
      }
      lastStatus = res.status;
      var msg = errText(txt);
      lastMsg = msg || '';
      if (res.status === 429 || res.status >= 500 || modelGone(res.status, msg) ||
        (res.status === 400 && /invalid argument/i.test(msg))) {
        continue; /* 다음 모델로 (그 모델만 요청 형식을 거절한 400 포함, v1.1.7) */
      }
      if (res.status === 401 || res.status === 403 ||
        (res.status === 400 && /API key|API_KEY_INVALID|invalid api key/i.test(msg))) {
        keyFail = true;
        break; /* 키 문제는 다른 모델도 같음 */
      }
      lastMsg = apiError(res.status, txt);
      break;
    }

    return {
      gone: true, tried: tried, status: lastStatus, net: netFail, key: keyFail,
      msg: keyFail ? MSG.key : (netFail ? MSG.net : (lastMsg || MSG.busy))
    };
  }

  function extractJson(txt) {
    var t = String(txt || '').trim();
    t = t.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
    try { return JSON.parse(t); } catch (e) {}
    var s = t.indexOf('{'), e2 = t.lastIndexOf('}');
    if (s >= 0 && e2 > s) {
      try { return JSON.parse(t.slice(s, e2 + 1)); } catch (e3) {}
    }
    throw friendlyError('none');
  }

  function readAnswer(txt) {
    var env;
    try { env = extractJson(txt); } catch (e) { throw friendlyError('none'); }
    if (env && env.candidates && env.candidates.length) {
      var c = env.candidates[0] || {};
      var parts = (c.content && c.content.parts) || [];
      var body = parts.map(function (p) { return p && p.text ? p.text : ''; }).join('').trim();
      if (body) { try { return extractJson(body); } catch (e4) { throw friendlyError('none'); } }
      throw friendlyError('none');
    }
    if (env && (env.headline || env.summary)) return env;
    throw friendlyError('none');
  }

  async function callJson(key, body) {
    var deadline = Date.now() + DEADLINE;
    var useProxy = !key && proxyOn();
    var c = useProxy ? { list: ['proxy'], all: ['proxy'] } : await candidates(key);
    var r = await tryModels(key, body, c.list, { deadline: deadline, proxy: useProxy });

    /* 목록을 새로 받아 아직 안 써 본 후보로 한 번 더 (시간이 남았을 때만) */
    if (!r.model && !r.key && (deadline - Date.now()) > 5000) {
      await discover(key, true);
      var c2 = await candidates(key);
      var fresh = c2.all.filter(function (id) { return c.list.indexOf(id) === -1; }).slice(0, MAX_TRY);
      if (fresh.length) {
        var r2 = await tryModels(key, body, fresh, { deadline: deadline });
        if (r2.model) r = r2;
        else if (r2.key) r = r2;
      }
    }
    if (!r.model) {
      var e = friendlyError(r.key ? 'key' : (r.net ? 'net' : 'busy'), r.tried);
      e.detail = r.msg;
      throw e;
    }
    return { data: readAnswer(r.text), model: r.model, tried: r.tried };
  }

  /* 성장 코칭 */
  async function coach(key, data) {
    var prompt = global.AKCoach.PROMPT.replace('{{DATA}}', JSON.stringify(data, null, 1));
    var body = {
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.45,
        maxOutputTokens: 1600,
        responseMimeType: 'application/json',
        responseSchema: global.AKCoach.SCHEMA
      }
    };
    return callJson(key, body);
  }

  /* 검진표 사진 → 측정값 */
  async function scanSheet(key, dataUrl) {
    var m = String(dataUrl || '').match(/^data:([^;]+);base64,(.*)$/);
    if (!m) throw friendlyError('none');
    var body = {
      contents: [{
        role: 'user',
        parts: [
          { text: global.AKCoach.SHEET_PROMPT },
          { inline_data: { mime_type: m[1], data: m[2] } }
        ]
      }],
      generationConfig: { temperature: 0.1, maxOutputTokens: 512, responseMimeType: 'application/json' }
    };
    return callJson(key, body);
  }

  /* 연결 테스트: 후보를 앞에서부터 시도 (전체 상한 안에서) */
  async function test(key) {
    var body = {
      contents: [{ role: 'user', parts: [{ text: '연결 확인. "아이키 연결됨"이라고만 답해.' }] }],
      generationConfig: { temperature: 0, maxOutputTokens: 32 }
    };
    /* 키가 없어도 이용권(프록시)이 있으면 그 연결을 확인한다 */
    if (!key) {
      if (!proxyOn()) throw friendlyError('key');
      var rp = await proxyCall(body, { ms: TIMEOUT });
      return { model: rp.model, candidates: 0, viaProxy: true };
    }
    if (key.length < 20) throw friendlyError('key');
    var deadline = Date.now() + DEADLINE;
    var c = await candidates(key);
    if (!c.list.length) throw friendlyError('none');
    var lastMsg = '';
    for (var i = 0; i < c.list.length; i++) {
      if (deadline - Date.now() < 600) break;
      var r = await tryModels(key, body, [c.list[i]], { deadline: deadline });
      if (r.model) return { model: r.model, candidates: c.all.length, tried: i + 1, gen3: c.gen3 };
      lastMsg = r.msg || lastMsg;
      if (r.key) break;
    }
    throw friendlyError(/API 키/.test(lastMsg) ? 'key' : 'busy');
  }

  global.AKGemini = {
    TIMEOUT: TIMEOUT, DEADLINE: DEADLINE, MSG: MSG,
    coach: coach, scanSheet: scanSheet, test: test,
    discover: discover, candidates: candidates, tryModels: tryModels,
    proxyOn: proxyOn,
    extractJson: extractJson, readAnswer: readAnswer, FALLBACK: FALLBACK, HARD: HARD
  };
})(typeof window !== 'undefined' ? window : globalThis);
