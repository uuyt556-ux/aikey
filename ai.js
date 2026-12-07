/* ============================================================
   아이키 AiKey — Gemini 연결 (사용자 본인 API 키)
   · 하루담 v1.1.5 방식: candidates() 세대별 4개 혼합
     (3.x 1개 + gemini-2.5-flash-lite + gemini-2.0-flash + gemini-flash-latest)
   · tryModels() 429/5xx 자동 폴백 · test() 4개 전부 시도
   · 성공 모델 7일 기억
   · 키가 없어도 앱은 규칙 기반으로 100% 동작
   ============================================================ */
(function (global) {
  'use strict';

  var BASE = 'https://generativelanguage.googleapis.com/v1beta';
  var TIMEOUT = 20000;
  var MAX_TRY = 4;
  var CACHE_KEY = 'aikey.models';
  var GOOD_KEY = 'aikey.modelGood';
  var TTL = 6 * 60 * 60 * 1000;          /* 모델 목록 6시간 캐시 */
  var GOOD_TTL = 7 * 24 * 60 * 60 * 1000; /* 성공 모델 7일 기억 */

  /* 목록 조회가 실패해도 시도할 정적 후보 (2026-12 기준) */
  var HARD = ['gemini-2.5-flash-lite', 'gemini-2.0-flash', 'gemini-flash-latest'];
  var FALLBACK = ['gemini-3.5-flash'].concat(HARD);
  var SKIP = /(tts|image|imagen|embedding|embed|vision|learnlm|aqa|veo|native-audio|audio)/i;

  function sget(k) { try { return JSON.parse(sessionStorage.getItem(k)); } catch (e) { return null; } }
  function sset(k, v) { try { sessionStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function lget(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }
  function lset(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function fp(key) { return String(key || '').slice(-6); }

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
      }, ms || TIMEOUT);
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
      for (var page = 0; page < 3; page++) {
        var url = BASE + '/models?pageSize=1000&key=' + encodeURIComponent(key) +
          (token ? '&pageToken=' + encodeURIComponent(token) : '');
        var res = await fetchWithTimeout(url, { method: 'GET' }, 8000);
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

  /* 성공 모델이 7일 안이면 맨 앞, 그다음 최신 3.x 1개 + 고정 3개 = 4개 */
  async function candidates(key) {
    var f = fp(key);
    var good = lget(GOOD_KEY);
    var goodId = (good && good.fp === f && (Date.now() - (good.t || 0)) < GOOD_TTL) ? good.id : '';
    var found = await discover(key, false);

    var gen3 = '';
    for (var i = 0; i < found.length; i++) {
      if (/^gemini-3/.test(found[i]) && !/preview|experimental/.test(found[i])) { gen3 = found[i]; break; }
    }
    if (!gen3) {
      for (var j = 0; j < found.length; j++) {
        if (/^gemini-(3|4)/.test(found[j])) { gen3 = found[j]; break; }
      }
    }
    if (!gen3) gen3 = FALLBACK[0];

    var list = [], seen = {};
    [goodId, gen3].concat(HARD).forEach(function (id) {
      id = String(id || '').replace(/^models\//, '');
      if (!id || seen[id]) return;
      seen[id] = true;
      list.push(id);
    });

    var all = [], seen2 = {};
    [goodId].concat(found, HARD).forEach(function (id) {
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
  function apiError(status, txt) {
    var msg = errText(txt);
    if (status === 400 && /API key not valid|API_KEY_INVALID|invalid api key/i.test(msg)) return 'API 키가 올바르지 않아요. AI Studio에서 키를 다시 확인해 주세요.';
    if (status === 403) return '이 API 키로는 호출 권한이 없어요. (403) ' + msg;
    if (status === 429) return '오늘 무료 호출 한도를 넘었어요. 잠시 후 다시 시도해 주세요. (429)';
    if (status >= 500) return 'Gemini 서버가 잠시 응답하지 않아요. 규칙 기반 코칭으로 대신했어요.';
    return msg || ('Gemini 오류 (' + status + ')');
  }

  /* 429·5xx·모델 사라짐 → 다음 후보로 자동 폴백 */
  async function tryModels(key, body, models) {
    var last = '', tried = [], lastStatus = 0;
    for (var i = 0; i < models.length; i++) {
      var model = models[i];
      tried.push(model);
      var res, txt;
      try {
        res = await fetchWithTimeout(BASE + '/models/' + encodeURIComponent(model) + ':generateContent?key=' + encodeURIComponent(key), {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
        }, TIMEOUT);
      } catch (e) {
        throw new Error(e && e.message === 'timeout' ? 'AI 응답이 늦어요. 인터넷을 확인하고 다시 시도해 주세요.' : '인터넷 연결을 확인해 주세요.');
      }
      txt = await res.text();
      if (res.ok) {
        lset(GOOD_KEY, { fp: fp(key), id: model, t: Date.now() });
        return { model: model, text: txt, tried: tried };
      }
      lastStatus = res.status;
      var msg = errText(txt);
      last = msg;
      if (res.status === 429 || res.status >= 500 || modelGone(res.status, msg)) {
        continue; /* 다음 모델로 */
      }
      throw new Error(apiError(res.status, txt));
    }
    return { gone: true, msg: last || apiError(lastStatus, ''), tried: tried };
  }

  function extractJson(txt) {
    var t = String(txt || '').trim();
    t = t.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
    try { return JSON.parse(t); } catch (e) {}
    var s = t.indexOf('{'), e2 = t.lastIndexOf('}');
    if (s >= 0 && e2 > s) {
      try { return JSON.parse(t.slice(s, e2 + 1)); } catch (e3) {}
    }
    throw new Error('AI 응답을 읽지 못했어요.');
  }

  function readAnswer(txt) {
    var env = extractJson(txt);
    if (env && env.candidates && env.candidates.length) {
      var c = env.candidates[0] || {};
      var parts = (c.content && c.content.parts) || [];
      var body = parts.map(function (p) { return p && p.text ? p.text : ''; }).join('').trim();
      if (body) return extractJson(body);
      if (c.finishReason === 'SAFETY' || c.finishReason === 'BLOCKED') {
        throw new Error('이 내용은 AI가 정리할 수 없다고 판단했어요. 다른 표현으로 다시 시도해 주세요.');
      }
    }
    if (env && env.promptFeedback && env.promptFeedback.blockReason) {
      throw new Error('이 내용은 AI가 정리할 수 없다고 판단했어요.');
    }
    if (env && (env.headline || env.summary)) return env;
    throw new Error('AI 응답 형식이 예상과 달랐어요.');
  }

  async function callJson(key, body) {
    var c = await candidates(key);
    var r = await tryModels(key, body, c.list);
    if (!r.model) {
      /* 목록을 새로 받아 아직 안 써 본 후보로 한 번 더 */
      await discover(key, true);
      var c2 = await candidates(key);
      var fresh = c2.all.filter(function (id) { return c.list.indexOf(id) === -1; }).slice(0, MAX_TRY);
      if (fresh.length) r = await tryModels(key, body, fresh);
    }
    if (!r.model) {
      var e = new Error('이 키로 쓸 수 있는 Gemini 모델을 찾지 못했어요. AI Studio에서 새 키를 만들어 주세요.');
      e.tried = r.tried; throw e;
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
    if (!m) throw new Error('사진을 읽지 못했어요.');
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

  /* 연결 테스트: 후보 4개를 앞에서부터 전부 시도 */
  async function test(key) {
    if (!key || key.length < 20) throw new Error('API 키를 먼저 입력해 주세요.');
    var c = await candidates(key);
    if (!c.list.length) throw new Error('모델 목록을 받지 못했어요. 키와 인터넷 연결을 확인해 주세요.');
    var body = {
      contents: [{ role: 'user', parts: [{ text: '연결 확인. "아이키 연결됨"이라고만 답해.' }] }],
      generationConfig: { temperature: 0, maxOutputTokens: 32 }
    };
    var lastErr = '';
    for (var i = 0; i < c.list.length; i++) {
      var r = await tryModels(key, body, [c.list[i]]);
      if (r.model) return { model: r.model, candidates: c.all.length, tried: i + 1, gen3: c.gen3 };
      lastErr = r.msg || lastErr;
      if (/API 키가 올바르지|권한이 없어요/.test(lastErr)) break;
    }
    throw new Error(lastErr || '네 모델 모두 호출이 막혔어요. 새 API 키를 만들어 주세요.');
  }

  global.AKGemini = {
    TIMEOUT: TIMEOUT, coach: coach, scanSheet: scanSheet, test: test,
    discover: discover, candidates: candidates, tryModels: tryModels,
    extractJson: extractJson, readAnswer: readAnswer, FALLBACK: FALLBACK, HARD: HARD
  };
})(typeof window !== 'undefined' ? window : globalThis);
