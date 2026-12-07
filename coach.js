/* ============================================================
   아이키 AiKey — 성장 코칭 엔진
   API 키가 없어도 100% 동작하는 규칙 기반 코칭 + Gemini 프롬프트
   ============================================================ */

window.AKCoach = (function () {
  'use strict';

  var HABITS = [
    { id: 'sleep', icon: '🌙', title: '밤 10시 전에 잠들기', hint: '성장호르몬은 깊은 잠에서 나와요' },
    { id: 'protein', icon: '🥛', title: '단백질·칼슘 챙기기', hint: '우유·달걀·두부·고기 중 1가지' },
    { id: 'jump', icon: '🤸', title: '줄넘기·스트레칭 15분', hint: '뼈에 자극을 주는 점프 운동' },
    { id: 'water', icon: '💧', title: '물 5잔 이상 마시기', hint: '당음료 대신 물로' },
    { id: 'outside', icon: '☀️', title: '햇빛 아래 30분', hint: '비타민D와 리듬에 좋아요' }
  ];

  function band(months) {
    if (months < 24) return 'baby';
    if (months < 72) return 'kids';
    if (months < 132) return 'child';
    if (months < 180) return 'teen';
    return 'senior';
  }

  var BAND = {
    baby: {
      sleep: '0~2세는 하루 11~14시간(낮잠 포함)이 필요해요. 잠들기 1시간 전엔 불을 낮춰 주세요.',
      protein: '이유식·유아식에 달걀노른자, 두부, 생선을 조금씩 더해 보세요.',
      jump: '아직 줄넘기보다는 기기·잡고 서기·공놀이처럼 몸을 쓰는 놀이가 좋아요.',
      water: '돌 전에는 수분은 모유·분유로 충분해요. 돌 이후 물을 조금씩 권해 주세요.',
      outside: '오전 산책 20~30분은 낮잠과 밤잠 리듬을 잡아 줘요.'
    },
    kids: {
      sleep: '3~5세는 하루 10~13시간. 밤 9시 전에 재우면 성장호르몬 골든타임(밤 10시~새벽 2시)을 지켜요.',
      protein: '우유 2잔, 달걀 1개, 두부 반 모 정도면 하루 단백질·칼슘이 채워져요.',
      jump: '줄넘기 10~15분 또는 트램폴린·계단 오르기가 성장판 자극에 좋아요.',
      water: '하루 4~5잔. 우유·주스로 대신하지 않게 해 주세요.',
      outside: '햇빛 30분은 비타민D를 만들어 뼈 성장을 도와요.'
    },
    child: {
      sleep: '6~10세는 9~12시간. 숙제가 늦어지면 취침 시간을 먼저 지켜 주세요.',
      protein: '성장기엔 하루 단백질이 몸무게 1kg당 1g 정도 필요해요. 아침 달걀·우유가 든든해요.',
      jump: '줄넘기 15분 + 스트레칭 5분을 세트로. 매일 같은 시간이면 더 좋아요.',
      water: '하루 5~6잔. 운동 후엔 한 잔 더.',
      outside: '학교 체육 외에 주 3회 30분 이상 뛰어 놀기.'
    },
    teen: {
      sleep: '11~14세는 8~10시간. 늦게 자면 성장호르몬 분비가 줄어요.',
      protein: '급성장기에 단백질·칼슘이 많이 필요해요. 우유·치즈·멸치·콩을 매일.',
      jump: '줄넘기·농구·배드민턴처럼 점프가 있는 운동 주 3~4회.',
      water: '하루 6~8잔. 탄산·에너지드링크는 줄여 주세요.',
      outside: '햇빛과 함께하는 야외 운동이 키와 기분 모두에 좋아요.'
    },
    senior: {
      sleep: '15세 이후엔 8시간 이상. 밤늦은 화면은 잠을 얕게 만들어요.',
      protein: '단백질과 칼슘을 꾸준히. 무리한 다이어트는 성장을 멈추게 해요.',
      jump: '스트레칭과 자세 교정, 코어 운동을 함께 해 주세요.',
      water: '하루 7~8잔.',
      outside: '바른 자세로 걷기만 해도 척추 성장에 도움이 돼요.'
    }
  };

  function pick(list, n) { return list.slice(0, n); }

  /* 받침에 맞는 조사 (예솔 → 예솔이는 / 지우 → 지우는) */
  function josa(name, withBatchim, withoutBatchim) {
    var s = String(name || '').trim();
    if (!s) return withoutBatchim;
    var c = s.charCodeAt(s.length - 1);
    if (c < 0xAC00 || c > 0xD7A3) return withoutBatchim;
    return ((c - 0xAC00) % 28 !== 0) ? withBatchim : withoutBatchim;
  }

  function build(ctx) {
    var p = ctx.profile, m = ctx.metrics || {};
    var months = ctx.months == null ? 60 : ctx.months;
    var b = BAND[band(months)];
    var tips = [], cautions = [];
    var name = p.name || '우리 아이';
    var subj = name + josa(name, '이는', '는');

    var pct = m.pHeight, hpct = m.pWeight, bpct = m.pBmi;
    var st = AKG.heightStatus(pct);
    var bmiSt = AKG.bmiStatus(bpct);
    var vel = ctx.velocity;
    var hab = ctx.habits || { todayRatio: 0, weekRatio: 0, monthRatio: 0, streak: 0, missing: [] };

    /* ── 한 줄 요약 ── */
    var head, sum;
    if (pct == null) {
      head = name + '의 첫 기록을 기다리고 있어요';
      sum = '키와 몸무게를 한 번만 기록하면 또래 백분위와 성장 속도를 바로 계산해 드려요.';
    } else if (pct < 3) {
      head = subj + ' 또래 100명 중 ' + (AKG.rank(pct).rank) + '등 — 작은 편이에요';
      sum = '키 ' + m.height + 'cm는 2017 성장도표 기준 P' + Math.round(pct) + '예요. 한 번의 측정만으로 단정하지 말고, 6개월 뒤 다시 재서 성장 속도를 꼭 확인해 주세요.';
      cautions.push('P3 미만은 저신장 평가가 필요한 구간이에요. 진단은 아니니 소아과에서 한 번 상담해 보세요.');
    } else if (pct < 10) {
      head = subj + ' 또래보다 조금 작은 편, 지금부터 챙기면 좋아요';
      sum = 'P' + Math.round(pct) + '로 또래 평균보다 아래쪽이에요. 잠·단백질·점프 운동 세 가지를 3개월만 꾸준히 해 보면 성장 속도가 달라질 수 있어요.';
    } else if (pct <= 90) {
      head = subj + ' 또래 평균 구간에서 잘 크고 있어요';
      sum = '키 ' + m.height + 'cm는 P' + Math.round(pct) + ', 또래 100명 중 약 ' + AKG.rank(pct).rank + '등이에요. 지금 습관을 유지하는 게 가장 좋은 성장 전략이에요.';
    } else {
      head = subj + ' 또래보다 큰 편이에요';
      sum = '키 ' + m.height + 'cm는 P' + Math.round(pct) + ', 상위 ' + AKG.rank(pct).top + '%예요. 성장 속도가 지나치게 빠르거나 사춘기가 일찍 오면 검진을 권해요.';
    }

    if (vel && vel.v != null) {
      sum += ' 최근 ' + vel.months + '개월 성장 속도는 연 ' + vel.v.toFixed(1) + 'cm예요.';
    }
    if (hab.monthRatio != null && ctx.habits && ctx.habits.hasData) {
      sum += ' 이번 달 습관 달성률은 ' + Math.round(hab.monthRatio * 100) + '%예요.';
    }

    /* ── 팁: 수면 ── */
    var missing = hab.missing || [];
    if (missing.indexOf('sleep') >= 0 || !ctx.habits || !ctx.habits.hasData) {
      tips.push({ icon: '🌙', title: '잠이 키를 키워요', body: b.sleep });
    } else {
      tips.push({ icon: '🌙', title: '취침 습관 좋아요', body: '밤 10시 전 취침을 지키고 있어요. 주말에도 같은 시간을 지키면 성장호르몬 리듬이 더 안정돼요.' });
    }

    /* ── 팁: 영양 (BMI 따라) ── */
    if (bpct != null && bpct >= 85) {
      tips.push({ icon: '🥗', title: '과체중 구간이에요', body: '단 음료·간식을 줄이고, 저녁 후 20분 걷기를 더해 보세요. 성장기엔 굶는 다이어트보다 활동량을 늘리는 게 안전해요.' });
    } else if (bpct != null && bpct < 5) {
      tips.push({ icon: '🍚', title: '조금 더 든든하게', body: '끼니마다 단백질(달걀·두부·고기)과 탄수화물을 함께. 간식은 우유·바나나·고구마처럼 든든한 걸로 주세요.' });
    } else {
      tips.push({ icon: '🥛', title: '단백질·칼슘 한 끼 더', body: b.protein });
    }

    /* ── 팁: 운동 ── */
    if (missing.indexOf('jump') >= 0 || !ctx.habits || !ctx.habits.hasData) {
      tips.push({ icon: '🤸', title: '점프 운동 15분', body: b.jump });
    } else {
      tips.push({ icon: '☀️', title: '햇빛과 야외 활동', body: b.outside });
    }

    /* ── 팁: 성장 속도 ── */
    if (vel && vel.status === 'slow') {
      tips.push({ icon: '📏', title: '성장 속도 관찰', body: '연 ' + vel.v.toFixed(1) + 'cm는 이 나이 평균(' + vel.expected.toFixed(1) + 'cm)보다 느려요. 6개월 뒤 같은 조건(같은 시간·같은 자세)에서 다시 재 보고, 계속 느리면 성장클리닉 상담을 권해요.' });
      cautions.push('성장 속도가 평균의 70% 아래예요. 한 번의 측정 오차일 수 있으니 재측정으로 확인해 주세요.');
    } else if (vel && vel.status === 'fast') {
      tips.push({ icon: '🚀', title: '급성장기예요', body: '연 ' + vel.v.toFixed(1) + 'cm로 평균보다 빠르게 크고 있어요. 이 시기엔 잠과 단백질, 칼슘을 특히 챙겨 주세요.' });
    } else if (hab.streak >= 3) {
      tips.push({ icon: '🔥', title: hab.streak + '일 연속 달성!', body: '습관이 몸에 붙고 있어요. 이 페이스면 3개월 뒤 성장 속도가 달라질 수 있어요.' });
    } else {
      tips.push({ icon: '💧', title: '물과 수분', body: b.water });
    }

    /* ── 팁: 습관 보완 ── */
    if (missing.indexOf('protein') >= 0 && tips.length < 4) {
      tips.push({ icon: '🍳', title: '오늘 단백질 한 가지', body: b.protein });
    }

    if (!hab.hasData) {
      tips.push({ icon: '✅', title: '습관 체크를 시작해요', body: '잠·영양·운동을 하루 5칸으로 체크하면, 코칭이 우리 아이 기록에 맞춰 더 정확해져요.' });
    }

    tips = pick(tips, 4);

    /* ── 경고: 백분위 급변 ── */
    if (ctx.dropWarning) {
      cautions.push('최근 백분위가 이전보다 ' + ctx.dropWarning + 'p 떨어졌어요. 측정 오차일 수 있지만 한 번 확인해 보세요.');
    }

    return {
      mode: 'rule',
      headline: head,
      summary: sum,
      tips: tips,
      cautions: cautions.slice(0, 2),
      status: { height: st, bmi: bmiSt },
      generatedAt: new Date().toISOString()
    };
  }

  /* Gemini 요청용 프롬프트 */
  var PROMPT = [
    '너는 소아 성장 상담을 돕는 한국어 코치다. 아래 아이의 2017 소아청소년 성장도표 기반 데이터를 보고',
    '부모가 오늘 바로 실천할 수 있는 성장 코칭을 만든다.',
    '',
    '규칙:',
    '- 의학적 진단을 하지 않는다. "진단이 아니라 참고"라는 태도를 유지한다.',
    '- 아이를 겁주지 않는다. 사실을 담백하게 말하고 바로 할 수 있는 행동을 제안한다.',
    '- 숫자(백분위, 성장 속도, 달성률)를 근거로 삼되 문장은 쉽게 쓴다.',
    '- tips는 정확히 4개, 각 body는 2문장 이내. icon은 어울리는 이모지 1개.',
    '- 존재하지 않는 수치를 만들지 않는다. 주어진 데이터만 쓴다.',
    '',
    '[데이터]',
    '{{DATA}}',
    '',
    '아래 JSON 형식으로만 답한다.',
    '{"headline":"한 줄 제목(25자 이내)","summary":"2~3문장 요약","tips":[{"icon":"🌙","title":"12자 이내","body":"2문장 이내"}],"cautions":["필요할 때만 0~2개"]}'
  ].join('\n');

  var SCHEMA = {
    type: 'OBJECT',
    properties: {
      headline: { type: 'STRING' },
      summary: { type: 'STRING' },
      tips: {
        type: 'ARRAY',
        items: {
          type: 'OBJECT',
          properties: { icon: { type: 'STRING' }, title: { type: 'STRING' }, body: { type: 'STRING' } },
          required: ['icon', 'title', 'body']
        }
      },
      cautions: { type: 'ARRAY', items: { type: 'STRING' } }
    },
    required: ['headline', 'summary', 'tips']
  };

  /* 검진표 사진 → 기록 추출 프롬프트 */
  var SHEET_PROMPT = [
    '이 사진은 아이의 성장검진표, 성장기록, 또는 키·몸무게가 적힌 종이이다.',
    '사진에서 측정일과 키(cm), 몸무게(kg)를 읽어 JSON으로만 답한다.',
    '읽을 수 없는 값은 null로 둔다. 숫자를 추측해서 만들지 않는다.',
    '측정일은 YYYY-MM-DD 형식. 연도가 없으면 올해로 본다.',
    '{"date":"YYYY-MM-DD 또는 null","height":숫자 또는 null,"weight":숫자 또는 null,"note":"어디서 읽었는지 한 줄"}'
  ].join('\n');

  return { HABITS: HABITS, build: build, PROMPT: PROMPT, SCHEMA: SCHEMA, SHEET_PROMPT: SHEET_PROMPT, BAND: BAND };
})();
