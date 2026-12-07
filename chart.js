/* ============================================================
   아이키 AiKey — 성장곡선 차트 (SVG)
   2017 소아청소년 성장도표 백분위 곡선 + 우리 아이 추이
   ============================================================ */
window.AKChart = (function () {
  'use strict';

  var DEF_W = 640, DEF_H = 330, ML = 42, MR = 26, MT = 16, MB = 30;
  var P = [3, 10, 25, 50, 75, 90, 97];
  var C = {
    bandOut: '#EBF9F3', bandIn: '#D8F2E8', line: '#CBE9DE', mid: '#7FD3BE',
    grid: '#EDF5F1', axis: '#9FB6AE', ink: '#5B6F68'
  };

  function num(v, d) {
    if (v == null || isNaN(v)) return '-';
    return (Math.round(v * Math.pow(10, d || 0)) / Math.pow(10, d || 0)).toFixed(d || 0);
  }

  function niceStep(range, target) {
    var raw = range / target;
    var pow = Math.pow(10, Math.floor(Math.log(raw) / Math.LN10));
    var n = raw / pow;
    var s = n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10;
    return s * pow;
  }

  function defaultStart(kind, xMax) {
    if (kind === 'bmi') return Math.min(24, xMax);
    return 0;
  }

  /* 곡선 좌표 만들기 */
  function build(el, o) {
    var W = o.width || DEF_W, H = Math.round(W * 0.52);
    var kind = o.kind || 'height';
    var sex = o.sex || 'female';
    var series = (o.series || []).filter(function (s) { return s.dots && s.dots.length; });
    var xMax = Math.max(o.xMax || 24, 12);
    var xStart = o.xStart != null ? o.xStart : defaultStart(kind, xMax);
    if (xStart >= xMax) xStart = Math.max(0, xMax - 24);
    var step = xMax <= 72 ? 1 : xMax <= 168 ? 2 : 3;

    var bandSex = o.bandsSex === null ? null : (o.bandsSex || sex);

    var yMin = Infinity, yMax = -Infinity;
    if (bandSex) {
      for (var m = xStart; m <= xMax; m += step) {
        var lo = AKG.valueAt(kind, bandSex, m, 3), hi = AKG.valueAt(kind, bandSex, m, 97);
        if (lo != null) yMin = Math.min(yMin, lo);
        if (hi != null) yMax = Math.max(yMax, hi);
      }
    }
    series.forEach(function (s) {
      s.dots.forEach(function (d) {
        if (d.m < xStart - 2) return;
        yMin = Math.min(yMin, d.v); yMax = Math.max(yMax, d.v);
      });
    });
    if (!isFinite(yMin) || !isFinite(yMax)) { yMin = 0; yMax = 100; }
    var padY = Math.max((yMax - yMin) * 0.09, kind === 'weight' ? 1 : kind === 'bmi' ? .8 : 3);
    yMin = Math.max(0, yMin - padY); yMax = yMax + padY;

    var plotW = W - ML - MR, plotH = H - MT - MB;
    function X(m) { return ML + (m - xStart) / (xMax - xStart) * plotW; }
    function Y(v) { return MT + (yMax - v) / (yMax - yMin) * plotH; }
    function xInv(px) { return xStart + (px - ML) / plotW * (xMax - xStart); }

    var s = [];
    s.push('<defs><linearGradient id="akFill" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0%" stop-color="#CDEFE4" stop-opacity=".85"/><stop offset="100%" stop-color="#E9F9F3" stop-opacity=".35"/></linearGradient></defs>');

    /* 세로 눈금(연령) */
    var yearStep = (xMax - xStart) > 120 ? 24 : (xMax - xStart) > 48 ? 12 : 6;
    for (var t = Math.ceil(xStart / yearStep) * yearStep; t <= xMax; t += yearStep) {
      var xx = X(t);
      s.push('<line x1="' + xx.toFixed(1) + '" y1="' + MT + '" x2="' + xx.toFixed(1) + '" y2="' + (H - MB) + '" stroke="' + C.grid + '" stroke-width="1"/>');
      var lbl = t === 0 ? '0' : (t % 12 === 0 ? (t / 12) + '세' : t + 'm');
      s.push('<text x="' + xx.toFixed(1) + '" y="' + (H - MB + 15) + '" text-anchor="middle" font-size="10.5" font-weight="700" fill="' + C.axis + '">' + lbl + '</text>');
    }
    /* 가로 눈금(값) */
    var yStep = niceStep(yMax - yMin, 4);
    var y0 = Math.ceil(yMin / yStep) * yStep;
    for (var v = y0; v <= yMax; v += yStep) {
      var yy = Y(v);
      s.push('<line x1="' + ML + '" y1="' + yy.toFixed(1) + '" x2="' + (W - MR) + '" y2="' + yy.toFixed(1) + '" stroke="' + C.grid + '" stroke-width="1"/>');
      s.push('<text x="' + (ML - 6) + '" y="' + (yy + 3.5).toFixed(1) + '" text-anchor="end" font-size="10" font-weight="700" fill="' + C.axis + '">' + num(v, 0) + '</text>');
    }

    /* 백분위 밴드 */
    function curvePath(p) {
      var d = '', open = false;
      for (var m2 = xStart; m2 <= xMax; m2 += step) {
        var val = AKG.valueAt(kind, bandSex, m2, p);
        if (val == null) { open = false; continue; }
        d += (open ? 'L' : 'M') + X(m2).toFixed(1) + ' ' + Y(val).toFixed(1) + ' ';
        open = true;
      }
      return d;
    }
    if (bandSex) {
      var up = [], dn = [];
      for (var m3 = xStart; m3 <= xMax; m3 += step) {
        var a = AKG.valueAt(kind, bandSex, m3, 97), b = AKG.valueAt(kind, bandSex, m3, 3);
        if (a == null || b == null) continue;
        up.push([X(m3), Y(a)]); dn.push([X(m3), Y(b)]);
      }
      if (up.length > 1) {
        var dpath = 'M' + up.map(function (p) { return p[0].toFixed(1) + ' ' + p[1].toFixed(1); }).join('L');
        dpath += 'L' + dn.slice().reverse().map(function (p) { return p[0].toFixed(1) + ' ' + p[1].toFixed(1); }).join('L') + 'Z';
        s.push('<path d="' + dpath + '" fill="url(#akFill)" opacity=".85"/>');
      }
      /* 25~75 진한 밴드 */
      var up2 = [], dn2 = [];
      for (var m4 = xStart; m4 <= xMax; m4 += step) {
        var a2 = AKG.valueAt(kind, bandSex, m4, 75), b2 = AKG.valueAt(kind, bandSex, m4, 25);
        if (a2 == null || b2 == null) continue;
        up2.push([X(m4), Y(a2)]); dn2.push([X(m4), Y(b2)]);
      }
      if (up2.length > 1) {
        var d2 = 'M' + up2.map(function (p) { return p[0].toFixed(1) + ' ' + p[1].toFixed(1); }).join('L');
        d2 += 'L' + dn2.slice().reverse().map(function (p) { return p[0].toFixed(1) + ' ' + p[1].toFixed(1); }).join('L') + 'Z';
        s.push('<path d="' + d2 + '" fill="#CFF0E4" opacity=".75"/>');
      }
      /* 백분위 선 */
      [3, 10, 25, 50, 75, 90, 97].forEach(function (p) {
        var d3 = curvePath(p);
        if (!d3) return;
        var emph = p === 50;
        s.push('<path d="' + d3 + '" fill="none" stroke="' + (emph ? C.mid : C.line) + '" stroke-width="' + (emph ? 1.8 : 1) + '"' + (emph ? ' stroke-dasharray="5 4"' : '') + '/>');
      });
      /* P50 라벨 */
      var p50end = AKG.valueAt(kind, bandSex, xMax, 50);
      if (p50end != null) {
        s.push('<text x="' + (W - MR - 2) + '" y="' + (Y(p50end) - 4).toFixed(1) + '" text-anchor="end" font-size="9.5" font-weight="800" fill="' + C.mid + '">P50</text>');
      }
    }

    /* 우리 아이 선 */
    series.forEach(function (sr) {
      var pts = sr.dots.filter(function (d) { return d.m >= xStart - 1; })
        .map(function (d) { return { x: X(Math.max(d.m, xStart)), y: Y(d.v), m: d.m, v: d.v }; })
        .sort(function (a, b) { return a.m - b.m; });
      if (!pts.length) return;
      if (pts.length > 1) {
        s.push('<path d="M' + pts.map(function (p) { return p.x.toFixed(1) + ' ' + p.y.toFixed(1); }).join('L') +
          '" fill="none" stroke="' + sr.color + '" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round" opacity=".95"/>');
      }
      pts.forEach(function (p, i) {
        var last = i === pts.length - 1;
        if (last) {
          s.push('<circle cx="' + p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) + '" r="7" fill="' + sr.color + '" opacity=".16"/>');
          s.push('<circle cx="' + p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) + '" r="4.2" fill="#fff" stroke="' + sr.color + '" stroke-width="2.4"/>');
        } else {
          s.push('<circle cx="' + p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) + '" r="2.8" fill="' + sr.color + '" stroke="#fff" stroke-width="1.4"/>');
        }
      });
    });

    /* 인터랙션용 가이드 */
    s.push('<line class="ak-guide" x1="' + ML + '" y1="' + MT + '" x2="' + ML + '" y2="' + (H - MB) + '" stroke="#7FD3BE" stroke-width="1.2" stroke-dasharray="4 4" opacity="0"/>');
    s.push('<rect x="' + ML + '" y="' + MT + '" width="' + plotW + '" height="' + plotH + '" fill="transparent" style="cursor:crosshair"/>');

    el.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    el.innerHTML = s.join('');

    return { X: X, Y: Y, xInv: xInv, xStart: xStart, xMax: xMax, W: W, H: H, ML: ML, MR: MR, kind: kind, sex: sex, bandSex: bandSex, series: series, unit: o.unit || '' };
  }

  function bindTip(el, o, geo) {
    var tip = o.tipEl;
    if (!tip) return;
    var guide = el.querySelector('.ak-guide');
    var handler = function (ev) {
      var rect = el.getBoundingClientRect();
      var cx = (ev.clientX != null ? ev.clientX : (ev.touches && ev.touches[0] ? ev.touches[0].clientX : 0));
      var px = (cx - rect.left) / rect.width * geo.W;
      if (px < geo.ML - 4 || px > geo.W - geo.MR + 4) { tip.hidden = true; if (guide) guide.setAttribute('opacity', '0'); return; }
      var month = geo.xInv(px);
      month = Math.max(geo.xStart, Math.min(geo.xMax, month));
      var rows = [];
      geo.series.forEach(function (sr) {
        var best = null, bd = 99;
        sr.dots.forEach(function (d) {
          var diff = Math.abs(d.m - month);
          if (diff < bd) { bd = diff; best = d; }
        });
        if (best && bd <= Math.max(2, (geo.xMax - geo.xStart) / 24)) {
          var pct = AKG.percentile(geo.kind, sr.sex || geo.sex, best.m, best.v);
          rows.push('<span style="color:' + sr.color + '">●</span> ' + (sr.name ? sr.name + ' ' : '') + num(best.v, 1) + (o.unit || '') +
            (pct != null ? ' <b>P' + num(pct, 0) + '</b>' : ''));
        }
      });
      var p50 = AKG.valueAt(geo.kind, geo.bandSex || geo.sex, month, 50);
      var head = '<b>' + AKG.ageShort(Math.round(month)) + '</b>';
      var mid = (geo.bandSex && p50 != null) ? '<br><span style="opacity:.72">또래 중간 ' + num(p50, 1) + (o.unit || '') + '</span>' : '';
      tip.innerHTML = head + mid + (rows.length ? '<br>' + rows.join('<br>') : '');
      tip.hidden = false;
      var left = (geo.X(month) / geo.W) * rect.width;
      tip.style.left = Math.max(46, Math.min(rect.width - 46, left)) + 'px';
      var top = 30;
      var lastVals = rows.length ? 30 : 30;
      tip.style.top = Math.max(24, rect.height * 0.34) + 'px';
      if (guide) {
        guide.setAttribute('opacity', '1');
        guide.setAttribute('x1', geo.X(month)); guide.setAttribute('x2', geo.X(month));
      }
    };
    var leave = function () { tip.hidden = true; if (guide) guide.setAttribute('opacity', '0'); };
    if (el.__akMove) {
      el.removeEventListener('pointermove', el.__akMove);
      el.removeEventListener('pointerleave', el.__akLeave);
      if (el.__akDown) el.removeEventListener('pointerdown', el.__akDown);
      if (el.__akUp) el.removeEventListener('pointerup', el.__akUp);
    }
    el.addEventListener('pointermove', handler);
    el.addEventListener('pointerleave', leave);
    el.addEventListener('pointerdown', handler);
    el.__akMove = handler; el.__akLeave = leave; el.__akDown = handler;
  }

  function legend(legendEl, o) {
    if (!legendEl) return;
    var items = [];
    if (o.bandsSex !== null) {
      items.push('<span><i style="background:#9BDCC8"></i>또래 백분위(P3~P97)</span>');
    }
    (o.series || []).forEach(function (s) {
      items.push('<span><i style="background:' + s.color + '"></i>' + (s.name || '우리 아이') + '</span>');
    });
    legendEl.innerHTML = items.join('');
  }

  function render(el, o) {
    if (!el) return null;
    var box = el.getBoundingClientRect();
    var cw = Math.round(box.width || el.parentElement.clientWidth || DEF_W);
    o = Object.assign({}, o, { width: Math.max(300, Math.min(DEF_W, cw)) });
    var geo = build(el, o);
    bindTip(el, o, geo);
    legend(o.legendEl, o);
    el.__akGeo = geo;
    return geo;
  }

  /* ── 리포트용 미니 차트 (canvas) ── */
  function canvasMini(ctx, box, o) {
    var kind = o.kind || 'height', sex = o.sex || 'female';
    var xMax = Math.max(o.xMax || 36, 24), xStart = o.xStart != null ? o.xStart : defaultStart(kind, xMax);
    var series = (o.series || [])[0];
    var yMin = Infinity, yMax = -Infinity;
    for (var m = xStart; m <= xMax; m += 3) {
      var lo = AKG.valueAt(kind, sex, m, 3), hi = AKG.valueAt(kind, sex, m, 97);
      if (lo != null) yMin = Math.min(yMin, lo);
      if (hi != null) yMax = Math.max(yMax, hi);
    }
    if (!isFinite(yMin)) { yMin = 0; yMax = 100; }
    var pad = (yMax - yMin) * .1; yMin -= pad; yMax += pad;
    var X = function (mm) { return box.x + (mm - xStart) / (xMax - xStart) * box.w; };
    var Y = function (v) { return box.y + (yMax - v) / (yMax - yMin) * box.h; };

    ctx.save();
    ctx.fillStyle = '#FBFEFC'; ctx.fillRect(box.x, box.y, box.w, box.h);
    /* 격자 */
    ctx.strokeStyle = '#E7F3ED'; ctx.lineWidth = 1;
    for (var i = 0; i <= 4; i++) {
      var yy = box.y + box.h * i / 4;
      ctx.beginPath(); ctx.moveTo(box.x, yy); ctx.lineTo(box.x + box.w, yy); ctx.stroke();
    }
    /* 밴드 */
    ctx.beginPath();
    var first = true;
    for (var m2 = xStart; m2 <= xMax; m2 += 2) {
      var v = AKG.valueAt(kind, sex, m2, 97); if (v == null) continue;
      if (first) { ctx.moveTo(X(m2), Y(v)); first = false; } else ctx.lineTo(X(m2), Y(v));
    }
    for (var m3 = xMax; m3 >= xStart; m3 -= 2) {
      var v3 = AKG.valueAt(kind, sex, m3, 3); if (v3 == null) continue;
      ctx.lineTo(X(m3), Y(v3));
    }
    ctx.closePath(); ctx.fillStyle = '#E4F6EF'; ctx.fill();
    /* P50 */
    ctx.beginPath(); first = true;
    for (var m4 = xStart; m4 <= xMax; m4 += 2) {
      var v4 = AKG.valueAt(kind, sex, m4, 50); if (v4 == null) continue;
      if (first) { ctx.moveTo(X(m4), Y(v4)); first = false; } else ctx.lineTo(X(m4), Y(v4));
    }
    ctx.strokeStyle = '#8DD9C4'; ctx.lineWidth = 1.6; ctx.setLineDash([5, 4]); ctx.stroke(); ctx.setLineDash([]);
    /* 아이 선 */
    if (series && series.dots && series.dots.length) {
      var pts = series.dots.slice().sort(function (a, b) { return a.m - b.m; });
      ctx.beginPath();
      pts.forEach(function (d, idx) {
        var px = X(Math.max(d.m, xStart)), py = Y(d.v);
        if (idx === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      });
      ctx.strokeStyle = series.color || '#2FBA9B'; ctx.lineWidth = 3; ctx.lineJoin = 'round'; ctx.stroke();
      pts.forEach(function (d) {
        ctx.beginPath(); ctx.arc(X(Math.max(d.m, xStart)), Y(d.v), 3.4, 0, Math.PI * 2);
        ctx.fillStyle = '#fff'; ctx.fill(); ctx.strokeStyle = series.color || '#2FBA9B'; ctx.lineWidth = 2; ctx.stroke();
      });
    }
    /* y축 라벨 3개 */
    ctx.fillStyle = '#93A6A0'; ctx.font = '600 13px Pretendard, sans-serif'; ctx.textAlign = 'right';
    [0, .5, 1].forEach(function (f) {
      var vv = yMin + (yMax - yMin) * (1 - f);
      ctx.fillText(String(Math.round(vv)), box.x - 8, box.y + box.h * f + 5);
    });
    /* 축 라벨 */
    ctx.fillStyle = '#93A6A0'; ctx.font = '600 15px Pretendard, sans-serif'; ctx.textAlign = 'center';
    for (var t = Math.ceil(xStart / 12) * 12; t <= xMax; t += 12) {
      var lab = t === 0 ? '0' : (t / 12) + '세';
      ctx.fillText(lab, X(t), box.y + box.h + 20);
    }
    ctx.restore();
  }

  return { render: render, canvasMini: canvasMini, legend: legend, P: P, colors: C };
})();
