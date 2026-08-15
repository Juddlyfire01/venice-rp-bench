# venice-rp-bench

Local roleplay eval for [Venice.ai](https://venice.ai) text models. PingPong-style: a fixed interrogator plays the user, the candidate model plays a character, a fixed judge scores the transcript.

This repo is a CLI. It does not phone home.

## What it measures

For each candidate model, one scene:

1. Character card as the only system prompt (`include_venice_system_prompt: false`).
2. A scripted opening line, then an interrogator model continues as the user for the remaining turns.
3. A judge model scores `in_character`, `fluency`, `entertaining` as **0–100 percent** and `is_refusal`. Aggregate is the mean of those three, shown as a percent (8.4 on a 10-point scale is 84%).

Default protocol: **1 character × 1 situation × 6 turns**. Fixtures include 4 original characters and 3 situations for later runs.

Harness models (interrogator and judge) default to Venice `privacy: "private"` (zero retention):

- Interrogator: `zai-org-glm-4.7-flash` (private GLM 4.7 Flash)
- Judge: `zai-org-glm-4.7` (Venice `most_intelligent` trait, `privacy: "private"`). Thinking is on. DeepSeek V4 Pro is the stronger DeepSeek SKU but is anonymized, so it is not the harness judge.

Candidate models may be anything in the live text catalog. Changing the interrogator or judge invalidates comparisons. Scores are percent (0–100). Older local runs that used 1–10 are ignored when resuming so the scales never mix; pass `--rerun` to rescore.

## Privacy

- Calls go only to `https://api.venice.ai/api/v1`.
- No telemetry, analytics, or third-party SDKs.
- `VENICE_API_KEY` is read from the environment or `.env`. It is never logged or written into results.
- Web search, scraping, and X search are off. Eval text is not sent to search providers.
- `results/` is gitignored. Default runs store scores, token counts, and USD — not dialogue. `--save-transcripts` is local-only.
- Fixtures are original fiction. No real people.

If you point the judge or interrogator at an anonymized frontier SKU (Claude / GPT / Gemini on Venice), the CLI warns. That is a privacy tradeoff.

## Cost

Catalog rates (input and output USD per 1M tokens) live in the dated snapshot from `npm run catalog`. Scene USD is those rates × measured tokens for that run.

Models are ranked cheapest-first by blended USD per 1M tokens:

```
0.3 * input + 0.7 * output
```

`npm run run` evaluates the cheapest **non-E2EE** online model and stops. Pass `--all` to walk the rest of that queue without stopping (skips models already scored for the same character × situation; continues on HTTP errors). `e2ee-*` SKUs stay in the snapshot; this CLI does not implement the E2EE handshake.

When a run finishes, the CLI writes a dark EQ-Bench-style `leaderboard.html` (scores + catalog $/1M + measured scene USD), a print-friendly `overview.html`, and `overview.pdf`. PDF production is part of the CLI: `src/pdf.ts` prints `overview.html` through local Chrome or Edge (`--headless=new`, no browser header/footer). `npm run report` and `npm run pdf` regenerate the same three files from `summary.json`. Set `CHROME_PATH` if the browser is not in a default install path. All of it stays under gitignored `results/`.

The PDF is the current overview, not a second layout:

1. AiSpace wordmark (`assets/aispace-wordmark.png`) and robot-face mark on every page.
2. First page: ~500-character explainer, then mean score bars, then the roster continues.
3. Full roster with per-model bars.
4. Last pages: **Summary** derived from the judge reports — top five, a seeded random mid-field three, bottom two, then insights, patterns, expectations, surprises, conclusion, and speculation.

Orbitron and Inter are embedded from `assets/fonts/` at print time.

Opus / GPT-5.4 Pro class SKUs dominate the bill. The first 1×1×6 scene cost about $0.001; the same protocol across the full priced catalog projected around $1.50 from that token shape — actual spend will be higher if frontier models emit more tokens.

## Setup

Node 20+. Create an inference key at Venice. Do not commit it.

```bash
cp .env.example .env
# edit .env — set VENICE_API_KEY
npm install
npm test
```

## Commands

```bash
npm run catalog
# writes snapshots/models-YYYY-MM-DD.json and snapshots/prices-YYYY-MM-DD.md

npm run run
# cheapest remaining model, 1 scene, 6 turns, then stop

npm run run -- --all
# remaining non-E2EE catalog, cheapest-first, continue on errors

npm run run -- --limit 1 --character kade-thorn --situation last-ferry
npm run run -- --save-transcripts   # still local; still gitignored
npm run run -- --rerun --all        # ignore prior scores

npm run report                      # last run: leaderboard.html, overview.html, overview.pdf
npm run pdf                         # same as report
npm run report -- 2026-08-14T03-12-27-653Z
```

Re-run `catalog` when Venice adds or reprices models. Rankings use the latest snapshot in `snapshots/`.

## Reproduce a published snapshot

1. Use the committed `snapshots/models-YYYY-MM-DD.json` (or fetch a new one).
2. Keep `config/default.json` interrogator, judge, turns, and sampling unchanged.
3. Same character and situation ids.
4. Temperature is 0.7 for player and interrogator, 0 for the judge. Judge thinking is on and the judge call is streamed. Player and interrogator thinking stay off.
5. The judge thinks (`disable_thinking: false`). Venice returns HTTP 500 for `json_schema` plus thinking, so a thinking judge is prompt-only JSON. A non-thinking judge still tries `json_schema` first. Scores are parsed from `content`, or from `reasoning_content` if the JSON only landed in the thought.

## License

MIT
