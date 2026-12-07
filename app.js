/* ============================================================
   아이키 AiKey — app
   성장 기록 · 백분위 곡선 · 유전 예상 키 · 성장 속도 · 습관 ·
   형제 비교 · 사진첩 · 진료 리포트 · AI 코칭
   모든 기록은 이 기기(브라우저)에만 저장됩니다.
   ============================================================ */
(function () {
  'use strict';

  var APP = { name: '아이키', en: 'AiKey', version: '1.0.0', contact: 'uuyt556@gmail.com' };

  /* 구글 플레이 빌드: ?channel=play → 결제 UI 숨김 */
  var PLAY = (function () {
    var v = '';
    try { v = new URLSearchParams(location.search).get('channel') || ''; } catch (e) { v = ''; }
    return v === 'play';
  })();
  if (PLAY) { try { document.documentElement.classList.add('channel-play'); } catch (e) {} }

  var PHOTO_FREE = 30;
  var K = {
    state: 'aikey.state.v1',
    pass: 'aikey.pass',
    used: 'aikey.usedCodes',
    key: 'aikey.apiKey',
    coach: 'aikey.coachCache'
  };
  var PLANS = {
    month: { id: 'month', name: '1개월 이용권', price: 4900, cycle: '한 달 · 자동결제 없음', months: 1 },
    year: { id: 'year', name: '12개월 이용권', price: 29000, cycle: '12개월 · 월 2,417원꼴', months: 12, badge: '가장 인기' },
    life: { id: 'life', name: '평생 이용권', price: 69000, cycle: '평생 · 추가 결제 없음', months: 0, badge: '한 번이면 끝' }
  };
  var BANK = { bank: '카카오뱅크', account: '3333-06-3329778', holder: '이원철' };
  var VOUCHER = {
    alpha: 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789',
    salt: 'AIKEY-2026-GROWTH',
    prefix: {
      M: { plan: 'month', label: '1개월 이용권' },
      Y: { plan: 'year', label: '12개월 이용권' },
      L: { plan: 'life', label: '평생 이용권' },
      F: { plan: 'month', label: '무료 체험 이용권(1개월)' }
    }
  };
  var COLORS = ['#2FBA9B', '#4FA9E8', '#FFB84D', '#8E7BEE', '#F2786A'];

  /* ─────────── 저장소 ─────────── */
  function get(k, d) {
    try { var raw = localStorage.getItem(k); return raw == null ? d : JSON.parse(raw); }
    catch (e) { return d; }
  }
  function set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } }
  function $(s, root) { return (root || document).querySelector(s); }
  function $$(s, root) { return Array.prototype.slice.call((root || document).querySelectorAll(s)); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function uid() { return 'a' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  function todayStr() { return AKG.ymd(new Date()); }
  function nowISO() { return new Date().toISOString(); }
  function pad2(n) { return ('0' + n).slice(-2); }
  function fmtDate(s) {
    var d = AKG.parseDate(s); if (!d) return '-';
    return d.getFullYear() + '. ' + (d.getMonth() + 1) + '. ' + d.getDate() + '.';
  }
  function fmtDateShort(s) {
    var d = AKG.parseDate(s); if (!d) return '-';
    return (d.getMonth() + 1) + '/' + d.getDate();
  }
  function won(n) { return Number(n || 0).toLocaleString('ko-KR'); }
  function addMonths(date, n) {
    var d = new Date(date.getTime()); var day = d.getDate();
    d.setDate(1); d.setMonth(d.getMonth() + n);
    var last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    d.setDate(Math.min(day, last)); return d;
  }
  function daysLeft(iso) {
    if (!iso) return null;
    return Math.max(0, Math.ceil((new Date(iso).getTime() - Date.now()) / 86400000));
  }
  function toast(msg, bad, ms) {
    var t = $('#toast'); if (!t) return;
    t.textContent = msg;
    t.classList.toggle('bad', !!bad);
    t.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { t.classList.remove('show'); }, ms || (bad ? 4200 : 2400));
  }

  /* ─────────── 상태 ─────────── */
  var state = {
    profiles: [], current: null, records: [], habits: {}, photos: [],
    apiKey: get(K.key, '') || '',
    nickname: '',
    pass: null,
    ui: { view: 'home', metric: 'height', sort: 'desc', compare: [], bands: true },
    payPlan: 'year'
  };

  function loadState() {
    var s = get(K.state, null);
    if (s && typeof s === 'object') {
      state.profiles = Array.isArray(s.profiles) ? s.profiles : [];
      state.records = Array.isArray(s.records) ? s.records : [];
      state.habits = s.habits && typeof s.habits === 'object' ? s.habits : {};
      state.photos = Array.isArray(s.photos) ? s.photos : [];
      state.current = s.current || (state.profiles[0] && state.profiles[0].id) || null;
      state.nickname = (s.settings && s.settings.nickname) || '';
    }
    state.pass = loadPass();
    if (state.current && !state.profiles.some(function (p) { return p.id === state.current; })) {
      state.current = state.profiles[0] ? state.profiles[0].id : null;
    }
  }
  function saveState() {
    var ok = set(K.state, {
      profiles: state.profiles, current: state.current, records: state.records,
      habits: state.habits, photos: state.photos,
      settings: { nickname: state.nickname }, savedAt: nowISO()
    });
    if (!ok) toast('저장 공간이 부족해요. 사진을 줄이거나 백업 후 정리해 주세요.', true, 5000);
    return ok;
  }

  function currentProfile() {
    for (var i = 0; i < state.profiles.length; i++) if (state.profiles[i].id === state.current) return state.profiles[i];
    return state.profiles[0] || null;
  }
  function profileById(id) {
    for (var i = 0; i < state.profiles.length; i++) if (state.profiles[i].id === id) return state.profiles[i];
    return null;
  }
  function colorOf(p) { return (p && p.color) || COLORS[0]; }
  function recordsOf(pid) {
    return state.records.filter(function (r) { return r.pid === pid; })
      .sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
  }
  function latestRecord(pid) {
    var list = recordsOf(pid);
    return list.length ? list[list.length - 1] : null;
  }

  /* ─────────── 성장 계산 ─────────── */
  function metricsOf(p, rec) {
    if (!p || !rec) return null;
    var m = AKG.ageMonths(p.birth, rec.date);
    var bmi = (rec.h && rec.w) ? AKG.bmi(rec.h, rec.w) : null;
    return {
      month: m, ageLabel: AKG.ageLabel(m), date: rec.date,
      h: rec.h, w: rec.w, bmi: bmi,
      pH: rec.h ? AKG.percentile('height', p.sex, m, rec.h) : null,
      pW: rec.w ? AKG.percentile('weight', p.sex, m, rec.w) : null,
      pB: (bmi && m >= 24) ? AKG.percentile('bmi', p.sex, m, bmi) : null
    };
  }

  function velocityOf(p) {
    var v = AKG.velocity(state.records, p.id);
    if (!v) return null;
    var last = latestRecord(p.id);
    var month = last ? AKG.ageMonths(p.birth, last.date) : 60;
    var exp = AKG.expectedVelocity(p.sex, month) || 5;
    var ratio = exp ? v.v / exp : 1;
    v.expected = Math.round(exp * 10) / 10;
    v.ratio = ratio;
    v.status = ratio >= 1.6 ? 'fast' : ratio >= 0.7 ? 'normal' : 'slow';
    return v;
  }

  function habitStats(p) {
    var pid = p.id;
    var map = state.habits[pid] || {};
    var total = AKCoach.HABITS.length;
    var today = todayStr();
    var todayList = map[today] || [];
    var hasData = Object.keys(map).some(function (k) { return (map[k] || []).length > 0; });

    /* 이번 주 (월~일) */
    var now = new Date();
    var dow = (now.getDay() + 6) % 7; /* 월=0 */
    var monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - dow);
    var week = [];
    for (var i = 0; i < 7; i++) {
      var d = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i);
      var ds = AKG.ymd(d);
      var cnt = (map[ds] || []).length;
      week.push({ date: ds, ratio: cnt / total, count: cnt, today: ds === today, future: d > now });
    }

    /* 이번 달 */
    var first = new Date(now.getFullYear(), now.getMonth(), 1);
    var elapsed = Math.floor((new Date(now.getFullYear(), now.getMonth(), now.getDate()) - first) / 86400000) + 1;
    var sum = 0, perfect = 0, good = 0;
    for (var j = 0; j < elapsed; j++) {
      var dd = new Date(now.getFullYear(), now.getMonth(), 1 + j);
      var cnt2 = (map[AKG.ymd(dd)] || []).length;
      sum += cnt2 / total;
      if (cnt2 >= total) perfect++;
      if (cnt2 / total >= 0.8) good++;
    }
    var monthRatio = elapsed ? sum / elapsed : 0;

    /* 연속 달성 (80% 이상) */
    var streak = 0;
    for (var k = 0; k < 400; k++) {
      var dt = new Date(now.getFullYear(), now.getMonth(), now.getDate() - k);
      var c3 = (map[AKG.ymd(dt)] || []).length;
      if (c3 / total >= 0.8) streak++;
      else if (k === 0) continue; /* 오늘 아직 안 했으면 어제부터 */
      else break;
    }
    var missing = AKCoach.HABITS.map(function (h) { return h.id; }).filter(function (id) { return todayList.indexOf(id) < 0; });

    return {
      todayRatio: todayList.length / total, todayCount: todayList.length, total: total,
      todayList: todayList, week: week, monthRatio: monthRatio, monthGood: good, monthPerfect: perfect,
      elapsed: elapsed, streak: streak, missing: missing, hasData: hasData
    };
  }

  /* ─────────── 코칭 ─────────── */
  function coachContext(p) {
    var rec = latestRecord(p.id);
    var ms = metricsOf(p, rec);
    var vel = velocityOf(p);
    var hab = habitStats(p);
    var dropWarning = null;
    var list = recordsOf(p.id).filter(function (r) { return r.h; });
    if (list.length >= 2 && ms && ms.pH != null) {
      var prev = metricsOf(p, list[list.length - 2]);
      if (prev && prev.pH != null && prev.pH - ms.pH >= 15) dropWarning = Math.round(prev.pH - ms.pH);
    }
    var base = {
      profile: { name: p.name, sex: p.sex === 'male' ? '남아' : '여아', birth: p.birth },
      months: ms ? ms.month : AKG.ageMonths(p.birth),
      metrics: ms ? { height: ms.h, weight: ms.w, bmi: ms.bmi, pHeight: ms.pH, pWeight: ms.pW, pBmi: ms.pB } : {},
      velocity: vel ? { v: vel.v, expected: vel.expected, status: vel.status, months: vel.months } : null,
      habits: { todayRatio: hab.todayRatio, weekRatio: hab.week.reduce(function (a, d) { return a + d.ratio; }, 0) / 7, monthRatio: hab.monthRatio, streak: hab.streak, missing: hab.missing, hasData: hab.hasData },
      dropWarning: dropWarning,
      chart: recordsOf(p.id).slice(-8).map(function (r) { return { date: r.date, h: r.h, w: r.w }; })
    };
    return base;
  }

  function cachedCoach(pid) {
    var c = get(K.coach, {});
    return c[pid] || null;
  }
  function setCoach(pid, data) {
    var c = get(K.coach, {});
    c[pid] = data;
    set(K.coach, c);
  }

  /* ─────────── 렌더: 공통 ─────────── */
  function renderChrome() {
    var p = currentProfile();
    $('#kidPillName').textContent = p ? p.name : '아이 등록';
    $('#kidDot').style.background = p ? colorOf(p) : '#C8D8D2';
    var pill = $('#passPill');
    if (PLAY) { pill.textContent = '무료'; pill.classList.remove('pro'); }
    else if (state.pass) { pill.textContent = '프리미엄'; pill.classList.add('pro'); }
    else { pill.textContent = '무료'; pill.classList.remove('pro'); }
  }

  function renderKidBar() {
    var bar = $('#kidBar');
    if (!state.profiles.length) { bar.innerHTML = ''; return; }
    bar.innerHTML = state.profiles.map(function (p) {
      var m = AKG.ageMonths(p.birth);
      return '<button class="kid' + (p.id === state.current ? ' on' : '') + '" data-kid="' + p.id + '" type="button">' +
        '<span class="kid-av" style="background:' + colorOf(p) + '">' + esc((p.name || '?').slice(0, 1)) + '</span>' +
        '<span class="kid-meta"><b>' + esc(p.name) + '</b><small>' + AKG.ageShort(m) + ' · ' + (p.sex === 'male' ? '남아' : '여아') + '</small></span>' +
        '</button>';
    }).join('') +
      '<button class="kid add" type="button" data-add-child="1">＋ 아이 추가</button>';
  }

  /* ─────────── 렌더: 홈 ─────────── */
  function renderHome() {
    renderKidBar();
    var p = currentProfile();
    var empty = !p;
    $('#emptyOnboard').hidden = !empty;
    $('#homeBody').hidden = empty;
    if (empty) return;

    var rec = latestRecord(p.id);
    var ms = metricsOf(p, rec);
    var hab = habitStats(p);
    var vel = velocityOf(p);

    var hero = $('#heroCard');
    var badges = '';
    if (ms && ms.pH != null) {
      var rk = AKG.rank(ms.pH);
      var st = AKG.heightStatus(ms.pH);
      badges = '<span class="badge">또래 100명 중 약 <b>' + rk.rank + '등</b> · 상위 ' + rk.top + '%</span>' +
        '<span class="badge ' + (st.key === 'low' ? 'coral' : st.key === 'high' ? 'sky' : '') + '">' + st.label + '</span>';
      if (ms.pB != null) {
        var bs = AKG.bmiStatus(ms.pB);
        badges += '<span class="badge ' + (bs.key === 'low' ? 'coral' : bs.key === 'high' ? 'sun' : 'violet') + '">BMI ' + bs.label + '</span>';
      }
    } else {
      badges = '<span class="badge sun">첫 기록을 남기면 백분위가 나와요</span>';
    }

    hero.innerHTML =
      '<div class="hero-top">' +
        '<div class="hero-name">' +
          '<div class="hero-av" style="background:' + colorOf(p) + '">' + esc((p.name || '?').slice(0, 1)) + '</div>' +
          '<div><b>' + esc(p.name) + '</b><small>' + AKG.ageLabel(AKG.ageMonths(p.birth)) + ' · ' + (p.sex === 'male' ? '남아' : '여아') + '</small></div>' +
        '</div>' +
        '<button class="hero-edit" type="button" data-edit-child="' + p.id + '">정보 수정</button>' +
      '</div>' +
      '<div class="metrics">' +
        '<div class="metric"><span>키</span><b>' + (ms && ms.h != null ? ms.h.toFixed(1) + '<em>cm</em>' : '<span class="nonum">-</span>') + '</b>' +
          '<small class="' + (ms && ms.pH != null ? AKG.heightStatus(ms.pH).key : '') + '">' + (ms && ms.pH != null ? 'P' + Math.round(ms.pH) : '기록 없음') + '</small></div>' +
        '<div class="metric"><span>몸무게</span><b>' + (ms && ms.w != null ? ms.w.toFixed(1) + '<em>kg</em>' : '<span class="nonum">-</span>') + '</b>' +
          '<small class="' + (ms && ms.pW != null ? 'mid' : '') + '">' + (ms && ms.pW != null ? 'P' + Math.round(ms.pW) : '기록 없음') + '</small></div>' +
        '<div class="metric"><span>BMI</span><b>' + (ms && ms.bmi != null ? ms.bmi.toFixed(1) : '<span class="nonum">-</span>') + '</b>' +
          '<small class="' + (ms && ms.pB != null ? AKG.bmiStatus(ms.pB).key : '') + '">' + (ms && ms.pB != null ? 'P' + Math.round(ms.pB) : (ms && ms.month < 24 ? '24개월~' : '기록 없음')) + '</small></div>' +
      '</div>' +
      '<div class="badge-row">' + badges + '</div>' +
      '<div class="hero-foot">' +
        '<span class="hero-date">' + (rec ? fmtDate(rec.date) + ' 측정' : '아직 측정 기록이 없어요') + '</span>' +
        '<button class="btn soft xs" type="button" data-go="record">＋ 오늘 기록</button>' +
      '</div>';

    drawGrowthChart(p);
    renderMphCard(p);
    renderVelCard(p, vel);
    renderCoachTeaser(p);
    renderRecent(p);
  }

  function drawGrowthChart(p) {
    var kind = state.ui.metric;
    var unit = kind === 'height' ? 'cm' : kind === 'weight' ? 'kg' : '';
    var list = recordsOf(p.id);
    var dots = [];
    list.forEach(function (r) {
      var m = AKG.ageMonths(p.birth, r.date);
      var v = kind === 'height' ? r.h : kind === 'weight' ? r.w : ((r.h && r.w && m >= 24) ? AKG.bmi(r.h, r.w) : null);
      if (v != null && m != null) dots.push({ m: m, v: v });
    });
    var age = AKG.ageMonths(p.birth);
    var xMax = Math.min(227, Math.max(24, Math.ceil((Math.max(age, dots.length ? dots[dots.length - 1].m : 0) + 12) / 12) * 12));
    if (kind === 'bmi' && xMax < 36) xMax = 36;
    AKChart.render($('#growthChart'), {
      kind: kind, sex: p.sex, unit: unit, xMax: xMax,
      bandsSex: state.ui.bands ? p.sex : null,
      series: [{ name: p.name, color: colorOf(p), sex: p.sex, dots: dots }],
      tipEl: $('#chartTip'), legendEl: $('#chartLegend')
    });
    var label = kind === 'height' ? ' 키' : kind === 'weight' ? ' 몸무게' : ' BMI';
    var infoBtn = $('#btnChartInfo');
    if (infoBtn) {
      infoBtn.textContent = state.ui.bands ? '표준선 ✓' : '표준선';
      infoBtn.style.color = state.ui.bands ? 'var(--mint-d)' : '';
    }
    AKChart.legend($('#chartLegend'), {
      bandsSex: state.ui.bands ? p.sex : null,
      series: [{ name: p.name + label + ' 기록', color: colorOf(p) }]
    });
  }

  function renderMphCard(p) {
    var card = $('#mphCard');
    var has = p.momH && p.dadH;
    if (has) {
      var r = AKG.mph(p.sex, p.dadH, p.momH);
      card.innerHTML =
        '<div class="mini-title"><span>🧬</span><b>유전 예상 키 (MPH)</b></div>' +
        '<div class="mph-value"><b>' + r.mid.toFixed(1) + '</b><em>cm</em></div>' +
        '<div class="mph-range">예상 범위 ' + r.lo.toFixed(1) + ' ~ ' + r.hi.toFixed(1) + 'cm</div>' +
        '<div class="mph-inputs"><button class="btn ghost xs" type="button" data-edit-child="' + p.id + '">부모 키 수정</button></div>';
    } else {
      card.innerHTML =
        '<div class="mini-title"><span>🧬</span><b>유전 예상 키 (MPH)</b></div>' +
        '<p class="mph-empty">엄마·아빠 키를 넣으면 우리 아이가 클 수 있는 유전적 범위를 계산해 드려요.</p>' +
        '<div class="mph-inputs">' +
          '<input id="mphMom" type="text" inputmode="decimal" placeholder="엄마 키" value="' + (p.momH || '') + '">' +
          '<input id="mphDad" type="text" inputmode="decimal" placeholder="아빠 키" value="' + (p.dadH || '') + '">' +
          '<button class="btn soft xs" type="button" data-mph-save="' + p.id + '">계산</button>' +
        '</div>';
    }
  }

  function renderVelCard(p, vel) {
    var card = $('#velCard');
    if (!vel) {
      card.innerHTML =
        '<div class="mini-title"><span>📏</span><b>연간 성장 속도</b></div>' +
        '<div class="vel-value"><b>-</b><em>cm/년</em></div>' +
        '<div class="vel-sub">기록이 2개 이상(60일 이상 간격)이면 계산돼요.</div>';
      return;
    }
    var st = vel.status === 'fast' ? { cls: '', label: '급성장기' } :
      vel.status === 'normal' ? { cls: '', label: '정상 성장' } :
        { cls: 'bad', label: '관찰 필요' };
    card.innerHTML =
      '<div class="mini-title"><span>📏</span><b>연간 성장 속도</b></div>' +
      '<div class="vel-value"><b>' + vel.v.toFixed(1) + '</b><em>cm/년</em></div>' +
      '<span class="vel-status ' + st.cls + '">' + st.label + '</span>' +
      '<div class="vel-sub">또래 평균 ' + vel.expected.toFixed(1) + 'cm · 최근 ' + vel.months + '개월</div>';
  }

  function renderCoachTeaser(p) {
    var ctx = coachContext(p);
    var cached = cachedCoach(p.id);
    var data = (cached && cached.data) ? cached.data : AKCoach.build(ctx);
    var box = $('#coachTeaser');
    box.innerHTML =
      '<span class="ct-ico">🤖</span>' +
      '<span class="ct-body"><b>AI 성장 코칭</b><p>' + esc(data.headline) + '</p></span>' +
      '<button class="btn primary xs ct-go" type="button" data-coach="1">보기</button>';
    box.style.cursor = 'pointer';
    box.onclick = function () { openCoach(); };
  }

  function renderRecent(p) {
    var list = recordsOf(p.id).slice(-3).reverse();
    var box = $('#recentList');
    if (!list.length) {
      box.innerHTML = '<div class="list-empty"><b>아직 기록이 없어요</b>키와 몸무게를 한 번만 남겨 보세요.</div>';
      return;
    }
    box.innerHTML = list.map(function (r) { return recordRow(p, r); }).join('');
  }

  function recordRow(p, r) {
    var ms = metricsOf(p, r);
    var d = AKG.parseDate(r.date);
    var badge = '', cls = '';
    if (ms && ms.pH != null) {
      badge = 'P' + Math.round(ms.pH);
      var st = AKG.heightStatus(ms.pH);
      cls = st.key === 'low' ? 'low' : st.key === 'high' ? 'high' : '';
    }
    return '<button class="record-item" type="button" data-rec="' + r.id + '">' +
      '<span class="rec-date"><b>' + (d ? d.getDate() : '-') + '</b><small>' + (d ? (d.getMonth() + 1) + '월' : '') + '</small></span>' +
      '<span class="rec-vals">' +
        (r.h != null ? '<b>' + r.h.toFixed(1) + '<em>cm</em></b>' : '') +
        (r.w != null ? '<b>' + r.w.toFixed(1) + '<em>kg</em></b>' : '') +
        (ms && ms.bmi != null ? '<small>BMI ' + ms.bmi.toFixed(1) + '</small>' : '') +
        (r.memo ? '<small class="rec-memo" style="width:100%">' + esc(r.memo) + '</small>' : '') +
      '</span>' +
      (badge ? '<span class="rec-badge ' + cls + '">' + badge + '</span>' : '') +
      '</button>';
  }

  /* ─────────── 렌더: 기록 ─────────── */
  function renderRecord() {
    var p = currentProfile();
    if (!p) {
      $('#recordSub').textContent = '먼저 아이를 등록해 주세요.';
      $('#recordList').innerHTML = '<div class="list-empty"><b>아이가 없어요</b>홈에서 첫 아이를 등록해 주세요.</div>';
      return;
    }
    $('#recordSub').textContent = p.name + '의 키·몸무게 기록이에요.';
    var list = recordsOf(p.id);
    if (state.ui.sort === 'desc') list = list.slice().reverse();
    var box = $('#recordList');
    if (!list.length) {
      box.innerHTML = '<div class="list-empty"><b>아직 기록이 없어요</b>위에서 첫 키를 남겨 보세요.</div>';
      return;
    }
    box.innerHTML = list.map(function (r) {
      var ms = metricsOf(p, r);
      var d = AKG.parseDate(r.date);
      var badge = ms && ms.pH != null ? 'P' + Math.round(ms.pH) : '';
      var cls = ms && ms.pH != null ? (AKG.heightStatus(ms.pH).key === 'low' ? 'low' : AKG.heightStatus(ms.pH).key === 'high' ? 'high' : '') : '';
      return '<button class="record-item" type="button" data-rec="' + r.id + '">' +
        '<span class="rec-date"><b>' + d.getFullYear().toString().slice(2) + '</b><small>' + (d.getMonth() + 1) + '월 ' + d.getDate() + '일</small></span>' +
        '<span class="rec-vals">' +
          (r.h != null ? '<b>' + r.h.toFixed(1) + '<em>cm</em></b>' : '') +
          (r.w != null ? '<b>' + r.w.toFixed(1) + '<em>kg</em></b>' : '') +
          (ms && ms.bmi != null ? '<small>BMI ' + ms.bmi.toFixed(1) + ' · ' + AKG.ageShort(ms.month) + '</small>' : '<small>' + (ms ? AKG.ageShort(ms.month) : '') + '</small>') +
          (r.memo ? '<small class="rec-memo" style="width:100%">' + esc(r.memo) + '</small>' : '') +
        '</span>' +
        (badge ? '<span class="rec-badge ' + cls + '">' + badge + '</span>' : '') +
        '</button>';
    }).join('');
  }

  /* ─────────── 렌더: 습관 ─────────── */
  function renderHabit() {
    var p = currentProfile();
    var head = $('#habitHead'), list = $('#habitList');
    if (!p) {
      head.innerHTML = '<p class="fine">먼저 아이를 등록해 주세요.</p>'; list.innerHTML = ''; return;
    }
    var hab = habitStats(p);
    var pct = Math.round(hab.todayRatio * 100);
    head.innerHTML =
      '<div class="hh-date"><b>오늘 · ' + fmtDate(todayStr()) + '</b><small>' + esc(p.name) + ' · ' + hab.todayCount + '/' + hab.total + ' 지켰어요</small></div>' +
      (hab.streak ? '<span class="streak">🔥 ' + hab.streak + '일 연속</span>' : '') +
      '<div class="hh-ring">' + ringSVG(64, 6, pct / 100, colorOf(p)) + '<span>' + pct + '%</span></div>';

    list.innerHTML = AKCoach.HABITS.map(function (h) {
      var on = hab.todayList.indexOf(h.id) >= 0;
      return '<button class="habit-item' + (on ? ' on' : '') + '" type="button" data-habit="' + h.id + '">' +
        '<span class="hi-ico">' + h.icon + '</span>' +
        '<span class="hi-body"><b>' + h.title + '</b><small>' + h.hint + '</small></span>' +
        '<span class="hi-check">' + (on ? '✓' : '') + '</span>' +
        '</button>';
    }).join('');

    /* 주간 바 */
    var dows = ['월', '화', '수', '목', '금', '토', '일'];
    $('#weekBars').innerHTML = hab.week.map(function (d, i) {
      var h = Math.max(4, Math.round(d.ratio * 100));
      return '<div class="wbar' + (d.today ? ' today' : '') + '"><i class="' + (d.ratio >= 0.8 ? 'fill' : '') + '" style="height:' + (d.future ? 4 : h) + '%"></i><span>' + dows[i] + '</span></div>';
    }).join('');
    var wkSum = hab.week.reduce(function (a, d) { return a + d.ratio; }, 0);
    $('#weekSub').textContent = '이번 주 평균 ' + Math.round(wkSum / 7 * 100) + '% · 80% 이상 ' + hab.week.filter(function (d) { return d.ratio >= 0.8; }).length + '일';

    var mr = Math.round(hab.monthRatio * 100);
    $('#monthRing').innerHTML =
      '<div class="ring-big">' + ringSVG(92, 8, hab.monthRatio, '#4FA9E8') + '<span>' + mr + '%</span></div>' +
      '<div class="month-facts">' +
        '<div class="mfact"><span>지킨 날</span><b>' + hab.monthGood + '일</b></div>' +
        '<div class="mfact"><span>모두 지킨 날</span><b>' + hab.monthPerfect + '일</b></div>' +
        '<div class="mfact"><span>이번 달 경과</span><b>' + hab.elapsed + '일</b></div>' +
        '<div class="mfact"><span>연속 달성</span><b>' + hab.streak + '일</b></div>' +
      '</div>';
    $('#monthSub').textContent = '이번 달 ' + hab.elapsed + '일 기준 · 하루 ' + hab.total + '개 중 80% 이상이면 지킨 날';

    renderCoachCard(p);
  }

  function ringSVG(size, stroke, ratio, color) {
    var r = (size - stroke) / 2, c = 2 * Math.PI * r;
    var off = c * (1 - Math.max(0, Math.min(1, ratio || 0)));
    return '<svg width="' + size + '" height="' + size + '">' +
      '<circle cx="' + size / 2 + '" cy="' + size / 2 + '" r="' + r + '" fill="none" stroke="#E7F3ED" stroke-width="' + stroke + '"/>' +
      '<circle cx="' + size / 2 + '" cy="' + size / 2 + '" r="' + r + '" fill="none" stroke="' + color + '" stroke-width="' + stroke + '" stroke-linecap="round" stroke-dasharray="' + c.toFixed(1) + '" stroke-dashoffset="' + off.toFixed(1) + '"/></svg>';
  }

  function renderCoachCard(p) {
    var ctx = coachContext(p);
    var cached = cachedCoach(p.id);
    var data = cached && cached.data ? cached.data : AKCoach.build(ctx);
    var mode = data.mode === 'gemini' ? '<span class="coach-mode gemini">Gemini</span>' : '<span class="coach-mode">기본 코칭</span>';
    var card = $('#coachCard');
    card.innerHTML =
      '<div class="coach-head"><span class="ch-ico">🤖</span><div><b>' + esc(data.headline) + '</b><small>키 없이도 동작하는 맞춤 코칭</small></div>' +
        '<span class="spacer"></span>' + mode + '</div>' +
      '<p class="coach-line">' + esc(data.summary) + '</p>' +
      '<div class="coach-tips">' + (data.tips || []).map(function (t) {
        return '<div class="tip"><span class="t-ico">' + esc(t.icon || '•') + '</span><span class="t-body"><b>' + esc(t.title) + '</b><p>' + esc(t.body) + '</p></span></div>';
      }).join('') + '</div>' +
      (data.cautions && data.cautions.length ? '<div class="coach-caution">⚠️ ' + data.cautions.map(esc).join(' ') + '</div>' : '') +
      '<div class="row-btns"><button class="btn primary sm" type="button" data-coach-deep="1">✨ AI 정밀 코칭</button>' +
      '<button class="btn ghost sm" type="button" data-coach-refresh="1">다시 만들기</button></div>';
  }

  /* ─────────── 렌더: 가족 ─────────── */
  function renderFamily() {
    var p = currentProfile();
    var chips = $('#compareChips');
    if (!state.ui.compare.length && state.profiles.length) {
      state.ui.compare = state.profiles.map(function (x) { return x.id; });
    }
    var shown = state.profiles.filter(function (x) {
      return state.ui.compare.indexOf(x.id) >= 0;
    });
    if (!state.profiles.length) {
      chips.innerHTML = ''; $('#compareChart').innerHTML = ''; $('#photoGrid').innerHTML = '<div class="photo-empty"><b>먼저 아이를 등록해 주세요</b>형제자매를 비교하려면 아이가 2명 이상이면 좋아요.</div>';
      return;
    }
    chips.innerHTML = state.profiles.map(function (x) {
      var on = shown.indexOf(x) >= 0;
      return '<button class="chip' + (on ? ' on' : '') + '" type="button" data-cmp="' + x.id + '"><span style="color:' + (on ? '#fff' : colorOf(x)) + '">●</span> ' + esc(x.name) + '</button>';
    }).join('');

    var series = shown.map(function (x) {
      var dots = recordsOf(x.id).filter(function (r) { return r.h != null; }).map(function (r) {
        return { m: AKG.ageMonths(x.birth, r.date), v: r.h };
      });
      return { name: x.name, color: colorOf(x), sex: x.sex, dots: dots };
    });
    var maxM = 24;
    series.forEach(function (s) { if (s.dots.length) maxM = Math.max(maxM, s.dots[s.dots.length - 1].m); });
    var xMax = Math.min(227, Math.ceil((maxM + 12) / 12) * 12);
    AKChart.render($('#compareChart'), {
      kind: 'height', sex: p ? p.sex : 'female', unit: 'cm', xMax: xMax,
      bandsSex: series.length === 1 ? series[0].sex : (p ? p.sex : 'female'),
      series: series, tipEl: $('#compareTip')
    });
    AKChart.legend($('#compareLegend'), { bandsSex: p ? p.sex : 'female', series: series });

    renderPhotos();
  }

  function renderPhotos() {
    var grid = $('#photoGrid');
    var list = state.photos.slice().sort(function (a, b) { return a.date < b.date ? 1 : -1; });
    if (!list.length) {
      grid.innerHTML = '<div class="photo-empty"><b>아직 사진이 없어요</b>키 재는 날 찍은 사진을 남겨 보세요.</div>';
      return;
    }
    grid.innerHTML = list.map(function (ph, i) {
      return '<button class="photo-item" type="button" data-photo="' + ph.id + '">' +
        '<img src="' + ph.data + '" alt="' + envAttr(ph.note || '성장 사진') + '" loading="lazy">' +
        '<span class="pi-cap">' + fmtDate(ph.date) + (ph.h ? ' · ' + ph.h + 'cm' : '') + '</span>' +
        '</button>';
    }).join('');
  }
  function envAttr(s) { return String(s).replace(/"/g, '&quot;'); }

  /* ─────────── 렌더: 설정 ─────────── */
  function renderSettings() {
    var box = $('#childSettings');
    if (!state.profiles.length) {
      box.innerHTML = '<p class="fine">등록된 아이가 없어요.</p>';
    } else {
      box.innerHTML = state.profiles.map(function (p) {
        var m = AKG.ageMonths(p.birth);
        return '<div class="child-row">' +
          '<span class="kid-av" style="background:' + colorOf(p) + '">' + esc((p.name || '?').slice(0, 1)) + '</span>' +
          '<span class="cr-body"><b>' + esc(p.name) + '</b><small>' + (p.sex === 'male' ? '남아' : '여아') + ' · ' + AKG.ageLabel(m) + ' · ' + fmtDate(p.birth) + '생</small></span>' +
          '<button class="btn ghost xs" type="button" data-edit-child="' + p.id + '">수정</button>' +
          '</div>';
      }).join('');
    }

    $('#apiKey').value = state.apiKey || '';
    updateKeyStatus();

    /* 이용권 */
    var desc = $('#passDesc');
    if (state.pass) {
      var plan = PLANS[state.pass.plan] || PLANS.month;
      var left = state.pass.expiresAt ? daysLeft(state.pass.expiresAt) : null;
      desc.textContent = '프리미엄 · ' + plan.name + (state.pass.expiresAt ? ' · ' + state.pass.expiresAt.slice(0, 10) + '까지' : ' · 평생');
    } else {
      desc.textContent = '무료 · 모든 기본 기능 사용 중';
    }
    renderPlans();

    var recs = state.records.length, ph = state.photos.length;
    $('#dataSummary').textContent = '아이 ' + state.profiles.length + ' · 기록 ' + recs + ' · 사진 ' + ph + (isPremium() ? '' : ' (무료 ' + PHOTO_FREE + '장까지)');
  }

  function renderPlans() {
    var box = $('#planList');
    if (!box) return;
    box.innerHTML = Object.keys(PLANS).map(function (k) {
      var pl = PLANS[k];
      return '<button class="plan' + (k === 'life' ? ' pop' : '') + '" type="button" data-plan="' + k + '">' +
        '<span class="p-body"><b>' + pl.name + (pl.badge ? ' <span class="p-badge">' + pl.badge + '</span>' : '') + '</b><small>' + pl.cycle + '</small></span>' +
        '<span class="p-price">' + won(pl.price) + '원<small>' + (pl.months ? (pl.months === 12 ? '연 결제' : '월 결제') : '1회') + '</small></span>' +
        '</button>';
    }).join('');
  }

  function updateKeyStatus() {
    var st = $('#keyStatus');
    if (!st) return;
    if (state.apiKey) {
      st.className = 'key-status ok';
      st.textContent = '키가 저장돼 있어요 (' + state.apiKey.slice(-4) + '). 연결 테스트로 확인해 보세요.';
    } else {
      st.className = 'key-status';
      st.textContent = '아직 연결하지 않았어요.';
    }
    var hint = $('#scanHint');
    if (hint) hint.textContent = state.apiKey ? '검진표 사진을 고르면 AI가 측정일·키·몸무게를 읽어 채워 드려요.' : '사진 인식은 설정에서 Gemini 키를 연결하면 쓸 수 있어요.';
  }

  /* ─────────── 이용권 ─────────── */
  function loadPass() {
    var p = get(K.pass, null);
    if (!p || !p.plan || !PLANS[p.plan]) return null;
    if (p.expiresAt && new Date(p.expiresAt).getTime() < Date.now()) { localStorage.removeItem(K.pass); return null; }
    return p;
  }
  function isPremium() { return PLAY || !!state.pass; }
  function vHash(str) {
    var h = 2166136261;
    for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    return h >>> 0;
  }
  function vCheck(prefix, payload) {
    var h = vHash('AK|' + prefix + '|' + payload + '|' + VOUCHER.salt);
    return VOUCHER.alpha[h % 32] + VOUCHER.alpha[(h >>> 5) % 32];
  }
  function parseVoucher(raw) {
    var code = String(raw || '').toUpperCase().replace(/\s+/g, '');
    var m = code.match(/^AK-([MYLF])-([A-Z0-9]{3})([A-Z0-9]{2})$/);
    if (!m) return { ok: false, msg: '이용권 코드 형식이 아니에요. (예: AK-L-XXXXX)' };
    if (vCheck(m[1], m[2]) !== m[3]) return { ok: false, msg: '코드를 다시 확인해 주세요. 한 글자만 달라도 열리지 않아요.' };
    var meta = VOUCHER.prefix[m[1]];
    return { ok: true, code: code, plan: meta.plan, label: meta.label };
  }
  function activatePass(planId, code, note) {
    var plan = PLANS[planId] || PLANS.month;
    var now = new Date();
    state.pass = {
      plan: plan.id, code: code || '', activatedAt: now.toISOString(),
      expiresAt: plan.months ? addMonths(now, plan.months).toISOString() : null, note: note || ''
    };
    set(K.pass, state.pass);
  }

  /* ─────────── 사진 처리 ─────────── */
  function compressImage(file, maxDim, quality) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () {
        var img = new Image();
        img.onload = function () {
          var w = img.width, h = img.height;
          var scale = Math.min(1, maxDim / Math.max(w, h));
          var cw = Math.round(w * scale), chh = Math.round(h * scale);
          var c = document.createElement('canvas');
          c.width = cw; c.height = chh;
          var ctx = c.getContext('2d');
          ctx.drawImage(img, 0, 0, cw, chh);
          resolve({ data: c.toDataURL('image/jpeg', quality || 0.72), w: cw, h: chh });
        };
        img.onerror = function () { reject(new Error('이미지를 읽지 못했어요.')); };
        img.src = reader.result;
      };
      reader.onerror = function () { reject(new Error('파일을 읽지 못했어요.')); };
      reader.readAsDataURL(file);
    });
  }

  /* ─────────── 진료 리포트 (canvas) ─────────── */
  var logoImg = null;
  function loadLogo() {
    if (logoImg) return Promise.resolve(logoImg);
    return new Promise(function (resolve) {
      var im = new Image();
      im.onload = function () { logoImg = im; resolve(im); };
      im.onerror = function () { resolve(null); };
      im.src = 'icon-192.png';
    });
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function wrapText(ctx, text, x, y, maxW, lh) {
    var words = String(text || '').split(' ');
    var line = '', yy = y;
    for (var i = 0; i < words.length; i++) {
      var test = line ? line + ' ' + words[i] : words[i];
      if (ctx.measureText(test).width > maxW && line) {
        ctx.fillText(line, x, yy); line = words[i]; yy += lh;
      } else line = test;
    }
    if (line) ctx.fillText(line, x, yy);
    return yy + lh;
  }

  function buildReport(p) {
    var W = 1080, H = 1600;
    var ms = metricsOf(p, latestRecord(p.id));
    var vel = velocityOf(p);
    var hab = habitStats(p);
    var mph = (p.momH && p.dadH) ? AKG.mph(p.sex, p.dadH, p.momH) : null;
    var coach = AKCoach.build(coachContext(p));
    var c = document.createElement('canvas');
    c.width = W; c.height = H;
    var ctx = c.getContext('2d');

    /* 배경 */
    ctx.fillStyle = '#EEF9F4'; ctx.fillRect(0, 0, W, H);
    var g = ctx.createLinearGradient(0, 0, W, 420);
    g.addColorStop(0, '#DFF7EE'); g.addColorStop(1, '#E7F3FE');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, 320);

    /* 헤더 */
    if (logoImg) {
      ctx.save();
      roundRect(ctx, 64, 56, 92, 92, 26); ctx.clip();
      ctx.drawImage(logoImg, 64, 56, 92, 92);
      ctx.restore();
    }
    ctx.fillStyle = '#14453A';
    ctx.font = '800 42px Pretendard, "Apple SD Gothic Neo", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('아이키 성장 리포트', 178, 104);
    ctx.font = '600 22px Pretendard, sans-serif';
    ctx.fillStyle = '#4A7A6B';
    ctx.fillText('AiKey Growth Report · 2017 소아청소년 성장도표 기준', 178, 138);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#2F8F76';
    ctx.font = '700 22px Pretendard, sans-serif';
    ctx.fillText(AKG.ymd(new Date()), W - 64, 74);

    /* 아이 카드 */
    ctx.fillStyle = '#FFFFFF';
    roundRect(ctx, 64, 178, W - 128, 188, 32); ctx.fill();
    ctx.textAlign = 'left';
    ctx.fillStyle = colorOf(p);
    roundRect(ctx, 96, 206, 88, 88, 26); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.font = '800 40px Pretendard, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText((p.name || '?').slice(0, 1), 140, 266);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#163F35'; ctx.font = '800 40px Pretendard, sans-serif';
    ctx.fillText(p.name, 208, 246);
    ctx.fillStyle = '#5B6F68'; ctx.font = '600 24px Pretendard, sans-serif';
    ctx.fillText((p.sex === 'male' ? '남아' : '여아') + ' · ' + AKG.ageLabel(AKG.ageMonths(p.birth)) + ' · ' + fmtDate(p.birth) + '생', 208, 282);

    if (ms) {
      ctx.fillStyle = '#2F8F76'; ctx.font = '700 22px Pretendard, sans-serif';
      ctx.fillText('최근 측정 ' + fmtDate(ms.date) + ' · ' + AKG.ageShort(ms.month), 208, 320);
    }

    /* 3 지표 */
    var tiles = [
      { label: '키', val: ms && ms.h != null ? ms.h.toFixed(1) : '-', unit: 'cm', pct: ms ? ms.pH : null },
      { label: '몸무게', val: ms && ms.w != null ? ms.w.toFixed(1) : '-', unit: 'kg', pct: ms ? ms.pW : null },
      { label: 'BMI', val: ms && ms.bmi != null ? ms.bmi.toFixed(1) : '-', unit: '', pct: ms ? ms.pB : null }
    ];
    var tw = (W - 128 - 40) / 3;
    tiles.forEach(function (t, i) {
      var x = 64 + i * (tw + 20), y = 392;
      ctx.fillStyle = '#FFFFFF'; roundRect(ctx, x, y, tw, 176, 26); ctx.fill();
      ctx.fillStyle = '#93A6A0'; ctx.font = '700 22px Pretendard, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(t.label, x + tw / 2, y + 46);
      ctx.fillStyle = '#163F35'; ctx.font = '800 56px Pretendard, sans-serif';
      var valW = ctx.measureText(t.val).width;
      var unitW = 0;
      if (t.unit) { ctx.font = '700 22px Pretendard, sans-serif'; unitW = ctx.measureText(t.unit).width + 6; }
      var startX = x + tw / 2 - (valW + unitW) / 2;
      ctx.textAlign = 'left';
      ctx.font = '800 56px Pretendard, sans-serif'; ctx.fillStyle = '#163F35';
      ctx.fillText(t.val, startX, y + 112);
      if (t.unit) { ctx.fillStyle = '#93A6A0'; ctx.font = '700 22px Pretendard, sans-serif'; ctx.fillText(t.unit, startX + valW + 6, y + 112); }
      ctx.textAlign = 'center';
      if (t.pct != null) {
        ctx.fillStyle = '#2F8F76'; ctx.font = '800 24px Pretendard, sans-serif';
        ctx.fillText('P' + Math.round(t.pct) + ' · 상위 ' + AKG.rank(t.pct).top + '%', x + tw / 2, y + 152);
      }
    });

    /* 백분위 자 */
    var rx = 96, ry = 606, rw = W - 192;
    ctx.fillStyle = '#FFFFFF'; roundRect(ctx, 64, 590, W - 128, 132, 26); ctx.fill();
    ctx.textAlign = 'left'; ctx.fillStyle = '#5B6F68'; ctx.font = '700 22px Pretendard, sans-serif';
    ctx.fillText('또래 키 백분위', rx, 632);
    if (ms && ms.pH != null) {
      ctx.textAlign = 'right'; ctx.fillStyle = '#2F8F76'; ctx.font = '800 24px Pretendard, sans-serif';
      ctx.fillText('또래 100명 중 약 ' + AKG.rank(ms.pH).rank + '등', W - 96, 632);
    }
    var barY = 668, barH = 16;
    var grad = ctx.createLinearGradient(rx, 0, rx + rw, 0);
    grad.addColorStop(0, '#F8C7BD'); grad.addColorStop(.3, '#CBEDE2'); grad.addColorStop(.7, '#CBEDE2'); grad.addColorStop(1, '#BCE0F7');
    ctx.fillStyle = grad; roundRect(ctx, rx, barY, rw, barH, 8); ctx.fill();
    ctx.fillStyle = '#93A6A0'; ctx.font = '600 18px Pretendard, sans-serif'; ctx.textAlign = 'center';
    [3, 25, 50, 75, 97].forEach(function (v) {
      var xx = rx + rw * ((v - 1) / 98);
      ctx.fillText('P' + v, xx, barY + 44);
    });
    if (ms && ms.pH != null) {
      var px = rx + rw * ((Math.max(1, Math.min(99, ms.pH)) - 1) / 98);
      ctx.beginPath(); ctx.arc(px, barY + barH / 2, 14, 0, Math.PI * 2);
      ctx.fillStyle = '#1F3A33'; ctx.fill();
      ctx.beginPath(); ctx.arc(px, barY + barH / 2, 6, 0, Math.PI * 2);
      ctx.fillStyle = '#fff'; ctx.fill();
    }

    /* 차트 */
    ctx.fillStyle = '#FFFFFF'; roundRect(ctx, 64, 744, W - 128, 372, 26); ctx.fill();
    ctx.fillStyle = '#5B6F68'; ctx.font = '700 22px Pretendard, sans-serif'; ctx.textAlign = 'left';
    ctx.fillText('키 성장곡선 (cm)', 96, 788);
    if (ms) {
      var dots = recordsOf(p.id).filter(function (r) { return r.h != null; }).map(function (r) {
        return { m: AKG.ageMonths(p.birth, r.date), v: r.h };
      });
      AKChart.canvasMini(ctx, { x: 110, y: 812, w: W - 260, h: 260 }, {
        kind: 'height', sex: p.sex, xMax: Math.max(24, Math.ceil((ms.month + 12) / 12) * 12),
        series: [{ color: colorOf(p), dots: dots }]
      });
    }

    /* 성장 속도 · 유전 예상 키 */
    var iy = 1140, ih = 140, iw = (W - 128 - 20) / 2;
    ctx.fillStyle = '#FFFFFF'; roundRect(ctx, 64, iy, iw, ih, 24); ctx.fill();
    roundRect(ctx, 64 + iw + 20, iy, iw, ih, 24); ctx.fill();
    ctx.textAlign = 'left';
    ctx.fillStyle = '#93A6A0'; ctx.font = '700 21px Pretendard, sans-serif';
    ctx.fillText('연간 성장 속도', 92, iy + 44);
    ctx.fillStyle = '#163F35'; ctx.font = '800 44px Pretendard, sans-serif';
    ctx.fillText(vel ? vel.v.toFixed(1) + ' cm/년' : '기록 부족', 92, iy + 96);
    ctx.fillStyle = vel && vel.status === 'slow' ? '#C2503F' : '#2F8F76'; ctx.font = '700 20px Pretendard, sans-serif';
    ctx.fillText(vel ? (vel.status === 'fast' ? '급성장기 · 평균 ' + vel.expected.toFixed(1) + 'cm' : vel.status === 'normal' ? '정상 성장 · 평균 ' + vel.expected.toFixed(1) + 'cm' : '관찰 필요 · 평균 ' + vel.expected.toFixed(1) + 'cm') : '2회 이상 측정 시 계산', 92, iy + 126);

    ctx.fillStyle = '#93A6A0'; ctx.font = '700 21px Pretendard, sans-serif';
    ctx.fillText('유전 예상 키 (MPH)', 64 + iw + 48, iy + 44);
    ctx.fillStyle = '#163F35'; ctx.font = '800 44px Pretendard, sans-serif';
    ctx.fillText(mph ? mph.mid.toFixed(1) + ' cm' : '부모 키 미입력', 64 + iw + 48, iy + 96);
    ctx.fillStyle = '#5B6F68'; ctx.font = '700 20px Pretendard, sans-serif';
    ctx.fillText(mph ? '예상 범위 ' + mph.lo.toFixed(1) + ' ~ ' + mph.hi.toFixed(1) + 'cm' : '설정에서 부모 키를 넣어 주세요', 64 + iw + 48, iy + 126);

    /* 습관 */
    var hy = 1300;
    ctx.fillStyle = '#FFFFFF'; roundRect(ctx, 64, hy, W - 128, 96, 24); ctx.fill();
    ctx.textAlign = 'left'; ctx.fillStyle = '#93A6A0'; ctx.font = '700 21px Pretendard, sans-serif';
    ctx.fillText('이번 달 성장 습관', 92, hy + 38);
    ctx.fillStyle = '#163F35'; ctx.font = '800 30px Pretendard, sans-serif';
    ctx.fillText(Math.round(hab.monthRatio * 100) + '%', 92, hy + 78);
    var hbX = 260, hbW = W - 128 - 120 - (hbX - 64);
    ctx.fillStyle = '#E7F3ED'; roundRect(ctx, hbX, hy + 34, hbW, 14, 7); ctx.fill();
    ctx.fillStyle = '#2FBA9B'; roundRect(ctx, hbX, hy + 34, Math.max(6, hbW * Math.min(1, hab.monthRatio)), 14, 7); ctx.fill();
    ctx.fillStyle = '#5B6F68'; ctx.font = '700 19px Pretendard, sans-serif'; ctx.textAlign = 'right';
    ctx.fillText('연속 ' + hab.streak + '일 · ' + hab.monthGood + '일 지킴', W - 96, hy + 78);

    /* 코칭 */
    ctx.textAlign = 'left';
    ctx.fillStyle = '#2F8F76'; ctx.font = '800 24px Pretendard, sans-serif';
    ctx.fillText('🤖 ' + coach.headline, 72, 1440);
    ctx.fillStyle = '#5B6F68'; ctx.font = '600 20px Pretendard, sans-serif';
    wrapText(ctx, coach.summary, 72, 1474, W - 144, 27);

    /* 푸터 */
    ctx.textAlign = 'center'; ctx.fillStyle = '#93A6A0'; ctx.font = '600 17px Pretendard, sans-serif';
    ctx.fillText('자료: 질병관리청·대한소아청소년과학회 2017 소아청소년 성장도표 · 참고용이며 진단이 아닙니다', W / 2, 1566);

    return c;
  }

  /* ─────────── 화면 전환 ─────────── */
  function go(view) {
    state.ui.view = view;
    $$('.view').forEach(function (v) { v.classList.toggle('on', v.dataset.view === view); });
    $$('.tab').forEach(function (t) { t.classList.toggle('on', t.dataset.go === view); });
    try { history.replaceState(null, '', '#' + view); } catch (e) {}
    window.scrollTo({ top: 0, behavior: 'smooth' });
    refreshView(view);
  }

  function refreshView(view) {
    view = view || state.ui.view;
    renderChrome();
    if (view === 'home') renderHome();
    if (view === 'record') renderRecord();
    if (view === 'habit') renderHabit();
    if (view === 'family') { renderKidBar(); renderFamily(); }
    if (view === 'settings') renderSettings();
  }
  function refreshAll() { renderKidBar(); renderChrome(); refreshView(); }

  /* ─────────── 시트 ─────────── */
  var childEditing = null;
  var childSex = 'female';
  var childColor = COLORS[0];

  function openChildSheet(id) {
    childEditing = id || null;
    var p = id ? profileById(id) : null;
    $('#childSheetTitle').textContent = p ? '아이 정보 수정' : '아이 등록';
    $('#cName').value = p ? p.name : '';
    $('#cBirth').value = p ? p.birth : '';
    $('#cMom').value = p && p.momH ? p.momH : '';
    $('#cDad').value = p && p.dadH ? p.dadH : '';
    childSex = p ? p.sex : 'female';
    childColor = p ? colorOf(p) : COLORS[state.profiles.length % COLORS.length];
    $$('#cSex button').forEach(function (b) { b.classList.toggle('on', b.dataset.sex === childSex); });
    $('#cColorRow').innerHTML = COLORS.map(function (c) {
      return '<button class="swatch' + (c === childColor ? ' on' : '') + '" type="button" data-color="' + c + '" style="background:' + c + '" aria-label="색 ' + c + '"></button>';
    }).join('');
    $('#childDelete').classList.toggle('hidden', !p);
    openSheet('childSheet', 'childBackdrop');
  }

  function openSheet(sheetId, backdropId) {
    $('#' + sheetId).hidden = false;
    $('#' + (backdropId || sheetId)).hidden = false;
    document.body.style.overflow = 'hidden';
  }
  function closeSheet(sheetId, backdropId) {
    $('#' + sheetId).hidden = true;
    $('#' + (backdropId || sheetId)).hidden = true;
    document.body.style.overflow = '';
  }

  function saveChild() {
    var name = $('#cName').value.trim();
    var birth = $('#cBirth').value;
    if (!name) { toast('이름을 넣어 주세요.', true); return; }
    if (!birth) { toast('생년월일을 넣어 주세요.', true); return; }
    if (AKG.parseDate(birth) > new Date()) { toast('생년월일을 다시 확인해 주세요.', true); return; }
    var mom = parseFloat($('#cMom').value) || null;
    var dad = parseFloat($('#cDad').value) || null;
    if (mom && (mom < 120 || mom > 200)) { toast('엄마 키를 cm로 다시 확인해 주세요.', true); return; }
    if (dad && (dad < 120 || dad > 200)) { toast('아빠 키를 cm로 다시 확인해 주세요.', true); return; }

    if (childEditing) {
      var p = profileById(childEditing);
      if (p) {
        p.name = name; p.birth = birth; p.sex = childSex;
        p.momH = mom; p.dadH = dad; p.color = childColor;
      }
    } else {
      var np = {
        id: uid(), name: name, birth: birth, sex: childSex,
        momH: mom, dadH: dad, color: childColor, createdAt: nowISO()
      };
      state.profiles.push(np);
      state.current = np.id;
    }
    saveState();
    closeSheet('childSheet', 'childBackdrop');
    refreshAll();
    toast(childEditing ? '아이 정보를 저장했어요.' : name + ' 등록 완료!');
    childEditing = null;
  }

  var recSheetId = null;
  function openRecordSheet(id) {
    var r = state.records.filter(function (x) { return x.id === id; })[0];
    if (!r) return;
    var p = profileById(r.pid);
    var ms = metricsOf(p, r);
    recSheetId = id;
    var rows = '';
    if (r.h != null && ms && ms.pH != null) {
      rows += '<div class="mfact" style="margin-bottom:8px"><span>키 백분위</span><b>P' + Math.round(ms.pH) + ' · 상위 ' + AKG.rank(ms.pH).top + '%</b></div>';
    }
    if (r.w != null && ms && ms.pW != null) {
      rows += '<div class="mfact" style="margin-bottom:8px"><span>몸무게 백분위</span><b>P' + Math.round(ms.pW) + '</b></div>';
    }
    if (ms && ms.bmi != null) {
      rows += '<div class="mfact" style="margin-bottom:8px"><span>BMI</span><b>' + ms.bmi.toFixed(1) + (ms.pB != null ? ' · P' + Math.round(ms.pB) : '') + '</b></div>';
    }
    $('#recSheetBody').innerHTML =
      '<h3 style="margin:0 0 4px;font-size:20px;letter-spacing:-.04em">' + fmtDate(r.date) + '</h3>' +
      '<p class="fine" style="margin:0 0 14px">' + esc(p ? p.name : '') + ' · ' + (ms ? AKG.ageLabel(ms.month) : '') + '</p>' +
      '<div class="metrics" style="margin-bottom:12px">' +
        '<div class="metric"><span>키</span><b>' + (r.h != null ? r.h.toFixed(1) + '<em>cm</em>' : '-') + '</b></div>' +
        '<div class="metric"><span>몸무게</span><b>' + (r.w != null ? r.w.toFixed(1) + '<em>kg</em>' : '-') + '</b></div>' +
        '<div class="metric"><span>BMI</span><b>' + (ms && ms.bmi != null ? ms.bmi.toFixed(1) : '-') + '</b></div>' +
      '</div>' + rows +
      (r.memo ? '<p class="fine" style="margin-top:12px">메모: ' + esc(r.memo) + '</p>' : '');
    openSheet('recSheet', 'recBackdrop');
  }

  /* ─────────── 코칭 시트 ─────────── */
  function openCoach() {
    var p = currentProfile();
    if (!p) { toast('먼저 아이를 등록해 주세요.', true); return; }
    var ctx = coachContext(p);
    var cached = cachedCoach(p.id);
    var data = cached && cached.data ? cached.data : AKCoach.build(ctx);
    $('#coachSheetBody').innerHTML = coachSheetHTML(data, p);
    openSheet('coachSheet', 'coachBackdrop');
  }
  function coachSheetHTML(data, p) {
    return '<p class="fine" style="margin:0 0 10px">' + esc(p.name) + ' · ' + (data.mode === 'gemini' ? 'Gemini 정밀 코칭' : '기본 코칭 (키 없이 동작)') + '</p>' +
      '<h3 style="margin:0 0 6px;font-size:17px;letter-spacing:-.03em">' + esc(data.headline) + '</h3>' +
      '<p class="coach-line">' + esc(data.summary) + '</p>' +
      '<div class="coach-tips">' + (data.tips || []).map(function (t) {
        return '<div class="tip"><span class="t-ico">' + esc(t.icon || '•') + '</span><span class="t-body"><b>' + esc(t.title) + '</b><p>' + esc(t.body) + '</p></span></div>';
      }).join('') + '</div>' +
      (data.cautions && data.cautions.length ? '<div class="coach-caution">⚠️ ' + data.cautions.map(esc).join(' ') + '</div>' : '') +
      '<div class="row-btns"><button class="btn primary sm" type="button" data-coach-deep="1">✨ Gemini 정밀 코칭</button></div>' +
      '<p class="fine">이 코칭은 기록을 바탕으로 한 참고용 조언이에요. 진단은 소아과에서 받아 주세요.</p>';
  }

  async function deepCoach() {
    var p = currentProfile();
    if (!p) return;
    if (!isPremium()) { toast('AI 정밀 코칭은 이용권(프리미엄) 기능이에요. 기본 코칭은 계속 무료로 써요.', true, 4200); go('settings'); return; }
    if (!state.apiKey) { toast('설정에서 Gemini API 키를 먼저 연결해 주세요.', true, 3800); go('settings'); return; }
    var body = $('#coachSheetBody');
    var ctx = coachContext(p);
    body.innerHTML = '<div class="list-empty"><b>Gemini가 코칭을 만들고 있어요…</b>잠시만 기다려 주세요.</div>';
    openSheet('coachSheet', 'coachBackdrop');
    try {
      var res = await AKGemini.coach(state.apiKey, ctx);
      var data = res.data;
      data.mode = 'gemini';
      data.generatedAt = nowISO();
      data.model = res.model;
      setCoach(p.id, { data: data, at: nowISO() });
      body.innerHTML = coachSheetHTML(data, p) + '<p class="fine">모델: ' + esc(res.model) + '</p>';
      renderCoachCard(p); renderCoachTeaser(p);
      toast('Gemini 코칭을 만들었어요.');
    } catch (e) {
      var fb = AKCoach.build(ctx);
      body.innerHTML = coachSheetHTML(fb, p) + '<div class="coach-caution">⚠️ ' + esc(e.message || 'AI 연결에 실패했어요.') + ' 기본 코칭으로 대신했어요.</div>';
    }
  }

  /* ─────────── 기록 저장 ─────────── */
  function saveRecord() {
    var p = currentProfile();
    if (!p) { toast('먼저 아이를 등록해 주세요.', true); go('home'); return; }
    var date = $('#recDate').value || todayStr();
    var h = parseFloat($('#recH').value.replace(',', '.'));
    var w = parseFloat($('#recW').value.replace(',', '.'));
    var memo = $('#recMemo').value.trim();
    if (!h && !w) { toast('키 또는 몸무게 중 하나는 넣어 주세요.', true); return; }
    if (h && (h < 30 || h > 220)) { toast('키를 cm로 다시 확인해 주세요.', true); return; }
    if (w && (w < 1 || w > 150)) { toast('몸무게를 kg으로 다시 확인해 주세요.', true); return; }
    if (AKG.parseDate(date) > new Date()) { toast('측정일을 다시 확인해 주세요.', true); return; }

    var same = state.records.filter(function (r) { return r.pid === p.id && r.date === date; })[0];
    if (same) {
      if (h) same.h = h;
      if (w) same.w = w;
      if (memo) same.memo = memo;
      toast('같은 날 기록을 업데이트했어요.');
    } else {
      state.records.push({ id: uid(), pid: p.id, date: date, h: h || null, w: w || null, memo: memo, createdAt: nowISO() });
      toast('기록을 저장했어요.');
    }
    saveState();
    $('#recH').value = ''; $('#recW').value = ''; $('#recMemo').value = '';
    $('#recDate').value = todayStr();
    refreshAll();
  }

  /* ─────────── 사진 ─────────── */
  var pendingPhoto = null;
  function openPhotoSheet() {
    var p = currentProfile();
    if (!p) { toast('먼저 아이를 등록해 주세요.', true); return; }
    if (!isPremium() && state.photos.length >= PHOTO_FREE) {
      toast('무료 버전 사진은 ' + PHOTO_FREE + '장까지예요. 이용권을 등록하면 무제한이에요.', true, 4200);
      go('settings'); return;
    }
    pendingPhoto = null;
    $('#photoPreview').hidden = true;
    $('#photoPreview').src = '';
    $('#photoEmpty').hidden = false;
    $('#pDate').value = todayStr();
    $('#pNote').value = '';
    $('#pH').value = '';
    openSheet('photoSheet', 'photoBackdrop');
  }

  async function onPhotoPicked(file) {
    try {
      var img = await compressImage(file, 1000, 0.72);
      pendingPhoto = img.data;
      $('#photoPreview').src = img.data;
      $('#photoPreview').hidden = false;
      $('#photoEmpty').hidden = true;
    } catch (e) { toast('사진을 읽지 못했어요.', true); }
  }

  function savePhoto() {
    var p = currentProfile();
    if (!p) return;
    if (!pendingPhoto) { toast('사진을 먼저 골라 주세요.', true); return; }
    var hh = parseFloat($('#pH').value.replace(',', '.')) || null;
    state.photos.push({
      id: uid(), pid: p.id, date: $('#pDate').value || todayStr(),
      note: $('#pNote').value.trim(), h: hh, data: pendingPhoto, createdAt: nowISO()
    });
    if (!saveState()) {
      state.photos.pop();
      toast('저장 공간이 부족해요. 사진을 더 작게 줄여 주세요.', true, 4200);
      return;
    }
    closeSheet('photoSheet', 'photoBackdrop');
    pendingPhoto = null;
    renderPhotos();
    toast('성장 사진을 저장했어요.');
  }

  var lbIndex = 0;
  function openLightbox(id) {
    var list = state.photos.slice().sort(function (a, b) { return a.date < b.date ? 1 : -1; });
    lbIndex = Math.max(0, list.findIndex(function (x) { return x.id === id; }));
    showLightbox(list);
  }
  function showLightbox(list) {
    var ph = list[lbIndex];
    if (!ph) return;
    var p = profileById(ph.pid);
    $('#lbImg').src = ph.data;
    $('#lbCap').textContent = fmtDate(ph.date) + (p ? ' · ' + p.name : '') + (ph.h ? ' · ' + ph.h + 'cm' : '') + (ph.note ? ' · ' + ph.note : '');
    $('#lightbox').hidden = false;
    document.body.style.overflow = 'hidden';
    $('#lightbox').__list = list;
  }

  /* ─────────── 백업 ─────────── */
  function download(name, text, type) {
    var blob = new Blob([text], { type: type || 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  }

  function exportBackup() {
    var data = {
      app: 'aikey', version: APP.version, exportedAt: nowISO(),
      profiles: state.profiles, records: state.records, habits: state.habits,
      photos: state.photos, settings: { nickname: state.nickname }
    };
    download('아이키-백업-' + todayStr() + '.json', JSON.stringify(data, null, 1));
    toast('백업 파일을 내려받았어요.');
  }

  function importBackup(file) {
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var d = JSON.parse(reader.result);
        if (!d || d.app !== 'aikey' || !Array.isArray(d.profiles) || !Array.isArray(d.records)) throw new Error('형식');
        if (!confirm('백업(' + d.profiles.length + '명 아이 · ' + d.records.length + '개 기록)으로 지금 데이터를 바꿀까요?\n지금 기록은 사라져요.')) return;
        state.profiles = d.profiles;
        state.records = d.records;
        state.habits = d.habits || {};
        state.photos = d.photos || [];
        state.current = d.profiles[0] ? d.profiles[0].id : null;
        state.nickname = (d.settings && d.settings.nickname) || '';
        saveState();
        refreshAll();
        toast('백업을 가져왔어요.');
      } catch (e) { toast('백업 파일을 읽지 못했어요. 아이키 백업(.json)인지 확인해 주세요.', true, 4200); }
    };
    reader.readAsText(file);
  }

  /* ─────────── 샘플 ─────────── */
  function seedSample() {
    var now = new Date();
    function birthOf(months) {
      var d = new Date(now.getFullYear(), now.getMonth() - months, Math.max(1, Math.min(28, now.getDate())));
      return AKG.ymd(d);
    }
    var c1 = { id: uid(), name: '첫째', birth: birthOf(92), sex: 'female', momH: 163, dadH: 176, color: COLORS[0], createdAt: nowISO() };
    var c2 = { id: uid(), name: '둘째', birth: birthOf(52), sex: 'male', momH: 163, dadH: 176, color: COLORS[1], createdAt: nowISO() };
    state.profiles.push(c1, c2);
    state.current = c1.id;
    [[c1, 55], [c2, 47]].forEach(function (pair) {
      var p = pair[0], pct = pair[1];
      var birth = AKG.parseDate(p.birth);
      for (var m = 12; m <= AKG.ageMonths(p.birth); m += 6) {
        if (m > 227) break;
        var d = new Date(birth.getFullYear(), birth.getMonth() + m, Math.min(15, birth.getDate()));
        if (d > now) break;
        var h = AKG.valueAt('height', p.sex, m, pct);
        var w = AKG.valueAt('weight', p.sex, m, pct > 50 ? 48 : 52);
        state.records.push({
          id: uid(), pid: p.id, date: AKG.ymd(d),
          h: Math.round(h * 10) / 10, w: Math.round(w * 10) / 10,
          memo: m % 12 === 0 ? '정기 검진' : '', createdAt: nowISO()
        });
      }
    });
    /* 최근 습관 3일 (오늘은 비워 두고 어제까지 채움) */
    var map = {};
    for (var i = 1; i <= 3; i++) {
      var d2 = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      map[AKG.ymd(d2)] = i === 1 ? ['sleep', 'protein', 'jump', 'outside'] : ['sleep', 'protein', 'jump', 'water', 'outside'];
    }
    state.habits[c1.id] = map;
    saveState();
    refreshAll();
    toast('샘플(첫째·둘째)을 넣었어요. 정보 수정에서 이름을 바꾸면 우리 아이 기록이 돼요.', false, 3600);
  }

  /* ─────────── 스캔 ─────────── */
  async function scanSheet(file) {
    var p = currentProfile();
    if (!p) return;
    if (!state.apiKey) { toast('설정에서 Gemini 키를 연결하면 검진표 사진을 읽어 드려요.', true, 4000); go('settings'); return; }
    toast('사진에서 키·몸무게를 읽는 중이에요…');
    try {
      var img = await compressImage(file, 1400, 0.8);
      var res = await AKGemini.scanSheet(state.apiKey, img.data);
      var d = res.data || {};
      if (d.date) $('#recDate').value = d.date;
      if (d.height) $('#recH').value = d.height;
      if (d.weight) $('#recW').value = d.weight;
      if (d.note) $('#recMemo').value = d.note.slice(0, 60);
      toast((d.height || d.weight) ? '사진에서 읽었어요. 확인 후 저장해 주세요.' : '사진에서 숫자를 찾지 못했어요. 직접 넣어 주세요.', !d.height && !d.weight, 3800);
    } catch (e) {
      toast(e.message || '사진을 읽지 못했어요.', true, 4000);
    }
  }

  /* ─────────── 리포트 열기 ─────────── */
  function openReport() {
    var p = currentProfile();
    if (!p) { toast('먼저 아이를 등록해 주세요.', true); return; }
    $('#reportBackdrop').hidden = false;
    document.body.style.overflow = 'hidden';
    $('#reportImg').removeAttribute('src');
    $('#reportImg').style.opacity = '.3';
    loadLogo().then(function () {
      var c = buildReport(p);
      $('#reportImg').src = c.toDataURL('image/png');
      $('#reportImg').style.opacity = '1';
      $('#reportImg').__canvas = c;
    });
  }

  function saveReport() {
    var c = $('#reportImg').__canvas;
    var p = currentProfile();
    if (!c) return;
    c.toBlob(function (blob) {
      if (!blob) { toast('이미지를 만들지 못했어요.', true); return; }
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = '아이키-성장리포트-' + (p ? p.name : '아이') + '-' + todayStr() + '.png';
      document.body.appendChild(a); a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
      toast('리포트 이미지를 저장했어요.');
    }, 'image/png');
  }

  /* ─────────── 스플래시 ─────────── */
  function startSplash() {
    var splash = $('#splash');
    if (!splash) return;
    var params;
    try { params = new URLSearchParams(location.search); } catch (e) { params = null; }
    if (params && params.get('nosplash') === '1') {
      splash.hidden = true;
      document.documentElement.dataset.splash = 'skipped';
      return;
    }
    var t0 = performance.now();
    var done = false;
    function hideSplash(skipped) {
      if (done) return;
      done = true;
      var ms = Math.round(performance.now() - t0);
      window.__aikeySplash = { ms: ms, skipped: !!skipped };
      document.documentElement.dataset.splash = 'done';
      document.documentElement.dataset.splashMs = String(ms);
      splash.classList.add('out');
      setTimeout(function () { splash.hidden = true; }, 520);
    }
    setTimeout(function () { hideSplash(false); }, 3000);
    splash.addEventListener('click', function (e) {
      if (e.target && e.target.id === 'splashSkip') return;
      hideSplash(true);
    });
    var skipBtn = $('#splashSkip');
    if (skipBtn) skipBtn.addEventListener('click', function (e) { e.stopPropagation(); hideSplash(true); });
  }

  /* ─────────── 이벤트 ─────────── */
  function bind() {
    document.addEventListener('click', function (e) {
      var t = e.target.closest('[data-go]');
      if (t) { go(t.dataset.go); return; }
      var kid = e.target.closest('[data-kid]');
      if (kid) { state.current = kid.dataset.kid; saveState(); refreshAll(); return; }
      if (e.target.closest('[data-add-child]') || e.target.closest('#btnFirstChild') || e.target.closest('#btnAddChild2')) {
        openChildSheet(null); return;
      }
      var ed = e.target.closest('[data-edit-child]');
      if (ed) { openChildSheet(ed.dataset.editChild); return; }
      if (e.target.closest('#btnSample')) { seedSample(); return; }
      var mphBtn = e.target.closest('[data-mph-save]');
      if (mphBtn) {
        var p0 = profileById(mphBtn.dataset.mphSave);
        var mom = parseFloat($('#mphMom') ? $('#mphMom').value : '');
        var dad = parseFloat($('#mphDad') ? $('#mphDad').value : '');
        if (!mom || !dad) { toast('엄마·아빠 키를 모두 넣어 주세요.', true); return; }
        if (mom < 120 || mom > 200 || dad < 120 || dad > 200) { toast('키를 cm로 다시 확인해 주세요.', true); return; }
        p0.momH = mom; p0.dadH = dad; saveState(); renderHome(); toast('유전 예상 키를 계산했어요.');
        return;
      }
      var rec = e.target.closest('[data-rec]');
      if (rec) { openRecordSheet(rec.dataset.rec); return; }
      var hab = e.target.closest('[data-habit]');
      if (hab) {
        var cp = currentProfile(); if (!cp) return;
        var day = todayStr();
        state.habits[cp.id] = state.habits[cp.id] || {};
        var arr = state.habits[cp.id][day] || [];
        var id = hab.dataset.habit;
        if (arr.indexOf(id) >= 0) arr = arr.filter(function (x) { return x !== id; });
        else arr.push(id);
        state.habits[cp.id][day] = arr;
        saveState();
        renderHabit();
        return;
      }
      var cmp = e.target.closest('[data-cmp]');
      if (cmp) {
        var all = state.profiles.map(function (x) { return x.id; });
        if (!state.ui.compare.length) state.ui.compare = all.slice();
        var idc = cmp.dataset.cmp;
        if (state.ui.compare.indexOf(idc) >= 0) {
          if (state.ui.compare.length > 1) state.ui.compare = state.ui.compare.filter(function (x) { return x !== idc; });
        } else state.ui.compare.push(idc);
        renderFamily();
        return;
      }
      var ph = e.target.closest('[data-photo]');
      if (ph) { openLightbox(ph.dataset.photo); return; }
      var planBtn = e.target.closest('[data-plan]');
      if (planBtn) { openPay(planBtn.dataset.plan); return; }
      if (e.target.closest('[data-coach-deep]')) { deepCoach(); return; }
      if (e.target.closest('[data-coach-refresh]')) {
        var cpp = currentProfile(); if (!cpp) return;
        var c2 = get(K.coach, {}); delete c2[cpp.id]; set(K.coach, c2);
        renderCoachCard(cpp); renderCoachTeaser(cpp);
        toast('코칭을 다시 만들었어요.'); return;
      }
      if (e.target.closest('[data-coach]')) { openCoach(); return; }
      if (e.target.closest('#btnChartInfo')) {
        state.ui.bands = !state.ui.bands;
        var pb = currentProfile(); if (pb) drawGrowthChart(pb);
        return;
      }
      var seg = e.target.closest('#metricSeg button');
      if (seg) {
        state.ui.metric = seg.dataset.metric;
        $$('#metricSeg button').forEach(function (b) { b.classList.toggle('on', b === seg); });
        var pp = currentProfile(); if (pp) drawGrowthChart(pp);
        return;
      }
      var sortBtn = e.target.closest('#recordFilter button');
      if (sortBtn) {
        state.ui.sort = sortBtn.dataset.sort;
        $$('#recordFilter button').forEach(function (b) { b.classList.toggle('on', b === sortBtn); });
        renderRecord(); return;
      }
      var sex = e.target.closest('#cSex button');
      if (sex) {
        childSex = sex.dataset.sex;
        $$('#cSex button').forEach(function (b) { b.classList.toggle('on', b === sex); });
        return;
      }
      var sw = e.target.closest('[data-color]');
      if (sw) {
        childColor = sw.dataset.color;
        $$('#cColorRow .swatch').forEach(function (b) { b.classList.toggle('on', b === sw); });
        return;
      }
      if (e.target.closest('#btnQuickAdd') || e.target.closest('[data-go="record"]')) { go('record'); return; }
    });

    /* 아이 시트 */
    $('#childClose').addEventListener('click', function () { closeSheet('childSheet', 'childBackdrop'); });
    $('#childBackdrop').addEventListener('click', function () { closeSheet('childSheet', 'childBackdrop'); });
    $('#childSave').addEventListener('click', saveChild);
    $('#childDelete').addEventListener('click', function () {
      if (!childEditing) return;
      var p = profileById(childEditing);
      if (!confirm((p ? p.name : '이 아이') + '의 기록·습관·사진을 모두 지울까요?')) return;
      state.profiles = state.profiles.filter(function (x) { return x.id !== childEditing; });
      state.records = state.records.filter(function (r) { return r.pid !== childEditing; });
      state.photos = state.photos.filter(function (ph) { return ph.pid !== childEditing; });
      delete state.habits[childEditing];
      if (state.current === childEditing) state.current = state.profiles[0] ? state.profiles[0].id : null;
      saveState(); closeSheet('childSheet', 'childBackdrop'); refreshAll(); toast('아이를 삭제했어요.');
      childEditing = null;
    });

    /* 아이 pill → 아이 선택/추가 */
    $('#kidPill').addEventListener('click', function () {
      if (state.profiles.length > 1) {
        var ids = state.profiles.map(function (p) { return p.id; });
        var idx = ids.indexOf(state.current);
        state.current = ids[(idx + 1) % ids.length];
        saveState(); refreshAll();
      } else if (!state.profiles.length) openChildSheet(null);
      else openChildSheet(state.current);
    });

    /* 기록 */
    $('#btnSaveRec').addEventListener('click', saveRecord);
    $('#btnScanSheet').addEventListener('click', function () { $('#scanFile').click(); });
    $('#scanFile').addEventListener('change', function (e) {
      var f = e.target.files && e.target.files[0];
      e.target.value = '';
      if (f) scanSheet(f);
    });
    $('#recClose').addEventListener('click', function () { closeSheet('recSheet', 'recBackdrop'); });
    $('#recBackdrop').addEventListener('click', function () { closeSheet('recSheet', 'recBackdrop'); });
    $('#recDelete').addEventListener('click', function () {
      if (!recSheetId) return;
      if (!confirm('이 기록을 지울까요?')) return;
      state.records = state.records.filter(function (r) { return r.id !== recSheetId; });
      saveState(); closeSheet('recSheet', 'recBackdrop'); refreshAll(); toast('기록을 지웠어요.');
      recSheetId = null;
    });

    /* 사진 */
    $('#btnAddPhoto').addEventListener('click', openPhotoSheet);
    $('#photoPick').addEventListener('click', function () { $('#photoInput').click(); });
    $('#photoInput').addEventListener('change', function (e) {
      var f = e.target.files && e.target.files[0];
      e.target.value = '';
      if (f) onPhotoPicked(f);
    });
    $('#photoClose').addEventListener('click', function () { closeSheet('photoSheet', 'photoBackdrop'); });
    $('#photoBackdrop').addEventListener('click', function () { closeSheet('photoSheet', 'photoBackdrop'); });
    $('#photoSave').addEventListener('click', savePhoto);

    $('#lbClose').addEventListener('click', function () { $('#lightbox').hidden = true; document.body.style.overflow = ''; });
    $('#lbPrev').addEventListener('click', function () {
      var list = $('#lightbox').__list || [];
      lbIndex = (lbIndex - 1 + list.length) % list.length; showLightbox(list);
    });
    $('#lbNext').addEventListener('click', function () {
      var list = $('#lightbox').__list || [];
      lbIndex = (lbIndex + 1) % list.length; showLightbox(list);
    });
    $('#lightbox').addEventListener('click', function (e) {
      if (e.target.id === 'lightbox' || e.target.classList.contains('lb-cap')) {
        $('#lightbox').hidden = true; document.body.style.overflow = '';
      }
    });

    /* 코칭 */
    $('#coachClose').addEventListener('click', function () { closeSheet('coachSheet', 'coachBackdrop'); });
    $('#coachBackdrop').addEventListener('click', function () { closeSheet('coachSheet', 'coachBackdrop'); });
    $('#coachRefresh').addEventListener('click', function () {
      var p = currentProfile(); if (!p) return;
      var c = get(K.coach, {}); delete c[p.id]; set(K.coach, c);
      openCoach();
    });

    /* 리포트 */
    $('#btnReport').addEventListener('click', openReport);
    $('#reportClose').addEventListener('click', function () { $('#reportBackdrop').hidden = true; document.body.style.overflow = ''; });
    $('#reportBackdrop').addEventListener('click', function (e) { if (e.target.id === 'reportBackdrop') { $('#reportBackdrop').hidden = true; document.body.style.overflow = ''; } });
    $('#btnReportSave').addEventListener('click', saveReport);
    $('#btnReportAgain').addEventListener('click', openReport);

    /* Gemini 키 */
    $('#btnSaveKey').addEventListener('click', function () {
      var v = $('#apiKey').value.trim();
      if (v && v.length < 20) { toast('API 키를 다시 확인해 주세요.', true); return; }
      state.apiKey = v;
      set(K.key, v);
      updateKeyStatus();
      toast(v ? 'API 키를 저장했어요.' : '키를 지웠어요.');
    });
    $('#btnClearKey').addEventListener('click', function () {
      state.apiKey = ''; set(K.key, ''); $('#apiKey').value = ''; updateKeyStatus(); toast('API 키를 지웠어요.');
    });
    $('#keyToggle').addEventListener('click', function () {
      var inp = $('#apiKey');
      inp.type = inp.type === 'password' ? 'text' : 'password';
    });
    $('#btnTestKey').addEventListener('click', async function () {
      var v = $('#apiKey').value.trim() || state.apiKey;
      if (!v) { toast('API 키를 먼저 입력해 주세요.', true); return; }
      var st = $('#keyStatus');
      st.className = 'key-status'; st.textContent = '연결 확인 중… (4개 모델 순서로 시도)';
      try {
        var r = await AKGemini.test(v);
        state.apiKey = v; set(K.key, v);
        st.className = 'key-status ok';
        st.textContent = '연결됐어요! 사용 모델: ' + r.model + ' (후보 ' + r.candidates + '개)';
        toast('Gemini 연결 성공');
      } catch (e) {
        st.className = 'key-status err';
        st.textContent = e.message || '연결하지 못했어요.';
      }
    });

    /* 이용권 */
    $('#btnVoucher').addEventListener('click', function () {
      var r = parseVoucher($('#voucherInput').value);
      var msg = $('#voucherMsg');
      if (!r.ok) { msg.textContent = r.msg; msg.className = 'voucher-msg err'; return; }
      var used = get(K.used, []);
      if (used.indexOf(r.code) >= 0) { msg.textContent = '이미 등록한 코드예요.'; msg.className = 'voucher-msg err'; return; }
      activatePass(r.plan, r.code);
      used.push(r.code); set(K.used, used);
      msg.textContent = r.label + ' 활성화! 이 기기에서 바로 적용됐어요.';
      msg.className = 'voucher-msg ok';
      $('#voucherInput').value = '';
      renderSettings(); renderChrome();
      toast(r.label + '을 등록했어요.');
    });

    $('#copyAccount').addEventListener('click', function () {
      try { navigator.clipboard.writeText(BANK.account); toast('계좌번호를 복사했어요.'); }
      catch (e) { toast(BANK.account); }
    });

    /* 백업 */
    $('#btnBackup').addEventListener('click', exportBackup);
    $('#btnRestore').addEventListener('click', function () { $('#restoreFile').click(); });
    $('#restoreFile').addEventListener('change', function (e) {
      var f = e.target.files && e.target.files[0];
      e.target.value = '';
      if (f) importBackup(f);
    });
    $('#btnWipe').addEventListener('click', function () {
      if (!confirm('아이·기록·습관·사진을 이 기기에서 모두 지울까요? 되돌릴 수 없어요. (백업을 먼저 받아 두세요)')) return;
      state.profiles = []; state.records = []; state.habits = {}; state.photos = []; state.current = null;
      saveState(); refreshAll(); toast('모든 데이터를 지웠어요.');
    });

    /* 결제 모달 */
    $('#payClose').addEventListener('click', function () { $('#payBackdrop').hidden = true; });
    $('#payBackdrop').addEventListener('click', function (e) { if (e.target.id === 'payBackdrop') $('#payBackdrop').hidden = true; });
  }

  function openPay(planId) {
    if (PLAY) { toast('이 버전에서는 모든 기능을 무료로 써요.'); return; }
    var pl = PLANS[planId] || PLANS.year;
    state.payPlan = planId;
    $('#payPlan').textContent = pl.name + ' · ' + pl.cycle;
    $('#payAmount').textContent = won(pl.price);
    $('#payAmount2').textContent = won(pl.price) + '원';
    $('#payBackdrop').hidden = false;
  }

  /* ─────────── 시작 ─────────── */
  function init() {
    loadState();
    $('#recDate').value = todayStr();
    $('#appVersion').textContent = APP.version;
    bind();
    renderKidBar();
    renderChrome();
    var hash = (location.hash || '').replace('#', '');
    var view = ['home', 'record', 'habit', 'family', 'settings'].indexOf(hash) >= 0 ? hash : 'home';
    $$('.view').forEach(function (v) { v.classList.toggle('on', v.dataset.view === view); });
    $$('.tab').forEach(function (t) { t.classList.toggle('on', t.dataset.go === view); });
    state.ui.view = view;
    refreshView(view);

    if ('serviceWorker' in navigator && location.protocol === 'https:') {
      navigator.serviceWorker.register('sw.js').catch(function () {});
    }
    startSplash();

    window.__aikey = { state: state, render: refreshAll, go: go, buildReport: buildReport };
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
