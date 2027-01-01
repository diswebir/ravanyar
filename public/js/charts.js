/* نمودارهای گرافیکی تمام‌محلی (بدون CDN، بدون clipping در RTL، با HTML/CSS هیبریدی + SVG دقیق، tooltip تعاملی و چاپ عالی) */
(function () {
  'use strict';

  const NS = 'http://www.w3.org/2000/svg';
  const FA = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];
  const fa = (n) => String(n).replace(/\d/g, (d) => FA[d]);

  let tooltip = null;
  function getTooltip() {
    if (!tooltip) {
      tooltip = document.getElementById('chart-tooltip');
      if (!tooltip) {
        tooltip = document.createElement('div');
        tooltip.id = 'chart-tooltip';
        tooltip.className = 'chart-tooltip';
        tooltip.hidden = true;
        document.body.appendChild(tooltip);
      }
    }
    return tooltip;
  }

  function bindTip(node, text) {
    if (node instanceof SVGElement) node.appendChild(el('title', {}, text));
    else node.setAttribute('title', text);
    node.style.cursor = 'pointer';
    node.addEventListener('mouseenter', (ev) => {
      const tip = getTooltip();
      tip.textContent = text;
      tip.hidden = false;
      moveTip(ev);
    });
    node.addEventListener('mousemove', moveTip);
    node.addEventListener('mouseleave', () => {
      const tip = getTooltip();
      tip.hidden = true;
    });
  }

  function moveTip(ev, opts = {}) {
    const tip = getTooltip();
    const tw = Math.max(220, tip.offsetWidth || 260);
    const th = tip.offsetHeight || 60;
    const sidebarRight = window.innerWidth > 860 ? 264 : 8;
    const maxRight = window.innerWidth - sidebarRight;
    const gapX = opts.gapX || 16;
    const forceLeft = opts.preferLeft || (ev.clientX + gapX + tw > maxRight);
    let x = forceLeft ? (ev.clientX - gapX - tw) : (ev.clientX + gapX);
    x = Math.max(8, Math.min(maxRight - tw, x));
    let y = ev.clientY - th - 18;
    if (y < 8) y = Math.min(window.innerHeight - th - 8, ev.clientY + 20);
    tip.style.left = `${x}px`;
    tip.style.top = `${y}px`;
  }

  function showRichTip(ev, spec, opts = {}) {
    const tip = getTooltip();
    tip.innerHTML = '';
    tip.classList.add('is-rich');

    const head = h('div', 'ct-head');
    if (spec.color) {
      const dot = h('span', 'ct-dot');
      dot.style.background = spec.color;
      head.appendChild(dot);
    }
    head.appendChild(h('strong', 'ct-title', spec.title || ''));
    if (spec.domainLabel) head.appendChild(h('span', 'ct-sub', spec.domainLabel));
    tip.appendChild(head);

    (spec.rows || []).forEach((r) => {
      const row = h('div', 'ct-row');
      if (r.color) {
        const sw = h('span', 'ct-dot');
        sw.style.background = r.color;
        const lbl = h('span', 'ct-row-lbl');
        lbl.appendChild(sw);
        lbl.appendChild(document.createTextNode(r.label));
        row.appendChild(lbl);
      } else {
        row.appendChild(h('span', 'ct-row-lbl', r.label));
      }
      const val = h('strong', 'ct-row-val', r.value);
      if (r.valueColor) val.style.color = r.valueColor;
      row.appendChild(val);
      tip.appendChild(row);
    });

    if (spec.note) {
      tip.appendChild(h('div', 'ct-note', spec.note));
    }

    tip.hidden = false;
    if (ev && typeof ev.clientX === 'number') moveTip(ev, opts);
  }

  function hideTip() {
    const tip = getTooltip();
    tip.hidden = true;
    tip.classList.remove('is-rich');
  }

  function cssVar(name, fallback) {
    try {
      const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
      return v || fallback;
    } catch (_) {
      return fallback;
    }
  }

  function hexToRgba(hex, alpha) {
    const h = String(hex || '').replace('#', '');
    if (h.length !== 6) return `rgba(31, 107, 84, ${alpha})`;
    const r = parseInt(h.slice(0, 2), 16);
    const g = parseInt(h.slice(2, 4), 16);
    const b = parseInt(h.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  function facetBandFallback(score) {
    const pal = palette();
    if (score <= 8) return { key: 'very_low', label: 'بسیار پایین', color: pal.muted };
    if (score <= 13) return { key: 'low', label: 'پایین', color: pal.soft };
    if (score <= 18) return { key: 'average', label: 'متوسط', color: pal.info };
    if (score <= 23) return { key: 'high', label: 'بالا', color: pal.warn };
    return { key: 'very_high', label: 'خیلی بالا', color: pal.danger };
  }

  function splitFacetLabel(raw) {
    const s = String(raw || '').trim();
    const m = s.match(/^([A-Z]\d)\s+(.+)$/);
    if (m) return { code: m[1], short: m[2] };
    return { code: '', short: s };
  }

  function el(tag, attrs = {}, text = null) {
    const node = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v !== null && v !== undefined && v !== '') node.setAttribute(k, String(v));
    }
    if (text !== null) node.textContent = String(text);
    return node;
  }

  function h(tag, cls = '', text = null) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== null) node.textContent = String(text);
    return node;
  }

  function makeLegend(items) {
    const leg = h('div', 'chart-legend');
    items.forEach((s) => {
      const item = h('span');
      const dot = h('span', 'legend-dot');
      dot.style.background = s.color;
      item.appendChild(dot);
      item.appendChild(document.createTextNode(s.label));
      leg.appendChild(item);
    });
    return leg;
  }

  function isDark() {
    return document.documentElement.getAttribute('data-theme') === 'dark';
  }

  function palette() {
    const dark = isDark();
    const domN = cssVar('--dom-n', dark ? '#E06C75' : '#A63A46');
    const domE = cssVar('--dom-e', dark ? '#E2A952' : '#9A5B13');
    const domO = cssVar('--dom-o', dark ? '#A4A4BD' : '#555568');
    const domA = cssVar('--dom-a', dark ? '#4FB894' : '#1F6B54');
    const domC = cssVar('--dom-c', dark ? '#73A5C9' : '#284C68');
    return {
      dark,
      ink: cssVar('--text', dark ? '#F4F4F2' : '#141413'),
      soft: cssVar('--text-soft', dark ? '#C5C5C0' : '#484845'),
      muted: cssVar('--text-muted', dark ? '#8E8E88' : '#71716C'),
      grid: cssVar('--border', dark ? '#2A2A2A' : '#E5E5E3'),
      gridStrong: cssVar('--border-strong', dark ? '#424242' : '#CECECA'),
      ringAlt: cssVar('--chart-ring-alt', dark ? 'rgba(255,255,255,0.03)' : '#F6F6F5'),
      avgBand: cssVar('--chart-avg-band', dark ? 'rgba(115,165,201,0.14)' : 'rgba(40,76,104,0.08)'),
      dotStroke: cssVar('--chart-dot-stroke', dark ? '#181818' : '#FFFFFF'),
      accent: cssVar('--accent', dark ? '#4FB894' : '#1F6B54'),
      p2: cssVar('--p2', dark ? '#D47A95' : '#7F324B'),
      ok: cssVar('--ok', dark ? '#4FB894' : '#1F6B54'),
      warn: cssVar('--warn', dark ? '#E2A952' : '#9A5B13'),
      danger: cssVar('--danger', dark ? '#E06C75' : '#B42E38'),
      info: cssVar('--info', dark ? '#73A5C9' : '#284C68'),
      domN, domE, domO, domA, domC,
      domains: { N: domN, E: domE, O: domO, A: domA, C: domC },
      domainSoft: {
        N: cssVar('--dom-n-soft', dark ? 'rgba(224,108,117,0.16)' : '#FBEBED'),
        E: cssVar('--dom-e-soft', dark ? 'rgba(226,169,82,0.16)' : '#FBF2E6'),
        O: cssVar('--dom-o-soft', dark ? 'rgba(164,164,189,0.16)' : '#EFEFF3'),
        A: cssVar('--dom-a-soft', dark ? 'rgba(79,184,148,0.16)' : '#EAF4F0'),
        C: cssVar('--dom-c-soft', dark ? 'rgba(115,165,201,0.16)' : '#EEF3F7'),
      },
      bandsBg: {
        very_low: cssVar('--band-vlow-bg', '#EAF4F0'),
        low: cssVar('--band-low-bg', '#D5EADF'),
        average: cssVar('--band-avg-bg', '#E6EDF3'),
        high: cssVar('--band-high-bg', '#F9E9D4'),
        very_high: cssVar('--band-vhigh-bg', '#F6DCDE'),
      },
      bandsFg: {
        very_low: cssVar('--band-vlow-fg', '#184E3E'),
        low: cssVar('--band-low-fg', '#184E3E'),
        average: cssVar('--band-avg-fg', '#1F3B52'),
        high: cssVar('--band-high-fg', '#7B480F'),
        very_high: cssVar('--band-vhigh-fg', '#87232B'),
      },
      bandsAccent: {
        very_low: cssVar('--ok', '#1F6B54'),
        low: cssVar('--ok', '#1F6B54'),
        average: cssVar('--info', '#284C68'),
        high: cssVar('--warn', '#9A5B13'),
        very_high: cssVar('--danger', '#B42E38'),
      },
    };
  }

  function seriesStroke(s, idx, pal) {
    if (s && s.role === 'p1') return pal.accent;
    if (s && s.role === 'p2') return pal.p2;
    if (idx === 0) return pal.accent;
    if (idx === 1) return pal.p2;
    return (s && s.stroke) || pal.accent;
  }

  // ۱. نمودار رادار ۵ عامل (رفع قطعی بریدگی برچسب‌های فارسی در RTL با margin وسیع و حذف direction:ltr)
  function renderRadar(container, cfg) {
    const pal = palette();
    const W = 580;
    const H = 430;
    const cx = W / 2;
    const cy = H / 2 + 6;
    const R = 128;
    const labels = cfg.labels || [];
    const series = cfg.series || [];
    const n = labels.length;
    if (!n) return;

    const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: 'img', 'aria-label': cfg.title || 'نمودار رادار' });

    for (let ring = 1; ring <= 5; ring++) {
      const r = (R * ring) / 5;
      const pts = [];
      for (let i = 0; i < n; i++) {
        const ang = (Math.PI * 2 * i) / n - Math.PI / 2;
        pts.push(`${(cx + r * Math.cos(ang)).toFixed(1)},${(cy + r * Math.sin(ang)).toFixed(1)}`);
      }
      svg.appendChild(el('polygon', {
        points: pts.join(' '),
        fill: ring === 3 ? pal.avgBand : (ring % 2 === 0 ? pal.ringAlt : 'none'),
        stroke: ring === 3 ? pal.info : pal.grid,
        'stroke-width': ring === 3 ? 1.4 : 1,
        'stroke-dasharray': ring === 3 ? '4 3' : '',
      }));
    }

    for (let i = 0; i < n; i++) {
      const ang = (Math.PI * 2 * i) / n - Math.PI / 2;
      const cos = Math.cos(ang);
      const sin = Math.sin(ang);
      const x2 = cx + R * cos;
      const y2 = cy + R * sin;
      svg.appendChild(el('line', { x1: cx, y1: cy, x2: x2.toFixed(1), y2: y2.toFixed(1), stroke: pal.gridStrong, 'stroke-width': 1 }));

      // قرار دادن برچسب‌ها با anchor همیشه middle و فاصله حساب‌شده تا در RTL هرگز بریده نشوند
      const lx = cx + (R + (Math.abs(cos) > 0.7 ? 68 : 42)) * cos;
      const ly = cy + (R + (sin < -0.5 ? 26 : 30)) * sin;
      const t = el('text', {
        x: lx.toFixed(1),
        y: ly.toFixed(1),
        'text-anchor': 'middle',
        'dominant-baseline': 'middle',
        fill: pal.ink,
        'font-size': 12.5,
        'font-weight': 700,
        direction: 'rtl',
        'unicode-bidi': 'plaintext',
      }, labels[i]);
      svg.appendChild(t);
    }

    series.forEach((s, sIdx) => {
      const stroke = seriesStroke(s, sIdx, pal);
      const fill = hexToRgba(stroke, pal.dark ? 0.22 : 0.16);
      const maxVal = s.max || 192;
      const pts = [];
      const coords = [];
      for (let i = 0; i < n; i++) {
        const val = Math.max(0, Math.min(maxVal, Number(s.values[i]) || 0));
        const r = (val / maxVal) * R;
        const ang = (Math.PI * 2 * i) / n - Math.PI / 2;
        const px = cx + r * Math.cos(ang);
        const py = cy + r * Math.sin(ang);
        pts.push(`${px.toFixed(1)},${py.toFixed(1)}`);
        coords.push({ x: px, y: py, val });
      }
      svg.appendChild(el('polygon', {
        points: pts.join(' '),
        fill,
        stroke,
        'stroke-width': 2.4,
        'stroke-linejoin': 'round',
      }));
      coords.forEach((c, i) => {
        const pct = Math.round((c.val / maxVal) * 100);
        const dot = el('circle', {
          cx: c.x.toFixed(1), cy: c.y.toFixed(1), r: 5.5,
          fill: stroke, stroke: pal.dotStroke, 'stroke-width': 2.2,
        });
        bindTip(dot, `${s.name} · ${labels[i]}: ${fa(c.val)} از ${fa(maxVal)} (${fa(pct)}٪)`);
        svg.appendChild(dot);
      });
    });

    container.innerHTML = '';
    container.appendChild(svg);
    if (series.length > 0) {
      container.appendChild(makeLegend(series.map((s, idx) => ({ color: seriesStroke(s, idx, pal), label: s.name }))));
    }
  }

  // ۲. طیف بازه‌های دقیق ۵ عامل (HTML/CSS تمام‌عرض و کلینیکال — متصل به توکن‌های فعال)
  function renderDomainRanges(container, cfg) {
    const pal = palette();
    const domains = cfg.domains || [];
    const wrap = h('div', 'range-spectrum-list');
    const bandBg = pal.bandsBg;
    const bandFg = pal.bandsFg;
    const bandAccent = pal.bandsAccent;

    domains.forEach((d) => {
      const domColor = pal.domains[d.code] || pal.accent;
      const max = d.maxScore || 192;
      const pct = Math.max(0, Math.min(100, (Number(d.score) / max) * 100));

      const card = h('div', 'range-row');
      card.style.setProperty('--dom-color', domColor);

      const head = h('div', 'range-row-head');
      const titleBox = h('div', 'range-row-title');
      const chip = h('span', 'range-code-chip', d.code);
      chip.style.background = domColor;
      titleBox.appendChild(chip);
      titleBox.appendChild(h('strong', '', d.name));
      if (d.en) titleBox.appendChild(h('span', 'range-en', d.en));
      head.appendChild(titleBox);

      const scoreBox = h('div', 'range-row-score');
      const scoreVal = h('span', 'range-score-num');
      const strongNum = h('strong', '', fa(d.score));
      strongNum.style.color = domColor;
      scoreVal.appendChild(strongNum);
      scoreVal.appendChild(h('small', 'muted', ` / ${fa(max)} (${fa(Math.round(pct))}٪)`));
      scoreBox.appendChild(scoreVal);

      const bBadge = h('span', 'badge range-band-pill', d.bandLabel);
      bBadge.style.background = bandBg[d.bandKey] || pal.grid;
      bBadge.style.color = bandFg[d.bandKey] || pal.soft;
      scoreBox.appendChild(bBadge);
      head.appendChild(scoreBox);
      card.appendChild(head);

      const trackOuter = h('div', 'range-track-outer');
      const pin = h('div', 'range-pin');
      pin.style.left = `${Math.max(3, Math.min(97, pct)).toFixed(2)}%`;
      pin.style.setProperty('--pin-color', bandAccent[d.bandKey] || domColor);
      const pinVal = h('span', 'range-pin-val', `${fa(d.score)}`);
      const pinStem = h('span', 'range-pin-stem');
      pin.appendChild(pinVal);
      pin.appendChild(pinStem);
      bindTip(pin, `${d.name} (${d.code}): نمره خام ${fa(d.score)} از ${fa(max)} — ${d.bandLabel} (بازه ${d.bandRange || ''})`);
      trackOuter.appendChild(pin);

      const track = h('div', 'range-track');
      track.setAttribute('dir', 'ltr');
      d.bands.forEach((b) => {
        const span = Math.max(1, (b.max - b.min + 1));
        const widthPct = (span / (max + 1)) * 100;
        const seg = h('div', `range-seg${b.key === d.bandKey ? ' is-active' : ''}`);
        seg.style.width = `${widthPct.toFixed(3)}%`;
        seg.style.background = bandBg[b.key] || pal.grid;
        seg.style.color = bandFg[b.key] || pal.soft;
        if (b.key === d.bandKey) {
          seg.style.boxShadow = `inset 0 0 0 2px ${bandAccent[b.key] || domColor}`;
        }
        const lblText = widthPct >= 11 ? b.label : '';
        if (lblText) seg.appendChild(h('span', 'range-seg-label', lblText));
        bindTip(seg, `${d.name} · بازه «${b.label}»: ${b.pdfRange}`);
        track.appendChild(seg);
      });

      const marker = h('span', 'range-marker');
      marker.style.left = `${pct.toFixed(2)}%`;
      marker.style.background = bandAccent[d.bandKey] || domColor;
      track.appendChild(marker);
      trackOuter.appendChild(track);

      // مقیاس عددی دقیق زیر نوار (مرزهای کلید کاربر)
      const ticks = h('div', 'range-ticks');
      ticks.setAttribute('dir', 'ltr');
      ticks.appendChild(h('span', '', '۰'));
      d.bands.forEach((b) => {
        const t = h('span', `range-tick-boundary${b.key === d.bandKey ? ' is-active' : ''}`);
        t.style.left = `${(((b.max + 1) / (max + 1)) * 100).toFixed(2)}%`;
        t.textContent = b.max < max ? fa(b.max) : fa(max);
        if (b.max < max) ticks.appendChild(t);
      });
      ticks.appendChild(h('span', 'range-tick-end', `${fa(max)}`));
      trackOuter.appendChild(ticks);
      card.appendChild(trackOuter);

      // راهنمای بازه دقیق + تفسیر یک‌خطی
      const meta = h('div', 'range-row-meta');
      const bandChip = h('span', 'range-pdf-note', `بازه کلید این سطح: ${d.bandRange || ''}`);
      meta.appendChild(bandChip);
      if (d.interpretation) {
        meta.appendChild(h('p', 'range-interp', d.interpretation));
      }
      card.appendChild(meta);

      wrap.appendChild(card);
    });

    container.innerHTML = '';
    container.appendChild(wrap);
    container.appendChild(makeLegend([
      { color: bandBg.low, label: 'بسیار پایین / پایین' },
      { color: bandBg.average, label: 'متوسط' },
      { color: bandBg.high, label: 'بالا' },
      { color: bandBg.very_high, label: 'خیلی بالا' },
    ]));
  }

  // ۳. پروفایل خطی تعاملی ۳۰ خرده‌مقیاس (هاور/فوکوس/لمس روی نقطه یا برچسب، کپسول مقدار روی نمودار، crosshair، صفر clipping در RTL)
  function renderFacetProfile(container, cfg) {
    const pal = palette();
    const dark = isDark();
    const labels = cfg.labels || [];
    const series = cfg.series || [];
    const meta = cfg.facets || [];
    const n = labels.length;
    if (!n) return;

    const W = 1100;
    const H = 446;
    const padL = 56;
    const padR = 118;
    const padT = 56;
    const padB = 136;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const maxVal = cfg.max || 32;
    const slotW = plotW / Math.max(1, n - 1);

    const xOf = (i) => padL + slotW * i;
    const yOf = (v) => padT + plotH - (Math.max(0, Math.min(maxVal, v)) / maxVal) * plotH;

    const groupColors = [pal.domN, pal.domE, pal.domO, pal.domA, pal.domC];
    const groupSoft = [pal.domainSoft.N, pal.domainSoft.E, pal.domainSoft.O, pal.domainSoft.A, pal.domainSoft.C];
    const groupNames = ['روان‌نژندی (N)', 'برون‌گرایی (E)', 'انعطاف‌پذیری (O)', 'دلپذیر بودن (A)', 'باوجدان بودن (C)'];
    const domainColorByCode = pal.domains;
    const domainNameByCode = { N: 'روان‌نژندی', E: 'برون‌گرایی', O: 'انعطاف‌پذیری', A: 'دلپذیر بودن', C: 'باوجدان بودن' };

    const items = labels.map((raw, i) => {
      const m = meta[i] || {};
      const parsed = splitFacetLabel(raw);
      const code = m.code || parsed.code || `F${i + 1}`;
      const short = m.short || parsed.short || raw;
      const dom = m.domain || code[0] || 'N';
      const gIdx = Math.max(0, ['N', 'E', 'O', 'A', 'C'].indexOf(dom));
      return {
        i,
        code,
        short,
        fullName: m.name || short,
        domain: dom,
        domainName: domainNameByCode[dom] || dom,
        color: domainColorByCode[dom] || groupColors[gIdx],
        softBg: groupSoft[gIdx],
        bandLabel: m.bandLabel || '',
        narrative: m.narrative || '',
      };
    });

    // نوار زنده نمایش جزئیات بالای نمودار (عالی برای دسکتاپ، لمس و صفحه‌کلید)
    const readout = h('div', 'fp-readout');
    readout.setAttribute('aria-live', 'polite');

    const svgWrap = h('div', 'fp-svg-wrap');
    const svg = el('svg', {
      viewBox: `0 0 ${W} ${H}`,
      width: W,
      height: H,
      class: 'facet-profile-svg',
      dir: 'ltr',
      role: 'img',
      'aria-label': cfg.title || 'پروفایل ۳۰ خرده‌مقیاس',
    });

    // گرادیان نرم زیر منحنی برای حالت تک‌نفره
    const gradId = `fp-grad-${Math.random().toString(36).slice(2, 8)}`;
    if (series.length === 1) {
      const defs = el('defs');
      const lg = el('linearGradient', { id: gradId, x1: '0', y1: '0', x2: '0', y2: '1' });
      const stColor = seriesStroke(series[0], 0, pal);
      lg.appendChild(el('stop', { offset: '0%', 'stop-color': stColor, 'stop-opacity': dark ? '0.28' : '0.18' }));
      lg.appendChild(el('stop', { offset: '100%', 'stop-color': stColor, 'stop-opacity': '0.01' }));
      defs.appendChild(lg);
      svg.appendChild(defs);
    }

    // نوار خاکستری/آبی محدوده متوسط (۱۴ تا ۱۸)
    const yHigh = yOf(18);
    const yLow = yOf(14);
    svg.appendChild(el('rect', { x: padL, y: yHigh, width: plotW, height: yLow - yHigh, fill: pal.avgBand, rx: 2 }));
    svg.appendChild(el('text', {
      x: padL + plotW + 10,
      y: (yHigh + yLow) / 2 + 4,
      'text-anchor': 'start',
      fill: pal.info,
      'font-size': 10.5,
      'font-weight': 700,
      direction: 'rtl',
      'unicode-bidi': 'plaintext',
    }, 'متوسط (۱۴–۱۸)'));

    // ستون‌های راهنما و عنوان ۵ عامل اصلی
    for (let g = 0; g < 5; g++) {
      const gx = xOf(g * 6) - (g > 0 ? slotW / 2 : 0);
      if (g > 0) {
        svg.appendChild(el('line', {
          x1: gx.toFixed(1), y1: padT, x2: gx.toFixed(1), y2: padT + plotH,
          stroke: pal.gridStrong, 'stroke-dasharray': '3 3', 'stroke-width': 1.1,
        }));
      }
      const gcx = (xOf(g * 6) + xOf(Math.min(n - 1, g * 6 + 5))) / 2;
      if (g * 6 < n) {
        svg.appendChild(el('text', {
          x: gcx.toFixed(1), y: padT - 26,
          'text-anchor': 'middle', fill: groupColors[g], 'font-size': 12.5, 'font-weight': 800,
          direction: 'rtl', 'unicode-bidi': 'plaintext',
        }, groupNames[g]));
      }
    }

    // خطوط افقی و مقیاس محور Y
    [0, 8, 16, 24, 32].forEach((tick) => {
      const ty = yOf(tick);
      svg.appendChild(el('line', {
        x1: padL, y1: ty.toFixed(1), x2: padL + plotW, y2: ty.toFixed(1),
        stroke: tick === 0 ? pal.gridStrong : pal.grid,
        'stroke-width': tick === 0 ? 1.3 : 1,
      }));
      svg.appendChild(el('text', {
        x: padL - 10, y: (ty + 4).toFixed(1),
        'text-anchor': 'end', fill: pal.muted, 'font-size': 11, 'font-weight': 600,
      }, fa(tick)));
    });

    // لایه هایلایت عمودی و crosshair (پشت خطوط و نقاط)
    const activeBand = el('rect', {
      x: 0, y: padT, width: slotW, height: plotH, rx: 4,
      fill: hexToRgba(pal.accent, 0.08), opacity: 0, class: 'fp-active-band',
    });
    const crosshair = el('line', {
      x1: 0, y1: padT, x2: 0, y2: padT + plotH,
      stroke: pal.accent, 'stroke-width': 1.8, 'stroke-dasharray': '4 3', opacity: 0, class: 'fp-crosshair',
    });
    svg.appendChild(activeBand);
    svg.appendChild(crosshair);

    // سطح زیر منحنی برای تک‌سری
    if (series.length === 1 && series[0].values.length === n) {
      const topPts = series[0].values.map((v, i) => `${i === 0 ? 'M' : 'L'} ${xOf(i).toFixed(1)} ${yOf(v).toFixed(1)}`).join(' ');
      const areaD = `${topPts} L ${xOf(n - 1).toFixed(1)} ${(padT + plotH).toFixed(1)} L ${xOf(0).toFixed(1)} ${(padT + plotH).toFixed(1)} Z`;
      svg.appendChild(el('path', { d: areaD, fill: `url(#${gradId})`, 'pointer-events': 'none' }));
    }

    // خطوط فاصله عمودی در گزارش زوجین برای برجسته‌سازی شکاف‌ها
    const gapLines = [];
    if (series.length === 2) {
      for (let i = 0; i < n; i++) {
        const v1 = Number(series[0].values[i]) || 0;
        const v2 = Number(series[1].values[i]) || 0;
        const diff = Math.abs(v1 - v2);
        const line = el('line', {
          x1: xOf(i).toFixed(1), y1: yOf(v1).toFixed(1),
          x2: xOf(i).toFixed(1), y2: yOf(v2).toFixed(1),
          stroke: diff >= 10 ? 'rgba(220,38,38,0.52)' : (diff >= 6 ? 'rgba(217,119,6,0.42)' : 'rgba(100,116,139,0.22)'),
          'stroke-width': diff >= 10 ? 4.8 : (diff >= 6 ? 3.2 : 1.8),
          'stroke-linecap': 'round',
          opacity: diff >= 6 ? 1 : 0,
          class: 'fp-gap-line',
        });
        gapLines.push(line);
        svg.appendChild(line);
      }
    }

    // خطوط اصلی هر سری
    const linePaths = series.map((s, sIdx) => {
      const stroke = seriesStroke(s, sIdx, pal);
      const d = s.values.map((v, i) => `${i === 0 ? 'M' : 'L'} ${xOf(i).toFixed(1)} ${yOf(v).toFixed(1)}`).join(' ');
      const p = el('path', {
        d, fill: 'none', stroke, 'stroke-width': 2.6,
        'stroke-linejoin': 'round', 'stroke-linecap': 'round',
        'stroke-dasharray': s.dashed ? '6 4' : '',
        class: 'fp-line-path',
      });
      svg.appendChild(p);
      return p;
    });

    // نقاط هر سری + حلقه هاله برای بولد کردن نقطه فعال
    const dotsByIndex = Array.from({ length: n }, () => []);
    const halosByIndex = Array.from({ length: n }, () => []);
    series.forEach((s, sIdx) => {
      const stroke = seriesStroke(s, sIdx, pal);
      s.values.forEach((v, i) => {
        const cx = xOf(i);
        const cy = yOf(v);
        const halo = el('circle', {
          cx: cx.toFixed(1), cy: cy.toFixed(1), r: 14,
          fill: stroke, opacity: 0, class: 'fp-halo',
        });
        const dot = el('circle', {
          cx: cx.toFixed(1), cy: cy.toFixed(1), r: 4.8,
          fill: stroke, stroke: pal.dotStroke, 'stroke-width': 1.8,
          class: 'fp-dot',
        });
        svg.appendChild(halo);
        svg.appendChild(dot);
        halosByIndex[i].push(halo);
        dotsByIndex[i].push(dot);
      });
    });

    // محور X: کد افقی (N1..C6) داخل کپسول کوچک + نام فارسی چرخیده رو به پایین-راست (بدون تداخل با خط نمودار!)
    const codePills = [];
    const codeTexts = [];
    const nameTexts = [];
    items.forEach((it, i) => {
      const lx = xOf(i);
      const tickY = padT + plotH;
      svg.appendChild(el('line', {
        x1: lx.toFixed(1), y1: tickY, x2: lx.toFixed(1), y2: tickY + 5,
        stroke: pal.gridStrong, 'stroke-width': 1,
      }));

      const pill = el('rect', {
        x: (lx - 13).toFixed(1), y: (tickY + 8).toFixed(1), width: 26, height: 17, rx: 5,
        fill: it.color, opacity: 0, class: 'fp-code-pill',
      });
      const ct = el('text', {
        x: lx.toFixed(1), y: (tickY + 20.5).toFixed(1),
        'text-anchor': 'middle', fill: it.color, 'font-size': 9.8, 'font-weight': 800,
        class: 'fp-code-text',
      }, it.code);

      // Pure Persian label anchored at LEFT/START in explicit LTR SVG and rotated +44° => ALWAYS goes down-right below the axis!
      const ny = tickY + 34;
      const nt = el('text', {
        x: (lx - 2).toFixed(1), y: ny.toFixed(1),
        transform: `rotate(44 ${(lx - 2).toFixed(1)} ${ny.toFixed(1)})`,
        'text-anchor': 'start', fill: pal.soft, 'font-size': 10.6, 'font-weight': 600,
        class: 'fp-xlabel',
      }, it.short);

      svg.appendChild(pill);
      svg.appendChild(ct);
      svg.appendChild(nt);
      codePills.push(pill);
      codeTexts.push(ct);
      nameTexts.push(nt);
    });

    // لایه کپسول نمایش مقدار عددی روی خود نمودار (همیشه بالاترین لایه بصری!)
    const calloutLayer = el('g', { class: 'fp-callout-layer', 'pointer-events': 'none' });
    svg.appendChild(calloutLayer);

    // محاسبه شاخص‌های بیشترین و کمترین خرده‌مقیاس برای حالت پیش‌فرض نوار وضعیت
    let maxIdx = 0;
    let minIdx = 0;
    if (series.length === 1) {
      series[0].values.forEach((v, idx) => {
        if ((Number(v) || 0) > (Number(series[0].values[maxIdx]) || 0)) maxIdx = idx;
        if ((Number(v) || 0) < (Number(series[0].values[minIdx]) || 0)) minIdx = idx;
      });
    } else if (series.length === 2) {
      let bestGap = -1;
      for (let idx = 0; idx < n; idx++) {
        const g = Math.abs((Number(series[0].values[idx]) || 0) - (Number(series[1].values[idx]) || 0));
        if (g > bestGap) { bestGap = g; maxIdx = idx; }
      }
    }

    let pinnedIdx = null;
    let activeIdx = null;

    function buildTipSpec(idx) {
      const it = items[idx];
      const rows = [];
      let note = it.narrative || '';
      if (series.length === 1) {
        const v = Number(series[0].values[idx]) || 0;
        const pct = Math.round((v / maxVal) * 100);
        const band = it.bandLabel || facetBandFallback(v).label;
        rows.push({ label: series[0].name, value: `${fa(v)} از ${fa(maxVal)} (${fa(pct)}٪)`, color: seriesStroke(series[0], 0, pal), valueColor: it.color });
        rows.push({ label: 'سطح نسبی', value: band });
      } else if (series.length >= 2) {
        series.forEach((s, sIdx) => {
          const v = Number(s.values[idx]) || 0;
          const pct = Math.round((v / maxVal) * 100);
          rows.push({ label: s.name, value: `${fa(v)} / ${fa(maxVal)} (${fa(pct)}٪)`, color: seriesStroke(s, sIdx, pal) });
        });
        const diff = Math.abs((Number(series[0].values[idx]) || 0) - (Number(series[1].values[idx]) || 0));
        rows.push({
          label: 'اختلاف دقیق (Δ)',
          value: `${fa(diff)} امتیاز`,
          valueColor: diff >= 10 ? '#E06C75' : (diff >= 6 ? '#E2A952' : '#4FB894'),
        });
        note = diff >= 10 ? 'گپ قابل‌توجه — مناسب طرح در جلسه مشاوره' : (diff >= 6 ? 'تفاوت متوسط میان دو نفر' : 'هم‌سویی خوب در این خرده‌مقیاس');
      }
      return {
        title: `${it.code} · ${it.fullName}`,
        domainLabel: it.domainName,
        color: it.color,
        rows,
        note,
      };
    }

    function updateReadout(idx) {
      readout.innerHTML = '';
      if (idx === null || idx === undefined) {
        const left = h('div', 'fp-readout-hint');
        left.appendChild(h('span', '', 'روی هر نقطه یا عنوان (مثلاً «اضطراب») حرکت کنید یا کلیک نمایید تا مقدار دقیق نمایش داده شود.'));
        readout.appendChild(left);

        const jumps = h('div', 'fp-readout-jumps');
        if (series.length === 1) {
          const hiBtn = h('button', 'fp-jump-btn', `بالاترین: ${items[maxIdx].short} (${fa(series[0].values[maxIdx])})`);
          hiBtn.type = 'button';
          hiBtn.addEventListener('click', () => { pinnedIdx = maxIdx; setActive(maxIdx, null, true); });
          const loBtn = h('button', 'fp-jump-btn', `پایین‌ترین: ${items[minIdx].short} (${fa(series[0].values[minIdx])})`);
          loBtn.type = 'button';
          loBtn.addEventListener('click', () => { pinnedIdx = minIdx; setActive(minIdx, null, true); });
          jumps.appendChild(hiBtn);
          jumps.appendChild(loBtn);
        } else if (series.length === 2) {
          const gVal = Math.abs((Number(series[0].values[maxIdx]) || 0) - (Number(series[1].values[maxIdx]) || 0));
          const gapBtn = h('button', 'fp-jump-btn', `بیشترین گپ: ${items[maxIdx].short} (Δ${fa(gVal)})`);
          gapBtn.type = 'button';
          gapBtn.addEventListener('click', () => { pinnedIdx = maxIdx; setActive(maxIdx, null, true); });
          jumps.appendChild(gapBtn);
        }
        readout.appendChild(jumps);
        return;
      }

      const it = items[idx];
      const main = h('div', 'fp-readout-main');
      const chip = h('span', 'fp-readout-code', it.code);
      chip.style.background = it.color;
      main.appendChild(chip);
      const titleGrp = h('div', 'fp-readout-titles');
      titleGrp.appendChild(h('strong', '', `${it.fullName}`));
      titleGrp.appendChild(h('span', 'muted', `عامل ${it.domainName}${it.narrative ? ` · ${it.narrative}` : ''}`));
      main.appendChild(titleGrp);
      readout.appendChild(main);

      const stats = h('div', 'fp-readout-stats');
      if (series.length === 1) {
        const v = Number(series[0].values[idx]) || 0;
        const pct = Math.round((v / maxVal) * 100);
        const band = it.bandLabel || facetBandFallback(v).label;
        const scoreEl = h('span', 'fp-stat-score', `${fa(v)} / ${fa(maxVal)}`);
        scoreEl.style.color = it.color;
        stats.appendChild(scoreEl);
        stats.appendChild(h('span', 'badge b-info', `${fa(pct)}٪`));
        stats.appendChild(h('span', 'badge b-muted', band));
      } else if (series.length >= 2) {
        series.forEach((s, sIdx) => {
          const v = Number(s.values[idx]) || 0;
          const pill = h('span', 'fp-stat-series');
          const d = h('span', 'legend-dot');
          d.style.background = seriesStroke(s, sIdx, pal);
          pill.appendChild(d);
          pill.appendChild(h('span', '', `${s.name}: `));
          pill.appendChild(h('strong', '', fa(v)));
          stats.appendChild(pill);
        });
        const diff = Math.abs((Number(series[0].values[idx]) || 0) - (Number(series[1].values[idx]) || 0));
        stats.appendChild(h('span', `badge ${diff >= 10 ? 'b-danger' : (diff >= 6 ? 'b-warn' : 'b-ok')}`, `Δ = ${fa(diff)}`));
      }
      if (pinnedIdx !== null) {
        const clr = h('button', 'fp-jump-btn', 'بستن ×');
        clr.type = 'button';
        clr.addEventListener('click', () => { pinnedIdx = null; setActive(null); });
        stats.appendChild(clr);
      }
      readout.appendChild(stats);
    }

    function drawCallouts(idx) {
      calloutLayer.innerHTML = '';
      if (idx === null) return;
      const cx = xOf(idx);

      function addPill(px, py, text, bg, alignCenter = true) {
        const w = Math.max(54, text.length * 7.6 + 18);
        const hgt = 24;
        let rx = alignCenter ? px - w / 2 : px;
        rx = Math.max(padL - 4, Math.min(W - w - 4, rx));
        const ry = Math.max(4, Math.min(padT + plotH - hgt - 2, py));
        const g = el('g', { class: 'fp-callout' });
        g.appendChild(el('rect', {
          x: rx.toFixed(1), y: ry.toFixed(1), width: w.toFixed(1), height: hgt, rx: 12,
          fill: bg, stroke: pal.dotStroke, 'stroke-width': 2,
        }));
        g.appendChild(el('text', {
          x: (rx + w / 2).toFixed(1), y: (ry + 16).toFixed(1),
          'text-anchor': 'middle', fill: '#ffffff', 'font-size': 11.5, 'font-weight': 900,
        }, text));
        calloutLayer.appendChild(g);
      }

      if (series.length === 1) {
        const v = Number(series[0].values[idx]) || 0;
        const cy = yOf(v);
        const placeAbove = v < 28;
        const py = placeAbove ? cy - 38 : cy + 16;
        addPill(cx, py, `${fa(v)} / ${fa(maxVal)}`, seriesStroke(series[0], 0, pal));
      } else if (series.length === 2) {
        const v0 = Number(series[0].values[idx]) || 0;
        const v1 = Number(series[1].values[idx]) || 0;
        const y0 = yOf(v0);
        const y1 = yOf(v1);
        const highIdx = v0 >= v1 ? 0 : 1;
        const lowIdx = 1 - highIdx;
        const highV = highIdx === 0 ? v0 : v1;
        const lowV = lowIdx === 0 ? v0 : v1;
        const highY = Math.min(y0, y1);
        const lowY = Math.max(y0, y1);
        addPill(cx, highY <= padT + 30 ? highY + 14 : highY - 38, fa(highV), seriesStroke(series[highIdx], highIdx, pal));
        if (Math.abs(lowY - highY) >= 24) {
          addPill(cx, lowY + 14, fa(lowV), seriesStroke(series[lowIdx], lowIdx, pal));
        } else {
          addPill(cx + (cx > W - padR - 70 ? -48 : 48), lowY - 12, fa(lowV), seriesStroke(series[lowIdx], lowIdx, pal));
        }
        const diff = Math.abs(v0 - v1);
        if (diff > 0) {
          const midY = (y0 + y1) / 2 - 11;
          const badgeColor = diff >= 10 ? pal.danger : (diff >= 6 ? pal.warn : pal.ok);
          const sideX = cx > W - padR - 90 ? cx - 64 : cx + 16;
          if (Math.abs(y0 - y1) >= 28) addPill(sideX, midY, `Δ${fa(diff)}`, badgeColor, false);
        }
      }
    }

    function setActive(idx, ev = null, showPop = false) {
      activeIdx = idx;
      const has = idx !== null && idx !== undefined;

      if (has) {
        const it = items[idx];
        const cx = xOf(idx);
        activeBand.setAttribute('x', (cx - slotW / 2).toFixed(1));
        activeBand.setAttribute('fill', it.softBg);
        activeBand.setAttribute('opacity', '1');
        crosshair.setAttribute('x1', cx.toFixed(1));
        crosshair.setAttribute('x2', cx.toFixed(1));
        crosshair.setAttribute('stroke', it.color);
        crosshair.setAttribute('opacity', '0.9');
        linePaths.forEach((p) => p.setAttribute('stroke-opacity', '0.78'));
      } else {
        activeBand.setAttribute('opacity', '0');
        crosshair.setAttribute('opacity', '0');
        linePaths.forEach((p) => p.setAttribute('stroke-opacity', '1'));
      }

      for (let i = 0; i < n; i++) {
        const isAct = has && i === idx;
        dotsByIndex[i].forEach((dot) => {
          dot.setAttribute('r', isAct ? '8.5' : '4.8');
          dot.setAttribute('stroke-width', isAct ? '3' : '1.8');
          dot.setAttribute('opacity', has && !isAct ? '0.4' : '1');
        });
        halosByIndex[i].forEach((halo) => {
          halo.setAttribute('opacity', isAct ? '0.24' : '0');
        });
        if (gapLines[i]) {
          const v1 = Number(series[0].values[i]) || 0;
          const v2 = Number(series[1].values[i]) || 0;
          const diff = Math.abs(v1 - v2);
          gapLines[i].setAttribute('opacity', isAct ? '1' : (diff >= 6 ? (has ? '0.45' : '1') : '0'));
        }
        codePills[i].setAttribute('opacity', isAct ? '1' : '0');
        codeTexts[i].setAttribute('fill', isAct ? '#ffffff' : items[i].color);
        codeTexts[i].setAttribute('opacity', has && !isAct ? '0.52' : '1');
        nameTexts[i].setAttribute('fill', isAct ? items[i].color : pal.soft);
        nameTexts[i].setAttribute('font-weight', isAct ? '900' : '600');
        nameTexts[i].setAttribute('font-size', isAct ? '11.4' : '10.6');
        nameTexts[i].setAttribute('opacity', has && !isAct ? '0.5' : '1');
      }

      drawCallouts(has ? idx : null);
      updateReadout(has ? idx : null);

      if (has && ev && typeof ev.clientX === 'number') {
        const tipOpts = { gapX: series.length === 2 ? 78 : 54, preferLeft: idx >= Math.floor(n * 0.62) };
        showRichTip(ev, buildTipSpec(idx), tipOpts);
      } else if (!has && !showPop) {
        hideTip();
      }
    }

    // لایه نواحی تعاملی تمام‌ستون (هاور، کلیک/پین، لمس، و فوکوس صفحه‌کلید روی نقطه یا نام!)
    const hitGroup = el('g', { class: 'fp-hit-layer' });
    const hitNodes = [];
    items.forEach((it, i) => {
      const cx = xOf(i);
      const valSummary = series.map((s) => `${s.name}: ${fa(Number(s.values[i]) || 0)}`).join('، ');
      const rect = el('rect', {
        x: (cx - slotW / 2).toFixed(1),
        y: padT,
        width: slotW.toFixed(1),
        height: (H - padT - 4).toFixed(1),
        fill: 'transparent',
        tabindex: '0',
        role: 'button',
        class: 'fp-hit-col',
        'aria-label': `${it.code} ${it.fullName} — ${valSummary} از ${fa(maxVal)}`,
      });
      rect.appendChild(el('title', {}, `${it.code} · ${it.fullName}: ${valSummary} / ${fa(maxVal)}`));

      rect.addEventListener('mouseenter', (ev) => setActive(i, ev));
      rect.addEventListener('mousemove', (ev) => {
        const tipOpts = { gapX: series.length === 2 ? 78 : 54, preferLeft: i >= Math.floor(n * 0.62) };
        if (activeIdx === i) moveTip(ev, tipOpts);
        else setActive(i, ev);
      });
      rect.addEventListener('mouseleave', () => {
        hideTip();
        setActive(pinnedIdx);
      });
      rect.addEventListener('focus', () => setActive(i));
      rect.addEventListener('blur', () => {
        hideTip();
        setActive(pinnedIdx);
      });
      rect.addEventListener('click', () => {
        pinnedIdx = pinnedIdx === i ? null : i;
        setActive(pinnedIdx !== null ? pinnedIdx : i);
      });
      rect.addEventListener('keydown', (ev) => {
        if (ev.key === 'ArrowRight' && i < n - 1) {
          ev.preventDefault();
          hitNodes[i + 1].focus();
        } else if (ev.key === 'ArrowLeft' && i > 0) {
          ev.preventDefault();
          hitNodes[i - 1].focus();
        } else if (ev.key === 'Escape') {
          pinnedIdx = null;
          setActive(null);
          rect.blur();
        } else if (ev.key === 'Enter' || ev.key === ' ') {
          ev.preventDefault();
          pinnedIdx = pinnedIdx === i ? null : i;
          setActive(pinnedIdx !== null ? pinnedIdx : i);
        }
      });

      hitNodes.push(rect);
      hitGroup.appendChild(rect);
    });
    svg.appendChild(hitGroup);

    // راه‌اندازی حالت اولیه نوار وضعیت
    updateReadout(null);

    svgWrap.appendChild(svg);
    container.innerHTML = '';
    container.appendChild(readout);
    container.appendChild(svgWrap);
    const legItems = series.map((s, sIdx) => ({ color: seriesStroke(s, sIdx, pal), label: s.name }));
    if (series.length === 2) legItems.push({ color: pal.danger, label: 'شکاف زیاد (Δ ≥ ۱۰)' });
    container.appendChild(makeLegend(legItems));
  }

  // ۴. نمودار میله‌ای
  function renderBarChart(container, cfg) {
    const pal = palette();
    const items = cfg.items || [];
    if (!items.length) return;
    const W = cfg.width || 560;
    const H = cfg.height || 240;
    const padL = 40;
    const padR = 16;
    const padT = 26;
    const padB = 56;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const maxVal = cfg.max || Math.max(1, ...items.map((x) => Number(x.value) || 0));
    const slotW = plotW / items.length;
    const barW = Math.min(52, slotW * 0.6);

    const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: 'img', 'aria-label': cfg.title || 'نمودار میله‌ای' });

    [0, 0.25, 0.5, 0.75, 1].forEach((f) => {
      const gy = padT + plotH - f * plotH;
      svg.appendChild(el('line', { x1: padL, y1: gy, x2: padL + plotW, y2: gy, stroke: f === 0 ? pal.gridStrong : pal.grid, 'stroke-width': f === 0 ? 1.2 : 1 }));
    });

    items.forEach((it, i) => {
      const val = Number(it.value) || 0;
      const bh = (Math.max(0, Math.min(maxVal, val)) / maxVal) * plotH;
      const bx = padL + i * slotW + (slotW - barW) / 2;
      const by = padT + plotH - bh;
      const rect = el('rect', {
        x: bx.toFixed(1), y: by.toFixed(1), width: barW.toFixed(1), height: Math.max(2, bh).toFixed(1),
        rx: 6, fill: it.color || pal.accent,
      });
      bindTip(rect, `${it.label}: ${fa(val)}`);
      svg.appendChild(rect);
      svg.appendChild(el('text', { x: (bx + barW / 2).toFixed(1), y: (by - 7).toFixed(1), 'text-anchor': 'middle', fill: pal.ink, 'font-size': 11.5, 'font-weight': 800 }, fa(val)));
      svg.appendChild(el('text', { x: (bx + barW / 2).toFixed(1), y: padT + plotH + 22, 'text-anchor': 'middle', fill: pal.soft, 'font-size': 10.6 }, it.label));
    });

    container.innerHTML = '';
    container.appendChild(svg);
  }

  // ۵. نمودار هم‌خوانی زوجین (HTML/CSS تمیز بدون clipping در RTL!)
  function renderHarmonyChart(container, cfg) {
    const pal = palette();
    const items = cfg.domains || [];
    const colorOf = (s) => (s === 'aligned' ? pal.ok : s === 'complement' ? pal.info : s === 'gap' ? pal.warn : pal.danger);
    const wrap = h('div', 'harmony-bars');
    items.forEach((d) => {
      const domColor = pal.domains[d.code] || colorOf(d.status);
      const row = h('div', 'harmony-row');
      const top = h('div', 'harmony-row-head');
      const left = h('span');
      const dot = h('span', 'legend-dot');
      dot.style.background = domColor;
      left.appendChild(dot);
      left.appendChild(h('strong', '', `${d.name} (${d.code})`));
      const right = h('span', 'harmony-row-val');
      right.appendChild(h('span', 'muted', `اختلاف ${fa(d.absDiff)} · `));
      const pct = h('strong', '', `${fa(d.harmony)}٪`);
      pct.style.color = colorOf(d.status);
      right.appendChild(pct);
      top.appendChild(left);
      top.appendChild(right);

      const track = h('div', 'harmony-track');
      const fill = h('span', 'harmony-fill');
      fill.style.width = `${Math.max(4, Math.min(100, d.harmony))}%`;
      fill.style.background = colorOf(d.status);
      bindTip(fill, `${d.name}: هم‌خوانی ${fa(d.harmony)}٪ — اختلاف ${fa(d.absDiff)} امتیاز — ${d.statusLabel}`);
      track.appendChild(fill);

      const sub = h('div', 'harmony-row-sub', d.statusLabel);
      row.appendChild(top);
      row.appendChild(track);
      row.appendChild(sub);
      wrap.appendChild(row);
    });
    container.innerHTML = '';
    container.appendChild(wrap);
    container.appendChild(makeLegend([
      { color: pal.ok, label: 'هم‌خوانی خوب' },
      { color: pal.info, label: 'تکمیل‌کننده' },
      { color: pal.warn, label: 'تفاوت قابل‌توجه' },
      { color: pal.danger, label: 'ریسک نیازمند گفت‌وگو' },
    ]));
  }

  // ۶. نمودار دمبل دقیق فاصله ۵ عامل زوجین (Couples Domain Dumbbell Gap Chart)
  function renderDomainDumbbell(container, cfg) {
    const pal = palette();
    const domains = cfg.domains || [];
    const p1Name = cfg.p1Name || 'نفر اول';
    const p2Name = cfg.p2Name || 'نفر دوم';
    const bridgeColor = (s) => (s === 'aligned' ? pal.ok : s === 'complement' ? pal.info : s === 'gap' ? pal.warn : pal.danger);
    const wrap = h('div', 'dumbbell-list');

    domains.forEach((d) => {
      const domColor = pal.domains[d.code] || pal.accent;
      const max = d.maxScore || 192;
      const x1 = Math.max(0, Math.min(100, (d.p1Score / max) * 100));
      const x2 = Math.max(0, Math.min(100, (d.p2Score / max) * 100));
      const lo = Math.min(x1, x2);
      const span = Math.max(0.8, Math.abs(x1 - x2));
      const mid = (x1 + x2) / 2;

      const row = h('div', 'dumbbell-row');
      const head = h('div', 'dumbbell-head');
      const nameWrap = h('div', 'dumbbell-title');
      const chip = h('span', 'range-code-chip', d.code);
      chip.style.background = domColor;
      nameWrap.appendChild(chip);
      nameWrap.appendChild(h('strong', '', d.name));
      head.appendChild(nameWrap);

      const deltaBadge = h('span', `badge ${d.status === 'aligned' ? 'b-ok' : (d.status === 'complement' ? 'b-info' : (d.status === 'gap' ? 'b-warn' : 'b-danger'))}`);
      const deltaNum = h('span', 'ltr', `Δ = ${fa(d.absDiff)}`);
      deltaBadge.appendChild(deltaNum);
      deltaBadge.appendChild(document.createTextNode(` · ${d.statusLabel}`));
      head.appendChild(deltaBadge);
      row.appendChild(head);

      const track = h('div', 'dumbbell-track');
      track.setAttribute('dir', 'ltr');

      // خط راهنمای میانه ۹۶
      const midLine = h('span', 'dumbbell-midline');
      track.appendChild(midLine);

      // پل فاصله بین دو نفر
      const bridge = h('span', 'dumbbell-bridge');
      bridge.style.left = `${lo.toFixed(2)}%`;
      bridge.style.width = `${span.toFixed(2)}%`;
      bridge.style.background = bridgeColor(d.status);
      bindTip(bridge, `${d.name}: ${p1Name} (${fa(d.p1Score)}) و ${p2Name} (${fa(d.p2Score)}) — اختلاف دقیق: ${fa(d.absDiff)} امتیاز`);
      track.appendChild(bridge);

      // برچسب عددی اختلاف روی پل
      if (d.absDiff > 0) {
        const lbl = h('span', 'dumbbell-delta', `Δ${fa(d.absDiff)}`);
        lbl.style.left = `${Math.max(8, Math.min(92, mid)).toFixed(2)}%`;
        lbl.style.color = bridgeColor(d.status);
        track.appendChild(lbl);
      }

      const dot1 = h('span', 'dumbbell-dot p1');
      dot1.style.left = `${x1.toFixed(2)}%`;
      bindTip(dot1, `${p1Name} · ${d.name}: ${fa(d.p1Score)} از ${fa(max)} (${d.p1Band})`);
      track.appendChild(dot1);

      const dot2 = h('span', 'dumbbell-dot p2');
      dot2.style.left = `${x2.toFixed(2)}%`;
      bindTip(dot2, `${p2Name} · ${d.name}: ${fa(d.p2Score)} از ${fa(max)} (${d.p2Band})`);
      track.appendChild(dot2);

      row.appendChild(track);

      const foot = h('div', 'dumbbell-foot');
      foot.appendChild(h('span', 'p1-text', `${p1Name}: ${fa(d.p1Score)} (${d.p1Band})`));
      foot.appendChild(h('span', 'muted', d.higher === 'tie' ? 'نمره کاملاً برابر' : `${d.higher === 'p1' ? p1Name : p2Name} ${fa(d.absDiff)} امتیاز بالاتر`));
      foot.appendChild(h('span', 'p2-text', `${p2Name}: ${fa(d.p2Score)} (${d.p2Band})`));
      row.appendChild(foot);

      wrap.appendChild(row);
    });

    const axis = h('div', 'dumbbell-axis');
    axis.setAttribute('dir', 'ltr');
    ['۰', '۴۸', '۹۶ (میانه)', '۱۴۴', '۱۹۲'].forEach((t) => axis.appendChild(h('span', '', t)));
    wrap.appendChild(axis);

    container.innerHTML = '';
    container.appendChild(wrap);
    container.appendChild(makeLegend([
      { color: pal.accent, label: p1Name },
      { color: pal.p2, label: p2Name },
      { color: pal.warn, label: 'تفاوت قابل‌توجه' },
      { color: pal.danger, label: 'ریسک / شکاف مهم' },
    ]));
  }

  // ۷. نمودار دقیق گپ ۳۰ خرده‌مقیاس (واگرا / لالی‌پاپ با قابلیت مرتب‌سازی پویا)
  function renderFacetGapChart(container, cfg) {
    const facets = (cfg.facets || []).slice();
    const p1Name = cfg.p1Name || 'نفر اول';
    const p2Name = cfg.p2Name || 'نفر دوم';
    const sortMode = container.getAttribute('data-sort') || 'gap';
    const domainFilter = container.getAttribute('data-domain') || 'all';

    let list = domainFilter === 'all' ? facets : facets.filter((f) => f.domain === domainFilter);
    if (sortMode === 'gap') list.sort((a, b) => b.absDiff - a.absDiff || a.code.localeCompare(b.code));

    const maxGap = Math.max(12, ...facets.map((f) => Math.abs(Number(f.signedDiff) || 0)));
    const wrap = h('div', 'gap-lollipop-list');

    if (!list.length) {
      wrap.appendChild(h('p', 'muted', 'موردی در این فیلتر وجود ندارد.'));
    } else {
      const header = h('div', 'gap-lollipop-header');
      header.appendChild(h('span', 'gap-hdr-label muted', 'خرده‌مقیاس'));
      const hdrAxis = h('div', 'gap-hdr-axis');
      hdrAxis.setAttribute('dir', 'ltr');
      const leftSide = h('span', 'gap-dir p2-text');
      const leftArrow = h('span', '', '←');
      leftArrow.setAttribute('dir', 'ltr');
      leftSide.appendChild(leftArrow);
      leftSide.appendChild(document.createTextNode(` ${p2Name} بالاتر`));
      const rightSide = h('span', 'gap-dir p1-text');
      rightSide.appendChild(document.createTextNode(`${p1Name} بالاتر `));
      const rightArrow = h('span', '', '→');
      rightArrow.setAttribute('dir', 'ltr');
      rightSide.appendChild(rightArrow);
      hdrAxis.appendChild(leftSide);
      const midLbl = h('span', 'muted', '۰ (برابر)');
      midLbl.setAttribute('dir', 'rtl');
      hdrAxis.appendChild(midLbl);
      hdrAxis.appendChild(rightSide);
      header.appendChild(hdrAxis);
      const hdrMeta = h('span', 'gap-hdr-meta muted', 'نمره / Δ');
      header.appendChild(hdrMeta);
      wrap.appendChild(header);

      list.forEach((f) => {
        const diff = Number(f.signedDiff) || 0;
        const abs = Math.abs(diff);
        const wPct = (abs / maxGap) * 48; // تا ۴۸٪ از هر سمت
        const row = h('div', `gap-row${abs >= 10 ? ' is-critical' : (abs >= 6 ? ' is-moderate' : '')}`);

        const label = h('div', 'gap-label');
        const cTag = h('span', 'gap-code', f.code);
        const pal = palette();
        cTag.style.color = pal.domains[f.domain] || pal.muted;
        label.appendChild(cTag);
        label.appendChild(h('span', 'gap-name', f.short));
        row.appendChild(label);

        const track = h('div', 'gap-track');
        track.setAttribute('dir', 'ltr');
        // خط مرکز (اختلاف صفر)
        track.appendChild(h('span', 'gap-zero'));
        // خط آستانه بحرانی (Δ=10) در هر دو سمت
        if (10 <= maxGap) {
          const thr = (10 / maxGap) * 48;
          const tl = h('span', 'gap-thr');
          tl.style.left = `${(50 - thr).toFixed(2)}%`;
          const tr = h('span', 'gap-thr');
          tr.style.left = `${(50 + thr).toFixed(2)}%`;
          track.appendChild(tl);
          track.appendChild(tr);
        }

        const bar = h('span', `gap-bar ${diff >= 0 ? 'p1' : 'p2'}`);
        if (diff >= 0) {
          bar.style.left = '50%';
          bar.style.width = `${Math.max(0.8, wPct).toFixed(2)}%`;
        } else {
          bar.style.left = `${(50 - wPct).toFixed(2)}%`;
          bar.style.width = `${Math.max(0.8, wPct).toFixed(2)}%`;
        }
        const dot = h('span', `gap-dot ${diff === 0 ? 'tie' : (diff > 0 ? 'p1' : 'p2')}`);
        dot.style.left = `${(diff >= 0 ? 50 + wPct : 50 - wPct).toFixed(2)}%`;
        const tipText = `${f.name} (${f.code}) — ${p1Name}: ${fa(f.p1Score)} (${f.p1Band}) | ${p2Name}: ${fa(f.p2Score)} (${f.p2Band}) | اختلاف Δ=${fa(abs)}${diff === 0 ? ' (برابر)' : (diff > 0 ? ` (${p1Name} بالاتر)` : ` (${p2Name} بالاتر)`)}`;
        bindTip(row, tipText);
        if (abs > 0) track.appendChild(bar);
        track.appendChild(dot);
        row.appendChild(track);

        const scoreCell = h('div', 'gap-meta');
        const deltaSpan = h('span', `badge ${abs >= 10 ? 'b-danger' : (abs >= 6 ? 'b-warn' : 'b-ok')}`, `Δ ${fa(abs)}`);
        deltaSpan.setAttribute('dir', 'ltr');
        scoreCell.appendChild(h('small', 'muted', `${fa(f.p1Score)} / ${fa(f.p2Score)}`));
        scoreCell.appendChild(deltaSpan);
        row.appendChild(scoreCell);

        wrap.appendChild(row);
      });
    }

    container.innerHTML = '';
    container.appendChild(wrap);
  }

  // ۸. نمودارهای کوچک ۶ خرده‌مقیاس درون هر عامل (بدون innerHTML — امن در برابر XSS)
  function renderFacetMini(container, cfg) {
    const pal = palette();
    const facets = cfg.facets || [];
    const domCode = cfg.domain || (facets[0] && facets[0].code ? facets[0].code[0] : '');
    const color = pal.domains[domCode] || cfg.color || pal.accent;
    const wrap = h('div', 'mini-bars');
    facets.forEach((f) => {
      const row = h('div', 'mini-bar-row');
      const head = h('div', 'mini-bar-head');
      const labelSpan = h('span');
      labelSpan.appendChild(document.createTextNode(`${f.short} `));
      labelSpan.appendChild(h('small', 'muted', `(${f.code})`));
      head.appendChild(labelSpan);
      head.appendChild(h('strong', '', `${fa(f.score)} / ۳۲`));
      const track = h('div', 'mini-bar-track');
      const fill = h('span');
      fill.style.width = `${Math.max(3, Math.round((f.score / 32) * 100))}%`;
      fill.style.background = color;
      track.appendChild(fill);
      bindTip(row, `${f.short} (${f.code}): ${fa(f.score)} از ۳۲`);
      row.appendChild(head);
      row.appendChild(track);
      wrap.appendChild(row);
    });
    container.innerHTML = '';
    container.appendChild(wrap);
  }

  // نمودار روند فعالیت ۱۴ روز گذشته (میله‌های دوتایی دعوت جدید / تکمیل‌شده با Tooltip غنی)
  function renderDashTrend(container, cfg) {
    const days = Array.isArray(cfg.days) ? cfg.days : [];
    const pal = palette();
    const issuedColor = pal.gridStrong;
    const doneColor = pal.accent;
    const W = 640;
    const H = 220;
    const padL = 34;
    const padR = 14;
    const padT = 18;
    const padB = 34;
    const innerW = W - padL - padR;
    const innerH = H - padT - padB;
    const maxVal = Math.max(4, ...days.map((d) => Math.max(Number(d.issued) || 0, Number(d.completed) || 0)));
    const tickStep = maxVal <= 4 ? 1 : Math.ceil(maxVal / 4);
    const yMax = tickStep * 4;

    const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, class: 'dash-trend-svg', role: 'img', 'aria-label': 'روند ۱۴ روز گذشته آزمون‌ها' });
    svg.style.direction = 'ltr';

    for (let t = 0; t <= yMax; t += tickStep) {
      const y = padT + innerH - (t / yMax) * innerH;
      svg.appendChild(el('line', {
        x1: padL, x2: W - padR, y1: y, y2: y,
        stroke: t === 0 ? pal.gridStrong : pal.grid,
        'stroke-width': 1,
        'stroke-dasharray': t === 0 ? '' : '3 3',
      }));
      svg.appendChild(el('text', {
        x: padL - 8, y: y + 4,
        'text-anchor': 'end', fill: pal.muted, 'font-size': 10.5,
      }, fa(t)));
    }

    const count = Math.max(1, days.length);
    const slotW = innerW / count;
    const barW = Math.min(13, Math.max(7, slotW * 0.28));
    const pairGap = 3;

    days.forEach((d, idx) => {
      const issued = Number(d.issued) || 0;
      const completed = Number(d.completed) || 0;
      const cx = padL + idx * slotW + slotW / 2;

      const hoverBand = el('rect', {
        x: padL + idx * slotW + 1, y: padT, width: slotW - 2, height: innerH,
        rx: 5, fill: pal.accent, opacity: 0,
      });
      svg.appendChild(hoverBand);

      const hIssued = issued > 0 ? Math.max(4, (issued / yMax) * innerH) : 0;
      const hDone = completed > 0 ? Math.max(4, (completed / yMax) * innerH) : 0;

      if (hIssued > 0) {
        svg.appendChild(el('rect', {
          x: cx - pairGap / 2 - barW,
          y: padT + innerH - hIssued,
          width: barW, height: hIssued, rx: 3,
          fill: issuedColor,
        }));
      } else {
        svg.appendChild(el('rect', {
          x: cx - pairGap / 2 - barW, y: padT + innerH - 2,
          width: barW, height: 2, rx: 1, fill: pal.grid,
        }));
      }

      if (hDone > 0) {
        svg.appendChild(el('rect', {
          x: cx + pairGap / 2,
          y: padT + innerH - hDone,
          width: barW, height: hDone, rx: 3,
          fill: doneColor,
        }));
      } else {
        svg.appendChild(el('rect', {
          x: cx + pairGap / 2, y: padT + innerH - 2,
          width: barW, height: 2, rx: 1, fill: pal.grid,
        }));
      }

      const showTick = idx === days.length - 1 || idx % 2 === 1;
      if (showTick) {
        const lbl = el('text', {
          x: cx, y: H - 11,
          'text-anchor': 'middle',
          fill: d.isToday ? pal.ink : pal.muted,
          'font-size': 10,
          'font-weight': d.isToday ? 700 : 500,
        }, d.isToday ? 'امروز' : d.label);
        lbl.style.direction = 'rtl';
        svg.appendChild(lbl);
      }

      const hit = el('rect', {
        x: padL + idx * slotW, y: padT, width: slotW, height: innerH + 22,
        fill: 'transparent',
      });
      hit.style.cursor = 'pointer';
      hit.addEventListener('mouseenter', (ev) => {
        hoverBand.setAttribute('opacity', '0.07');
        showRichTip(ev, {
          color: doneColor,
          title: d.isToday ? `${d.label} (امروز)` : d.label,
          rows: [
            { label: 'دعوت جدید', value: `${fa(issued)} لینک`, color: issuedColor },
            { label: 'تکمیل‌شده', value: `${fa(completed)} آزمون`, color: doneColor },
          ],
        });
      });
      hit.addEventListener('mousemove', moveTip);
      hit.addEventListener('mouseleave', () => {
        hoverBand.setAttribute('opacity', '0');
        hideTip();
      });
      svg.appendChild(hit);
    });

    container.innerHTML = '';
    container.appendChild(svg);
  }

  // نمودار حلقه‌ای (Donut) زنده برای توزیع اعتبار بالینی یا وضعیت عملیاتی
  function renderDashDonut(container, cfg) {
    const pal = palette();
    const toneMap = {
      ok: pal.ok,
      warn: pal.warn,
      danger: pal.danger,
      info: pal.info,
      accent: pal.accent,
      muted: pal.gridStrong,
    };
    const items = (Array.isArray(cfg.items) ? cfg.items : []).map((it) => ({
      ...it,
      value: Number(it.value) || 0,
      color: toneMap[it.tone] || pal.accent,
    }));
    const total = items.reduce((s, it) => s + it.value, 0);

    const wrap = h('div', 'dash-donut-wrap');
    const size = 180;
    const cx = size / 2;
    const cy = size / 2;
    const r = 66;
    const strokeW = 18;
    const circ = 2 * Math.PI * r;
    const svg = el('svg', { viewBox: `0 0 ${size} ${size}`, class: 'dash-donut-svg', role: 'img', 'aria-label': cfg.centerLabel || 'توزیع' });
    svg.appendChild(el('circle', {
      cx, cy, r, fill: 'none', stroke: pal.grid, 'stroke-width': strokeW,
    }));

    if (total > 0) {
      const nonZero = items.filter((it) => it.value > 0);
      const gapLen = nonZero.length > 1 ? 3 : 0;
      let offset = 0;
      nonZero.forEach((it) => {
        const rawLen = (it.value / total) * circ;
        const dashLen = Math.max(2, rawLen - gapLen);
        const seg = el('circle', {
          cx, cy, r, fill: 'none',
          stroke: it.color,
          'stroke-width': strokeW,
          'stroke-dasharray': `${dashLen.toFixed(2)} ${(circ - dashLen).toFixed(2)}`,
          'stroke-dashoffset': (-offset).toFixed(2),
          transform: `rotate(-90 ${cx} ${cy})`,
          class: 'dash-donut-seg',
        });
        seg.style.cursor = 'pointer';
        seg.style.transition = 'stroke-width 140ms ease, opacity 140ms ease';
        const pct = Math.round((it.value / total) * 100);
        seg.addEventListener('mouseenter', (ev) => {
          seg.setAttribute('stroke-width', String(strokeW + 3));
          showRichTip(ev, {
            color: it.color,
            title: it.label,
            rows: [
              { label: 'تعداد', value: `${fa(it.value)} آزمون` },
              { label: 'سهم از کل', value: `${fa(pct)}٪` },
            ],
          });
        });
        seg.addEventListener('mousemove', moveTip);
        seg.addEventListener('mouseleave', () => {
          seg.setAttribute('stroke-width', String(strokeW));
          hideTip();
        });
        svg.appendChild(seg);
        offset += rawLen;
      });
    }

    const centerVal = total > 0 ? (cfg.centerValue || fa(total)) : '۰';
    const centerLbl = total > 0 ? (cfg.centerLabel || 'آزمون') : 'بدون داده';
    svg.appendChild(el('text', {
      x: cx, y: cy - 2, 'text-anchor': 'middle',
      fill: pal.ink, 'font-size': 26, 'font-weight': 800,
    }, centerVal));
    svg.appendChild(el('text', {
      x: cx, y: cy + 20, 'text-anchor': 'middle',
      fill: pal.muted, 'font-size': 11.5, 'font-weight': 600,
    }, centerLbl));

    const legend = h('div', 'dash-donut-legend');
    items.forEach((it) => {
      const pct = total ? Math.round((it.value / total) * 100) : 0;
      const row = h(it.href ? 'a' : 'div', 'dash-donut-row');
      if (it.href) row.setAttribute('href', it.href);
      const lhs = h('div', 'dash-donut-lhs');
      const dot = h('span', 'dash-donut-dot');
      dot.style.background = it.color;
      lhs.appendChild(dot);
      lhs.appendChild(h('span', 'dash-donut-lbl', it.label));
      const rhs = h('div', 'dash-donut-rhs');
      rhs.appendChild(h('strong', '', fa(it.value)));
      rhs.appendChild(h('span', 'muted', `(${fa(pct)}٪)`));
      row.appendChild(lhs);
      row.appendChild(rhs);
      legend.appendChild(row);
    });

    wrap.appendChild(svg);
    wrap.appendChild(legend);
    container.innerHTML = '';
    container.appendChild(wrap);
  }

  function renderNode(node) {
    const kind = node.getAttribute('data-chart');
    const raw = node.getAttribute('data-config');
    if (!raw) return;
    let cfg;
    try { cfg = JSON.parse(raw); } catch (_) { return; }
    if (kind === 'radar') renderRadar(node, cfg);
    else if (kind === 'domain-ranges') renderDomainRanges(node, cfg);
    else if (kind === 'facet-profile') renderFacetProfile(node, cfg);
    else if (kind === 'bar') renderBarChart(node, cfg);
    else if (kind === 'harmony') renderHarmonyChart(node, cfg);
    else if (kind === 'domain-dumbbell') renderDomainDumbbell(node, cfg);
    else if (kind === 'facet-gaps') renderFacetGapChart(node, cfg);
    else if (kind === 'facet-mini') renderFacetMini(node, cfg);
    else if (kind === 'dash-trend') renderDashTrend(node, cfg);
    else if (kind === 'dash-donut') renderDashDonut(node, cfg);
  }

  function hydrate() {
    document.querySelectorAll('[data-chart]').forEach(renderNode);
  }

  // کنترل‌های مرتب‌سازی و فیلتر روی نمودار گپ‌های زوجین
  document.addEventListener('click', (e) => {
    const sortBtn = e.target.closest('[data-gap-sort]');
    if (sortBtn) {
      const target = document.querySelector(sortBtn.getAttribute('data-target') || '#facet-gap-chart');
      if (!target) return;
      target.setAttribute('data-sort', sortBtn.getAttribute('data-gap-sort'));
      sortBtn.closest('.chip-group').querySelectorAll('[data-gap-sort]').forEach((b) => b.classList.toggle('is-active', b === sortBtn));
      renderNode(target);
      return;
    }
    const domBtn = e.target.closest('[data-gap-domain]');
    if (domBtn) {
      const target = document.querySelector(domBtn.getAttribute('data-target') || '#facet-gap-chart');
      if (!target) return;
      target.setAttribute('data-domain', domBtn.getAttribute('data-gap-domain'));
      domBtn.closest('.chip-group').querySelectorAll('[data-gap-domain]').forEach((b) => b.classList.toggle('is-active', b === domBtn));
      renderNode(target);
    }
  });

  window.rcRehydrateCharts = hydrate;

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', hydrate);
  else hydrate();
})();
