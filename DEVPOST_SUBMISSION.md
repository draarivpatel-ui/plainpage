# PlainPage Devpost Submission

## Elevator pitch

PlainPage is an offline plain-language studio that helps educators and community groups turn dense public-interest writing into text families can actually read. It shows the arithmetic behind five published readability formulas, then proves what improved with deterministic rewrite, audience, and calibration tools.

## Links

- Live demo: [https://aariv.xyz/plainpage/](https://aariv.xyz/plainpage/)
- Repository: [https://github.com/draarivpatel-ui/plainpage](https://github.com/draarivpatel-ui/plainpage)

## 30-second judge demo script

1. **0 to 6 seconds:** Open the live demo. Read the problem statement in the masthead and press the 1-click **Run 30s Judge Demo** button.
2. **6 to 15 seconds:** The aria-live proof card fills with real engine output for the District Notice: Reading Ease before and after the rewrite, Flesch-Kincaid grade before and after, jargon hits eliminated, audience-band passes, and the computed verdict.
3. **15 to 23 seconds:** Show that the click also loaded the real document into **Start With Your Text**, refreshed the **Readability Report**, and ran the **Rewrite Bench** with its diff rather than displaying hardcoded numbers.
4. **23 to 30 seconds:** Open **Calibration Lab** and point to **Your Text** beside the five benchmark rows, then mention that exports and verification use the same deterministic engine.

## 60-second judge demo script

1. **0 to 10 seconds:** Open the live demo. Under **Start With Your Text**, click **Load the District Notice**. Point to the live document count and the **Readability Report** hero score.
2. **10 to 20 seconds:** Stay on **Readability Report** and show that all five formulas display plugged-in arithmetic, plus the sentence statistics and **Longest Sentences** list. Judges can audit the math instead of trusting a black box.
3. **20 to 30 seconds:** Click **Jargon Radar**. Show the matched terms and the editable starter list with plain-language replacements.
4. **30 to 40 seconds:** Click **Rewrite Bench**, leave both transform checkboxes enabled, and press **Run the Bench**. Point to the score delta, **Passive Voice Notes**, **Word Swaps**, **After the Bench**, and the word-by-word diff.
5. **40 to 48 seconds:** Click **Audience Dial**, select **Grades 6 and 7**, and show each formula changing to a pass or needs-work verdict for that audience.
6. **48 to 60 seconds:** Click **Calibration Lab**. Show the five benchmark documents plus **Your Text** in the before-and-after table, the formula delta chart, sentence complexity strip, and rewrite levers. Finish by pressing **Export Markdown**, then **Tamper Demo**, to show the SHA-256 verification failure after a one-digit edit.

## Inspiration

School notices, clinic instructions, consent forms, and transit alerts often decide whether a family can participate in public life, yet they are frequently written far above the intended reader's grade band. PlainPage was inspired by the need for a transparent tool a teacher, advocate, or small public agency could use without uploading private text to a service.

## What it does

PlainPage scores pasted text with Flesch Reading Ease, Flesch-Kincaid Grade Level, Gunning Fog, SMOG, and Dale-Chall. It displays the arithmetic inputs for each score, finds jargon from an editable term list, runs conservative deterministic rewrites, compares the result against a chosen audience band, and benchmarks the writing beside five realistic public-interest documents. The Calibration Lab exports JSON, CSV, or Markdown briefs stamped with a SHA-256 tamper-detection digest and can restore a shareable `#pp=` bookmark state.

## How we built it

The app is a static HTML, CSS, and JavaScript page with no runtime dependencies and no build step. The readability engine is shared by the page, the bookmarklet, the lab, and the Node test suite. The Calibration Lab uses deterministic fixtures, canonical JSON, a pure JavaScript SHA-256 implementation, local-only state, text-only DOM rendering, and a restrictive Content Security Policy.

## Challenges

Readability formulas are easy to approximate and hard to present honestly. Sentence splitting, syllable counting, familiar-word matching, passive-voice hints, URL encoding, CSV injection, Unicode input, and digest parity all required careful edge-case work. The largest design challenge was making the math visible without overwhelming the user.

## Accomplishments

- Five published formulas with visible arithmetic in one offline page.
- A deterministic rewrite bench with before-and-after scores and a word-level diff.
- An audience dial that translates every formula into a target-band verdict.
- A calibration lab with benchmark documents, sentence-level levers, audited exports, bookmark replay, and in-page self-tests.
- A zero-dependency architecture that keeps pasted text in the browser.

## What we learned

Useful civic software has to explain itself. Showing the formula inputs, preserving honest caveats, refusing impossible states, and making exports verifiable created more trust than adding another opaque score would have.

## What's next

Next steps are multilingual readability fixtures, more audience presets, additional worked examples for educators, optional print-friendly reports, and deeper coverage of domain-specific term lists for schools, clinics, and transit agencies.

## AI-assistance disclosure

This project was created by Aariv Patel with AI-assisted pair programming used for drafting, debugging, and test review. The author inspected the implementation, edited the behavior, and remains responsible for the submitted work.

## Local verification

Exact local test command from `package.json`:

```sh
npm test
```

Node 18 or newer is required. There is no install step because the project has no package dependencies.
