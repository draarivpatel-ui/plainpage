# PlainPage

**Live demo:** [https://aariv.xyz/plainpage/](https://aariv.xyz/plainpage/)

**Devpost submission guide:** [DEVPOST_SUBMISSION.md](DEVPOST_SUBMISSION.md)

A plain language studio for educators and community groups. Paste any text and get a readability report from five published formulas with the arithmetic shown, a jargon radar over an editable term list, a deterministic rewrite bench with a word level diff, an audience dial that rejudges every score against a chosen grade band, and a calibration lab that benchmarks the text against five deterministic public interest documents with a tamper checked audit export.

Everything runs client side in one static page. No network, no dependencies, no build step, nothing leaves the browser.

## The five panels

- **Readability Report.** Word, sentence, and syllable counts plus all five formula scores, each with the arithmetic plugged in so the math can be checked instead of trusted.
- **Jargon Radar.** Counts every hit from an editable term list (96 starter terms with plain alternatives), saved to the visitor's own browser.
- **Rewrite Bench.** Deterministic transforms only: conservative dictionary swaps, long sentence splits at fair conjunctions, passive voice flags with hints. A word level diff and rescored numbers keep the change visible.
- **Audience Dial.** Pick the band the text is written for, grades 4 and 5 through college, and every formula converts to a grade with a pass or needs work verdict.
- **Calibration Lab.** The live text sits alongside five deterministic public interest documents (a district notice, a plain letter, a clinic discharge summary, a transit advisory, a school consent form) in one before and after table across all five formulas, jargon counts, passive counts, sentence length P90, and band verdicts. A per sentence complexity strip shows which sentences carry the grade, and a levers list ranks the revisions that drop the document grade the most. Exports ship as JSON, formula safe CSV, or Markdown, all carrying one SHA-256 tamper detection digest, plus a verify box, a tamper demo, a strict `#pp=` share link, and an in page self test runner.

## The formulas

| Formula | Basis |
| --- | --- |
| Flesch Reading Ease (1948) | 206.835 - 1.015 x words per sentence - 84.6 x syllables per word |
| Flesch-Kincaid Grade (1975) | 0.39 x words per sentence + 11.8 x syllables per word - 15.59 |
| Gunning Fog (1952) | 0.4 x (words per sentence + 100 x share of 3+ syllable words) |
| SMOG (1969) | classic 30 sentence sampling; the published complete formula under 30 sentences |
| Dale-Chall (1948) | percent of words outside a familiar list + sentence length, +3.6365 past 5% |

The test anchor is the widely reproduced worked example "The Australian platypus is seemingly a hybrid mammal.": Reading Ease 18.9, Kincaid grade 12.6. Expected numbers in the suite are derived by hand, not copied from the code.

## Quick start

Open `index.html` in any browser. There is nothing to install and nothing to build. Deploy by copying the folder to any static host or enabling GitHub Pages from the repository root.

## Verification

```sh
npm test
```

Node 18 or newer, no install step. The 418 test suite checks each formula against published arithmetic, the syllable counter, jargon detection, every rewrite transform, the comparator and per sentence profiler, SHA-256 against the FIPS 180-4 vectors and `node:crypto`, export digest parity across the page fingerprint and all three formats, JSON replay verification, the hostile `#pp=` codec, and an adversarial file covering pasted markup, Unicode, oversized inputs, prototype pollution keys, and spreadsheet formula injection. The interface is also exercised in headless Chromium over the DevTools protocol at desktop and phone sizes: real pointer clicks, arrow key tab order, overflow, console errors, network silence, and bookmark round trips.

## Honest caveats

- The syllable counter is a vowel group method with documented repairs; it will miscount unusual spellings. The page prints the arithmetic so the inputs are always visible.
- Dale-Chall uses a curated familiar word fixture with plain inflection matching, so it runs slightly conservative.
- Passive detection is lexical, not grammatical; the bench hints rather than silently rewriting.
- The SHA-256 digest is an unkeyed tamper detection value, not proof of authorship: anyone can regenerate a digest over edited content, but no one can edit the brief while keeping the stamped digest.
- Sentence level levers rescore only the ten longest candidates, so the leverage list is a heuristic ranking, not an exhaustive proof.

## Author

Aariv Patel. PlainPage is a Code for Humanity project.
