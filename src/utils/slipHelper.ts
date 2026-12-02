import type { DebtorRecord, SlipPaymentKind } from '../types';

export interface CompressedChatImage {
  dataUrl: string;
  base64Data: string;
  mimeType: string;
}

export interface SlipAnalysisResult {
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

export interface SlipProjection {
  principal: number;
  currentRemaining: number;
  expectedRolloverFee: number;
  intervalDays: number;
  paymentKind: Exclude<SlipPaymentKind, ''>;
  calculatedRemaining: number;
  calculatedNextDueDate: string;
}

export async function compressImageForChat(
  file: File
): Promise<CompressedChatImage> {
  const imageUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('ไม่สามารถอ่านไฟล์รูปภาพได้'));
      el.src = imageUrl;
    });

    const attempts: { maxDim: number; quality: number }[] = [
      { maxDim: 1000, quality: 0.78 },
      { maxDim: 820, quality: 0.65 },
      { maxDim: 680, quality: 0.52 },
    ];

    for (const attempt of attempts) {
      const scale = Math.min(1, attempt.maxDim / Math.max(img.width, img.height));
      const width = Math.max(1, Math.round(img.width * scale));
      const height = Math.max(1, Math.round(img.height * scale));

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        throw new Error('ไม่สามารถประมวลผลรูปภาพได้');
      }
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0, width, height);

      const dataUrl = canvas.toDataURL('image/jpeg', attempt.quality);
      if (dataUrl.length <= 450000 || attempt === attempts[attempts.length - 1]) {
        const commaIdx = dataUrl.indexOf(',');
        const base64Data = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : '';
        return {
          dataUrl,
          base64Data,
          mimeType: 'image/jpeg',
        };
      }
    }

    throw new Error('ขนาดรูปภาพใหญ่เกินไป');
  } finally {
    URL.revokeObjectURL(imageUrl);
  }
}

export function extractIntervalDaysFromDebtor(debtor: DebtorRecord): number {
  const match = debtor.notes?.match(/ต่อ\s*(\d+)\s*วัน/);
  if (match) {
    const parsed = Number(match[1]);
    if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 365) {
      return Math.round(parsed);
    }
  }
  return 30;
}

export function computeSlipProjection(
  debtor: DebtorRecord,
  slipAmount: number,
  mode: 'auto' | 'rollover' | 'principal' = 'auto'
): SlipProjection {
  const principal =
    debtor.approvedAmount > 0 ? debtor.approvedAmount : debtor.requestedAmount;
  const currentRemaining = Math.max(0, principal - debtor.totalPaid);
  const expectedRolloverFee = Math.round(
    currentRemaining * ((debtor.interestRate || 0) / 100)
  );
  const intervalDays = extractIntervalDaysFromDebtor(debtor);
  const cleanAmount = Math.max(0, Math.round(Number(slipAmount) || 0));

  let paymentKind: Exclude<SlipPaymentKind, ''> = 'principal';
  if (mode === 'rollover') {
    paymentKind = 'rollover';
  } else if (mode === 'principal') {
    paymentKind =
      cleanAmount >= currentRemaining && currentRemaining > 0 ? 'full' : 'principal';
  } else {
    if (cleanAmount >= currentRemaining && currentRemaining > 0) {
      paymentKind = 'full';
    } else if (
      expectedRolloverFee > 0 &&
      Math.abs(cleanAmount - expectedRolloverFee) <= 5 &&
      cleanAmount < currentRemaining
    ) {
      paymentKind = 'rollover';
    } else {
      paymentKind = 'principal';
    }
  }

  const calculatedRemaining =
    paymentKind === 'rollover'
      ? currentRemaining
      : Math.max(0, currentRemaining - cleanAmount);

  let calculatedNextDueDate = '';
  if (calculatedRemaining > 0) {
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    let baseDate = todayStart;
    if (debtor.nextDueDate) {
      const parsedDue = new Date(`${debtor.nextDueDate}T00:00:00`);
      if (!Number.isNaN(parsedDue.getTime()) && parsedDue.getTime() >= todayStart.getTime()) {
        baseDate = parsedDue;
      }
    }
    const nextDate = new Date(baseDate);
    nextDate.setDate(nextDate.getDate() + intervalDays);
    const y = nextDate.getFullYear();
    const m = String(nextDate.getMonth() + 1).padStart(2, '0');
    const d = String(nextDate.getDate()).padStart(2, '0');
    calculatedNextDueDate = `${y}-${m}-${d}`;
  }

  return {
    principal,
    currentRemaining,
    expectedRolloverFee,
    intervalDays,
    paymentKind,
    calculatedRemaining,
    calculatedNextDueDate,
  };
}
