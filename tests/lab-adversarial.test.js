/*
 * Hostile input coverage for the Calibration Lab: empty, whitespace,
 * 100k character and punctuation only documents, pasted HTML and script
 * payloads, Unicode and emoji, NaN and Infinity fields, __proto__ and
 * constructor keys, CSV formula injection, malformed #pp= hashes, and
 * hostile verify inputs. Every function under test must either produce
 * correct output or refuse honestly; nothing may throw, hang, or turn
 * user text into markup.
 */
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const PP = require('../js/engine.js');
const DATA = require('../js/data.js');
const SHA = require('../js/sha256.js');
const LAB = require('../js/lab.js');

function refSha(str) {
  return crypto.createHash('sha256').update(str, 'utf8').digest('hex');
}

const BIG = 'Please be advised that the utilization of complicated terminology is unfortunate. '.repeat(1100); // ~100k chars
const XSS = '<script>alert(1)</script>';
const XSS2 = '<img src=x onerror=alert(1)>';
const OPTS = { split: true, words: true };
const BAND = PP.gradeBands[1];

/* ---------- hostile text into the comparator ---------- */

const HOSTILE_TEXTS = [
  ['empty string', ''],
  ['whitespace only', '   \n\t  \n '],
  ['punctuation only', '!!!???...;;;,,,'],
  ['single letter', 'a'],
  ['100k characters', BIG],
  ['script tag', XSS],
  ['img onerror', XSS2],
  ['html entities', '&lt;script&gt;&amp;&quot;'],
  ['emoji', '😀 🎉 📚 the cat sat on the mat 😀'],
  ['accented text', 'Café résumé naïve façade jalapeño'],
  ['rtl text', 'مرحبا بالعالم this is mixed'],
  ['zero width joiners', 'a‍b‍c ordinary words here'],
  ['numbers only', '1 2 3 4 5 6 7 8 9 10'],
  ['one huge word', 'a'.repeat(5000)],
  ['no sentence terminators', 'words and more words without any endings at all'],
  ['newlines only as breaks', 'first line\nsecond line\nthird line']
];

HOSTILE_TEXTS.forEach(function (pair, i) {
  test('hostile text ' + i + ' (' + pair[0] + ') runs the comparator without throwing', () => {
    const cmp = LAB.compareDocs({ d: 5, b: 1, s: 1, w: 1, t: 0, text: pair[1] });
    assert.equal(cmp.rows.length, 6);
    const live = cmp.rows[5];
    ['re', 'fk', 'fog', 'smog', 'dc'].forEach(function (k) {
      const v = live.grades.before[k];
      assert.ok(v === null || (typeof v === 'number' && isFinite(v)), k + ' = ' + v);
    });
    assert.ok(live.jargon.before >= 0);
    assert.ok(live.p90.before >= 0);
  });
});

test('hostile text: 100k char live text keeps exports consistent', () => {
  const p = LAB.payloadFor({ d: 5, b: 1, s: 1, w: 1, t: 0, text: BIG });
  assert.equal(JSON.parse(p.json).digest, p.digest);
  assert.equal(LAB.verifyExport(p.json).ok, true);
});

test('hostile text: 100k char text profiles in reasonable time', () => {
  const t0 = Date.now();
  const rows = LAB.profileSentences(BIG);
  assert.ok(rows.length > 100);
  assert.ok(Date.now() - t0 < 8000, 'profiling took ' + (Date.now() - t0) + 'ms');
});

test('hostile text: 100k char text levers without rescore blowup', () => {
  const t0 = Date.now();
  const levers = LAB.rewriteLevers(BIG, OPTS);
  assert.ok(levers.length <= 8);
  assert.ok(Date.now() - t0 < 15000, 'levers took ' + (Date.now() - t0) + 'ms');
});

/* ---------- XSS and markup stay literal ---------- */

test('xss: pasted script text stays literal inside the JSON export', () => {
  const p = LAB.payloadFor({ d: 5, b: 1, s: 1, w: 1, t: 0, text: XSS });
  const parsed = JSON.parse(p.json);
  assert.equal(parsed.brief.liveText, XSS);
  assert.equal(parsed.brief.documents[5].id, 'live');
});

test('xss: pasted markup stays inside CSV cells quoted', () => {
  const p = LAB.payloadFor({ d: 5, b: 1, s: 1, w: 1, t: 0, text: 'x' });
  p.csv.split('\n').forEach(function (line) {
    if (line && line[0] !== '#') {
      assert.ok(line.startsWith('"'), 'csv line unquoted: ' + line.slice(0, 40));
    }
  });
});

test('xss: markdown table cells carry document names only', () => {
  const p = LAB.payloadFor({ d: 5, b: 1, s: 1, w: 1, t: 0, text: XSS2 });
  const rows = p.md.split('\n').filter(function (l) { return l.startsWith('| ') && !l.startsWith('| Document') && !l.startsWith('| ---'); });
  assert.equal(rows.length, 6);
  rows.forEach(function (r) { assert.ok(r.indexOf('<img') === -1); });
});

test('xss: brief round trips markup verbatim through JSON', () => {
  const brief = LAB.buildBrief({ text: XSS + ' ' + XSS2, s: 1, w: 1, b: 1 });
  const out = JSON.parse(LAB.exportJson(brief));
  assert.equal(out.brief.liveText, XSS + ' ' + XSS2);
});

test('xss: canonicalJson of a key containing markup serializes safely', () => {
  const obj = {};
  obj[XSS] = 1;
  assert.equal(LAB.canonicalJson(obj), '{"<script>alert(1)</script>":1}');
});

/* ---------- unicode and encoding hostility ---------- */

test('unicode: sha256 parity on emoji and astral planes', () => {
  ['😀🎉📚', '𝒳𝒴𝓏', '𝕏𝕐𝕑', '한국어 텍스트'].forEach(function (s) {
    assert.equal(SHA.sha256Hex(s), refSha(s), s);
  });
});

test('unicode: live text with emoji survives the codec', () => {
  const dec = LAB.decodeBookmark(LAB.encodeBookmark({ d: 5, b: 1, s: 1, w: 1, t: 0, text: 'cat 😀 sat' }));
  assert.equal(dec.text, 'cat 😀 sat');
});

test('unicode: emoji documents produce a valid brief and digest', () => {
  const p = LAB.payloadFor({ d: 5, b: 1, s: 1, w: 1, t: 0, text: '😀 the cat sat' });
  assert.match(p.digest, /^[0-9a-f]{64}$/);
  assert.equal(JSON.parse(p.json).brief.liveText, '😀 the cat sat');
});

/* ---------- NaN, Infinity and type hostility ---------- */

test('nan: codec fields coerce through normalizeState', () => {
  const st = LAB.normalizeState({ d: NaN, b: Infinity, s: -Infinity, w: 1.9, t: 'x', text: 0 });
  assert.equal(st.d, LAB.LIVE_INDEX);
  assert.equal(st.b, 1);
  assert.equal(st.s, 1);
  assert.equal(st.w, 1);
  assert.equal(st.t, 0);
  assert.equal(st.text, '0');
});

test('nan: compareDocs on hostile state still produces rows', () => {
  const cmp = LAB.compareDocs({ d: NaN, b: null, s: 'yes', w: {}, t: [], text: 'a' });
  assert.equal(cmp.rows.length, 6);
});

test('nan: buildBrief never emits NaN into the payload', () => {
  const brief = LAB.buildBrief({ d: 5, b: 1, s: 1, w: 1, t: 0, text: 'a' });
  const json = LAB.canonicalJson(brief);
  assert.equal(json.indexOf('NaN'), -1);
  assert.equal(json.indexOf('Infinity'), -1);
});

test('nan: csvCell on numbers and booleans stringifies', () => {
  assert.equal(LAB.csvCell(3.7), '"3.7"');
  assert.equal(LAB.csvCell(true), '"true"');
  assert.equal(LAB.csvCell(NaN), '"NaN"');
});

/* ---------- prototype and constructor hostility ---------- */

test('proto: __proto__ key in a parsed state object does not pollute', () => {
  const st = LAB.normalizeState(JSON.parse('{"d":0,"b":1,"s":1,"w":1,"t":0,"__proto__":{"isAdmin":true}}'));
  assert.equal(st.isAdmin, undefined);
  assert.equal({}.isAdmin, undefined);
  assert.equal(st.d, 0);
});

test('proto: canonicalJson of hostile keys keeps them as data', () => {
  const out = LAB.canonicalJson(JSON.parse('{"__proto__":5,"constructor":6,"prototype":7}'));
  assert.equal(out, '{"__proto__":5,"constructor":6,"prototype":7}');
});

test('proto: hash segments that look like dunder keys are rejected', () => {
  assert.equal(LAB.decodeBookmark('#pp=v1.d0.b0.s0.w0.t0.__proto__1'), null);
  assert.equal(LAB.decodeBookmark('#pp=v1.d0.b0.s0.w0.t0.constructor1'), null);
  assert.equal(LAB.decodeBookmark('#pp=v1.d0.b0.s0.w0.t0.prototype1'), null);
  assert.equal(LAB.decodeBookmark('#pp=v1.d0.b0.s0.w0.t0.hasOwnProperty1'), null);
});

test('proto: pollution check after decoding hostile hashes', () => {
  ['#pp=v1.d0.b0.s0.w0.t0.__proto__1', '#pp=v1.d0.b0.s0.w0.t0.x' + encodeURIComponent('{"__proto__":1}')].forEach(function (h) {
    LAB.decodeBookmark(h);
    assert.equal({}.polluted, undefined, h.slice(0, 50));
  });
});

/* ---------- CSV formula injection ---------- */

const CSV_INJECTIONS = ['=cmd|\'/c calc\'!A1', '+1+1', '-2+3', '@SUM(1,2)', '\t=calc', ' =HYPERLINK("x")', '  +cmd', '=1+1', '@info', '-999'];

CSV_INJECTIONS.forEach(function (cell, i) {
  test('csv injection ' + i + ' is prefixed and quoted', () => {
    const out = LAB.csvCell(cell);
    assert.ok(out.startsWith('"\''), out);
    assert.ok(out.endsWith('"'));
  });
});

test('csv: ordinary text is not over escaped', () => {
  assert.equal(LAB.csvCell('District Notice'), '"District Notice"');
  assert.equal(LAB.csvCell('words go here'), '"words go here"');
});

test('csv: a cell of only quotes escapes fully', () => {
  assert.equal(LAB.csvCell('""'), '""""""');
});

/* ---------- malformed #pp= hashes, a bigger sweep ---------- */

const MORE_BAD = [
  '#pp=v1.d0.b0.s0.w0.t0#',
  '#pp=v1.d0.b0.s0.w0.t0 ',
  ' #pp=v1.d0.b0.s0.w0.t0',
  '#pp=v1.d0.b0.s0.w0.t0.x%0',
  '#pp=v1.d0.b0.s0.w0.t0.x%',
  '#pp=v1.d0.b0.s0.w0.t0.x' + encodeURIComponent('\x01'),
  '#pp=v1.d0.b0.s0.w0.t0.x' + encodeURIComponent('\u001f'),
  '#pp=v1.d0.b0.s0.w0.t0.x' + encodeURIComponent('a'.repeat(1501)),
  '#pp=v1.d0.b0.s0.w0.t0.x' + encodeURIComponent('a'.repeat(1500)) + 'extra',
  '#pp=v1.d00.b0.s0.w0.t0',
  '#pp=v1.d0.b0.s0.w0.t00',
  '#pp=v1.d0.b0.s0.w0.t0.t1',
  '#pp=v1.d0.b0.s0.w0.t0.b1',
  '#pp=v1..d0.b0.s0.w0.t0',
  '#pp=v1.d0.b0.s0.w0.t0,x',
  '#pp=v1.d0;b0.s0.w0.t0',
  '#pp=v1.d0.b0.s0.w0.t0\ttext',
  '#pp=v1.d0.b0.s0.w0.t0 x',
  '#pp=v1.d0.b0.s0.w0.t0%20',
  '#pp=v1.d0.b0.s0.w0.t0.xone.two.three',
  '#pp=v1.d0.b0.s0.w0.t0.x' + encodeURIComponent('tab\tok').replace('%09', '%0B'),
  null,
  undefined,
  42,
  {},
  []
];

MORE_BAD.forEach(function (h, i) {
  test('malformed hash sweep ' + i + ' refuses or normalizes safely', () => {
    if (h === '#pp=v1.d0.b0.s0.w0.t0.xone.two.three') {
      // dots inside x are part of the encoded value; 'one.two.three' decodes fine and is legal text
      const dec = LAB.decodeBookmark(h);
      assert.ok(dec === null || dec.text === 'one.two.three');
      return;
    }
    assert.equal(LAB.decodeBookmark(h), null, JSON.stringify(String(h).slice(0, 60)));
  });
});

test('codec: a valid x with dots inside decodes', () => {
  const h = '#pp=v1.d5.b0.s0.w0.t0.x' + encodeURIComponent('one.two.three');
  const dec = LAB.decodeBookmark(h);
  assert.equal(dec.text, 'one.two.three');
});

/* ---------- hostile verify inputs ---------- */

test('verify: a JSON brief with doctored digest is caught', () => {
  const j = JSON.parse(LAB.payloadFor({ text: 'x', s: 1, w: 1, b: 1 }).json);
  j.digest = '0'.repeat(64);
  assert.equal(LAB.verifyExport(JSON.stringify(j)).ok, false);
});

test('verify: JSON with a truncated digest is caught', () => {
  const j = JSON.parse(LAB.payloadFor({ text: 'x', s: 1, w: 1, b: 1 }).json);
  j.digest = j.digest.slice(0, 20);
  assert.equal(LAB.verifyExport(JSON.stringify(j)).ok, false);
});

test('verify: an uppercase digest inside JSON is normalized', () => {
  const j = JSON.parse(LAB.payloadFor({ text: 'x', s: 1, w: 1, b: 1 }).json);
  j.digest = j.digest.toUpperCase();
  // digest mismatch is not possible to dodge by case alone since we lowercase
  const v = LAB.verifyExport(JSON.stringify(j));
  assert.equal(v.ok, true, v.detail);
});

test('verify: csv with an edited canonical stamp is caught by the body digest', () => {
  const p = LAB.payloadFor({ text: 'x', s: 1, w: 1, b: 1 });
  const bad = p.csv.replace('# sha256: ' + p.digest, '# sha256: ' + 'a'.repeat(64));
  assert.equal(LAB.verifyExport(bad).ok, false);
});

test('verify: md with an edited footer digest is caught by the body digest', () => {
  const p = LAB.payloadFor({ text: 'x', s: 1, w: 1, b: 1 });
  const bad = p.md.replace('sha256: ' + p.digest, 'sha256: ' + 'b'.repeat(64));
  assert.equal(LAB.verifyExport(bad).ok, false);
});

test('verify: 100k of garbage text fails fast and honestly', () => {
  const v = LAB.verifyExport('x'.repeat(100000));
  assert.equal(v.ok, false);
  assert.equal(v.mode, null);
});

test('verify: a csv sliced mid table is caught', () => {
  const p = LAB.payloadFor({ text: 'x', s: 1, w: 1, b: 1 });
  const cut = p.csv.slice(0, p.csv.lastIndexOf('\n', p.csv.length - 80)) + '\n# verify: ' + '0'.repeat(64) + '\n';
  assert.equal(LAB.verifyExport(cut).ok, false);
});

test('verify: replay refuses a brief with an unknown band', () => {
  const brief = LAB.buildBrief({ text: 'x', s: 1, w: 1, b: 1 });
  brief.band.id = 'k-12';
  assert.equal(LAB.replayBrief(brief).ok, false);
});

test('verify: replay refuses a brief with an unknown document id', () => {
  const brief = LAB.buildBrief({ text: 'x', s: 1, w: 1, b: 1 });
  brief.documents.push({ id: 'madeup', name: 'Fake', grades: { before: {}, after: {} }, jargon: {}, passives: {}, p90: {}, verdicts: {} });
  const r = LAB.replayBrief(brief);
  assert.equal(r.ok, false);
});

/* ---------- determinism under pressure ---------- */

test('determinism: comparator output is identical across runs', () => {
  const a = JSON.stringify(LAB.compareDocs({ d: 5, b: 2, s: 1, w: 1, t: 0, text: 'The utilization of complicated terminology is unfortunate.' }));
  const b = JSON.stringify(LAB.compareDocs({ d: 5, b: 2, s: 1, w: 1, t: 0, text: 'The utilization of complicated terminology is unfortunate.' }));
  assert.equal(a, b);
});

test('determinism: exports are byte identical for the same state', () => {
  const a = LAB.payloadFor({ text: 'x', s: 1, w: 1, b: 1 });
  const b = LAB.payloadFor({ text: 'x', s: 1, w: 1, b: 1 });
  assert.equal(a.json, b.json);
  assert.equal(a.csv, b.csv);
  assert.equal(a.md, b.md);
});

test('determinism: brief contains no timestamps or randomness', () => {
  const j = LAB.canonicalJson(LAB.buildBrief({ text: 'x', s: 1, w: 1, b: 1 }));
  assert.equal(j.indexOf('Date'), -1);
  assert.equal(j.indexOf('random'), -1);
  assert.equal(j.indexOf('time'), -1, 'no time field');
});

/* ---------- engine edges the lab sits on ---------- */

test('edge: single sentence doc still profiles and scores', () => {
  const rows = LAB.profileSentences('The quick brown fox jumps over the lazy dog.');
  assert.equal(rows.length, 1);
  const levers = LAB.rewriteLevers('The quick brown fox jumps over the lazy dog.', OPTS);
  assert.ok(levers.length <= 1);
});

test('edge: text with only numbers produces a valid row', () => {
  const cmp = LAB.compareDocs({ text: '1 2 3.', s: 1, w: 1, b: 1 });
  const row = cmp.rows[5];
  assert.ok(row.words === 3);
});

test('edge: sentence profiler respects a custom term list', () => {
  const terms = PP.parseTermList('zanzibar = plain');
  const p = LAB.profileSentence('We went to zanzibar.', terms);
  assert.equal(p.jargon, 1);
});

test('edge: comparator respects a custom term list', () => {
  const terms = PP.parseTermList('cat = feline');
  const cmp = LAB.compareDocs({ text: 'The cat sat.', s: 1, w: 1, b: 1 }, terms);
  assert.equal(cmp.rows[5].jargon.before, 1);
});

test('edge: sha256 of a 2MB string completes', () => {
  const digest = SHA.sha256Hex('ab'.repeat(1048576));
  assert.equal(digest, refSha('ab'.repeat(1048576)));
});


test('batch4 csv guard covers invisible unicode prefixes and numeric negatives', () => {
  for (const input of ['\u200b=cmd', '\ufeff=cmd', '\u00a0=cmd', '\u2060@cmd', ' \u200b\t=cmd']) {
    const out = LAB.csvCell(input);
    assert.ok((out.charAt(0) === '"' && out.charAt(1) === "'") || out.startsWith("'"), input + ' -> ' + out);
  }
  assert.ok(!LAB.csvCell(-12.5).includes("'"));
});

test('batch4 display truncations count code points instead of UTF-16 units', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const labUi = fs.readFileSync(path.join(__dirname, '..', 'js', 'lab-ui.js'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'js', 'app.js'), 'utf8');
  assert.equal(/(?:p\.text|lv\.profile\.text)\.slice\(0, (?:137|157|217)\)/.test(labUi), false);
  assert.equal(/exampleText\.slice\(0, 217\)/.test(app), false);
  assert.ok(labUi.includes('Array.from(p.text).slice(0, 137)'));
  assert.ok(labUi.includes('Array.from(lv.profile.text).slice(0, 217)'));
});

test('canonicalJson stays linear and rejects deep or cyclic structures honestly', () => {
  let nested = 0;
  for (let i = 0; i < 40; i++) nested = { a: nested };
  const t0 = Date.now();
  assert.equal(typeof LAB.canonicalJson(nested), 'string');
  assert.ok(Date.now() - t0 < 250, 'canonicalization was not linear');
  let tooDeep = 0;
  for (let i = 0; i < 203; i++) tooDeep = { a: tooDeep };
  assert.throws(() => LAB.canonicalJson(tooDeep), /depth limit|cyclic/i);
  const cyclic = {};
  cyclic.self = cyclic;
  assert.throws(() => LAB.canonicalJson(cyclic), /cyclic/i);
});

test('verify: structurally malformed but digest-valid JSON fails closed without throwing', () => {
  const malformed = [
    { format: 'plainpage-audit-v1', documents: [] },
    { format: 'plainpage-audit-v1', band: { id: '6-7' }, toggles: {}, documents: [null] },
    { format: 'plainpage-audit-v1', band: { id: '6-7' }, toggles: {}, documents: [{ id: 'notice' }] }
  ];
  malformed.forEach(function (brief) {
    const doc = { format: LAB.BRIEF_FORMAT_JSON, digest: LAB.digestBrief(brief), brief: brief };
    assert.doesNotThrow(() => LAB.verifyExport(JSON.stringify(doc)));
    assert.equal(LAB.verifyExport(JSON.stringify(doc)).ok, false);
  });
});

test('codec: encoder never emits a bookmark its own decoder rejects', () => {
  ['😀'.repeat(750), 'é'.repeat(1500), 'a'.repeat(1500)].forEach(function (text) {
    const encoded = LAB.encodeBookmark({ d: 5, b: 1, s: 1, w: 1, t: 0, text: text });
    assert.ok(encoded.length <= 6000);
    assert.notEqual(LAB.decodeBookmark(encoded), null);
  });
});
