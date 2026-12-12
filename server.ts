import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function startServer() {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', (_req, res) => {
    const aiConfigured = Boolean(
      process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'
    );
    res.json({
      status: 'ok',
      aiConfigured,
      environment: isProd ? 'production' : 'development',
    });
  });

  app.post('/api/assistant', async (req, res) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'AI_NOT_CONFIGURED',
        message:
          'Live AI assistant is unavailable because GEMINI_API_KEY is not configured in environment secrets. Use the Deterministic Ledger Query mode or configure GEMINI_API_KEY.',
      });
      return;
    }

    const { question, inventorySnapshot } = req.body ?? {};
    if (typeof question !== 'string' || !question.trim()) {
      res.status(400).json({ error: 'INVALID_INPUT', message: 'A non-empty question is required.' });
      return;
    }
    if (!inventorySnapshot || typeof inventorySnapshot !== 'object') {
      res.status(400).json({
        error: 'INVALID_INPUT',
        message: 'Structured inventorySnapshot data is required.',
      });
      return;
    }

    const systemInstruction = `You are an Automotive Inventory Intelligence Analyst for a Canadian independent auto repair shop using BayLedger.
CRITICAL RULES:
1. Only cite SKUs, product names, quantities, CAD values, supplier names, and transaction counts present in the provided JSON inventorySnapshot. Never invent parts, quantities, suppliers, or historical events.
2. Clearly separate your answer into two explicit sections:
   - "Recorded Ledger Facts" (exact values from inventorySnapshot)
   - "Estimates & Recommendations" (calculated projections, data-quality caveats, and suggested next actions for human approval)
3. Always use CAD currency formatting (e.g., $1,240.50 CAD) and respect the shop's province/tax context.
4. State clearly if the dataset is marked as DEMO DATA and note any forecast confidence limitations (e.g., preliminary or unavailable data).
5. Never claim that a purchase order has been placed automatically.`;

    try {
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Shop Inventory Snapshot (JSON):\n${JSON.stringify(
          inventorySnapshot
        )}\n\nUser Question: ${question.trim()}`,
        config: {
          systemInstruction,
        },
      });

      const answerText = response.text?.trim();
      if (!answerText) {
        res.status(502).json({
          error: 'EMPTY_AI_RESPONSE',
          message: 'The AI service returned an empty response.',
        });
        return;
      }

      res.json({
        answer: answerText,
        modelUsed: 'gemini-4-hydrogen',
        generatedAt: new Date().toISOString(),
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unknown upstream AI error';
      console.error('Gemini assistant error:', message);
      res.status(502).json({
        error: 'AI_REQUEST_FAILED',
        message: `AI request failed: ${message}`,
      });
    }
  });

  if (isProd) {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`BayLedger server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
