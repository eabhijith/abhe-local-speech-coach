const express = require('express');
const multer = require('multer');
const cors = require('cors');
const fs = require('fs');
const path = require('path');
const { execFile, spawn } = require('child_process');
const sqlite3 = require('sqlite3').verbose();

const app = express();
const port = 3000;

// --- 1. ROBUST LOGGING & ERROR HANDLING ---
const logFile = path.join(__dirname, 'debug.log');
function log(msg) {
    const entry = `[${new Date().toISOString()}] ${msg}\n`;
    fs.appendFileSync(logFile, entry);
    console.log(msg);
}

process.on('uncaughtException', (err) => log(`CRITICAL CRASH: ${err.message}\n${err.stack}`));
process.on('unhandledRejection', (reason) => log(`UNHANDLED REJECTION: ${reason}`));

// --- 2. ORPHANED FILE CLEANUP (Startup Routine) ---
const publicDir = path.join(__dirname, 'public');
const uploadsDir = path.join(__dirname, 'uploads');

function cleanupOrphans() {
    log('Running startup cleanup of orphaned files...');
    if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir);
    if (!fs.existsSync(publicDir)) fs.mkdirSync(publicDir);
    try {
        fs.readdirSync(uploadsDir).forEach(file => {
            if (file !== '.gitkeep') fs.unlinkSync(path.join(uploadsDir, file));
        });
        fs.readdirSync(publicDir).forEach(file => {
            if (file.startsWith('coach_response_') && (file.endsWith('.m4a') || file.endsWith('.wav'))) {
                fs.unlinkSync(path.join(publicDir, file));
            }
        });
        log('Startup cleanup complete.');
    } catch (e) {
        log(`Cleanup error (non-fatal): ${e.message}`);
    }
}
cleanupOrphans();

// --- 3. AUTO-START KOKORO TTS (Fix 2) ---
function startKokoro() {
    const voiceboxDir = path.join(__dirname, '../voicebox');
    if (!fs.existsSync(voiceboxDir)) {
        log('Voicebox dir not found — using say fallback only');
        return;
    }
    // Check if already running
    const checkFetch = () => {
        import('node-fetch').then(m => {
            const fetch = m.default;
            fetch('http://127.0.0.1:17493/profiles', { signal: AbortSignal.timeout(1000) })
                .then(() => log('Kokoro already running — skipping start'))
                .catch(() => {
                    log('Starting Kokoro TTS server...');
                    const proc = spawn('bash', ['-c', 'source .venv/bin/activate && python server.py'], {
                        cwd: voiceboxDir, detached: true, stdio: 'ignore'
                    });
                    proc.unref();
                });
        });
    };
    checkFetch();
}
startKokoro();

app.use(cors());
app.use(express.static(publicDir));
app.use(express.json());

// --- 4. DATABASE SETUP ---
const dbPath = path.join(__dirname, 'coach_history.db');
const db = new sqlite3.Database(dbPath, (err) => {
    if (err) log('DB Connection Error: ' + err.message);
    else {
        log('Connected to SQLite at ' + dbPath);
        db.run(`CREATE TABLE IF NOT EXISTS sessions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
            role TEXT,
            content TEXT,
            mode TEXT DEFAULT 'american'
        )`);
        // Fix 3: lesson progress tracking
        db.run(`CREATE TABLE IF NOT EXISTS lesson_progress (
            mode TEXT PRIMARY KEY,
            lesson_index INTEGER DEFAULT 0,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )`);
    }
});

const upload = multer({ dest: uploadsDir });

// --- 5. STRUCTURED GERMAN LESSONS (Fix 3) ---
const GERMAN_LESSONS = [
    {
        title: 'The German Alphabet',
        vocabulary: 'A (ah), B (bay), C (tsay), D (day), E (ay), F (eff), G (gay), H (hah), I (ee), J (yot), K (kah), L (ell), M (emm)',
        practice: 'Say the letters A through M aloud. Then spell your name in German.',
        goal: 'Student can pronounce 5+ letters correctly'
    },
    {
        title: 'Basic Phrases',
        vocabulary: 'Hallo (hello), Tschüss (bye), Bitte (please), Danke (thank you), Ja (yes), Nein (no), Wie geht\'s? (how are you?), Gut, danke (fine, thanks)',
        practice: 'Say "Hallo! Wie geht\'s?" then answer with "Gut, danke!"',
        goal: 'Student uses at least 3 phrases naturally in a mini-dialogue'
    },
    {
        title: 'Numbers 1–10',
        vocabulary: 'ein (1), zwei (2), drei (3), vier (4), fünf (5), sechs (6), sieben (7), acht (8), neun (9), zehn (10)',
        practice: 'Count from 1 to 10 aloud. Then say your age in German.',
        goal: 'Student counts to 10 without stopping'
    },
    {
        title: 'Greetings & Time of Day',
        vocabulary: 'Guten Morgen (good morning), Guten Tag (good day), Guten Abend (good evening), Gute Nacht (good night), Auf Wiedersehen (goodbye)',
        practice: 'What greeting would you use at 9am? At 3pm? At 9pm?',
        goal: 'Student uses correct time-based greeting'
    },
    {
        title: 'Self-Introduction',
        vocabulary: 'Ich heiße... (my name is), Ich bin... (I am), Ich komme aus... (I come from), Ich wohne in... (I live in), Ich bin X Jahre alt (I am X years old)',
        practice: 'Introduce yourself: name, where you\'re from, how old you are.',
        goal: 'Student produces a 3-sentence self-introduction'
    },
    {
        title: 'Articles: der, die, das',
        vocabulary: 'der (masculine), die (feminine), das (neuter) — der Mann (man), die Frau (woman), das Kind (child), der Hund (dog), die Katze (cat)',
        practice: 'What article goes with: Buch (book = das), Tisch (table = der), Schule (school = die)?',
        goal: 'Student correctly assigns articles to 3 new nouns'
    },
    {
        title: 'Basic Verbs',
        vocabulary: 'sein (to be): ich bin, du bist, er/sie ist — haben (to have): ich habe, du hast, er/sie hat — machen (to do/make): ich mache, du machst',
        practice: 'Say: "Ich bin [name]. Ich habe einen Hund. Ich mache Hausaufgaben."',
        goal: 'Student conjugates sein and haben correctly'
    },
    {
        title: 'Colours & Days of the Week',
        vocabulary: 'rot (red), blau (blue), grün (green), gelb (yellow), schwarz (black), weiß (white) — Montag, Dienstag, Mittwoch, Donnerstag, Freitag, Samstag, Sonntag',
        practice: 'What colour is the sky? What day is today in German?',
        goal: 'Student names 4 colours and 3 days correctly'
    }
];

// --- 6. LESSON ENDPOINTS (Fix 3) ---
app.get('/lesson-status', (req, res) => {
    const mode = req.query.mode || 'german';
    db.get(`SELECT lesson_index FROM lesson_progress WHERE mode = ?`, [mode], (err, row) => {
        const idx = row ? row.lesson_index : 0;
        const lesson = GERMAN_LESSONS[Math.min(idx, GERMAN_LESSONS.length - 1)];
        res.json({ lesson_index: idx, total: GERMAN_LESSONS.length, lesson });
    });
});

app.post('/advance-lesson', (req, res) => {
    const mode = req.query.mode || 'german';
    db.get(`SELECT lesson_index FROM lesson_progress WHERE mode = ?`, [mode], (err, row) => {
        const current = row ? row.lesson_index : 0;
        const next = Math.min(current + 1, GERMAN_LESSONS.length - 1);
        db.run(`INSERT INTO lesson_progress (mode, lesson_index) VALUES (?, ?)
                ON CONFLICT(mode) DO UPDATE SET lesson_index = ?, updated_at = CURRENT_TIMESTAMP`,
            [mode, next, next], () => {
                const lesson = GERMAN_LESSONS[next];
                res.json({ lesson_index: next, total: GERMAN_LESSONS.length, lesson });
            });
    });
});

app.post('/reset-lesson', (req, res) => {
    const mode = req.query.mode || 'german';
    db.run(`INSERT INTO lesson_progress (mode, lesson_index) VALUES (?, 0)
            ON CONFLICT(mode) DO UPDATE SET lesson_index = 0, updated_at = CURRENT_TIMESTAMP`,
        [mode], () => res.json({ ok: true }));
});

app.get('/history', (req, res) => {
    const mode = req.query.mode || 'american';
    db.all(`SELECT role, content FROM sessions WHERE mode = ? ORDER BY timestamp ASC`, [mode], (err, rows) => {
        if (err) return res.status(500).json({ error: 'Failed to fetch history' });
        res.json(rows);
    });
});

// --- 7. GEMINI API VIA ZLLM PROXY (Fix 1) ---
async function analyzeWithGemini(prompt, audioPath) {
    log('Calling Gemini via zllm proxy...');
    const fetch = (await import('node-fetch')).default;

    const content = [{ type: 'text', text: prompt }];

    // Send audio as base64 inline data if available
    // LiteLLM + Gemini multimodal format: inline_data with audio mime type
    if (audioPath && fs.existsSync(audioPath)) {
        const audioData = fs.readFileSync(audioPath).toString('base64');
        content.push({
            type: 'image_url',
            image_url: { url: `data:audio/ogg;base64,${audioData}` }
        });
        log(`Audio file encoded and included in Gemini request (${audioData.length} base64 chars)`);
    }

    const res = await fetch('http://127.0.0.1:2113/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            model: 'gemini/gemini-2.5-flash',
            messages: [{ role: 'user', content }],
            temperature: 0.7
        })
    });

    if (!res.ok) throw new Error(`zllm proxy failed: ${res.status} ${res.statusText}`);
    const data = await res.json();
    return data.choices[0].message.content;
}

// --- 8. MAIN ANALYZE ENDPOINT ---
app.post('/analyze', upload.single('audio'), async (req, res) => {
    log('--- New Request ---');
    let textInput = req.body.text ? req.body.text.trim() : "";
    let mode = req.body.mode || "american";
    let finalPath = null;
    let userInputContent = textInput;

    if (!req.file && !textInput) {
        log('Rejected empty request.');
        return res.status(400).json({ error: 'No audio or text provided.' });
    }

    if (req.file) {
        const audioPath = req.file.path;
        finalPath = `${audioPath}${path.extname(req.file.originalname) || '.webm'}`;
        try {
            fs.renameSync(audioPath, finalPath);
            userInputContent = `[Audio Message]` + (textInput ? ` + "${textInput}"` : "");
            log(`Audio file saved: ${finalPath}`);
        } catch (e) {
            log(`File Rename Error: ${e.message}`);
            return res.status(500).json({ error: 'Failed to process audio file.' });
        }
    }

    db.run(`INSERT INTO sessions (role, content, mode) VALUES (?, ?, ?)`, ['user', userInputContent, mode]);

    db.all(`SELECT role, content FROM sessions WHERE mode = ? ORDER BY timestamp DESC LIMIT 16`, [mode], async (err, rows) => {
        const historyContext = rows.length > 0
            ? `\n\nRecent conversation (last ${rows.length} messages):\n${rows.reverse().map(r => `${r.role}: ${r.content}`).join('\n')}`
            : "";

        let coachPrompt = "";
        let voice = "Eddy (English (US))";

        if (mode === 'german') {
            // Fix 3: inject only current lesson
            const lessonRow = await new Promise(resolve =>
                db.get(`SELECT lesson_index FROM lesson_progress WHERE mode = 'german'`, (e, r) => resolve(r))
            );
            const lessonIdx = lessonRow ? lessonRow.lesson_index : 0;
            const lesson = GERMAN_LESSONS[Math.min(lessonIdx, GERMAN_LESSONS.length - 1)];

            coachPrompt = `You are Anna, a warm and encouraging German A1 tutor. You are in a VOICE conversation.

CURRENT LESSON (${lessonIdx + 1} of ${GERMAN_LESSONS.length}): ${lesson.title}
VOCABULARY TO PRACTICE: ${lesson.vocabulary}
TODAY'S PRACTICE: ${lesson.practice}
LESSON GOAL: ${lesson.goal}

CRITICAL RULES:
1. STAY ON THIS LESSON — do not jump ahead. Guide the student through the vocabulary and practice.
2. LISTEN to their audio — give specific phonetic feedback on what they said.
3. ENCOURAGE progress — if they complete the goal, say "Sehr gut! Sollen wir weitermachen?" (shall we continue?)
4. If student says "next lesson" or "weiter" → call POST /advance-lesson?mode=german and introduce the next lesson.
5. Keep responses under 60 words. Conversational spoken German mixed with English explanations.
6. NO bullet points, NO markdown, NO symbols. Just natural speech.`;
            voice = "Eddy (German (Germany))";
        } else {
            coachPrompt = `You are Alex, a warm and conversational American speech coach. You are in a VOICE conversation.

CRITICAL RULES:
1. LISTEN to the audio carefully — give specific feedback on what you actually heard (pacing, emphasis, vowels, consonants).
2. REACT like a human — if they sound nervous, be encouraging. If they nail it, be genuinely excited.
3. ONE thing at a time — pick the single most impactful thing to improve.
4. USE conversational fillers sparingly ("Hmm", "Oh nice", "Yeah") to sound natural.
5. Keep it under 60 words. Like a friend giving feedback over coffee.
6. NO bullet points, NO symbols, NO markdown. Pure spoken text.`;
        }

        const fullPrompt = `${coachPrompt}${historyContext}${textInput ? `\nStudent text: "${textInput}"` : ''}`;

        try {
            const rawOutput = await analyzeWithGemini(fullPrompt, finalPath);
            log(`Gemini API response received (${rawOutput.length} chars)`);

            // Cleanup audio immediately after Gemini returns
            if (finalPath) {
                try { if (fs.existsSync(finalPath)) fs.unlinkSync(finalPath); log('Deleted temp audio.'); }
                catch (e) { log(`Cleanup error (non-fatal): ${e.message}`); }
            }

            // Single call — no PRM layer (removed for speed)
            let aiFeedback = rawOutput.replace(/MCP issues detected.*?Skipping\./gi, '').trim();
            if (!aiFeedback || aiFeedback.length < 5) aiFeedback = "That was great! Keep going!";

            log(`Final output: ${aiFeedback}`);
            db.run(`INSERT INTO sessions (role, content, mode) VALUES (?, ?, ?)`, ['coach', aiFeedback, mode]);

            // --- TTS ---
            // Try CSM-1B first (American mode) — passes user audio + session_id for prior-turn conditioning
            // Falls back to macOS say if CSM not running
            async function generateSpeech(text, targetPathWav, targetPathM4a, defaultVoice, isAmerican, userAudioPath, sessionId) {
                const fetch = (await import('node-fetch')).default;

                // Try CSM-1B for American mode
                if (isAmerican) {
                    try {
                        const { FormData: NodeFormData, Blob: NodeBlob } = await import('node-fetch');
                        const formData = new (await import('form-data')).default();
                        formData.append('text', text);
                        formData.append('session_id', sessionId || 'default');

                        // Pass user's audio as context for prosody matching
                        if (userAudioPath && fs.existsSync(userAudioPath)) {
                            formData.append('audio_context', fs.createReadStream(userAudioPath), {
                                filename: 'user.webm',
                                contentType: 'audio/webm'
                            });
                        }

                        const csmRes = await fetch('http://127.0.0.1:17494/generate', {
                            method: 'POST',
                            headers: formData.getHeaders(),
                            body: formData,
                            signal: AbortSignal.timeout(120000)
                        });

                        if (!csmRes.ok) throw new Error(`CSM failed (${csmRes.status})`);

                        const fileStream = fs.createWriteStream(targetPathWav);
                        const { pipeline } = require('stream/promises');
                        await pipeline(csmRes.body, fileStream);
                        log('CSM-1B TTS success (sampled, with prior-turn context)');
                        return { path: targetPathWav, type: 'wav' };
                    } catch (e) {
                        log(`CSM-1B unavailable (${e.message}) — falling back to macOS say`);
                    }
                }

                // macOS say fallback
                return new Promise((resolve, reject) => {
                    execFile('say', ['-v', defaultVoice, '-o', targetPathM4a, text], (ttsError) => {
                        if (ttsError) reject(ttsError);
                        else resolve({ path: targetPathM4a, type: 'm4a' });
                    });
                });
            }

            const baseName = `coach_response_${Date.now()}`;
            const wavPath = path.join(publicDir, `${baseName}.wav`);
            const m4aPath = path.join(publicDir, `${baseName}.m4a`);
            const isAmericanMode = (mode === 'american');
            // Use mode as session ID so context resets on mode switch
            const sessionId = `${mode}-session`;

            const result = await generateSpeech(aiFeedback, wavPath, m4aPath, voice, isAmericanMode, finalPath, sessionId);
            const finalUrl = `/${path.basename(result.path)}`;
            res.json({ message: 'Success', details: aiFeedback, audioUrl: finalUrl });
            setTimeout(() => {
                try { if (fs.existsSync(result.path)) fs.unlinkSync(result.path); } catch (e) {}
            }, 60000);

        } catch (err) {
            log(`Analysis error: ${err.message}`);
            if (finalPath) try { if (fs.existsSync(finalPath)) fs.unlinkSync(finalPath); } catch (e) {}
            res.status(500).json({ error: 'Analysis failed: ' + err.message });
        }
    });
});

app.listen(port, '127.0.0.1', () => {
    log(`SERVER ONLINE AT http://127.0.0.1:${port}`);
});
