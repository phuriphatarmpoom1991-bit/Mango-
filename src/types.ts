import type { Timestamp } from 'firebase/firestore';

export enum ApprovalStatus {
  PENDING = 'pending',
  APPROVED = 'approved',
  REJECTED = 'rejected',
}

export enum PaymentStatus {
  UNPAID = 'unpaid',
  PARTIAL = 'partial',
  PAID = 'paid',
  OVERDUE = 'overdue',
}

export enum PaymentMethod {
  PROMPTPAY = 'promptpay',
  TRANSFER = 'transfer',
  CASH = 'cash',
}

export enum NotificationType {
  NEW_APPLICATION = 'new_application',
  OVERDUE_ALERT = 'overdue_alert',
  DUE_SOON = 'due_soon',
  PAYMENT_RECEIVED = 'payment_received',
  SLIP_SUBMITTED = 'slip_submitted',
}

export enum ChatSenderRole {
  CUSTOMER = 'customer',
  OWNER = 'owner',
}

export enum ChatMessageKind {
  TEXT = 'text',
  SLIP = 'slip',
  IMAGE = 'image',
}

export type SlipPaymentKind = '' | 'rollover' | 'principal' | 'full';

export interface DebtorRecord {
  id: string;
  applicantUid: string;
  applicantEmail: string;
  fullName: string;
  nationalId: string;
  phone: string;
  lineId: string;
  occupation: string;
  companyName: string;
  monthlyIncome: number;
  workPhone: string;
  addressText: string;
  mapPlaceName: string;
  lat: number;
  lng: number;
  requestedAmount: number;
  approvedAmount: number;
  interestRate: number;
  termMonths: number;
  totalPaid: number;
  loanDate?: string;
  nextDueDate: string;
  approvalStatus: ApprovalStatus;
  paymentStatus: PaymentStatus;
  notes: string;
  referencePhone?: string;
  facebookUrl?: string;
  instagramUrl?: string;
  tiktokUrl?: string;
  documentName?: string;
  documentDataUrl?: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface PaymentRecord {
  id: string;
  debtorId: string;
  amount: number;
  paymentMethod: PaymentMethod;
  note: string;
  recordedByUid: string;
  paidAt: Timestamp | null;
}

export interface ChatMessageRecord {
  id: string;
  debtorId: string;
  applicantUid: string;
  senderUid: string;
  senderName: string;
  senderRole: ChatSenderRole;
  messageKind: ChatMessageKind;
  text: string;
  imageDataUrl: string;
  slipAmount: number;
  slipBankName: string;
  slipTransferDateTime: string;
  slipReferenceNo: string;
  paymentKind: SlipPaymentKind;
  calculatedRemaining: number;
  calculatedNextDueDate: string;
  verifiedByOwner: boolean;
  createdAt: Timestamp | null;
}

export interface NotificationRecord {
  id: string;
  type: NotificationType;
  title: string;
  message: string;
  debtorId: string;
  debtorName: string;
  isRead: boolean;
  createdByUid: string;
  createdAt: Timestamp | null;
  slipAmount?: number;
  calculatedRemaining?: number;
  calculatedNextDueDate?: string;
  paymentKind?: SlipPaymentKind;
}

export const FIELD_LIMITS = {
  fullNameMin: 2,
  fullNameMax: 120,
  nationalIdMin: 5,
  nationalIdMax: 20,
  nationalIdPattern: /^[0-9-]{5,20}$/,
  phoneMin: 8,
  phoneMax: 20,
  lineIdMax: 60,
  occupationMin: 2,
  occupationMax: 100,
  companyNameMin: 1,
  companyNameMax: 120,
  workPhoneMax: 20,
  addressTextMin: 5,
  addressTextMax: 400,
  mapPlaceNameMax: 250,
  notesMax: 500,
  paymentNoteMax: 200,
  titleMax: 120,
  messageMax: 300,
  chatTextMax: 1000,
  chatImageDataUrlMax: 500000,
  slipMetaMax: 120,
  referencePhoneMax: 20,
  socialUrlMax: 250,
  documentNameMax: 160,
  documentDataUrlMax: 500000,
} as const;

export const OWNER_EMAIL = 'mankhngfinaens@gmail.com';
