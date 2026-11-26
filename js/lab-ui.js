/*
 * Calibration Lab wiring for the PlainPage studio.
 *
 * Renders the fifth tab: the six document before/after comparator, the
 * five formula grade chart, the keyboard focusable per sentence complexity
 * strip, the rewrite leverage list, the digest stamped audited export bar
 * and the in page self test runner. Everything renders through textContent
 * and createElementNS, so pasted text is never treated as markup. If
 * js/lab.js or js/sha256.js is absent the tab hides itself and the rest of
 * the studio is untouched.
 */
(function () {
  'use strict';

  var PP = window.PlainPage;
  var labTab = document.getElementById('tab-lab');
  var labPanel = document.getElementById('panel-lab');
  if (!PP || !PP.lab || !PP.sha256 || !labTab || !labPanel) {
    if (labTab) labTab.hidden = true;
    if (labPanel) labPanel.hidden = true;
    return;
  }
  var L = PP.lab;
  var data = PP.data;
  var SVG_NS = 'http://www.w3.org/2000/svg';

  var $ = function (id) { return document.getElementById(id); };
  var input = $('input-text');
  var optSplit = $('opt-split');
  var optWords = $('opt-words');

  var els = {
    doc: $('lab-doc'),
    band: $('lab-band'),
    load: $('lab-load'),
    compare: $('lab-compare'),
    compareNote: $('lab-compare-note'),
    chart: $('lab-chart'),
    strip: $('lab-strip'),
    stripReadout: $('lab-strip-readout'),
    levers: $('lab-levers'),
    digest: $('lab-digest'),
    exportJson: $('lab-export-json'),
    exportCsv: $('lab-export-csv'),
    exportMd: $('lab-export-md'),
    copyLink: $('lab-copy-link'),
    verifyBtn: $('lab-verify-btn'),
    tamperBtn: $('lab-tamper-btn'),
    verifyText: $('lab-verify-text'),
    verifyOut: $('lab-verify-out'),
    hashOut: $('lab-hash-out'),
    selfTestBtn: $('lab-selftest-btn'),
    selfTestSummary: $('lab-selftest-summary'),
    selfTestOut: $('lab-selftest-out')
  };

  var FORMULAS = [
    ['re', 'Reading Ease'],
    ['fk', 'Flesch-Kincaid'],
    ['fog', 'Gunning Fog'],
    ['smog', 'SMOG'],
    ['dc', 'Dale-Chall']
  ];

  // The lab opens focused on the first benchmark document so the strip,
  // chart and levers have real material; a #pp= hash overrides this.
  var state = L.normalizeState({});
  state.d = 0;

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function svgEl(tag, attrs) {
    var node = document.createElementNS(SVG_NS, tag);
    if (attrs) {
      for (var k in attrs) {
        if (Object.prototype.hasOwnProperty.call(attrs, k)) node.setAttribute(k, attrs[k]);
      }
    }
    return node;
  }

  function clearChildren(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  function activeTabIndex() {
    var tabs = document.querySelectorAll('.tab');
    for (var i = 0; i < tabs.length; i++) {
      if (tabs[i].getAttribute('aria-selected') === 'true') return i;
    }
    return 0;
  }

  function currentState() {
    return L.normalizeState({
      d: state.d,
      b: state.b,
      s: optSplit && optSplit.checked ? 1 : 0,
      w: optWords && optWords.checked ? 1 : 0,
      t: activeTabIndex(),
      text: input ? input.value : ''
    });
  }

  /* ---------- comparator table ---------- */

  function arrowPair(before, after, digits) {
    var f = function (v) { return v === null || v === undefined ? '--' : Number(v).toFixed(digits); };
    return f(before) + ' \u2192 ' + f(after);
  }

  function renderCompare(cmp) {
    clearChildren(els.compare);
    var cap = el('caption', null, 'Before and after the bench, all five formulas, jargon against the starter list, and verdicts at ' + cmp.band.label + '.');
    els.compare.appendChild(cap);

    var thead = el('thead');
    var hr = el('tr');
    ['Document', 'RE grade', 'FK', 'Fog', 'SMOG', 'DC', 'Jargon', 'Passives', 'P90', 'Verdict', ''].forEach(function (h) {
      var th = el('th', h === 'Document' ? null : 'num', h);
      th.setAttribute('scope', 'col');
      hr.appendChild(th);
    });
    thead.appendChild(hr);
    els.compare.appendChild(thead);

    var tbody = el('tbody');
    cmp.rows.forEach(function (row, i) {
      var tr = el('tr', i === state.d ? 'focus-row' : null);
      var name = el('td');
      name.appendChild(el('span', 'doc-name', row.name));
      tr.appendChild(name);
      FORMULAS.forEach(function (f) {
        var k = f[0];
        var td = el('td', 'num');
        var drop = row.deltas[k];
        td.textContent = arrowPair(row.grades.before[k], row.grades.after[k], 1);
        if (drop !== null && drop < 0) td.classList.add('good');
        if (drop !== null && drop > 0) td.classList.add('bad');
        tr.appendChild(td);
      });
      var j = el('td', 'num', row.jargon.before + ' \u2192 ' + row.jargon.after);
      if (row.jargon.eliminated > 0) j.classList.add('good');
      tr.appendChild(j);
      var p = el('td', 'num', row.passives.before + ' \u2192 ' + row.passives.after);
      if (row.passives.after < row.passives.before) p.classList.add('good');
      tr.appendChild(p);
      tr.appendChild(el('td', 'num', row.p90.before + ' \u2192 ' + row.p90.after));
      var v = el('td', 'num', row.verdicts.before + '/' + row.verdicts.of + ' \u2192 ' + row.verdicts.after + '/' + row.verdicts.of);
      if (row.verdicts.after > row.verdicts.before) v.classList.add('good');
      tr.appendChild(v);
      var act = el('td', 'num');
      var btn = el('button', 'btn btn-quiet lab-load-row', i === L.LIVE_INDEX ? 'In editor' : 'Load');
      btn.setAttribute('type', 'button');
      btn.setAttribute('data-doc', String(i));
      act.appendChild(btn);
      tr.appendChild(act);
      tbody.appendChild(tr);
    });
    els.compare.appendChild(tbody);
  }

  /* ---------- five formula grade chart ---------- */

  function renderChart(row, band) {
    clearChildren(els.chart);
    var W = 640;
    var H = 250;
    var padL = 34;
    var padR = 12;
    var padT = 18;
    var padB = 42;
    var plotW = W - padL - padR;
    var plotH = H - padT - padB;

    var hi = Math.max(16, band.max + 2);
    FORMULAS.forEach(function (f) {
      [row.grades.before[f[0]], row.grades.after[f[0]]].forEach(function (v) {
        if (v !== null && v + 2 > hi) hi = Math.ceil(v + 2);
      });
    });
    var lo = 0;
    var yOf = function (g) { return padT + plotH * (1 - (g - lo) / (hi - lo)); };

    var svg = svgEl('svg', { viewBox: '0 0 ' + W + ' ' + H, role: 'img' });
    svg.setAttribute('aria-label', 'Grade level before and after rewriting for each of the five formulas, with the ' + band.label + ' target band shaded');

    // Target band region and the ceiling line at band.max.
    var bandTop = yOf(Math.min(band.max, hi));
    var bandBot = yOf(Math.max(band.min === null ? lo : band.min, lo));
    svg.appendChild(svgEl('rect', {
      x: padL, y: bandTop, width: plotW, height: Math.max(1, bandBot - bandTop),
      'class': 'lab-band-region'
    }));
    svg.appendChild(svgEl('line', {
      x1: padL, y1: bandTop, x2: padL + plotW, y2: bandTop,
      'class': 'lab-band-line'
    }));
    var bandLabel = svgEl('text', { x: padL + 6, y: bandTop + 14, 'class': 'lab-svg-note' });
    bandLabel.textContent = band.label;
    svg.appendChild(bandLabel);

    for (var tick = 0; tick <= hi; tick += 4) {
      var ty = yOf(tick);
      var tl = svgEl('text', { x: padL - 6, y: ty + 4, 'text-anchor': 'end', 'class': 'lab-svg-note' });
      tl.textContent = String(tick);
      svg.appendChild(tl);
      if (tick > 0) {
        svg.appendChild(svgEl('line', { x1: padL, y1: ty, x2: padL + plotW, y2: ty, 'class': 'lab-grid' }));
      }
    }

    var groupW = plotW / FORMULAS.length;
    FORMULAS.forEach(function (f, i) {
      var k = f[0];
      var cx = padL + groupW * i + groupW / 2;
      var bw = Math.min(26, groupW / 4);
      var b = row.grades.before[k];
      var a = row.grades.after[k];
      if (b !== null) {
        var bh = Math.max(0, Math.min(b, hi) - lo) / (hi - lo) * plotH;
        svg.appendChild(svgEl('rect', {
          x: cx - bw - 3, y: padT + plotH - bh, width: bw, height: bh,
          'class': 'lab-bar-before'
        }));
        var bt = svgEl('text', { x: cx - bw / 2 - 3, y: padT + plotH - bh - 5, 'text-anchor': 'middle', 'class': 'lab-svg-val' });
        bt.textContent = String(b);
        svg.appendChild(bt);
      }
      if (a !== null) {
        var ah = Math.max(0, Math.min(a, hi) - lo) / (hi - lo) * plotH;
        svg.appendChild(svgEl('rect', {
          x: cx + 3, y: padT + plotH - ah, width: bw, height: ah,
          'class': 'lab-bar-after'
        }));
        var at = svgEl('text', { x: cx + bw / 2 + 3, y: padT + plotH - ah - 5, 'text-anchor': 'middle', 'class': 'lab-svg-val lab-svg-after' });
        at.textContent = String(a);
        svg.appendChild(at);
      }
      var lab = svgEl('text', { x: cx, y: H - padB + 16, 'text-anchor': 'middle', 'class': 'lab-svg-name' });
      lab.textContent = f[1];
      var key = svgEl('text', { x: cx, y: H - padB + 30, 'text-anchor': 'middle', 'class': 'lab-svg-note' });
      key.textContent = row.deltas[k] === null ? 'needs text' : (row.deltas[k] < 0 ? 'down ' + Math.abs(row.deltas[k]) : row.deltas[k] === 0 ? 'no change' : 'up ' + row.deltas[k]);
      svg.appendChild(lab);
      svg.appendChild(key);
    });
    els.chart.appendChild(svg);

    var legend = el('p', 'stage-count', 'Ink bars before, copper bars after. Down is better.');
    els.chart.appendChild(legend);
  }

  /* ---------- per sentence complexity strip ---------- */

  function renderStrip(text, levers) {
    clearChildren(els.strip);
    var profiles = L.profileSentences(text);
    var MAX_BARS = 120;
    var shown = profiles.slice(0, MAX_BARS);
    var leverIdx = {};
    levers.forEach(function (lv) { leverIdx[lv.index] = true; });

    var W = 640;
    var H = 96;
    var padB = 4;
    var svg = svgEl('svg', { viewBox: '0 0 ' + W + ' ' + H, role: 'list' });
    svg.setAttribute('aria-label', 'One bar per sentence, height is its local grade level. Focus a bar to read the sentence.');
    var n = shown.length;
    if (!n) {
      var t = svgEl('text', { x: 8, y: 30, 'class': 'lab-svg-note' });
      t.textContent = 'No sentences to profile yet.';
      svg.appendChild(t);
      els.strip.appendChild(svg);
      return;
    }
    var slot = W / n;
    var bw = Math.max(2, Math.min(18, slot - 2));
    shown.forEach(function (p, i) {
      var g = p.fk === null ? 0 : Math.max(0, Math.min(16, p.fk));
      var h = Math.max(3, g / 16 * (H - padB - 18));
      var rect = svgEl('rect', {
        x: Math.round(i * slot + (slot - bw) / 2),
        y: H - padB - h,
        width: bw,
        height: h,
        tabindex: '0',
        role: 'listitem',
        'class': 'lab-strip-bar' + (leverIdx[p.index] ? ' lever' : '')
      });
      rect.setAttribute('aria-label', 'Sentence ' + (p.index + 1) + ', grade ' + (p.fk === null ? 'none' : p.fk) + ', ' + p.words + ' words');
      var title = svgEl('title');
      title.textContent = Array.from(p.text).length > 140 ? Array.from(p.text).slice(0, 137).join('') + '...' : p.text;
      rect.appendChild(title);
      (function (prof) {
        rect.addEventListener('focus', function () { stripReadout(prof); });
        rect.addEventListener('mouseenter', function () { stripReadout(prof); });
      })(p);
      svg.appendChild(rect);
    });
    els.strip.appendChild(svg);
    if (profiles.length > MAX_BARS) {
      els.strip.appendChild(el('p', 'stage-count', 'Showing the first ' + MAX_BARS + ' of ' + profiles.length + ' sentences.'));
    }
  }

  function stripReadout(p) {
    var bits = 'Sentence ' + (p.index + 1) + ', grade ' + (p.fk === null ? 'none' : p.fk) + ', ' +
      p.words + ' words, ' + p.syllables + ' syllables, ' + p.polysyllables +
      ' polysyllables, ' + p.jargon + ' jargon hits' + (p.passive ? ', passive voice' : '') + '. ';
    var text = Array.from(p.text).length > 160 ? Array.from(p.text).slice(0, 157).join('') + '...' : p.text;
    els.stripReadout.textContent = bits + text;
  }

  /* ---------- leverage list ---------- */

  function renderLevers(levers, hasText) {
    clearChildren(els.levers);
    if (!hasText) {
      els.levers.appendChild(el('li', 'empty-row', 'Paste text or focus a document to see which sentences hold the grade up.'));
      return;
    }
    if (!levers.length) {
      els.levers.appendChild(el('li', 'empty-row', 'No bottleneck sentences found. This document is already lean.'));
      return;
    }
    levers.forEach(function (lv) {
      var li = el('li', 'lab-lever');
      var head = el('p', 'lever-head');
      head.appendChild(el('span', 'lever-idx', 'Sentence ' + (lv.index + 1)));
      head.appendChild(el('span', 'lever-drop', lv.changed ? 'drops the document ' + lv.estDrop + ' grades' : 'the bench changes nothing here'));
      li.appendChild(head);
      var txt = Array.from(lv.profile.text).length > 220 ? Array.from(lv.profile.text).slice(0, 217).join('') + '...' : lv.profile.text;
      li.appendChild(el('p', 'lever-text', txt));
      li.appendChild(el('p', 'lever-meta',
        lv.profile.words + ' words, local grade ' + (lv.profile.fk === null ? 'none' : lv.profile.fk) +
        ', ' + lv.profile.jargon + ' jargon hits' + (lv.profile.passive ? ', passive voice' : '') + '.'));
      els.levers.appendChild(li);
    });
  }

  /* ---------- digest line ---------- */

  function renderDigest() {
    var payload = L.payloadFor(currentState());
    els.digest.textContent = 'sha256 ' + payload.digest;
  }

  /* ---------- master render ---------- */

  var PROFILE_LIMIT = 50000;

  function render() {
    var st = currentState();
    var cmp = L.compareDocs(st);
    renderCompare(cmp);
    var row = cmp.rows[st.d];
    var text = L.docTextAt(st.d, st.text);
    renderChart(row, cmp.band);
    var profiled = text && text.length <= PROFILE_LIMIT;
    var levers = profiled ? L.rewriteLevers(text, cmp.toggles) : [];
    if (text && !profiled) {
      clearChildren(els.strip);
      els.strip.appendChild(el('p', 'stage-count',
        'Sentence profiling pauses above ' + PROFILE_LIMIT + ' characters to keep the page responsive.'));
      clearChildren(els.levers);
      els.levers.appendChild(el('li', 'empty-row', 'This document is too long for sentence level profiling.'));
    } else {
      renderStrip(text, levers);
      renderLevers(levers, !!text);
    }
    renderDigest();
    els.compareNote.textContent = 'Focused: ' + row.name + ', ' + row.words + ' words, best grade drop ' + row.bestDrop + '.';
  }

  /* ---------- exports, verify, tamper ---------- */

  function download(name, text, mime) {
    els.verifyText.value = text;
    try {
      if (typeof URL === 'undefined' || !URL.createObjectURL || typeof Blob === 'undefined') return;
      var blob = new Blob([text], { type: mime });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
    } catch (e) {
      /* the text is already in the verify box for manual copying */
    }
  }

  function setVerify(msg, good) {
    els.verifyOut.textContent = msg;
    els.verifyOut.className = good ? 'lab-status-ok' : 'lab-status-bad';
  }

  function runVerify(text) {
    var v = L.verifyExport(text);
    setVerify((v.ok ? 'Verified. ' : 'Failed. ') + v.detail, v.ok);
    return v;
  }

  /* ---------- bookmark apply ---------- */

  function applyBookmark(st) {
    state = st;
    els.doc.value = String(st.d);
    els.band.value = String(st.b);
    if (optSplit) optSplit.checked = st.s === 1;
    if (optWords) optWords.checked = st.w === 1;
    if (st.text && input) {
      input.value = st.text;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
    var tabs = document.querySelectorAll('.tab');
    if (tabs[st.t]) tabs[st.t].click();
  }

  /* ---------- wiring ---------- */

  function init() {
    // Populate the selects from the real fixtures so they can never drift.
    L.DOCS.forEach(function (d, i) {
      var opt = document.createElement('option');
      opt.value = String(i);
      opt.textContent = d.name;
      els.doc.appendChild(opt);
    });
    var liveOpt = document.createElement('option');
    liveOpt.value = String(L.LIVE_INDEX);
    liveOpt.textContent = 'Your Text';
    els.doc.appendChild(liveOpt);
    els.doc.value = String(state.d);

    PP.gradeBands.forEach(function (b, i) {
      var opt = document.createElement('option');
      opt.value = String(i);
      opt.textContent = b.label;
      els.band.appendChild(opt);
    });
    els.band.value = String(state.b);

    els.doc.addEventListener('change', function () {
      state.d = parseInt(els.doc.value, 10);
      if (!(state.d >= 0 && state.d <= L.LIVE_INDEX)) state.d = L.LIVE_INDEX;
      render();
    });
    els.band.addEventListener('change', function () {
      state.b = parseInt(els.band.value, 10);
      if (!(state.b >= 0 && state.b < PP.gradeBands.length)) state.b = 1;
      render();
    });
    if (optSplit) optSplit.addEventListener('change', render);
    if (optWords) optWords.addEventListener('change', render);

    els.load.addEventListener('click', function () {
      var text = L.docTextAt(state.d, input ? input.value : '');
      if (state.d === L.LIVE_INDEX) {
        if (input) input.focus();
        return;
      }
      if (input) {
        input.value = text;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        var reportTab = document.getElementById('tab-report');
        if (reportTab) reportTab.click();
      }
    });
    els.compare.addEventListener('click', function (ev) {
      var btn = ev.target && ev.target.closest ? ev.target.closest('.lab-load-row') : null;
      if (!btn) return;
      var i = parseInt(btn.getAttribute('data-doc'), 10);
      if (i === L.LIVE_INDEX) { if (input) input.focus(); return; }
      state.d = i;
      els.doc.value = String(i);
      if (input) {
        input.value = L.docTextAt(i, input.value);
        input.dispatchEvent(new Event('input', { bubbles: true }));
        var reportTab = document.getElementById('tab-report');
        if (reportTab) reportTab.click();
      }
      render();
    });

    els.exportJson.addEventListener('click', function () {
      download('plainpage-audit.json', L.payloadFor(currentState()).json, 'application/json');
      setVerify('JSON export loaded into the verify box.', true);
    });
    els.exportCsv.addEventListener('click', function () {
      download('plainpage-audit.csv', L.payloadFor(currentState()).csv, 'text/csv');
      setVerify('CSV export loaded into the verify box.', true);
    });
    els.exportMd.addEventListener('click', function () {
      download('plainpage-audit.md', L.payloadFor(currentState()).md, 'text/markdown');
      setVerify('Markdown export loaded into the verify box.', true);
    });
    els.copyLink.addEventListener('click', function () {
      var enc = L.encodeBookmark(currentState());
      var link = enc;
      if (typeof location !== 'undefined') {
        link = location.href.split('#')[0] + enc;
        if (typeof history !== 'undefined' && history.replaceState) {
          history.replaceState(null, '', enc);
        }
      }
      els.hashOut.hidden = false;
      var done = function (note) { els.hashOut.textContent = note + ' ' + link; };
      if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(link).then(function () { done('Bookmark copied.'); }, function () { done('Bookmark link:'); });
      } else {
        done('Bookmark link:');
      }
    });
    els.verifyBtn.addEventListener('click', function () {
      runVerify(els.verifyText.value);
    });
    els.tamperBtn.addEventListener('click', function () {
      var text = els.verifyText.value;
      if (!text.trim()) {
        text = L.payloadFor(currentState()).json;
        els.verifyText.value = text;
      }
      // Flip the last digit in the export, the smallest honest edit.
      var probe = text;
      var lastDigit = -1;
      for (var i = probe.length - 1; i >= 0; i--) {
        if (/\d/.test(probe[i])) { lastDigit = i; break; }
      }
      if (lastDigit === -1) { setVerify('Nothing to tamper with.', false); return; }
      var orig = probe[lastDigit];
      var rep = orig === '0' ? '1' : String(Number(orig) - 1);
      var bad = probe.slice(0, lastDigit) + rep + probe.slice(lastDigit + 1);
      var v = runVerify(bad);
      if (!v.ok) {
        els.verifyOut.textContent = 'Tamper demo, changed one digit. ' + els.verifyOut.textContent;
      }
    });
    els.selfTestBtn.addEventListener('click', function () {
      var result = L.selfTests();
      clearChildren(els.selfTestOut);
      result.tests.forEach(function (t) {
        var li = el('li', t.pass ? 'st-pass' : 'st-fail', t.name);
        els.selfTestOut.appendChild(li);
      });
      els.selfTestSummary.textContent = result.passed + ' of ' + result.total + ' self tests pass.';
      els.selfTestSummary.className = result.ok ? 'lab-status-ok' : 'lab-status-bad';
    });

    // Live text re-renders the lab on the same debounce rhythm as the studio.
    var pending = null;
    if (input) {
      input.addEventListener('input', function () {
        if (pending) window.clearTimeout(pending);
        pending = window.setTimeout(function () { pending = null; render(); }, 160);
      });
    }

    // Bookmark restore, then again on any later hash edit or pasted link.
    function restoreFromHash() {
      if (typeof location === 'undefined' || !location.hash) return;
      var st = L.decodeBookmark(location.hash);
      if (st) applyBookmark(st);
    }
    window.addEventListener('hashchange', restoreFromHash);
    restoreFromHash();

    render();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
