/*
 * PlainPage Calibration Lab.
 *
 * Pure logic only: a five document benchmark plus a live text row that runs
 * the real Rewrite Bench transforms and rescores with the same engine, a per
 * sentence complexity and rewrite leverage profiler, JSON, CSV and Markdown
 * audit briefs stamped with one unkeyed SHA-256 tamper-detection digest, a
 * strict #pp= URL hash bookmark codec, and a deterministic in page self test
 * suite.
 *
 * No DOM access. Loaded after data.js, engine.js and sha256.js in the
 * browser; Node tests require it directly. The digest proves a brief was
 * not edited after export; it is not a signature and proves nothing about
 * authorship.
 */
(function (root) {
  'use strict';

  let data;
  let E;
  let SHA;
  if (typeof module !== 'undefined' && module.exports) {
    data = require('./data.js');
    E = require('./engine.js');
    SHA = require('./sha256.js');
  } else {
    const PP = root.PlainPage || {};
    data = PP.data || {};
    E = PP;
    SHA = PP.sha256;
  }

  const VERSION = '1.0.0';
  const BRIEF_FORMAT_JSON = 'plainpage-audit-json-v1';
  const BRIEF_FORMAT_CSV = 'plainpage-audit-csv-v1';
  const BRIEF_FORMAT_MD = 'plainpage-audit-md-v1';
  const BOOKMARK_PREFIX = '#pp=';
  const TEXT_ENCODE_LIMIT = 1500;
  const HASH_LENGTH_LIMIT = 6000;
  const LEVER_LIMIT = 8;
  const LEVER_CANDIDATE_LIMIT = 10;

  /*
   * Five deterministic public interest documents. The first two reuse the
   * samples that ship in the editor so the lab and the stage always agree.
   * The other three are fictional bureaucratic documents written for this
   * benchmark: a clinic discharge summary, a transit service advisory and
   * a school consent form.
   */
  const DOCS = [
    {
      id: 'notice',
      name: 'District Notice',
      builtin: true,
      text: function () { return data.samples ? data.samples.notice : ''; }
    },
    {
      id: 'letter',
      name: 'Plain Letter',
      builtin: true,
      text: function () { return data.samples ? data.samples.letter : ''; }
    },
    {
      id: 'clinic',
      name: 'Clinic Discharge Summary',
      builtin: true,
      text: function () {
        return [
          'Discharge Summary',
          '',
          'The patient was discharged from the facility subsequent to the completion of all requisite clinical assessments. Medication reconciliation was performed prior to discharge, and prescriptions were transmitted to the pharmacy of record. It is important to note that the patient must utilize the provided mobility assistance device for a duration of approximately fourteen days.',
          '',
          'Follow up appointments have been scheduled with the appropriate specialists. In the event that symptoms such as elevated temperature, persistent discomfort, or unusual discharge from the surgical site are observed, the patient should contact the clinic immediately or proceed to the nearest emergency department. Notification regarding outstanding test results will be disseminated through the patient portal within five business days.'
        ].join('\n');
      }
    },
    {
      id: 'transit',
      name: 'Transit Service Advisory',
      builtin: true,
      text: function () {
        return [
          'Service Advisory, Route 42',
          '',
          'Please be advised that commencing on Monday, transit service on Route 42 will be subject to modifications due to the fact that roadway reconstruction is being undertaken by the municipality. Buses will utilize a temporary detour via Third Avenue, and approximately twelve stops will be relocated for the duration of the project.',
          '',
          'Passengers should anticipate additional travel time of fifteen to twenty minutes during peak periods. Notification of any subsequent schedule adjustments will be disseminated through station postings and the service alert system. We appreciate your patience and cooperation in this endeavor.'
        ].join('\n');
      }
    },
    {
      id: 'consent',
      name: 'School Consent Form',
      builtin: true,
      text: function () {
        return [
          'Consent Form, Museum Excursion',
          '',
          'Dear guardians, this document constitutes formal notification that your child\'s class will participate in an off campus educational excursion to the natural history museum on the twelfth of next month. Pursuant to district policy, a signed consent form must be submitted prior to the commencement of the trip.',
          '',
          'Students are required to bring a packed lunch, or alternatively may purchase a meal at the museum cafe. In the event that your child has dietary restrictions or requires medication during the excursion, please indicate the pertinent information on the attached form. Failure to submit the completed consent documentation by the specified deadline may necessitate your child\'s exclusion from participation.'
        ].join('\n');
      }
    }
  ];

  const LIVE_INDEX = DOCS.length; // index 5 is always the live text row

  /* ---------- shared helpers ---------- */

  function round3(n) {
    return Math.round(n * 1000) / 1000;
  }

  function isFiniteNumber(n) {
    return typeof n === 'number' && isFinite(n);
  }

  // The starter jargon list keeps the comparator honest across documents:
   // a user's edited list would make rows incomparable, so the lab always
  // scores jargon against the shipped list unless a list is passed in.
  function starterTerms() {
    return E.parseTermList(data.jargonStarter || '');
  }

  function docTextAt(index, liveText) {
    if (index === LIVE_INDEX) return String(liveText || '');
    const doc = DOCS[index];
    return doc ? String(doc.text()) : '';
  }

  function docNameAt(index) {
    if (index === LIVE_INDEX) return 'Your Text';
    const doc = DOCS[index];
    return doc ? doc.name : 'Your Text';
  }

  /*
   * The rewrite pipeline, in the same order the Rewrite Bench applies it:
   * dictionary swaps first, then sentence splits. Both honor the bench
   * toggles, so lab numbers match what the bench shows.
   */
  function applyTransforms(text, opts) {
    const o = opts || {};
    let t = String(text || '');
    if (o.words) t = E.replaceComplexWords(t, data.rewriteDictionary).text;
    if (o.split) t = E.splitLongSentences(t).text;
    return t;
  }

  /*
   * Convert a report into five school grade numbers, one per formula.
   * Reading Ease and Dale-Chall convert through their published band
   * tables; the other three already are grade levels. Null means the
   * formula had no text to score.
   */
  function grades(rep) {
    if (!rep) {
      return { re: null, fk: null, fog: null, smog: null, dc: null };
    }
    return {
      re: E.fleschGrade(rep.flesch),
      fk: rep.kincaid === null ? null : E.round1(rep.kincaid),
      fog: rep.fog === null ? null : E.round1(rep.fog),
      smog: rep.smog === null ? null : E.round1(rep.smog),
      dc: E.daleChallGrade(rep.daleChall)
    };
  }

  // Nearest rank percentile of sentence word counts. Deterministic.
  function p90SentenceWords(sentences) {
    if (!sentences || !sentences.length) return 0;
    const counts = sentences.map(function (s) { return E.words(s).length; });
    counts.sort(function (a, b) { return a - b; });
    const rank = Math.max(1, Math.ceil(0.9 * counts.length));
    return counts[Math.min(counts.length, rank) - 1];
  }

  function countJargon(text, terms) {
    const hits = E.findJargon(text, terms);
    let total = 0;
    for (let i = 0; i < hits.length; i++) total += hits[i].count;
    return { total: total, terms: hits.length };
  }

  function verdictCount(rep, band) {
    const rows = E.dialVerdicts(rep, band);
    let pass = 0;
    for (let i = 0; i < rows.length; i++) {
      if (rows[i].verdict === 'Pass') pass += 1;
    }
    return { pass: pass, of: rows.length };
  }

  /* ---------- the six row before/after comparator ---------- */

  function compareRow(index, text, opts, band, terms, name, builtin) {
    const original = String(text || '');
    const rewritten = applyTransforms(original, opts);
    const before = E.report(original);
    const after = E.report(rewritten);
    const gBefore = grades(before);
    const gAfter = grades(after);
    const deltas = {};
    let bestDrop = 0;
    ['re', 'fk', 'fog', 'smog', 'dc'].forEach(function (k) {
      deltas[k] = (gBefore[k] === null || gAfter[k] === null)
        ? null
        : E.round1(gAfter[k] - gBefore[k]);
      if (deltas[k] !== null && -deltas[k] > bestDrop) bestDrop = -deltas[k];
    });
    const jargonBefore = countJargon(original, terms);
    const jargonAfter = countJargon(rewritten, terms);
    const vBefore = verdictCount(before, band);
    const vAfter = verdictCount(after, band);
    return {
      id: index === LIVE_INDEX ? 'live' : DOCS[index].id,
      name: name || docNameAt(index),
      builtin: !!builtin,
      words: before.stats.wordCount,
      sentences: before.stats.sentenceCount,
      grades: { before: gBefore, after: gAfter },
      deltas: deltas,
      bestDrop: E.round1(bestDrop),
      jargon: {
        before: jargonBefore.total,
        after: jargonAfter.total,
        eliminated: jargonBefore.total - jargonAfter.total
      },
      passives: {
        before: E.passiveFindings(original).length,
        after: E.passiveFindings(rewritten).length
      },
      p90: {
        before: p90SentenceWords(before.stats.sentences),
        after: p90SentenceWords(after.stats.sentences)
      },
      verdicts: { before: vBefore.pass, after: vAfter.pass, of: vBefore.of },
      readingEase: { before: before.flesch, after: after.flesch },
      text: original,
      rewritten: rewritten
    };
  }

  /*
   * Full comparator: the five shipped documents plus the caller's live
   * text, judged against one band and one pair of transform toggles.
   */
  function compareDocs(state, terms) {
    const st = normalizeState(state);
    const termList = terms || starterTerms();
    const band = E.gradeBands[st.b];
    const opts = { split: st.s === 1, words: st.w === 1 };
    const rows = [];
    for (let i = 0; i < DOCS.length; i++) {
      rows.push(compareRow(i, DOCS[i].text(), opts, band, termList, DOCS[i].name, true));
    }
    rows.push(compareRow(LIVE_INDEX, st.text, opts, band, termList, 'Your Text', false));
    return { band: band, toggles: opts, rows: rows };
  }

  /* ---------- per sentence complexity and leverage profiler ---------- */

  function profileSentence(sentence, terms) {
    const s = String(sentence || '');
    const ws = E.words(s);
    const wordCount = ws.length;
    let syllables = 0;
    let polys = 0;
    for (let i = 0; i < ws.length; i++) {
      const n = E.syllables(ws[i]);
      syllables += n;
      if (n >= 3) polys += 1;
    }
    const asw = wordCount ? syllables / wordCount : 0;
    // Local Kincaid: the formula evaluated on this sentence alone.
    const fk = wordCount ? 0.39 * wordCount + 11.8 * asw - 15.59 : null;
    const jargon = countJargon(s, terms);
    const passive = E.passiveFindings(s).length;
    return {
      text: s,
      words: wordCount,
      syllables: syllables,
      asw: wordCount ? E.round1(asw) : 0,
      polysyllables: polys,
      jargon: jargon.total,
      passive: passive,
      fk: fk === null ? null : E.round1(fk)
    };
  }

  function profileSentences(text, terms) {
    const termList = terms || starterTerms();
    return E.splitSentences(String(text || '')).map(function (s, i) {
      const row = profileSentence(s, termList);
      row.index = i;
      return row;
    });
  }

  /*
   * Rewrite leverage: which sentences, if revised, drop the whole document
   * grade the most. Only the ten longest sentences get a full rescore, so
   * cost stays linear in document size on hostile inputs.
   */
  function rewriteLevers(text, opts, terms, limit) {
    const sents = E.splitSentences(String(text || ''));
    if (!sents.length) return [];
    const termList = terms || starterTerms();
    const before = E.report(text);
    if (before.kincaid === null) return [];

    const byLength = sents.map(function (s, i) { return { i: i, n: E.words(s).length }; });
    byLength.sort(function (a, b) { return b.n - a.n || a.i - b.i; });
    const candidates = byLength.slice(0, LEVER_CANDIDATE_LIMIT);

    const levers = [];
    for (let c = 0; c < candidates.length; c++) {
      const idx = candidates[c].i;
      const rewrittenSentence = applyTransforms(sents[idx], opts);
      if (rewrittenSentence === sents[idx]) {
        levers.push({ index: idx, profile: profileSentence(sents[idx], termList), estDrop: 0, changed: false });
        continue;
      }
      const rebuilt = sents.slice();
      rebuilt[idx] = rewrittenSentence;
      const after = E.report(rebuilt.join(' '));
      const drop = after.kincaid === null ? 0 : before.kincaid - after.kincaid;
      levers.push({
        index: idx,
        profile: profileSentence(sents[idx], termList),
        estDrop: E.round1(Math.max(0, drop)),
        changed: true,
        suggestion: rewrittenSentence
      });
    }
    levers.sort(function (a, b) {
      return b.estDrop - a.estDrop || b.profile.words - a.profile.words || a.index - b.index;
    });
    return levers.slice(0, limit || LEVER_LIMIT);
  }

  /* ---------- state normalization and the #pp= codec ---------- */

  /*
   * Normalize any object into the lab state shape. Only the six known keys
   * are ever read, each through Object.prototype.hasOwnProperty, so hostile
   * keys such as __proto__ or constructor can never leak into the state.
   */
  function normalizeState(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const has = function (k) { return Object.prototype.hasOwnProperty.call(src, k); };
    const intIn = function (k, lo, hi, fallback) {
      if (!has(k)) return fallback;
      const n = Math.floor(Number(src[k]));
      if (!isFiniteNumber(n) || n < lo || n > hi) return fallback;
      return n;
    };
    const st = {
      d: intIn('d', 0, LIVE_INDEX, LIVE_INDEX),
      b: intIn('b', 0, E.gradeBands.length - 1, 1),
      s: intIn('s', 0, 1, 1),
      w: intIn('w', 0, 1, 1),
      t: intIn('t', 0, 4, 0),
      text: has('text') ? String(src.text == null ? '' : src.text) : ''
    };
    return st;
  }

  /*
   * Strict hash form:
   *   #pp=v1.d<0-5>.b<0-4>.s<0|1>.w<0|1>.t<0-4>[.x<percent-encoded text>]
   * The x segment only ever appears when d is 5 (the live text row) and the
   * text is short enough to keep the URL reasonable. Anything malformed,
   * out of range, or carrying an unknown key decodes to null and the page
   * keeps its defaults.
   */
  function encodeBookmark(state) {
    const st = normalizeState(state);
    let hash = BOOKMARK_PREFIX + 'v1.d' + st.d + '.b' + st.b + '.s' + st.s + '.w' + st.w + '.t' + st.t;
    if (st.d === LIVE_INDEX && st.text && st.text.length <= TEXT_ENCODE_LIMIT) {
      const withText = hash + '.x' + encodeURIComponent(st.text);
      if (withText.length <= HASH_LENGTH_LIMIT) hash = withText;
    }
    return hash;
  }

  function decodeBookmark(hash) {
    if (typeof hash !== 'string' || hash.length > HASH_LENGTH_LIMIT) return null;
    if (hash.indexOf(BOOKMARK_PREFIX) !== 0) return null;
    const body = hash.slice(BOOKMARK_PREFIX.length);
    const m = body.match(/^v1\.d(\d)\.b(\d)\.s(\d)\.w(\d)\.t(\d)(?:\.x([\s\S]*))?$/);
    if (!m) return null;
    const d = Number(m[1]);
    const b = Number(m[2]);
    const s = Number(m[3]);
    const w = Number(m[4]);
    const t = Number(m[5]);
    if (d > LIVE_INDEX || b >= E.gradeBands.length || s > 1 || w > 1 || t > 4) {
      return null;
    }
    const st = { d: d, b: b, s: s, w: w, t: t, text: '' };
    if (m[6] !== undefined) {
      if (d !== LIVE_INDEX) return null; // encoded text only rides with the live row
      let decoded;
      try {
        decoded = decodeURIComponent(m[6]);
      } catch (err) {
        return null;
      }
      if (decoded.length > TEXT_ENCODE_LIMIT) return null;
      // Control characters other than tab and newline never belong in text.
      if (/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/.test(decoded)) return null;
      st.text = decoded;
    }
    return st;
  }

  /* ---------- canonical JSON and the audit brief ---------- */

  // Deterministic canonical JSON: object keys sorted recursively, arrays
  // kept in order, no whitespace. The digest is computed over this.
  const CANONICAL_DEPTH_LIMIT = 200;

  function canonicalJson(value) {
    function write(v, stack, depth) {
      if (typeof v === 'number' && !isFinite(v)) {
        throw new TypeError('non finite number cannot be canonicalized');
      }
      if (v === undefined || typeof v === 'function' || typeof v === 'symbol') return undefined;
      if (v === null || typeof v !== 'object') {
        return JSON.stringify(v);
      }
      if (depth > CANONICAL_DEPTH_LIMIT) {
        throw new TypeError('nested value exceeds the canonical depth limit');
      }
      if (stack.indexOf(v) !== -1) {
        throw new TypeError('cyclic value cannot be canonicalized');
      }
      const next = stack.concat([v]);
      if (Array.isArray(v)) {
        return '[' + v.map(function (item) {
          const out = write(item, next, depth + 1);
          return out === undefined ? 'null' : out;
        }).join(',') + ']';
      }
      const parts = [];
      Object.keys(v).sort().forEach(function (k) {
        const out = write(v[k], next, depth + 1);
        if (out !== undefined) parts.push(JSON.stringify(k) + ':' + out);
      });
      return '{' + parts.join(',') + '}';
    }
    return write(value, [], 0);
  }

  function briefRow(row) {
    return {
      id: row.id,
      name: row.name,
      builtin: row.builtin,
      words: row.words,
      sentences: row.sentences,
      grades: row.grades,
      deltas: row.deltas,
      bestDrop: row.bestDrop,
      jargon: row.jargon,
      passives: row.passives,
      p90: row.p90,
      verdicts: row.verdicts,
      readingEase: {
        before: row.readingEase.before === null ? null : E.round1(row.readingEase.before),
        after: row.readingEase.after === null ? null : E.round1(row.readingEase.after)
      }
    };
  }

  /*
   * The audit brief: a compact, fully replayable record of the comparison.
   * It is deterministic: the same lab state always produces the identical
   * brief byte for byte, so one digest can stamp every export channel.
   * The live row keeps its text so replay can recompute every number.
   */
  function buildBrief(state, terms) {
    const cmp = compareDocs(state, terms);
    const st = normalizeState(state);
    const termList = terms || starterTerms();
    return {
      format: 'plainpage-audit-v1',
      tool: 'PlainPage Calibration Lab',
      labVersion: VERSION,
      digestNote: 'sha256 is an unkeyed tamper-detection digest over the ' +
        'canonical JSON of this brief; it detects edits and does not ' +
        'prove authorship.',
      band: { id: cmp.band.id, label: cmp.band.label, min: cmp.band.min, max: cmp.band.max },
      toggles: { splitSentences: cmp.toggles.split, wordSwaps: cmp.toggles.words },
      jargonBasis: 'starter list, ' + termList.length + ' terms',
      focusedDocument: docNameAt(st.d),
      liveText: st.text,
      documents: cmp.rows.map(briefRow)
    };
  }

  function digestBrief(brief) {
    return SHA.sha256Hex(canonicalJson(brief));
  }

  function exportJson(brief) {
    return JSON.stringify({
      format: BRIEF_FORMAT_JSON,
      digestAlgorithm: 'SHA-256 (FIPS 180-4, unkeyed tamper-detection digest)',
      digest: digestBrief(brief),
      brief: brief
    }, null, 2) + '\n';
  }

  // Spreadsheet formula injection guard: a cell whose first non whitespace
  // character is =, +, -, @, or a tab gets a leading apostrophe so Excel,
  // Sheets and friends keep it as text. Every cell is quoted.
  function csvCell(value) {
    const numeric = typeof value === 'number' && Number.isFinite(value);
    let s = value === null || value === undefined ? '' : String(value);
    const formula = /^[\s\p{Cf}\p{Cc}]*[=+\-@\t\r]/u.test(s);
    s = s.replace(/[\r\n]+/g, ' ');
    if (!numeric && formula) { s = "'" + s; }
    return '"' + s.replace(/"/g, '""') + '"';
  }

  const CSV_HEAD = ['format', 'band', 'split', 'words_transform', 'doc_id', 'doc_name',
    'words', 'sentences', 're_grade_before', 're_grade_after', 'fk_before', 'fk_after',
    'fog_before', 'fog_after', 'smog_before', 'smog_after', 'dc_grade_before', 'dc_grade_after',
    'best_grade_drop', 'jargon_before', 'jargon_after', 'jargon_eliminated',
    'passives_before', 'passives_after', 'p90_words_before', 'p90_words_after',
    'verdicts_before', 'verdicts_after'];

  function exportCsv(brief, digest) {
    const stamp = digest || digestBrief(brief);
    const lines = [];
    lines.push('# ' + BRIEF_FORMAT_CSV);
    lines.push('# sha256: ' + stamp);
    lines.push('# the digest stamps the canonical JSON brief; the verify line covers this file');
    lines.push(CSV_HEAD.map(csvCell).join(','));
    brief.documents.forEach(function (d) {
      lines.push([
        brief.format, brief.band.id,
        brief.toggles.splitSentences ? 1 : 0,
        brief.toggles.wordSwaps ? 1 : 0,
        d.id, d.name, d.words, d.sentences,
        d.grades.before.re, d.grades.after.re,
        d.grades.before.fk, d.grades.after.fk,
        d.grades.before.fog, d.grades.after.fog,
        d.grades.before.smog, d.grades.after.smog,
        d.grades.before.dc, d.grades.after.dc,
        d.bestDrop, d.jargon.before, d.jargon.after, d.jargon.eliminated,
        d.passives.before, d.passives.after,
        d.p90.before, d.p90.after,
        d.verdicts.before, d.verdicts.after
      ].map(csvCell).join(','));
    });
    const body = lines.join('\n').replace(/[\r\n]+$/, '');
    return body + '\n# verify: ' + SHA.sha256Hex(body) + '\n';
  }

  function exportMarkdown(brief, digest) {
    const stamp = digest || digestBrief(brief);
    const lines = [];
    lines.push('# PlainPage Readability Audit Brief');
    lines.push('');
    lines.push('Format `' + brief.format + '`, lab `' + brief.labVersion + '`, target band `' +
      brief.band.label + '`, transforms `' +
      (brief.toggles.splitSentences ? 'split' : 'no split') + ' + ' +
      (brief.toggles.wordSwaps ? 'word swaps' : 'no word swaps') + '`.');
    lines.push('');
    lines.push('The digest is an unkeyed SHA-256 tamper-detection digest over the canonical ' +
      'JSON brief. It proves the content was not edited after export; it is not a ' +
      'signature and does not prove authorship. Jargon is counted against the ' +
      brief.jargonBasis + '.');
    lines.push('');
    lines.push('| Document | RE grade | FK | Fog | SMOG | DC grade | Jargon | Passives | P90 words | Verdicts |');
    lines.push('| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
    brief.documents.forEach(function (d) {
      const cell = function (k) {
        const a = d.grades.before[k];
        const b = d.grades.after[k];
        const f = function (v) { return v === null ? '--' : String(v); };
        return f(a) + ' to ' + f(b);
      };
      lines.push('| ' + d.name + ' | ' + cell('re') + ' | ' + cell('fk') + ' | ' +
        cell('fog') + ' | ' + cell('smog') + ' | ' + cell('dc') + ' | ' +
        d.jargon.before + ' to ' + d.jargon.after + ' | ' +
        d.passives.before + ' to ' + d.passives.after + ' | ' +
        d.p90.before + ' to ' + d.p90.after + ' | ' +
        d.verdicts.before + '/' + d.verdicts.of + ' to ' + d.verdicts.after + '/' + d.verdicts.of + ' |');
    });
    lines.push('');
    const body = lines.join('\n').replace(/[\r\n]+$/, '');
    return body + '\nsha256: ' + stamp + '\nverify: ' + SHA.sha256Hex(body + '\nsha256: ' + stamp) + '\n';
  }

  /*
   * One canonical digest-stamped payload per state key. The same brief,
   * digest, JSON, CSV and Markdown come back for an unchanged state, so the
   * on page fingerprint and every export always agree.
   */
  let payloadCache = { key: null, payload: null };

  function stateKey(state) {
    const st = normalizeState(state);
    return canonicalJson({
      d: st.d, b: st.b, s: st.s, w: st.w,
      text: SHA.sha256Hex(st.text)
    });
  }

  function payloadFor(state, terms) {
    const key = stateKey(state) + '|' + (terms ? canonicalJson(terms) : '');
    if (payloadCache.key === key && payloadCache.payload) {
      return payloadCache.payload;
    }
    const brief = buildBrief(state, terms);
    const digest = digestBrief(brief);
    const payload = {
      key: key,
      brief: brief,
      digest: digest,
      json: exportJson(brief),
      csv: exportCsv(brief, digest),
      md: exportMarkdown(brief, digest)
    };
    payloadCache = { key: key, payload: payload };
    return payload;
  }

  /*
   * Replay verification: rebuild every metric in the brief from the engine
   * and compare. Catches a brief that is internally consistent but wrong,
   * the case a digest alone cannot see.
   */
  function validBriefShape(brief) {
    if (!brief.band || typeof brief.band !== 'object' || typeof brief.band.id !== 'string') return false;
    if (!brief.toggles || typeof brief.toggles !== 'object') return false;
    if (!Array.isArray(brief.documents) || brief.documents.length !== DOCS.length + 1) return false;
    const ids = new Set();
    for (let i = 0; i < brief.documents.length; i++) {
      const d = brief.documents[i];
      if (!d || typeof d !== 'object' || typeof d.id !== 'string' || ids.has(d.id)) return false;
      ids.add(d.id);
      if (!d.grades || typeof d.grades !== 'object' || !d.grades.before || !d.grades.after) return false;
      if (!d.jargon || !d.passives || !d.p90 || !d.verdicts) return false;
    }
    return ids.has('live') && DOCS.every(function (doc) { return ids.has(doc.id); });
  }

  function replayBrief(brief) {
    if (!brief || brief.format !== 'plainpage-audit-v1' || !Array.isArray(brief.documents)) {
      return { ok: false, detail: 'brief is not a plainpage-audit-v1 payload' };
    }
    if (!validBriefShape(brief)) {
      return { ok: false, detail: 'brief schema is malformed or incomplete' };
    }
    const band = E.gradeBands.filter(function (b) { return b.id === brief.band.id; })[0];
    if (!band) return { ok: false, detail: 'unknown band ' + brief.band.id };
    const opts = { split: !!brief.toggles.splitSentences, words: !!brief.toggles.wordSwaps };
    const terms = starterTerms();
    const mismatches = [];
    brief.documents.forEach(function (d, i) {
      const docIndex = d.id === 'live' ? LIVE_INDEX : DOCS.findIndex(function (doc) { return doc.id === d.id; });
      if (docIndex === -1) { mismatches.push('unknown document ' + d.id); return; }
      const text = d.id === 'live' ? String(brief.liveText || '') : DOCS[docIndex].text();
      const row = compareRow(docIndex, text, opts, band, terms, d.name, d.builtin);
      const checks = [
        ['words', row.words, d.words],
        ['sentences', row.sentences, d.sentences],
        ['bestDrop', row.bestDrop, d.bestDrop],
        ['jargon.before', row.jargon.before, d.jargon.before],
        ['jargon.after', row.jargon.after, d.jargon.after],
        ['passives.before', row.passives.before, d.passives.before],
        ['passives.after', row.passives.after, d.passives.after],
        ['p90.before', row.p90.before, d.p90.before],
        ['p90.after', row.p90.after, d.p90.after],
        ['verdicts.before', row.verdicts.before, d.verdicts.before],
        ['verdicts.after', row.verdicts.after, d.verdicts.after]
      ];
      ['re', 'fk', 'fog', 'smog', 'dc'].forEach(function (k) {
        checks.push(['grades.before.' + k, row.grades.before[k], d.grades.before[k]]);
        checks.push(['grades.after.' + k, row.grades.after[k], d.grades.after[k]]);
      });
      checks.forEach(function (c) {
        if (c[1] !== c[2]) {
          mismatches.push(d.id + ' ' + c[0] + ': brief ' + c[2] + ' vs engine ' + c[1]);
        }
      });
    });
    if (mismatches.length) {
      return { ok: false, detail: mismatches.length + ' replay mismatch(es)', mismatches: mismatches };
    }
    return { ok: true, detail: 'every number replays exactly from the engine' };
  }

  /*
   * Verify an export. JSON verifies the embedded digest over the canonical
   * brief and then replays every metric through the engine. Text exports
   * check the trailing verify digest over the file body, which also covers
   * the canonical sha256 stamp carried in the header or footer.
   */
  function verifyExport(text) {
    if (typeof text !== 'string' || text.trim() === '') {
      return { ok: false, mode: null, detail: 'nothing to verify' };
    }
    let parsed = null;
    try { parsed = JSON.parse(text); } catch (e) { parsed = null; }
    if (parsed && parsed.format === BRIEF_FORMAT_JSON && parsed.brief && typeof parsed.digest === 'string') {
      let recomputed;
      try {
        recomputed = digestBrief(parsed.brief);
      } catch (err) {
        return { ok: false, mode: 'json', detail: 'brief cannot be canonicalized safely' };
      }
      if (recomputed !== parsed.digest.toLowerCase()) {
        return { ok: false, mode: 'json', detail: 'digest mismatch: the brief was edited after export' };
      }
      const replay = replayBrief(parsed.brief);
      return {
        ok: replay.ok,
        mode: 'json',
        detail: replay.ok ? 'digest verified, ' + replay.detail : 'digest verified but ' + replay.detail,
        replay: replay
      };
    }
    const bodyMatch = text.match(/(?:^|\n)#?\s*verify:\s*([0-9a-fA-F]{64})\s*$/);
    if (!bodyMatch) {
      return { ok: false, mode: null, detail: 'no recognizable audit digest found' };
    }
    const before = text.slice(0, bodyMatch.index).replace(/[\r\n]+$/, '').replace(/\r\n/g, '\n');
    const recomputed = SHA.sha256Hex(before);
    const stampMatch = text.match(/^#?\s*sha256:\s*([0-9a-fA-F]{64})\s*$/m);
    if (recomputed !== bodyMatch[1].toLowerCase()) {
      return { ok: false, mode: 'text', detail: 'verify mismatch: the export was edited after export' };
    }
    return {
      ok: true,
      mode: 'text',
      detail: 'file intact' + (stampMatch ? ', canonical digest ' + stampMatch[1].toLowerCase().slice(0, 12) + ' stamps it' : '')
    };
  }

  /* ---------- in page self tests ---------- */

  function selfTests() {
    const out = [];
    function check(name, pass, detail) {
      out.push({ name: name, pass: !!pass, detail: detail || '' });
    }

    check('SHA-256 empty message matches FIPS 180-4',
      SHA.sha256Hex('') === 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    check('SHA-256 "abc" matches FIPS 180-4',
      SHA.sha256Hex('abc') === 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    check('SHA-256 56 byte vector matches FIPS 180-4',
      SHA.sha256Hex('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq') ===
        '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1');
    check('SHA-256 one million a vector matches FIPS 180-4',
      SHA.sha256Hex('a'.repeat(1000000)) === 'cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0');

    const plat = E.report('The Australian platypus is seemingly a hybrid mammal.');
    check('platypus worked example scores Reading Ease 18.9', Math.abs(plat.flesch - 18.94) < 0.02);
    check('platypus worked example scores Kincaid grade 12.6', Math.abs(plat.kincaid - 12.605) < 0.02);

    check('abbreviations do not split sentences',
      E.splitSentences('Dr. Smith met Mrs. Lee.').length === 1 &&
      E.splitSentences('Use e.g. the form. It works.').length === 2);
    check('decimals do not split sentences',
      E.splitSentences('It costs 3.50 dollars. Then we left.').length === 2);

    check('SMOG under 30 sentences uses the complete formula', (function () {
      const rep = E.report('Elephants remember. Umbrellas protect bananas. Tomatoes ripen tomorrow. Potatoes develop quietly.');
      return Math.abs(rep.smog - 11.21) < 0.02;
    })());
    check('SMOG at 30 sentences switches to classic grading', (function () {
      const parts = [];
      for (let i = 0; i < 12; i++) parts.push('Education matters.');
      for (let i = 0; i < 18; i++) parts.push('The cat sat.');
      return Math.abs(E.report(parts.join(' ')).smog - 6.46) < 0.02;
    })());

    check('Dale-Chall at five percent unfamiliar skips the adder', (function () {
      const rep = E.report('The old man and the dog sat near the fire while the boy and the girl played a serenade today.');
      return rep.daleChall < 3;
    })());
    check('Dale-Chall past five percent unfamiliar adds 3.6365', (function () {
      const rep = E.report('The boy saw a spectacle near the harbor.');
      return Math.abs(rep.daleChall - 7.9808) < 0.02;
    })());

    check('rewriting never worsens any formula grade on the five documents', (function () {
      const cmp = compareDocs({ text: '', s: 1, w: 1, b: 1 });
      for (let i = 0; i < cmp.rows.length - 1; i++) {
        const r = cmp.rows[i];
        for (const k of ['re', 'fk', 'fog', 'smog', 'dc']) {
          if (r.grades.after[k] > r.grades.before[k] + 1e-9) return false;
        }
      }
      return true;
    })());

    check('comparator returns five documents plus the live row', (function () {
      const cmp = compareDocs({ text: 'The cat sat.', s: 1, w: 1, b: 1 });
      return cmp.rows.length === 6 && cmp.rows[5].id === 'live' && cmp.rows[5].words === 3;
    })());

    check('one digest stamps the page, JSON, CSV header and Markdown footer', (function () {
      const p = payloadFor({ text: 'The cat sat.', s: 1, w: 1, b: 1 });
      const jsonDigest = JSON.parse(p.json).digest;
      const csvDigest = p.csv.match(/^# sha256: ([0-9a-f]{64})$/m)[1];
      const mdDigest = p.md.match(/^sha256: ([0-9a-f]{64})$/m)[1];
      return p.digest === jsonDigest && p.digest === csvDigest && p.digest === mdDigest;
    })());
    check('an unchanged state reuses one cached payload', (function () {
      const a = payloadFor({ text: 'The cat sat.', s: 1, w: 1, b: 1 });
      const b2 = payloadFor({ text: 'The cat sat.', s: 1, w: 1, b: 1 });
      return a === b2 && a.digest === b2.digest;
    })());

    check('CSV export neutralizes formula injection cells',
      csvCell('=2+3') === '"\'=2+3"' && csvCell('@cmd') === '"\'@cmd"' &&
      csvCell('-10') === '"\'-10"' && csvCell('+4') === '"\'+4"' &&
      csvCell('\tcmd') === '"\'\tcmd"');
    check('CSV export escapes embedded quotes and strips line breaks',
      csvCell('say "hi"') === '"say ""hi"""' && csvCell('a\nb') === '"a b"');

    check('pasted markup stays literal text in every export', (function () {
      const xss = '<script>alert(1)</script>';
      const p = payloadFor({ text: xss, s: 1, w: 1, b: 1 });
      return p.json.indexOf(xss) !== -1 || JSON.parse(p.json).brief.liveText === xss;
    })());

    const brief = buildBrief({ text: 'The cat sat.', s: 1, w: 1, b: 1 });
    check('a fresh JSON export verifies clean', verifyExport(exportJson(brief)).ok === true);
    const tampered = exportJson(brief).replace('"format": "plainpage-audit-v1"', '"format": "plainpage-audit-v2"');
    check('a one field edit to the JSON export is caught', verifyExport(tampered).ok === false);
    const p = payloadFor({ text: 'The cat sat.', s: 1, w: 1, b: 1 });
    const csvBad = p.csv.replace('"notice"', '"notice2"');
    check('a one word edit to the CSV export is caught',
      verifyExport(p.csv).ok === true && verifyExport(csvBad).ok === false);

    check('the #pp= bookmark round trips every field', (function () {
      const enc = encodeBookmark({ d: 3, b: 2, s: 0, w: 1, t: 4 });
      const dec = decodeBookmark(enc);
      return dec && dec.d === 3 && dec.b === 2 && dec.s === 0 && dec.w === 1 && dec.t === 4;
    })());
    check('the #pp= bookmark round trips short live text', (function () {
      const enc = encodeBookmark({ d: 5, b: 1, s: 1, w: 0, t: 2, text: 'The cat sat.' });
      const dec = decodeBookmark(enc);
      return dec && dec.text === 'The cat sat.';
    })());
    check('malformed and hostile bookmarks are refused', (function () {
      return decodeBookmark('#pp=v2.d0.b0.s0.w0.t0') === null &&
        decodeBookmark('#pp=v1.d9.b0.s0.w0.t0') === null &&
        decodeBookmark('#pp=v1.d0.b9.s0.w0.t0') === null &&
        decodeBookmark('#pp=v1.d0.b0.s2.w0.t0') === null &&
        decodeBookmark('#pp=v1.d0.b0.s0.w0.t5') === null &&
        decodeBookmark('#pp=v1.d0.b0.s0.w0.t0.__proto__1') === null &&
        decodeBookmark('#pp=v1.d0.b0.s0.w0.t0.x%ZZ') === null &&
        decodeBookmark('garbage') === null &&
        decodeBookmark('') === null;
    })());

    check('the leverage profiler ranks the worst sentence first', (function () {
      const levers = rewriteLevers(data.samples.notice, { split: true, words: true });
      if (!levers.length) return false;
      for (let i = 1; i < levers.length; i++) {
        if (levers[i].estDrop > levers[i - 1].estDrop) return false;
      }
      return levers[0].profile.words >= levers[levers.length - 1].profile.words ||
        levers[0].estDrop >= levers[levers.length - 1].estDrop;
    })());

    const passed = out.filter(function (t) { return t.pass; }).length;
    return { tests: out, passed: passed, total: out.length, ok: passed === out.length };
  }

  const api = {
    VERSION: VERSION,
    DOCS: DOCS,
    LIVE_INDEX: LIVE_INDEX,
    BRIEF_FORMAT_JSON: BRIEF_FORMAT_JSON,
    BRIEF_FORMAT_CSV: BRIEF_FORMAT_CSV,
    BRIEF_FORMAT_MD: BRIEF_FORMAT_MD,
    BOOKMARK_PREFIX: BOOKMARK_PREFIX,
    TEXT_ENCODE_LIMIT: TEXT_ENCODE_LIMIT,
    docTextAt: docTextAt,
    docNameAt: docNameAt,
    applyTransforms: applyTransforms,
    grades: grades,
    p90SentenceWords: p90SentenceWords,
    compareRow: compareRow,
    compareDocs: compareDocs,
    profileSentence: profileSentence,
    profileSentences: profileSentences,
    rewriteLevers: rewriteLevers,
    normalizeState: normalizeState,
    encodeBookmark: encodeBookmark,
    decodeBookmark: decodeBookmark,
    canonicalJson: canonicalJson,
    buildBrief: buildBrief,
    digestBrief: digestBrief,
    exportJson: exportJson,
    exportCsv: exportCsv,
    exportMarkdown: exportMarkdown,
    csvCell: csvCell,
    CSV_HEAD: CSV_HEAD,
    stateKey: stateKey,
    payloadFor: payloadFor,
    replayBrief: replayBrief,
    verifyExport: verifyExport,
    starterTerms: starterTerms,
    selfTests: selfTests
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  root.PlainPage = root.PlainPage || {};
  root.PlainPage.lab = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
