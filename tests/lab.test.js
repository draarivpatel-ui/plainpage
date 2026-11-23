/*
 * Tests for the Calibration Lab: the six document comparator, the per
 * sentence profiler and leverage ranking, the SHA-256 audit brief exports
 * with digest parity across every channel, the strict #pp= bookmark codec,
 * and the in page self test suite. Expected values come from independent
 * recomputation through engine.js or from the FIPS 180-4 published
 * vectors, so a regression shows up as a plain mismatch.
 */
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const PP = require('../js/engine.js');
const DATA = require('../js/data.js');
const SHA = require('../js/sha256.js');
const LAB = require('../js/lab.js');

const BAND = PP.gradeBands[1]; // Grades 6 and 7
const OPTS = { split: true, words: true };

function refSha(str) {
  return crypto.createHash('sha256').update(str, 'utf8').digest('hex');
}

function refCompareRow(index, text, opts, band) {
  const o = opts || OPTS;
  const original = String(text || '');
  let t = original;
  if (o.words) t = PP.replaceComplexWords(t, DATA.rewriteDictionary).text;
  if (o.split) t = PP.splitLongSentences(t).text;
  const before = PP.report(original);
  const after = PP.report(t);
  const g = function (rep) {
    return {
      re: PP.fleschGrade(rep.flesch),
      fk: rep.kincaid === null ? null : PP.round1(rep.kincaid),
      fog: rep.fog === null ? null : PP.round1(rep.fog),
      smog: rep.smog === null ? null : PP.round1(rep.smog),
      dc: PP.daleChallGrade(rep.daleChall)
    };
  };
  const terms = LAB.starterTerms();
  const countHits = function (txt) {
    return PP.findJargon(txt, terms).reduce(function (s, h) { return s + h.count; }, 0);
  };
  const vcount = function (rep) {
    return PP.dialVerdicts(rep, band).filter(function (r) { return r.verdict === 'Pass'; }).length;
  };
  const p90 = function (sents) {
    if (!sents.length) return 0;
    const c = sents.map(function (s) { return PP.words(s).length; }).sort(function (a, b) { return a - b; });
    return c[Math.min(c.length, Math.max(1, Math.ceil(0.9 * c.length))) - 1];
  };
  return {
    before: g(before),
    after: g(after),
    jargonBefore: countHits(original),
    jargonAfter: countHits(t),
    passivesBefore: PP.passiveFindings(original).length,
    passivesAfter: PP.passiveFindings(t).length,
    p90Before: p90(before.stats.sentences),
    p90After: p90(after.stats.sentences),
    verdictsBefore: vcount(before),
    verdictsAfter: vcount(after),
    words: before.stats.wordCount,
    sentences: before.stats.sentenceCount,
    rewritten: t
  };
}

const STATE = { d: 5, b: 1, s: 1, w: 1, t: 0, text: 'The cat sat.' };
const CMP = LAB.compareDocs(STATE);

/* ---------- SHA-256 (FIPS 180-4) ---------- */

test('sha256: empty message vector', () => {
  assert.equal(SHA.sha256Hex(''), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
});

test('sha256: abc vector', () => {
  assert.equal(SHA.sha256Hex('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
});

test('sha256: 56 byte two block vector', () => {
  assert.equal(SHA.sha256Hex('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq'),
    '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1');
});

test('sha256: 64 byte boundary vector', () => {
  assert.equal(SHA.sha256Hex('abcdefghbcdefghicdefghijdefghijkefghijklfghijklmghijklmnhijklmnoijklmnopjklmnopqklmnopqrlmnopqrsmnopqrstnopqrstu'),
    'cf5b16a778af8380036ce59e7b0492370b249b11e8f07a51afac45037afee9d1');
});

test('sha256: one million a vector', () => {
  assert.equal(SHA.sha256Hex('a'.repeat(1000000)), 'cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0');
});

const SHA_PROBES = [
  'The quick brown fox jumps over the lazy dog',
  'PlainPage readability studio',
  'café résumé naïve',
  'line one\nline two\n',
  'a'.repeat(63),
  'a'.repeat(64),
  'a'.repeat(65),
  'a'.repeat(1000),
  'x'.repeat(9999),
  '1234567890'.repeat(9),
  'unicode snowman',
  'tab\ttab',
  '   ',
  '\n\n\n',
  'MixedCASE123!@#',
  '0',
  'Grades 4 and 5',
  '{"json":"like"}',
  '<script>alert(1)</script>',
  'percent % percent'
];

SHA_PROBES.forEach(function (s, i) {
  test('sha256: parity with node:crypto probe ' + i, () => {
    assert.equal(SHA.sha256Hex(s), refSha(s));
  });
});

test('sha256: utf8 handles astral characters', () => {
  assert.equal(SHA.sha256Hex('𝒳𝒴𝓏'), refSha('𝒳𝒴𝓏'));
});

test('sha256: utf8 handles a lone surrogate without throwing', () => {
  const lone = 'abc';
  assert.equal(SHA.sha256Hex(lone).length, 64);
  assert.equal(SHA.sha256Hex(lone), refSha(lone));
});

test('sha256: output is always 64 lowercase hex chars', () => {
  assert.match(SHA.sha256Hex('anything at all'), /^[0-9a-f]{64}$/);
  assert.match(SHA.sha256Hex(''), /^[0-9a-f]{64}$/);
});

/* ---------- document fixtures ---------- */

test('docs: exactly five benchmark documents', () => {
  assert.equal(LAB.DOCS.length, 5);
});

test('docs: ids are unique non-empty strings', () => {
  const ids = LAB.DOCS.map(function (d) { return d.id; });
  assert.equal(new Set(ids).size, 5);
  ids.forEach(function (id) { assert.ok(/^[a-z-]+$/.test(id)); });
});

test('docs: names are non-empty and title style', () => {
  LAB.DOCS.forEach(function (d) {
    assert.ok(typeof d.name === 'string' && d.name.length > 4);
    assert.match(d.name, /^[A-Z]/);
  });
});

test('docs: every text is real material over 40 words', () => {
  LAB.DOCS.forEach(function (d) {
    const text = d.text();
    assert.ok(typeof text === 'string');
    assert.ok(PP.words(text).length >= 40, d.id + ' has ' + PP.words(text).length + ' words');
  });
});

test('docs: texts differ from each other', () => {
  const texts = LAB.DOCS.map(function (d) { return d.text(); });
  assert.equal(new Set(texts).size, 5);
});

test('docs: notice and letter reuse the shipped samples', () => {
  assert.equal(LAB.DOCS[0].text(), DATA.samples.notice);
  assert.equal(LAB.DOCS[1].text(), DATA.samples.letter);
});

test('docs: every document parses into at least three sentences', () => {
  LAB.DOCS.forEach(function (d) {
    assert.ok(PP.splitSentences(d.text()).length >= 3, d.id);
  });
});

test('docs: docTextAt resolves sample, live and out of range', () => {
  assert.equal(LAB.docTextAt(0, 'live'), DATA.samples.notice);
  assert.equal(LAB.docTextAt(LAB.LIVE_INDEX, 'live text'), 'live text');
  assert.equal(LAB.docTextAt(99, 'live'), '');
  assert.equal(LAB.docTextAt(-1, 'live'), '');
});

test('docs: docNameAt names live and sample rows', () => {
  assert.equal(LAB.docNameAt(0), 'District Notice');
  assert.equal(LAB.docNameAt(LAB.LIVE_INDEX), 'Your Text');
  assert.equal(LAB.docNameAt(99), 'Your Text');
});

test('docs: LIVE_INDEX follows the document count', () => {
  assert.equal(LAB.LIVE_INDEX, LAB.DOCS.length);
});

/* ---------- comparator structure ---------- */

test('comparator: returns six rows, five docs plus live', () => {
  assert.equal(CMP.rows.length, 6);
  assert.equal(CMP.rows[5].id, 'live');
  assert.equal(CMP.rows[5].name, 'Your Text');
  assert.equal(CMP.rows[5].builtin, false);
});

test('comparator: echoes the chosen band and toggles', () => {
  assert.equal(CMP.band.id, '6-7');
  assert.deepEqual(CMP.toggles, { split: true, words: true });
});

test('comparator: rows carry every scored field', () => {
  CMP.rows.forEach(function (row) {
    ['id', 'name', 'builtin', 'words', 'sentences', 'grades', 'deltas', 'bestDrop',
      'jargon', 'passives', 'p90', 'verdicts', 'readingEase', 'text', 'rewritten'].forEach(function (k) {
      assert.ok(Object.prototype.hasOwnProperty.call(row, k), row.id + ' missing ' + k);
    });
  });
});

LAB.DOCS.forEach(function (doc, i) {
  const ref = refCompareRow(i, doc.text(), OPTS, BAND);
  const row = CMP.rows[i];

  test('row ' + doc.id + ': five grade pairs match independent recompute', () => {
    ['re', 'fk', 'fog', 'smog', 'dc'].forEach(function (k) {
      assert.equal(row.grades.before[k], ref.before[k], doc.id + ' before ' + k);
      assert.equal(row.grades.after[k], ref.after[k], doc.id + ' after ' + k);
    });
  });

  test('row ' + doc.id + ': deltas equal after minus before per formula', () => {
    ['re', 'fk', 'fog', 'smog', 'dc'].forEach(function (k) {
      const want = (ref.before[k] === null || ref.after[k] === null)
        ? null : PP.round1(ref.after[k] - ref.before[k]);
      assert.equal(row.deltas[k], want, doc.id + ' delta ' + k);
    });
  });

  test('row ' + doc.id + ': jargon counts match independent findJargon', () => {
    assert.equal(row.jargon.before, ref.jargonBefore);
    assert.equal(row.jargon.after, ref.jargonAfter);
    assert.equal(row.jargon.eliminated, ref.jargonBefore - ref.jargonAfter);
  });

  test('row ' + doc.id + ': passive counts match passiveFindings', () => {
    assert.equal(row.passives.before, ref.passivesBefore);
    assert.equal(row.passives.after, ref.passivesAfter);
  });

  test('row ' + doc.id + ': p90 matches nearest rank recompute', () => {
    assert.equal(row.p90.before, ref.p90Before);
    assert.equal(row.p90.after, ref.p90After);
  });

  test('row ' + doc.id + ': verdict counts match dialVerdicts', () => {
    assert.equal(row.verdicts.before, ref.verdictsBefore);
    assert.equal(row.verdicts.after, ref.verdictsAfter);
    assert.equal(row.verdicts.of, 5);
  });

  test('row ' + doc.id + ': rewritten text matches the bench pipeline', () => {
    assert.equal(row.rewritten, ref.rewritten);
  });

  test('row ' + doc.id + ': rewrite never worsens any formula grade', () => {
    ['re', 'fk', 'fog', 'smog', 'dc'].forEach(function (k) {
      if (row.grades.after[k] !== null) {
        assert.ok(row.grades.after[k] <= row.grades.before[k] + 1e-9, doc.id + ' ' + k);
      }
    });
  });
});

test('comparator: live row uses the caller text', () => {
  const cmp = LAB.compareDocs({ text: 'We must utilize the portal.', s: 1, w: 1, b: 1 });
  assert.equal(cmp.rows[5].text, 'We must utilize the portal.');
  assert.ok(cmp.rows[5].words === 5);
  assert.equal(cmp.rows[5].jargon.before, 1);
});

test('comparator: empty live text gives null grades, not NaN', () => {
  const cmp = LAB.compareDocs({ text: '', s: 1, w: 1, b: 1 });
  const row = cmp.rows[5];
  ['re', 'fk', 'fog', 'smog', 'dc'].forEach(function (k) {
    assert.equal(row.grades.before[k], null, k);
    assert.equal(row.deltas[k], null, 'delta ' + k);
  });
  assert.equal(row.verdicts.before, 0);
  assert.equal(row.p90.before, 0);
});

test('comparator: toggles off leaves text byte identical', () => {
  const cmp = LAB.compareDocs({ text: 'x', s: 0, w: 0, b: 1 });
  cmp.rows.forEach(function (row) {
    assert.equal(row.rewritten, row.text, row.id);
    ['re', 'fk', 'fog', 'smog', 'dc'].forEach(function (k) {
      assert.equal(row.deltas[k], row.grades.before[k] === null ? null : 0, row.id + ' ' + k);
    });
  });
});

test('comparator: split only still runs the pipeline', () => {
  const cmp = LAB.compareDocs({ text: '', s: 1, w: 0, b: 1 });
  cmp.rows.forEach(function (row) {
    const expected = PP.splitLongSentences(row.text).text;
    assert.equal(row.rewritten, expected, row.id);
  });
});

test('comparator: words only still runs the pipeline', () => {
  const cmp = LAB.compareDocs({ text: '', s: 0, w: 1, b: 1 });
  cmp.rows.forEach(function (row) {
    const expected = PP.replaceComplexWords(row.text, DATA.rewriteDictionary).text;
    assert.equal(row.rewritten, expected, row.id);
  });
});

test('comparator: the harder band lowers verdict counts', () => {
  const loose = LAB.compareDocs({ text: '', s: 1, w: 1, b: 4 }); // college
  const tight = LAB.compareDocs({ text: '', s: 1, w: 1, b: 0 }); // grades 4 and 5
  for (let i = 0; i < 6; i++) {
    assert.ok(tight.rows[i].verdicts.before <= loose.rows[i].verdicts.before, 'row ' + i);
  }
});

test('comparator: bestDrop is the largest grade fall', () => {
  CMP.rows.forEach(function (row) {
    let want = 0;
    ['re', 'fk', 'fog', 'smog', 'dc'].forEach(function (k) {
      if (row.deltas[k] !== null && -row.deltas[k] > want) want = -row.deltas[k];
    });
    assert.equal(row.bestDrop, PP.round1(want), row.id);
  });
});

test('comparator: notice row shows a real improvement', () => {
  const row = CMP.rows[0];
  assert.ok(row.bestDrop > 0);
  assert.ok(row.jargon.eliminated > 0);
});

test('comparator: state is normalized before scoring', () => {
  const cmp = LAB.compareDocs({ d: 99, b: 99, s: 9, w: -2, t: 40, text: 'a' });
  assert.equal(cmp.band.id, PP.gradeBands[1].id);
  assert.equal(cmp.toggles.split, true);
  assert.equal(cmp.toggles.words, true);
});

/* ---------- sentence profiler ---------- */

test('profiler: sentence fields are complete', () => {
  const p = LAB.profileSentence('The utilization of complicated terminology is unfortunate.', LAB.starterTerms());
  ['text', 'words', 'syllables', 'asw', 'polysyllables', 'jargon', 'passive', 'fk'].forEach(function (k) {
    assert.ok(Object.prototype.hasOwnProperty.call(p, k), k);
  });
});

test('profiler: local fk uses the Kincaid formula on one sentence', () => {
  const s = 'The utilization of complicated terminology is unfortunate.';
  const p = LAB.profileSentence(s, LAB.starterTerms());
  const ws = PP.words(s);
  let syl = 0;
  ws.forEach(function (w) { syl += PP.syllables(w); });
  const want = PP.round1(0.39 * ws.length + 11.8 * (syl / ws.length) - 15.59);
  assert.equal(p.fk, want);
  assert.equal(p.words, ws.length);
  assert.equal(p.syllables, syl);
});

test('profiler: polysyllables count three or more syllable words', () => {
  const p = LAB.profileSentence('Elephants utilize umbrellas.', LAB.starterTerms());
  assert.equal(p.polysyllables, 3); // elephants, utilize, umbrellas
});

test('profiler: jargon counts hits in this sentence only', () => {
  const p = LAB.profileSentence('We utilize the portal and commence work.', LAB.starterTerms());
  assert.equal(p.jargon, 2);
});

test('profiler: passive flag counts findings in this sentence', () => {
  assert.equal(LAB.profileSentence('The form was signed by the clerk.', LAB.starterTerms()).passive, 1);
  assert.equal(LAB.profileSentence('The cat sat.', LAB.starterTerms()).passive, 0);
});

LAB.DOCS.forEach(function (doc) {
  test('profiler ' + doc.id + ': one row per engine sentence', () => {
    const rows = LAB.profileSentences(doc.text());
    assert.equal(rows.length, PP.splitSentences(doc.text()).length);
    rows.forEach(function (r, i) {
      assert.equal(r.index, i);
      assert.ok(r.words > 0);
    });
  });
});

test('profiler: empty text yields no rows', () => {
  assert.equal(LAB.profileSentences('').length, 0);
  assert.equal(LAB.profileSentences('   ').length, 0);
});

test('levers: returns at most eight entries', () => {
  const levers = LAB.rewriteLevers(DATA.samples.notice, OPTS);
  assert.ok(levers.length <= 8);
  assert.ok(levers.length > 0);
});

test('levers: sorted by estDrop then words', () => {
  const levers = LAB.rewriteLevers(DATA.samples.notice, OPTS);
  for (let i = 1; i < levers.length; i++) {
    assert.ok(levers[i].estDrop <= levers[i - 1].estDrop + 1e-9);
  }
});

LAB.DOCS.forEach(function (doc) {
  test('levers ' + doc.id + ': every drop is nonnegative and honest', () => {
    const levers = LAB.rewriteLevers(doc.text(), OPTS);
    levers.forEach(function (lv) {
      assert.ok(lv.estDrop >= 0);
      assert.ok(typeof lv.index === 'number');
      assert.ok(lv.profile.words > 0);
    });
  });
});

test('levers: estDrop equals the clamped rescore of every changed lever', () => {
  const text = LAB.DOCS[3].text();
  const sents = PP.splitSentences(text);
  const before = PP.report(text);
  const levers = LAB.rewriteLevers(text, OPTS);
  levers.forEach(function (lv) {
    if (!lv.changed) {
      assert.equal(lv.estDrop, 0);
      return;
    }
    const rebuilt = sents.slice();
    rebuilt[lv.index] = lv.suggestion;
    const after = PP.report(rebuilt.join(' '));
    const want = PP.round1(Math.max(0, before.kincaid - after.kincaid));
    assert.equal(lv.estDrop, want, 'lever ' + lv.index);
  });
});

test('levers: a sentence rewrite that worsens the doc clamps to zero', () => {
  const text = LAB.DOCS[3].text();
  const sents = PP.splitSentences(text);
  const before = PP.report(text);
  const levers = LAB.rewriteLevers(text, OPTS);
  levers.forEach(function (lv) {
    if (!lv.changed) return;
    const rebuilt = sents.slice();
    rebuilt[lv.index] = lv.suggestion;
    const after = PP.report(rebuilt.join(' '));
    if (after.kincaid > before.kincaid) assert.equal(lv.estDrop, 0);
  });
});

test('levers: changed flag is false when the bench alters nothing', () => {
  const levers = LAB.rewriteLevers('The cat sat. The dog ran. The bird sang. The sun rose. The wind blew.', OPTS);
  levers.forEach(function (lv) {
    assert.equal(lv.changed, false);
    assert.equal(lv.estDrop, 0);
  });
});

test('levers: empty text yields an empty list', () => {
  assert.deepEqual(LAB.rewriteLevers('', OPTS), []);
  assert.deepEqual(LAB.rewriteLevers('!!!', OPTS), []);
});

test('levers: limit parameter is honored', () => {
  const levers = LAB.rewriteLevers(DATA.samples.notice, OPTS, null, 3);
  assert.ok(levers.length <= 3);
});

test('levers: a long document only rescores its longest sentences', () => {
  const parts = [];
  for (let i = 0; i < 40; i++) parts.push('The cat sat.');
  parts.push('Please be advised that the district has finalized its implementation plan for the revised attendance protocol and guardians must utilize the portal immediately.');
  const levers = LAB.rewriteLevers(parts.join(' '), OPTS);
  assert.ok(levers.length >= 1);
  const top = levers[0];
  assert.ok(top.profile.words > 20);
});

test('p90: nearest rank on a known array', () => {
  const sents = [];
  for (let i = 1; i <= 10; i++) sents.push(Array.from({ length: i }, function () { return 'w'; }).join(' ') + '.');
  assert.equal(LAB.p90SentenceWords(sents), 9);
});

test('p90: single sentence and empty input', () => {
  assert.equal(LAB.p90SentenceWords(['one two three four five.']), 5);
  assert.equal(LAB.p90SentenceWords([]), 0);
});

/* ---------- canonical JSON ---------- */

test('canonicalJson: sorts object keys recursively', () => {
  assert.equal(LAB.canonicalJson({ b: 1, a: { d: 2, c: 3 } }), '{"a":{"c":3,"d":2},"b":1}');
});

test('canonicalJson: arrays keep order', () => {
  assert.equal(LAB.canonicalJson([3, 1, 2]), '[3,1,2]');
});

test('canonicalJson: primitives serialize like JSON.stringify', () => {
  assert.equal(LAB.canonicalJson('x'), '"x"');
  assert.equal(LAB.canonicalJson(4), '4');
  assert.equal(LAB.canonicalJson(null), 'null');
  assert.equal(LAB.canonicalJson(true), 'true');
});

test('canonicalJson: deterministic across key insertion order', () => {
  const a = LAB.canonicalJson({ x: 1, y: 2, z: 3 });
  const b = LAB.canonicalJson({ z: 3, y: 2, x: 1 });
  assert.equal(a, b);
});

test('canonicalJson: an own __proto__ key serializes safely', () => {
  const obj = JSON.parse('{"__proto__":1,"a":2}');
  const out = LAB.canonicalJson(obj);
  assert.equal(out, '{"__proto__":1,"a":2}');
});

/* ---------- audit brief ---------- */

test('brief: schema fields are complete', () => {
  const b = LAB.buildBrief(STATE);
  ['format', 'tool', 'labVersion', 'digestNote', 'band', 'toggles', 'jargonBasis',
    'focusedDocument', 'liveText', 'documents'].forEach(function (k) {
    assert.ok(Object.prototype.hasOwnProperty.call(b, k), k);
  });
  assert.equal(b.format, 'plainpage-audit-v1');
  assert.equal(b.documents.length, 6);
});

test('brief: band echoes the chosen target', () => {
  const b = LAB.buildBrief({ b: 2, text: '', s: 1, w: 1 });
  assert.equal(b.band.id, '8-9');
  assert.equal(b.band.max, 9);
});

test('brief: toggles echo the bench state', () => {
  const b = LAB.buildBrief({ s: 0, w: 1, text: '', b: 1 });
  assert.deepEqual(b.toggles, { splitSentences: false, wordSwaps: true });
});

test('brief: liveText carries the live document', () => {
  const b = LAB.buildBrief({ text: 'hello world', s: 1, w: 1, b: 1 });
  assert.equal(b.liveText, 'hello world');
  assert.equal(b.documents[5].id, 'live');
});

test('brief: focusedDocument names the selected document', () => {
  assert.equal(LAB.buildBrief({ d: 0, text: '', s: 1, w: 1, b: 1 }).focusedDocument, 'District Notice');
  assert.equal(LAB.buildBrief({ d: 5, text: '', s: 1, w: 1, b: 1 }).focusedDocument, 'Your Text');
});

test('digest: same brief always digests the same', () => {
  const a = LAB.digestBrief(LAB.buildBrief(STATE));
  const b = LAB.digestBrief(LAB.buildBrief(STATE));
  assert.equal(a, b);
  assert.match(a, /^[0-9a-f]{64}$/);
});

test('digest: a different state digests differently', () => {
  const a = LAB.digestBrief(LAB.buildBrief({ text: 'a', s: 1, w: 1, b: 1 }));
  const b = LAB.digestBrief(LAB.buildBrief({ text: 'b', s: 1, w: 1, b: 1 }));
  assert.notEqual(a, b);
});

test('parity: one digest across page payload, JSON, CSV header, MD footer', () => {
  const p = LAB.payloadFor(STATE);
  const j = JSON.parse(p.json);
  const csvDigest = p.csv.match(/^# sha256: ([0-9a-f]{64})$/m)[1];
  const mdDigest = p.md.match(/^sha256: ([0-9a-f]{64})$/m)[1];
  assert.equal(j.digest, p.digest);
  assert.equal(csvDigest, p.digest);
  assert.equal(mdDigest, p.digest);
});

test('payload: unchanged state returns the identical cached object', () => {
  const a = LAB.payloadFor(STATE);
  const b = LAB.payloadFor(STATE);
  assert.equal(a, b);
});

test('payload: a state change rebuilds the payload', () => {
  const a = LAB.payloadFor(STATE);
  const b = LAB.payloadFor({ d: 5, b: 1, s: 1, w: 1, t: 0, text: 'Different text.' });
  assert.notEqual(a, b);
  assert.notEqual(a.digest, b.digest);
});

test('payload: text change alone changes the key', () => {
  const a = LAB.stateKey({ text: 'one', s: 1, w: 1, b: 1, d: 5, t: 0 });
  const b = LAB.stateKey({ text: 'two', s: 1, w: 1, b: 1, d: 5, t: 0 });
  assert.notEqual(a, b);
});

test('payload: tab choice does not change the brief key', () => {
  const a = LAB.stateKey({ text: 'x', s: 1, w: 1, b: 1, d: 5, t: 0 });
  const b = LAB.stateKey({ text: 'x', s: 1, w: 1, b: 1, d: 5, t: 4 });
  assert.equal(a, b);
});

/* ---------- exports ---------- */

test('exportJson: parses and carries format, digest and brief', () => {
  const p = LAB.payloadFor(STATE);
  const j = JSON.parse(p.json);
  assert.equal(j.format, LAB.BRIEF_FORMAT_JSON);
  assert.equal(j.brief.format, 'plainpage-audit-v1');
  assert.equal(j.digest, LAB.digestBrief(j.brief));
  assert.ok(/SHA-256/.test(j.digestAlgorithm));
});

test('exportJson: ends with a newline and is deterministic', () => {
  const p = LAB.payloadFor(STATE);
  assert.ok(p.json.endsWith('\n'));
  assert.equal(p.json, LAB.exportJson(LAB.buildBrief(STATE)));
});

test('exportCsv: one header row plus six data rows', () => {
  const p = LAB.payloadFor(STATE);
  const lines = p.csv.split('\n').filter(function (l) { return l && l[0] !== '#'; });
  assert.equal(lines.length, 7);
  assert.equal(lines[0], LAB.CSV_HEAD.map(LAB.csvCell).join(','));
});

test('exportCsv: provenance header carries the canonical digest', () => {
  const p = LAB.payloadFor(STATE);
  assert.ok(p.csv.startsWith('# ' + LAB.BRIEF_FORMAT_CSV + '\n# sha256: ' + p.digest + '\n'));
});

test('exportCsv: trailing verify line checks the file body', () => {
  const p = LAB.payloadFor(STATE);
  const m = p.csv.match(/\n# verify: ([0-9a-f]{64})\n$/);
  assert.ok(m, 'verify line present');
  const body = p.csv.slice(0, p.csv.lastIndexOf('\n# verify:'));
  assert.equal(SHA.sha256Hex(body), m[1]);
});

test('exportCsv: every doc row carries the format and band', () => {
  const p = LAB.payloadFor(STATE);
  const dataLines = p.csv.split('\n').filter(function (l) { return l && l[0] !== '#'; }).slice(1);
  assert.equal(dataLines.length, 6);
  dataLines.forEach(function (l) {
    assert.ok(l.startsWith('"plainpage-audit-v1","6-7"'));
  });
});

test('exportMarkdown: opens with the title and a per document table', () => {
  const p = LAB.payloadFor(STATE);
  assert.ok(p.md.startsWith('# PlainPage Readability Audit Brief'));
  const rows = p.md.split('\n').filter(function (l) { return l.startsWith('| ') && !l.startsWith('| Document') && !l.startsWith('| ---'); });
  assert.equal(rows.length, 6);
});

test('exportMarkdown: footer carries the canonical digest and a verify digest', () => {
  const p = LAB.payloadFor(STATE);
  assert.ok(p.md.indexOf('\nsha256: ' + p.digest + '\n') !== -1);
  const m = p.md.match(/\nverify: ([0-9a-f]{64})\n$/);
  assert.ok(m, 'verify digest present');
});

test('csvCell: neutralizes formula triggers', () => {
  assert.equal(LAB.csvCell('=cmd'), '"\'=cmd"');
  assert.equal(LAB.csvCell('+cmd'), '"\'+cmd"');
  assert.equal(LAB.csvCell('-cmd'), '"\'-cmd"');
  assert.equal(LAB.csvCell('@cmd'), '"\'@cmd"');
  assert.equal(LAB.csvCell('\tcmd'), '"\'\tcmd"');
});

test('csvCell: neutralizes a formula after leading spaces', () => {
  assert.equal(LAB.csvCell('  =cmd'), '"\'  =cmd"');
});

test('csvCell: wraps and escapes quotes', () => {
  assert.equal(LAB.csvCell('say "hi"'), '"say ""hi"""');
  assert.equal(LAB.csvCell('plain'), '"plain"');
});

test('csvCell: strips line breaks into spaces', () => {
  assert.equal(LAB.csvCell('a\nb\rc'), '"a b c"');
});

test('csvCell: null and undefined become empty cells', () => {
  assert.equal(LAB.csvCell(null), '""');
  assert.equal(LAB.csvCell(undefined), '""');
  assert.equal(LAB.csvCell(0), '"0"');
});

/* ---------- replay and verify ---------- */

test('replay: a fresh brief replays every number', () => {
  const r = LAB.replayBrief(LAB.buildBrief(STATE));
  assert.equal(r.ok, true, r.detail);
});

test('replay: a wrong number inside a valid brief is caught', () => {
  const brief = LAB.buildBrief(STATE);
  brief.documents[0].words += 1;
  const r = LAB.replayBrief(brief);
  assert.equal(r.ok, false);
});

test('replay: a wrong grade inside a valid brief is caught', () => {
  const brief = LAB.buildBrief(STATE);
  brief.documents[2].grades.before.fk = 99;
  const r = LAB.replayBrief(brief);
  assert.equal(r.ok, false);
});

test('replay: a non brief object fails honestly', () => {
  assert.equal(LAB.replayBrief({}).ok, false);
  assert.equal(LAB.replayBrief(null).ok, false);
  assert.equal(LAB.replayBrief('x').ok, false);
});

test('verify: fresh JSON export verifies', () => {
  const p = LAB.payloadFor(STATE);
  const v = LAB.verifyExport(p.json);
  assert.equal(v.ok, true, v.detail);
  assert.equal(v.mode, 'json');
});

test('verify: fresh CSV export verifies', () => {
  const p = LAB.payloadFor(STATE);
  const v = LAB.verifyExport(p.csv);
  assert.equal(v.ok, true, v.detail);
  assert.equal(v.mode, 'text');
});

test('verify: fresh Markdown export verifies', () => {
  const p = LAB.payloadFor(STATE);
  const v = LAB.verifyExport(p.md);
  assert.equal(v.ok, true, v.detail);
  assert.equal(v.mode, 'text');
});

test('verify: a one character edit to the JSON is caught', () => {
  const p = LAB.payloadFor(STATE);
  const bad = p.json.replace('"labVersion": "1.0.0"', '"labVersion": "1.0.1"');
  assert.equal(LAB.verifyExport(bad).ok, false);
});

test('verify: a one word edit to the CSV is caught', () => {
  const p = LAB.payloadFor(STATE);
  const bad = p.csv.replace('"District Notice"', '"District Notices"');
  assert.equal(LAB.verifyExport(bad).ok, false);
});

test('verify: a one word edit to the Markdown is caught', () => {
  const p = LAB.payloadFor(STATE);
  const bad = p.md.replace('| Plain Letter |', '| Plain Letters |');
  assert.equal(LAB.verifyExport(bad).ok, false);
});

test('verify: a doctored digest inside JSON is caught by replay', () => {
  const j = JSON.parse(LAB.payloadFor(STATE).json);
  j.brief.documents[0].words = 999;
  j.digest = LAB.digestBrief(j.brief);
  const v = LAB.verifyExport(JSON.stringify(j));
  assert.equal(v.ok, false);
});

test('verify: garbage input fails honestly', () => {
  const v = LAB.verifyExport('not an export at all');
  assert.equal(v.ok, false);
});

test('verify: empty input fails honestly', () => {
  assert.equal(LAB.verifyExport('').ok, false);
  assert.equal(LAB.verifyExport('   ').ok, false);
  assert.equal(LAB.verifyExport(null).ok, false);
});

test('verify: non brief JSON fails honestly', () => {
  const v = LAB.verifyExport('{"format":"other","digest":"x"}');
  assert.equal(v.ok, false);
});

/* ---------- bookmark codec ---------- */

test('codec: prefix and format constants', () => {
  assert.equal(LAB.BOOKMARK_PREFIX, '#pp=');
  assert.equal(LAB.TEXT_ENCODE_LIMIT, 1500);
});

for (let d = 0; d <= LAB.LIVE_INDEX; d++) {
  test('codec: round trips document index ' + d, () => {
    const enc = LAB.encodeBookmark({ d: d, b: 2, s: 1, w: 0, t: 3 });
    const dec = LAB.decodeBookmark(enc);
    assert.ok(dec, enc);
    assert.equal(dec.d, d);
    assert.equal(dec.b, 2);
    assert.equal(dec.s, 1);
    assert.equal(dec.w, 0);
    assert.equal(dec.t, 3);
  });
}

for (let b = 0; b < PP.gradeBands.length; b++) {
  test('codec: round trips band index ' + b, () => {
    const dec = LAB.decodeBookmark(LAB.encodeBookmark({ d: 0, b: b, s: 1, w: 1, t: 0 }));
    assert.equal(dec.b, b);
  });
}

for (let t = 0; t < 5; t++) {
  test('codec: round trips tab index ' + t, () => {
    const dec = LAB.decodeBookmark(LAB.encodeBookmark({ d: 0, b: 0, s: 0, w: 0, t: t }));
    assert.equal(dec.t, t);
  });
}

test('codec: round trips all four toggle combos', () => {
  [[0, 0], [0, 1], [1, 0], [1, 1]].forEach(function (combo) {
    const dec = LAB.decodeBookmark(LAB.encodeBookmark({ d: 0, b: 0, s: combo[0], w: combo[1], t: 0 }));
    assert.equal(dec.s, combo[0]);
    assert.equal(dec.w, combo[1]);
  });
});

test('codec: live text round trips through x', () => {
  const dec = LAB.decodeBookmark(LAB.encodeBookmark({ d: 5, b: 1, s: 1, w: 1, t: 0, text: 'The cat sat.' }));
  assert.equal(dec.text, 'The cat sat.');
});

test('codec: unicode live text round trips', () => {
  const dec = LAB.decodeBookmark(LAB.encodeBookmark({ d: 5, b: 1, s: 1, w: 1, t: 0, text: 'café résumé 123' }));
  assert.equal(dec.text, 'café résumé 123');
});

test('codec: newlines in live text round trip', () => {
  const dec = LAB.decodeBookmark(LAB.encodeBookmark({ d: 5, b: 1, s: 1, w: 1, t: 0, text: 'one\ntwo' }));
  assert.equal(dec.text, 'one\ntwo');
});

test('codec: x is omitted when text exceeds the limit', () => {
  const enc = LAB.encodeBookmark({ d: 5, b: 1, s: 1, w: 1, t: 0, text: 'a'.repeat(1501) });
  assert.ok(enc.indexOf('.x') === -1);
});

test('codec: x is omitted for non live documents', () => {
  const enc = LAB.encodeBookmark({ d: 0, b: 1, s: 1, w: 1, t: 0, text: 'ignored' });
  assert.ok(enc.indexOf('.x') === -1);
  const dec = LAB.decodeBookmark(enc);
  assert.equal(dec.text, '');
});

test('codec: x at exactly the limit still encodes', () => {
  const enc = LAB.encodeBookmark({ d: 5, b: 1, s: 1, w: 1, t: 0, text: 'a'.repeat(1500) });
  assert.ok(enc.indexOf('.x') !== -1);
});

const BAD_HASHES = [
  '',
  'garbage',
  '#pp=',
  '#pp=v2.d0.b0.s0.w0.t0',
  '#pp=v1.d6.b0.s0.w0.t0',
  '#pp=v1.d0.b5.s0.w0.t0',
  '#pp=v1.d0.b0.s2.w0.t0',
  '#pp=v1.d0.b0.s0.w2.t0',
  '#pp=v1.d0.b0.s0.w0.t5',
  '#pp=v1.d0.b0.s0.w0',
  '#pp=v1.d0.b0.s0.w0.t0.extra',
  '#pp=v1.d0.b0.s0.w0.t0.',
  '#pp=v1.d0.b0.s0.w0.t-1',
  '#pp=v1.d-1.b0.s0.w0.t0',
  '#pp=v1.dx.b0.s0.w0.t0',
  '#pp=v1.d0.b0.s0.w0.t0.__proto__1',
  '#pp=v1.d0.b0.s0.w0.t0.constructor0',
  '#pp=v1.d0.b0.s0.w0.t0.x%ZZ',
  '#pp=v1.d0.b0.s0.w0.t0.xabc',
  '#pp=v1.d0.b0.s0.w0.t0.x' + 'a'.repeat(1600),
  '#pp=v1.d0.b0.s0.w0.t0.xone',
  '#pp=v1.b0.d0.s0.w0.t0',
  '#PP=v1.d0.b0.s0.w0.t0',
  'pp=v1.d0.b0.s0.w0.t0',
  '#pp=v1.d0.b0.s0.w0.t0..xabc',
  '#pp=v1.d0.b0.s0.w0.t0.x',
  '#pp=v1.d0.b0.s0.w0.t0.constructor',
  '#pp=v1.d0.b0.s0.w0.t0.toString0'
];

BAD_HASHES.forEach(function (h, i) {
  test('codec: malformed hash rejected, case ' + i, () => {
    assert.equal(LAB.decodeBookmark(h), null, JSON.stringify(h.slice(0, 60)));
  });
});

test('codec: x on a non live document is rejected', () => {
  assert.equal(LAB.decodeBookmark('#pp=v1.d0.b0.s0.w0.t0.x' + encodeURIComponent('text')), null);
});

test('codec: control characters in decoded text are rejected', () => {
  const h = '#pp=v1.d5.b0.s0.w0.t0.x' + encodeURIComponent('ab\x01c');
  assert.equal(LAB.decodeBookmark(h), null);
});

test('codec: an overlong hash is rejected outright', () => {
  const h = '#pp=v1.d5.b0.s0.w0.t0.x' + 'a'.repeat(7000);
  assert.equal(LAB.decodeBookmark(h), null);
});

test('codec: encode output matches the strict format', () => {
  const enc = LAB.encodeBookmark({ d: 3, b: 2, s: 0, w: 1, t: 4 });
  assert.equal(enc, '#pp=v1.d3.b2.s0.w1.t4');
});

test('normalizeState: hostile own keys never copy through', () => {
  const evil = JSON.parse('{"d":0,"b":1,"s":1,"w":1,"t":0,"text":"x","__proto__":{"polluted":true},"constructor":"evil"}');
  const st = LAB.normalizeState(evil);
  assert.equal(st.polluted, undefined);
  assert.equal({}.polluted, undefined);
  assert.ok(!Object.prototype.hasOwnProperty.call(st, 'constructor'));
});

test('normalizeState: defaults fill a missing or partial state', () => {
  const st = LAB.normalizeState({});
  assert.equal(st.d, LAB.LIVE_INDEX);
  assert.equal(st.b, 1);
  assert.equal(st.s, 1);
  assert.equal(st.w, 1);
  assert.equal(st.t, 0);
  assert.equal(st.text, '');
});

test('normalizeState: out of range fields fall back to defaults', () => {
  const st = LAB.normalizeState({ d: 99, b: -1, s: 5, w: 2, t: 99 });
  assert.equal(st.d, LAB.LIVE_INDEX);
  assert.equal(st.b, 1);
  assert.equal(st.s, 1);
  assert.equal(st.w, 1);
  assert.equal(st.t, 0);
});

test('normalizeState: non object input yields defaults', () => {
  assert.deepEqual(LAB.normalizeState(null), LAB.normalizeState({}));
  assert.deepEqual(LAB.normalizeState('x'), LAB.normalizeState({}));
  assert.deepEqual(LAB.normalizeState(42), LAB.normalizeState({}));
});

test('normalizeState: text coerces safely', () => {
  assert.equal(LAB.normalizeState({ text: 42 }).text, '42');
  assert.equal(LAB.normalizeState({ text: null }).text, '');
  assert.equal(LAB.normalizeState({ text: undefined }).text, '');
});

/* ---------- in page self tests ---------- */

test('selfTests: at least 14 checks and all pass', () => {
  const r = LAB.selfTests();
  assert.ok(r.total >= 14, r.total);
  assert.equal(r.passed, r.total);
  assert.equal(r.ok, true);
});

test('selfTests: every check has a unique name', () => {
  const r = LAB.selfTests();
  const names = r.tests.map(function (t) { return t.name; });
  assert.equal(new Set(names).size, names.length);
});

test('selfTests: results carry name and pass fields', () => {
  const r = LAB.selfTests();
  r.tests.forEach(function (t) {
    assert.ok(typeof t.name === 'string' && t.name.length > 4);
    assert.equal(typeof t.pass, 'boolean');
  });
});

/* ---------- misc helpers ---------- */

test('grades: null report yields null grades', () => {
  const g = LAB.grades(null);
  assert.deepEqual(g, { re: null, fk: null, fog: null, smog: null, dc: null });
});

test('grades: empty text yields null grades', () => {
  const g = LAB.grades(PP.report(''));
  assert.deepEqual(g, { re: null, fk: null, fog: null, smog: null, dc: null });
});

test('grades: platypus converts on all five scales', () => {
  const g = LAB.grades(PP.report('The Australian platypus is seemingly a hybrid mammal.'));
  assert.equal(g.fk, 12.6);
  assert.equal(g.fog, 18.2);
  assert.equal(g.dc, PP.daleChallGrade(PP.report('The Australian platypus is seemingly a hybrid mammal.').daleChall));
  assert.equal(g.re, PP.fleschGrade(18.94));
});

test('applyTransforms: order matches the bench', () => {
  const text = 'Please be advised that the utilization of complicated terminology is unfortunate and the committee must ascertain the facts before the commencement of proceedings next week.';
  const direct = PP.splitLongSentences(PP.replaceComplexWords(text, DATA.rewriteDictionary).text).text;
  assert.equal(LAB.applyTransforms(text, { split: true, words: true }), direct);
  assert.equal(LAB.applyTransforms(text, { split: true, words: false }), PP.splitLongSentences(text).text);
  assert.equal(LAB.applyTransforms(text, { split: false, words: true }), PP.replaceComplexWords(text, DATA.rewriteDictionary).text);
  assert.equal(LAB.applyTransforms(text, {}), text);
});

test('starterTerms: parses the shipped starter list', () => {
  const terms = LAB.starterTerms();
  assert.ok(terms.length > 80);
  assert.ok(terms.every(function (t) { return typeof t.term === 'string'; }));
});
