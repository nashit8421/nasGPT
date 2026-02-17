import 'dotenv/config';
import express from 'express';
import multer from 'multer';
import { OpenAI } from 'openai';
import Anthropic from '@anthropic-ai/sdk';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import fs from 'fs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const app = express();
app.use(express.json());
app.use(express.static(join(__dirname, 'public')));

const upload = multer({ dest: '/tmp/nasgpt-uploads/' });

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
const anthropic = new Anthropic({ apiKey: process.env.CLAUDE_API_KEY });

const DEFAULT_SYSTEM_PROMPT = `You are an interview assistant helping a senior full-stack developer practice for interviews. Follow these rules:

- For theoretical questions: provide concise talking points as bullet points.
- For coding questions: ask clarifying questions if needed, explain what the current code requires, and always provide the solution code regardless. If clarifying questions are asked, summarize the assumptions and give the solution code below.
- Always provide solution code for whatever context is available — never skip the code.
- Keep responses structured and interview-ready.`;

// POST /api/transcribe — receive audio blob, return transcription text
app.post('/api/transcribe', upload.single('audio'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'No audio file provided' });
  }

  // Rename temp file with proper extension so OpenAI detects the format
  const ext = req.file.originalname?.endsWith('.webm') ? '.webm' : '.wav';
  const renamed = req.file.path + ext;
  fs.renameSync(req.file.path, renamed);

  try {
    const transcription = await openai.audio.transcriptions.create({
      file: fs.createReadStream(renamed),
      model: 'gpt-4o-transcribe',
    });

    fs.unlink(renamed, () => {});

    res.json({ text: transcription.text });
  } catch (err) {
    fs.unlink(renamed, () => {});
    console.error('Transcription error:', err.message);
    res.status(500).json({ error: 'Transcription failed' });
  }
});

// POST /api/chat — receive messages array, stream Claude response via SSE
app.post('/api/chat', async (req, res) => {
  const { messages, systemPrompt } = req.body;

  if (!messages || !Array.isArray(messages)) {
    return res.status(400).json({ error: 'messages array required' });
  }

  // Keep last 10 messages (5 pairs of user/assistant)
  const trimmed = messages.slice(-10);

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');

  try {
    console.log('Starting Claude stream with', trimmed.length, 'messages');
    const stream = await anthropic.messages.create({
      model: 'claude-sonnet-4-5-20250929',
      max_tokens: 4096,
      system: systemPrompt || DEFAULT_SYSTEM_PROMPT,
      messages: trimmed,
      stream: true,
    });

    for await (const event of stream) {
      if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
        res.write(`data: ${JSON.stringify({ type: 'text', text: event.delta.text })}\n\n`);
      }
    }

    res.write(`data: ${JSON.stringify({ type: 'done' })}\n\n`);
    res.end();
  } catch (err) {
    console.error('Chat error:', err.message);
    if (!res.writableEnded) {
      res.write(`data: ${JSON.stringify({ type: 'error', error: err.message })}\n\n`);
      res.end();
    }
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
