# Vocalize — Local AI Speech Coach

> Privacy-first voice AI coaching for American accent practice and A1 German learning.
> Runs entirely on your Mac. No cloud. No subscriptions. Human-quality voice via CSM-1B on Apple Silicon.

---

## What it does

You speak. Your AI coach listens — actually hears your audio — and gives specific phonetic feedback in a natural, conversational voice.

- 🇺🇸 **American mode** — flap-T, linking ("can-ya"), vowel quality, natural pacing
- 🇩🇪 **German mode** — structured A1 curriculum, 8 lessons, progress tracked

---

## Prerequisites

- macOS with Apple Silicon (M1/M2/M3/M4)
- Node.js 20+
- Python 3.12 (for CSM-1B)
- A LiteLLM proxy running on `localhost:2113` with `gemini/gemini-2.5-flash` available
- HuggingFace account with access to `sesame/csm-1b` (free, requires license acceptance)

---

## Setup

### 1. Clone

```bash
git clone git@github-personal:eabhijith/abhe-local-speech-coach.git
cd abhe-local-speech-coach
```

### 2. Install Node dependencies

```bash
npm install
```

### 3. Set up CSM-1B TTS server

```bash
cd ../csm
python3.12 -m venv .venv
.venv/bin/pip install torch torchaudio "transformers>=4.52.1" fastapi uvicorn
```

Accept the CSM-1B license at https://huggingface.co/sesame/csm-1b then login:

```bash
huggingface-cli login
```

Weights (~2GB) download automatically on first run and are cached in `~/.cache/huggingface/hub/`.

### 4. Ensure LiteLLM proxy is running

Your proxy at `localhost:2113` must have `gemini/gemini-2.5-flash` available. This is used for multimodal audio analysis.

---

## Usage

### Start

```bash
bash start_coach.sh
```

Opens at **http://localhost:3000** once ready. First run downloads CSM-1B weights (~2GB, ~2 min). Subsequent starts load from cache (~20-60s).

### Stop

```bash
bash stop_coach.sh
```

---

## How it works

```
You speak → .webm audio → Gemini 2.5 Flash hears it → phonetic feedback
                                                      → CSM-1B speaks the response
```

Full architecture: [ARCHITECTURE.md](./ARCHITECTURE.md)

---

## Voice quality

| Voice | Quality | When |
|---|---|---|
| CSM-1B | Human-quality — natural pacing, emotional matching | CSM server running on :17494 |
| macOS say | Robotic fallback | CSM not loaded |

CSM-1B is the target. It generates audio tokens natively — not text-to-speech. See [ARCHITECTURE.md](./ARCHITECTURE.md#csm-1b-vs-standard-tts) for why this matters.

---

## Design

Inspired by [Sesame AI](https://sesame.com) — warm off-white, sage green, Instrument Serif typography, minimal chrome. Design context: [.impeccable.md](./.impeccable.md).

---

## Privacy

- Audio deleted immediately after AI processes it (`fs.unlinkSync`)
- Coach audio auto-deleted 60s after playback
- All data on-device — no external storage, no telemetry

---

## Tech stack

- **Frontend:** Vanilla HTML/CSS/JS, MediaRecorder API — no build step
- **Backend:** Node.js + Express 5, Multer, SQLite3
- **AI:** Gemini 2.5 Flash via LiteLLM (multimodal — hears audio)
- **TTS:** CSM-1B via HuggingFace Transformers 5.5.4 + FastAPI (Apple Silicon MPS)
- **Database:** SQLite3 (conversation history + lesson progress)
