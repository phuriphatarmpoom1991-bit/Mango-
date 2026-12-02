import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { GoogleGenAI, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

let cachedAi: GoogleGenAI | null = null;

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  if (!cachedAi) {
    cachedAi = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedAi;
}

interface SlipAnalysisBody {
  imageBase64?: string;
  mimeType?: string;
}

interface ParsedSlipResponse {
  isTransferSlip: boolean;
  amount: number;
  bankName: string;
  transferDateTime: string;
  referenceNo: string;
  senderName: string;
  receiverName: string;
  summaryNote: string;
  confidence: 'high' | 'medium' | 'low';
}

async function analyzeSlipBase64(
  rawBase64: string,
  mimeType: string
): Promise<ParsedSlipResponse> {
  const allowedMimes = new Set(['image/jpeg', 'image/png', 'image/webp']);
  const safeMime = allowedMimes.has(mimeType) ? mimeType : 'image/jpeg';

  const ai = getGeminiClient();

  const prompt = [
    'คุณเป็นผู้ช่วยตรวจสอบสลิปโอนเงินธนาคารและพร้อมเพย์ในประเทศไทย',
    'โปรดวิเคราะห์รูปภาพนี้แล้วดึงข้อมูลต่อไปนี้ออกมาอย่างแม่นยำ:',
    '1) รูปภาพนี้เป็นสลิปการโอนเงินหรือหลักฐานการชำระเงินหรือไม่ (isTransferSlip)',
    '2) ยอดเงินที่โอนเป็นตัวเลขสกุลบาท (amount) เช่น 200 หรือ 1500.50 (หากไม่ใช่สลิปหรืออ่านยอดไม่ได้ให้ใส่ 0)',
    '3) ชื่อธนาคารหรือแอปพลิเคชันผู้โอน/ผู้รับ เช่น กสิกรไทย (KBANK), ไทยพาณิชย์ (SCB), กรุงไทย (KTB), กรุงเทพ (BBL), กรุงศรี (BAY), ทีทีบี (ttb), ออมสิน (GSB), พร้อมเพย์, TrueMoney',
    '4) วันที่และเวลาที่ระบุบนสลิป (transferDateTime)',
    '5) เลขอ้างอิงรายการหรือรหัสธุรกรรม (referenceNo)',
    '6) ชื่อผู้โอน (senderName) และชื่อผู้รับ (receiverName) เท่าที่ปรากฏ',
    '7) สรุปสั้นๆ เป็นภาษาไทย 1 บรรทัด (summaryNote)',
    '8) ระดับความมั่นใจในการอ่านยอดเงิน: high, medium หรือ low',
  ].join('\n');

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: {
      parts: [
        {
          inlineData: {
            mimeType: safeMime,
            data: rawBase64,
          },
        },
        { text: prompt },
      ],
    },
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          isTransferSlip: {
            type: Type.BOOLEAN,
            description: 'True if the image is a bank or e-wallet transfer slip or payment receipt.',
          },
          amount: {
            type: Type.NUMBER,
            description: 'Transferred amount in THB. Use 0 if unreadable or not a slip.',
          },
          bankName: {
            type: Type.STRING,
            description: 'Bank or wallet name shown on the slip.',
          },
          transferDateTime: {
            type: Type.STRING,
            description: 'Date and time text printed on the slip.',
          },
          referenceNo: {
            type: Type.STRING,
            description: 'Transaction reference number if visible.',
          },
          senderName: {
            type: Type.STRING,
            description: 'Sender display name if visible.',
          },
          receiverName: {
            type: Type.STRING,
            description: 'Receiver display name if visible.',
          },
          summaryNote: {
            type: Type.STRING,
            description: 'Short 1-line Thai summary of the image or transfer.',
          },
          confidence: {
            type: Type.STRING,
            enum: ['high', 'medium', 'low'],
            description: 'Confidence level in extracted amount.',
          },
        },
        required: ['isTransferSlip', 'amount', 'bankName', 'summaryNote', 'confidence'],
      },
    },
  });

  const rawText = (response.text ?? '{}').trim();
  let parsed: Partial<ParsedSlipResponse> = {};
  try {
    parsed = JSON.parse(rawText) as Partial<ParsedSlipResponse>;
  } catch {
    parsed = {};
  }

  const amount =
    typeof parsed.amount === 'number' && Number.isFinite(parsed.amount) && parsed.amount >= 0
      ? Math.round(parsed.amount * 100) / 100
      : 0;

  return {
    isTransferSlip: Boolean(parsed.isTransferSlip),
    amount,
    bankName:
      typeof parsed.bankName === 'string' && parsed.bankName.trim()
        ? parsed.bankName.trim().slice(0, 100)
        : 'ไม่ระบุธนาคาร',
    transferDateTime:
      typeof parsed.transferDateTime === 'string'
        ? parsed.transferDateTime.trim().slice(0, 100)
        : '',
    referenceNo:
      typeof parsed.referenceNo === 'string' ? parsed.referenceNo.trim().slice(0, 100) : '',
    senderName:
      typeof parsed.senderName === 'string' ? parsed.senderName.trim().slice(0, 100) : '',
    receiverName:
      typeof parsed.receiverName === 'string' ? parsed.receiverName.trim().slice(0, 100) : '',
    summaryNote:
      typeof parsed.summaryNote === 'string' ? parsed.summaryNote.trim().slice(0, 200) : '',
    confidence:
      parsed.confidence === 'high' || parsed.confidence === 'medium' || parsed.confidence === 'low'
        ? parsed.confidence
        : 'medium',
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '6mb' }));

  // Existing Gemini Transfer Slip Analyzer
  app.post('/api/analyze-slip', async (req, res) => {
    try {
      const body = req.body as SlipAnalysisBody | undefined;
      const rawBase64 = typeof body?.imageBase64 === 'string' ? body.imageBase64.trim() : '';
      const mimeType = typeof body?.mimeType === 'string' ? body.mimeType.trim() : 'image/jpeg';

      if (!rawBase64) {
        res.status(400).json({ error: 'ไม่พบข้อมูลรูปภาพสลิปสำหรับตรวจสอบ' });
        return;
      }

      const result = await analyzeSlipBase64(rawBase64, mimeType);
      res.json(result);
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'ไม่สามารถวิเคราะห์สลิปได้ในขณะนี้';
      console.error('Slip analysis error:', message);
      res.status(502).json({
        error: message.includes('GEMINI_API_KEY')
          ? 'ยังไม่ได้ตั้งค่า GEMINI_API_KEY บนเซิร์ฟเวอร์'
          : 'ระบบอ่านสลิปขัดข้องชั่วคราว กรุณาระบุยอดโอนด้วยตนเองหรือลองใหม่อีกครั้ง',
      });
    }
  });


  app.get('/api/reverse-geocode', async (req, res) => {
    const lat = Number(req.query.lat);
    const lng = Number(req.query.lng);
    if (
      !Number.isFinite(lat) ||
      !Number.isFinite(lng) ||
      lat < -90 ||
      lat > 90 ||
      lng < -180 ||
      lng > 180
    ) {
      res.status(400).json({ error: 'พิกัดละติจูดหรือลองจิจูดไม่ถูกต้อง' });
      return;
    }

    const apiKey =
      process.env.GOOGLE_MAPS_API_KEY ||
      process.env.VITE_GOOGLE_MAPS_API_KEY ||
      '';
    if (!apiKey) {
      res.status(503).json({ error: 'ยังไม่ได้ตั้งค่า Google Maps API Key' });
      return;
    }

    const reqReferer =
      typeof req.headers.referer === 'string' ? req.headers.referer : undefined;

    try {
      const v4Url = new URL('https://geocode.googleapis.com/v4/geocode/location');
      v4Url.searchParams.set('location.latitude', String(lat));
      v4Url.searchParams.set('location.longitude', String(lng));
      v4Url.searchParams.set('languageCode', 'th');
      v4Url.searchParams.set('regionCode', 'TH');

      const v4Headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': apiKey,
        'X-Goog-FieldMask': 'results.placeId,results.formattedAddress,plusCode',
        'X-Goog-Maps-Solution-ID': 'gmp_mcp_codeassist_v1_aistudio',
      };
      if (reqReferer) {
        v4Headers.Referer = reqReferer;
      }

      const v4Resp = await fetch(v4Url.toString(), {
        method: 'GET',
        headers: v4Headers,
      });

      if (v4Resp.status === 429) {
        res.status(429).json({ error: 'RESOURCE_EXHAUSTED' });
        return;
      }

      if (v4Resp.ok) {
        const v4Data = (await v4Resp.json()) as {
          results?: { formattedAddress?: string; placeId?: string }[];
          plusCode?: { compoundCode?: string; globalCode?: string };
        };
        const first = v4Data.results?.[0];
        if (first?.formattedAddress) {
          res.json({
            formattedAddress: first.formattedAddress,
            placeId: first.placeId || '',
            plusCode: v4Data.plusCode?.compoundCode || '',
          });
          return;
        }
      }

      // Fallback to standard Geocoding REST API JSON endpoint
      const restUrl = new URL('https://maps.googleapis.com/maps/api/geocode/json');
      restUrl.searchParams.set('latlng', `${lat},${lng}`);
      restUrl.searchParams.set('language', 'th');
      restUrl.searchParams.set('region', 'th');
      restUrl.searchParams.set('key', apiKey);

      const restHeaders: Record<string, string> = {
        'X-Goog-Maps-Solution-ID': 'gmp_mcp_codeassist_v1_aistudio',
      };
      if (reqReferer) {
        restHeaders.Referer = reqReferer;
      }

      const restResp = await fetch(restUrl.toString(), { headers: restHeaders });
      if (restResp.status === 429) {
        res.status(429).json({ error: 'RESOURCE_EXHAUSTED' });
        return;
      }

      if (restResp.ok) {
        const restData = (await restResp.json()) as {
          status?: string;
          results?: { formatted_address?: string; place_id?: string }[];
          plus_code?: { compound_code?: string };
        };
        if (restData.status === 'OVER_QUERY_LIMIT') {
          res.status(429).json({ error: 'RESOURCE_EXHAUSTED' });
          return;
        }
        const first = restData.results?.[0];
        if (first?.formatted_address) {
          res.json({
            formattedAddress: first.formatted_address,
            placeId: first.place_id || '',
            plusCode: restData.plus_code?.compound_code || '',
          });
          return;
        }
      }

      res.status(404).json({ error: 'ไม่พบข้อมูลที่อยู่จากพิกัดนี้' });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Reverse geocoding failed';
      console.error('Reverse geocode error:', message);
      res.status(502).json({ error: 'ไม่สามารถดึงข้อมูลที่อยู่จากพิกัดได้ชั่วคราว' });
    }
  });

  app.get('/api/health', (_req, res) => {
    res.status(200).json({ status: 'ok' });
  });

  const distDir = path.resolve(__dirname, 'dist');
  const indexHtmlPath = path.join(distDir, 'index.html');
  const hasBuiltDist = fs.existsSync(indexHtmlPath);
  const isExplicitDevScript = process.env.npm_lifecycle_event === 'dev';
  const isExplicitStartScript = process.env.npm_lifecycle_event === 'start';
  const shouldServeStatic =
    isExplicitStartScript ||
    process.env.NODE_ENV === 'production' ||
    (!isExplicitDevScript && hasBuiltDist);

  if (!shouldServeStatic) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distDir));
    app.use((req, res, next) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        next();
        return;
      }
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'Not found' });
        return;
      }
      if (!fs.existsSync(indexHtmlPath)) {
        res.status(503).send('Application build not found.');
        return;
      }
      res.sendFile(indexHtmlPath);
    });
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(
      `Server listening on http://0.0.0.0:${PORT} (mode=${shouldServeStatic ? 'static' : 'vite'}, dist=${hasBuiltDist})`
    );
  });

  const shutdown = (signal: string) => {
    console.log(`Received ${signal}, closing server gracefully...`);
    server.close(() => {
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 5000).unref();
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
