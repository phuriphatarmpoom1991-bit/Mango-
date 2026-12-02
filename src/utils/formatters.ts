import type { Timestamp } from 'firebase/firestore';
import { ApprovalStatus, NotificationType, PaymentMethod, PaymentStatus } from '../types';

export function formatCurrencyTHB(amount: number): string {
  return new Intl.NumberFormat('th-TH', {
    style: 'currency',
    currency: 'THB',
    maximumFractionDigits: 0,
  }).format(Number.isFinite(amount) ? amount : 0);
}

export function formatNumberTHB(amount: number): string {
  return new Intl.NumberFormat('th-TH', {
    maximumFractionDigits: 0,
  }).format(Number.isFinite(amount) ? amount : 0);
}

export function formatTimestampTH(ts: Timestamp | null | undefined): string {
  if (!ts) return '—';
  const date = ts.toDate();
  return new Intl.DateTimeFormat('th-TH', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

export function formatDateISO(dateStr: string): string {
  if (!dateStr) return 'ยังไม่กำหนด';
  const parsed = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return dateStr;
  return new Intl.DateTimeFormat('th-TH', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(parsed);
}

export function formatDateLongTH(dateStr: string): string {
  if (!dateStr) return 'ยังไม่กำหนด';
  const parsed = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return dateStr;
  return new Intl.DateTimeFormat('th-TH', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(parsed);
}

export function toISODateString(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getTodayISO(): string {
  return toISODateString(new Date());
}

export function addDaysToISO(baseIso: string, days: number): string {
  const parsed = baseIso ? new Date(`${baseIso}T00:00:00`) : new Date();
  const safeBase = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  const next = new Date(
    safeBase.getFullYear(),
    safeBase.getMonth(),
    safeBase.getDate() + Math.round(days)
  );
  return toISODateString(next);
}

export function addMonthsToISO(baseIso: string, months: number): string {
  const parsed = baseIso ? new Date(`${baseIso}T00:00:00`) : new Date();
  const safeBase = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  const targetMonth = safeBase.getMonth() + Math.round(months);
  const day = safeBase.getDate();
  const firstOfTarget = new Date(safeBase.getFullYear(), targetMonth, 1);
  const lastDayOfTarget = new Date(
    firstOfTarget.getFullYear(),
    firstOfTarget.getMonth() + 1,
    0
  ).getDate();
  const next = new Date(
    firstOfTarget.getFullYear(),
    firstOfTarget.getMonth(),
    Math.min(day, lastDayOfTarget)
  );
  return toISODateString(next);
}

export function diffDaysBetweenISO(startIso: string, endIso: string): number | null {
  if (!startIso || !endIso) return null;
  const start = new Date(`${startIso}T00:00:00`);
  const end = new Date(`${endIso}T00:00:00`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return null;
  return Math.round((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24));
}

export function getDueDeltaDays(nextDueDate: string): number | null {
  if (!nextDueDate) return null;
  const due = new Date(`${nextDueDate}T00:00:00`);
  if (Number.isNaN(due.getTime())) return null;
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diffMs = due.getTime() - todayStart.getTime();
  return Math.round(diffMs / (1000 * 60 * 60 * 24));
}

export function getApprovalMeta(status: ApprovalStatus): {
  label: string;
  textClass: string;
  surfaceClass: string;
} {
  switch (status) {
    case ApprovalStatus.APPROVED:
      return {
        label: 'อนุมัติแล้ว',
        textClass: 'text-emerald-700',
        surfaceClass: 'bg-emerald-50 border-emerald-200',
      };
    case ApprovalStatus.REJECTED:
      return {
        label: 'ไม่อนุมัติ',
        textClass: 'text-rose-700',
        surfaceClass: 'bg-rose-50 border-rose-200',
      };
    default:
      return {
        label: 'รอพิจารณา',
        textClass: 'text-amber-700',
        surfaceClass: 'bg-amber-50 border-amber-200',
      };
  }
}

export function getPaymentMeta(status: PaymentStatus): {
  label: string;
  textClass: string;
  surfaceClass: string;
  pinColor: string;
} {
  switch (status) {
    case PaymentStatus.PAID:
      return {
        label: 'ชำระครบแล้ว',
        textClass: 'text-emerald-700',
        surfaceClass: 'bg-emerald-50 border-emerald-200',
        pinColor: '#16A34A',
      };
    case PaymentStatus.PARTIAL:
      return {
        label: 'ชำระบางส่วน',
        textClass: 'text-sky-700',
        surfaceClass: 'bg-sky-50 border-sky-200',
        pinColor: '#0284C7',
      };
    case PaymentStatus.OVERDUE:
      return {
        label: 'ค้างชำระ / เกินกำหนด',
        textClass: 'text-red-700',
        surfaceClass: 'bg-red-50 border-red-200',
        pinColor: '#DC2626',
      };
    default:
      return {
        label: 'ยังไม่ชำระ',
        textClass: 'text-amber-700',
        surfaceClass: 'bg-amber-50 border-amber-200',
        pinColor: '#D97706',
      };
  }
}

export function getPaymentMethodLabel(method: PaymentMethod): string {
  switch (method) {
    case PaymentMethod.PROMPTPAY:
      return 'พร้อมเพย์ (PromptPay)';
    case PaymentMethod.TRANSFER:
      return 'โอนผ่านธนาคาร';
    case PaymentMethod.CASH:
      return 'เงินสด';
  }
}

export function getNotificationTypeLabel(type: NotificationType): string {
  switch (type) {
    case NotificationType.NEW_APPLICATION:
      return 'คำขอสินเชื่อใหม่';
    case NotificationType.OVERDUE_ALERT:
      return 'แจ้งเตือนค้างชำระ';
    case NotificationType.DUE_SOON:
      return 'ใกล้ครบกำหนดชำระ';
    case NotificationType.PAYMENT_RECEIVED:
      return 'รับชำระเงินแล้ว';
    case NotificationType.SLIP_SUBMITTED:
      return 'ลูกค้าส่งสลิปโอนเงิน';
  }
}

export function getSlipPaymentKindLabel(kind: string): string {
  switch (kind) {
    case 'rollover':
      return 'ต่อดอกเบี้ย';
    case 'full':
      return 'ปิดยอดทั้งหมด';
    case 'principal':
      return 'ตัดเงินต้น / ค่างวด';
    default:
      return 'ชำระเงิน';
  }
}

export function getDefaultDueDate(daysAhead = 30): string {
  return addDaysToISO(getTodayISO(), daysAhead);
}
