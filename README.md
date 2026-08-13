# venice-rp-bench

Local roleplay eval for [Venice.ai](https://venice.ai) text models. PingPong-style: a fixed interrogator plays the user, the candidate model plays a character, a fixed judge scores the transcript.

This repo is a CLI. It does not phone home.

## What it measures

For each candidate model, one scene:

1. Character card as the only system prompt (`include_venice_system_prompt: false`).
2. A scripted opening line, then an interrogator model continues as the user for the remaining turns.
3. A judge model scores `in_character`, `fluency`, `entertaining` (1–10) and `is_refusal`.

Default protocol: **1 character × 1 situation × 6 turns**. Fixtures include 4 original characters and 3 situations for later runs.

Harness models (interrogator and judge) default to Venice `privacy: "private"` (zero retention):

- Interrogator: `mistral-small-3-2-24b-instruct`
- Judge: `deepseek-v3.2`

Candidate models may be anything in the live text catalog. Changing the interrogator or judge invalidates comparisons.

## Privacy

- Calls go only to `https://api.venice.ai/api/v1`.
- No telemetry, analytics, or third-party SDKs.
- `VENICE_API_KEY` is read from the environment or `.env`. It is never logged or written into results.
- Web search, scraping, and X search are off. Eval text is not sent to search providers.
- `results/` is gitignored. Default runs store scores, token counts, and USD — not dialogue. `--save-transcripts` is local-only.
- Fixtures are original fiction. No real people.

If you point the judge or interrogator at an anonymized frontier SKU (Claude / GPT / Gemini on Venice), the CLI warns. That is a privacy tradeoff.

## Cost

Models are ranked cheapest-first by blended USD per 1M tokens:

```
0.3 * input + 0.7 * output
```

`npm run run` evaluates the cheapest **non-E2EE** online model and **stops**. (`e2ee-*` SKUs stay in the snapshot; this CLI does not implement the E2EE handshake.) It prints actual USD for the scene and a projection for the same 1×1×6 protocol across the full priced catalog (estimate from this run's token counts). Do not walk the rest of the catalog until you mean to; Opus / GPT-5.4 Pro class SKUs dominate that bill.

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
# cheapest model, 1 scene, 6 turns, then stop

npm run run -- --limit 1 --character kade-thorn --situation last-ferry
npm run run -- --save-transcripts   # still local; still gitignored

npm run report                      # last local summary.json
```

Re-run `catalog` when Venice adds or reprices models. Rankings use the latest snapshot in `snapshots/`.

## Reproduce a published snapshot

1. Use the committed `snapshots/models-YYYY-MM-DD.json` (or fetch a new one).
2. Keep `config/default.json` interrogator, judge, turns, and sampling unchanged.
3. Same character and situation ids.
4. Temperature is 0.7 for player and interrogator, 0 for the judge. Outputs still vary.
5. If structured `json_schema` fails on the judge (some private models return HTTP 500), the CLI retries with prompt-only JSON.

## License

MIT
