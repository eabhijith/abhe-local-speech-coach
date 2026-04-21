# Architecture — Vocalize (Abhe Local Speech Coach)

> A privacy-first, locally-hosted voice AI coaching app for American accent practice and A1 German learning.
> Powered by Gemini 2.5 Flash (multimodal audio analysis) + CSM-1B (human-quality voice on Apple Silicon).

## ⚠️ Running the App — Two Servers Required

The app requires TWO separate processes running simultaneously:

| Server | Port | Repo | Command |
|---|---|---|---|
| CSM-1B TTS | 17494 | `../csm/` | `NO_TORCH_COMPILE=1 .venv/bin/python3.12 csm_server.py` |
| Node coach | 3000 | this repo | `node server.js` |

**Always start CSM first and wait for "CSM-1B ready!" before starting Node.**

`start_coach.sh` starts both but only waits 60s for CSM. If CSM loads slowly, it falls back to macOS say. Use two terminals for reliable CSM startup.

### Known fixes (applied 2026-04-21)
- `csm_server.py` line 181: `generate()` returns `list[Tensor]` not `.audio` attribute → use `output[0]`
- `csm_server.py` line 188: `torchaudio.save()` requires `torchcodec` → replaced with `soundfile.write()`
- `server.js` CSM timeout: increased from 30s → 120s (first generation on MPS takes 30-90s)
- CSM venv requires: `torch torchaudio transformers>=4.52.1 fastapi uvicorn soundfile`

---

## Technology Stack

| Layer | Technology | Port |
|---|---|---|
| Frontend | Vanilla HTML/CSS/JS, MediaRecorder API | — |
| Backend | Node.js 20 + Express 5 | 3000 |
| Audio analysis | Gemini 2.5 Flash via LiteLLM proxy (multimodal, hears audio) | 2113 |
| TTS — primary | Sesame CSM-1B via HuggingFace Transformers 5.5.4 (MPS) | 17494 |
| TTS — fallback | macOS `say` (Eddy voice) | — |
| Database | SQLite3 | — |
| Process management | Bash (`start_coach.sh` / `stop_coach.sh`) | — |

---

## System Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                BROWSER  (localhost:3000)                     │
│                                                             │
│  Sesame-inspired UI (Instrument Serif + Inter, sage green)  │
│  MediaRecorder → .webm blob → POST /analyze                 │
│  Voice waveform animation on audio playback                 │
│  Collapsible sidebar · Lesson progress bar (German)         │
└───────────────────────────┬─────────────────────────────────┘
                            │ POST /analyze
                            │ { audio: .webm, text, mode }
                            ▼
┌─────────────────────────────────────────────────────────────┐
│              NODE.JS BACKEND  (Express :3000)               │
│                                                             │
│  1. Save audio to /uploads/ (temp)                          │
│  2. Load conversation history from SQLite (last 16 turns)   │
│  3. Build coach prompt (mode-specific)                      │
│  4. Call analyzeWithGemini(prompt, audioPath)               │
│  5. Delete audio immediately after Gemini returns           │
│  6. Save response to SQLite                                 │
│  7. Generate speech via CSM-1B or macOS say fallback        │
│  8. Return { details, audioUrl } to browser                 │
│  9. Delete audio file after 60s                             │
└────────────┬──────────────────────────┬────────────────────┘
             │                          │
             ▼                          ▼
┌────────────────────┐    ┌─────────────────────────────────┐
│  GEMINI 2.5 FLASH  │    │     CSM-1B TTS  (:17494)        │
│  via LiteLLM :2113 │    │                                 │
│                    │    │  FastAPI + HuggingFace           │
│  Multimodal:       │    │  Transformers 5.5.4              │
│  text + audio      │    │  CsmForConditionalGeneration     │
│  base64 inline     │    │  Apple Silicon MPS               │
│                    │    │  sesame/csm-1b weights           │
│  Hears your voice, │    │  (~2GB, cached after 1st run)    │
│  gives real        │    │                                  │
│  phonetic feedback │    │  Generates audio tokens natively │
└────────────────────┘    │  (not TTS reading text)          │
                          │  Output: 24kHz WAV               │
                          └─────────────────────────────────┘
```

---

## End-to-End Request Flow

### 1. Audio Capture
Browser `MediaRecorder` captures microphone as `.webm` chunks. On stop, sends `POST /analyze` with audio blob + mode.

### 2. Context Assembly
Backend queries SQLite for last 16 conversation turns. Builds a mode-specific system prompt:
- **American mode:** Coach persona focused on flap-T, linking, American vowels, conversational pacing
- **German mode:** Injects only the current lesson (1 of 8) from the structured A1 curriculum — not the full text

### 3. Audio Analysis (Gemini 2.5 Flash)
Audio encoded as base64 and sent inline via `image_url` field to LiteLLM proxy (`localhost:2113`). Gemini actually hears the recording and gives specific phonetic feedback. Audio deleted immediately after response.

### 4. Speech Generation (CSM-1B)
Response text sent to CSM-1B server:
- Accepts optional user audio context for emotional matching
- Generates audio tokens directly (not a TTS reading text)
- Returns 24kHz WAV
- Falls back to macOS `say` if CSM not running

### 5. Privacy
- User audio deleted via `fs.unlinkSync()` immediately after Gemini processes it
- Coach audio deleted 60 seconds after playback
- All data stays on-device — no cloud storage, no logging to external services

---

## German Lesson System

8 structured A1 lessons stored in `server.js`:

| # | Title |
|---|---|
| 1 | The German Alphabet |
| 2 | Basic Phrases |
| 3 | Numbers 1–10 |
| 4 | Greetings & Time of Day |
| 5 | Self-Introduction |
| 6 | Articles: der, die, das |
| 7 | Basic Verbs |
| 8 | Colours & Days of the Week |

Lesson position stored in SQLite `lesson_progress` table per mode. Only the current lesson is injected into the Gemini prompt — not the full curriculum. Advance via UI button or by saying "weiter" / "next lesson".

---

## CSM-1B vs Standard TTS

| Standard TTS (macOS say, Kokoro) | CSM-1B |
|---|---|
| Reads text aloud | Generates audio tokens — never "reads" |
| Fixed voice regardless of context | Prior-turn audio conditions the response |
| Robotic prosody | Natural hesitations, breath, pacing |
| Instant generation | 20-60s load, ~1-3s generation |
| No emotional matching | Matches your energy and pace |

---

## File Structure

```
abhe-local-speech-coach/
├── server.js              # Node backend — all routing, AI, TTS, DB
├── public/
│   └── index.html         # Full frontend (vanilla, no build step)
├── uploads/               # Temp audio (auto-deleted)
├── coach_history.db       # SQLite — conversation history + lesson progress
├── german_curriculum.txt  # A1 text (source material, not injected directly)
├── start_coach.sh         # Start CSM-1B + Node server
├── stop_coach.sh          # Stop all processes
├── ARCHITECTURE.md        # This file
├── README.md              # Setup + usage guide
├── .impeccable.md         # Design context (sage green, Instrument Serif)
└── ../csm/                # Sibling repo — CSM-1B TTS server
    ├── csm_server.py      # FastAPI server (HuggingFace Transformers)
    └── requirements.txt   # torch, torchaudio, transformers>=4.52.1, fastapi
```

---

## Why This Architecture

**Why Gemini API (not CLI)?**
Gemini CLI cannot read local audio files — it fabricates responses. The API accepts base64 inline audio and actually hears the recording.

**Why CSM-1B (not ElevenLabs, Kokoro)?**
CSM generates audio tokens natively. It reasons and speaks simultaneously — not text-to-speech. This produces natural timing, breath, and emotional matching that TTS cannot replicate.

**Why SQLite?**
Zero infrastructure, privacy-first, persistent across sessions. Conversation history enables curriculum tracking and contextual coaching.

**Why no PRM layer?**
Removed for speed. Gemini 2.5 Flash with a well-crafted system prompt produces conversational output directly. Adding a second LLM call doubled latency with marginal quality gain.
