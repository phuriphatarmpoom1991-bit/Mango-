import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  collection,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  Image as ImageIcon,
  Loader2,
  MessageSquare,
  Receipt,
  Send,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  ChatMessageKind,
  ChatMessageRecord,
  ChatSenderRole,
  DebtorRecord,
  FIELD_LIMITS,
  NotificationType,
  PaymentMethod,
  PaymentStatus,
} from '../types';
import {
  formatCurrencyTHB,
  formatDateISO,
  formatTimestampTH,
  getSlipPaymentKindLabel,
} from '../utils/formatters';
import {
  compressImageForChat,
  computeSlipProjection,
  type CompressedChatImage,
  type SlipAnalysisResult,
} from '../utils/slipHelper';

interface DebtorChatPanelProps {
  debtor: DebtorRecord;
  user: User;
  viewerRole: 'customer' | 'owner';
  heightClass?: string;
}

interface PendingAttachment {
  kind: 'slip' | 'image';
  compressed: CompressedChatImage;
  analysis?: SlipAnalysisResult;
  manualAmount: string;
  calcMode: 'auto' | 'rollover' | 'principal';
}

export function DebtorChatPanel({
  debtor,
  user,
  viewerRole,
  heightClass = 'h-[460px]',
}: DebtorChatPanelProps) {
  const [messages, setMessages] = useState<ChatMessageRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [textInput, setTextInput] = useState('');
  const [sending, setSending] = useState(false);
  const [analyzingSlip, setAnalyzingSlip] = useState(false);
  const [autoSendVerifiedSlip, setAutoSendVerifiedSlip] = useState(true);
  const [pendingAttachment, setPendingAttachment] =
    useState<PendingAttachment | null>(null);
  const [statusBanner, setStatusBanner] = useState<{
    type: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);
  const [verifyingMsgId, setVerifyingMsgId] = useState<string | null>(null);
  const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null);

  const slipInputRef = useRef<HTMLInputElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setLoading(true);
    const messagesRef = collection(db, 'debtors', debtor.id, 'messages');
    const q =
      viewerRole === 'owner'
        ? query(messagesRef)
        : query(messagesRef, where('applicantUid', '==', user.uid));

    const unsub = onSnapshot(
      q,
      (snap) => {
        const list: ChatMessageRecord[] = snap.docs
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<ChatMessageRecord, 'id'>),
          }))
          .sort(
            (a, b) =>
              (a.createdAt?.toMillis() ?? Number.MAX_SAFE_INTEGER) -
              (b.createdAt?.toMillis() ?? Number.MAX_SAFE_INTEGER)
          );
        setMessages(list);
        setLoading(false);
      },
      (err) => {
        setLoading(false);
        handleFirestoreError(
          err,
          OperationType.LIST,
          `debtors/${debtor.id}/messages`
        );
      }
    );

    return () => unsub();
  }, [debtor.id, user.uid, viewerRole]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  const principal =
    debtor.approvedAmount > 0 ? debtor.approvedAmount : debtor.requestedAmount;
  const currentRemaining = Math.max(0, principal - debtor.totalPaid);

  const slipProjectionPreview = useMemo(() => {
    if (!pendingAttachment || pendingAttachment.kind !== 'slip') return null;
    const amt = Number(pendingAttachment.manualAmount) || 0;
    return computeSlipProjection(debtor, amt, pendingAttachment.calcMode);
  }, [debtor, pendingAttachment]);

  const commitSlipOrImageMessage = async ({
    kind,
    compressed,
    caption,
    slipAmount,
    analysis,
    calcMode,
  }: {
    kind: 'slip' | 'image';
    compressed: CompressedChatImage;
    caption: string;
    slipAmount: number;
    analysis?: SlipAnalysisResult;
    calcMode: 'auto' | 'rollover' | 'principal';
  }) => {
    const batch = writeBatch(db);
    const messageRef = doc(collection(db, 'debtors', debtor.id, 'messages'));
    const senderRole =
      viewerRole === 'owner' ? ChatSenderRole.OWNER : ChatSenderRole.CUSTOMER;
    const senderName =
      viewerRole === 'owner'
        ? 'เจ้าของกิจการ (เจ้าหนี้)'
        : debtor.fullName || user.displayName || user.email || 'ลูกค้า';

    if (kind === 'slip') {
      const cleanAmount = Math.max(0, Math.round(slipAmount));
      const projection = computeSlipProjection(debtor, cleanAmount, calcMode);
      const kindLabel = getSlipPaymentKindLabel(projection.paymentKind);
      const nextDueLabel =
        projection.calculatedRemaining <= 0
          ? 'ชำระครบปิดบัญชีแล้ว'
          : formatDateISO(projection.calculatedNextDueDate);

      const defaultSlipText =
        caption.trim() ||
        `ส่งสลิปโอนเงิน ${formatCurrencyTHB(cleanAmount)} (${kindLabel})`;

      batch.set(messageRef, {
        debtorId: debtor.id,
        applicantUid: debtor.applicantUid,
        senderUid: user.uid,
        senderName: senderName.slice(0, FIELD_LIMITS.fullNameMax),
        senderRole,
        messageKind: ChatMessageKind.SLIP,
        text: defaultSlipText.slice(0, FIELD_LIMITS.chatTextMax),
        imageDataUrl: compressed.dataUrl,
        slipAmount: cleanAmount,
        slipBankName: (analysis?.bankName || 'ไม่ระบุธนาคาร').slice(
          0,
          FIELD_LIMITS.slipMetaMax
        ),
        slipTransferDateTime: (analysis?.transferDateTime || '').slice(
          0,
          FIELD_LIMITS.slipMetaMax
        ),
        slipReferenceNo: (analysis?.referenceNo || '').slice(
          0,
          FIELD_LIMITS.slipMetaMax
        ),
        paymentKind: projection.paymentKind,
        calculatedRemaining: projection.calculatedRemaining,
        calculatedNextDueDate: projection.calculatedNextDueDate,
        verifiedByOwner: false,
        createdAt: serverTimestamp(),
      });

      const notifRef = doc(collection(db, 'notifications'));
      batch.set(notifRef, {
        type: NotificationType.SLIP_SUBMITTED,
        title: `สลิปโอน ${formatCurrencyTHB(cleanAmount)} จาก ${debtor.fullName}`.slice(
          0,
          FIELD_LIMITS.titleMax
        ),
        message: `${analysis?.bankName || 'สลิปโอนเงิน'} · ${kindLabel} · คงเหลือคำนวณอัตโนมัติ ${formatCurrencyTHB(
          projection.calculatedRemaining
        )} · ชำระครั้งถัดไป ${nextDueLabel}`.slice(0, FIELD_LIMITS.messageMax),
        debtorId: debtor.id,
        debtorName: debtor.fullName.slice(0, FIELD_LIMITS.fullNameMax),
        isRead: false,
        createdByUid: user.uid,
        createdAt: serverTimestamp(),
        slipAmount: cleanAmount,
        calculatedRemaining: projection.calculatedRemaining,
        calculatedNextDueDate: projection.calculatedNextDueDate,
        paymentKind: projection.paymentKind,
      });

      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(
          err,
          OperationType.WRITE,
          `debtors/${debtor.id}/messages`
        );
      }

      setStatusBanner({
        type: 'success',
        text: `บันทึกสลิป ${formatCurrencyTHB(
          cleanAmount
        )} และแจ้งเตือนเจ้าหนี้แล้ว · คงเหลือคำนวณอัตโนมัติ ${formatCurrencyTHB(
          projection.calculatedRemaining
        )} · ชำระครั้งถัดไป ${nextDueLabel}`,
      });
    } else {
      batch.set(messageRef, {
        debtorId: debtor.id,
        applicantUid: debtor.applicantUid,
        senderUid: user.uid,
        senderName: senderName.slice(0, FIELD_LIMITS.fullNameMax),
        senderRole,
        messageKind: ChatMessageKind.IMAGE,
        text: caption.trim().slice(0, FIELD_LIMITS.chatTextMax),
        imageDataUrl: compressed.dataUrl,
        slipAmount: 0,
        slipBankName: '',
        slipTransferDateTime: '',
        slipReferenceNo: '',
        paymentKind: '',
        calculatedRemaining: currentRemaining,
        calculatedNextDueDate: debtor.nextDueDate || '',
        verifiedByOwner: false,
        createdAt: serverTimestamp(),
      });

      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(
          err,
          OperationType.WRITE,
          `debtors/${debtor.id}/messages`
        );
      }

      setStatusBanner({
        type: 'success',
        text: 'บันทึกรูปภาพลงในช่องสนทนาเรียบร้อยแล้ว',
      });
    }
  };

  const handleSelectSlipFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setStatusBanner(null);
    setAnalyzingSlip(true);
    try {
      const compressed = await compressImageForChat(file);
      const res = await fetch('/api/analyze-slip', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: compressed.base64Data,
          mimeType: compressed.mimeType,
        }),
      });

      const payload = (await res.json()) as SlipAnalysisResult & { error?: string };
      if (!res.ok) {
        setPendingAttachment({
          kind: 'slip',
          compressed,
          manualAmount: '',
          calcMode: 'auto',
        });
        setStatusBanner({
          type: 'error',
          text:
            payload.error ||
            'ไม่สามารถอ่านยอดจากสลิปอัตโนมัติได้ กรุณาระบุยอดโอนด้วยตนเองแล้วกดส่ง',
        });
        return;
      }

      if (autoSendVerifiedSlip && payload.isTransferSlip && payload.amount > 0) {
        setSending(true);
        try {
          await commitSlipOrImageMessage({
            kind: 'slip',
            compressed,
            caption: textInput,
            slipAmount: payload.amount,
            analysis: payload,
            calcMode: 'auto',
          });
          setTextInput('');
          setPendingAttachment(null);
        } finally {
          setSending(false);
        }
        return;
      }

      setPendingAttachment({
        kind: 'slip',
        compressed,
        analysis: payload,
        manualAmount: payload.amount > 0 ? String(payload.amount) : '',
        calcMode: 'auto',
      });
      if (payload.amount <= 0) {
        setStatusBanner({
          type: 'info',
          text: 'ระบบไม่พบยอดเงินที่ชัดเจนบนรูปภาพนี้ กรุณากรอกยอดโอนด้วยตนเองก่อนกดส่ง',
        });
      }
    } catch (err: unknown) {
      setStatusBanner({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'เกิดข้อผิดพลาดในการประมวลผลรูปสลิป',
      });
    } finally {
      setAnalyzingSlip(false);
    }
  };

  const handleSelectGeneralImage = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setStatusBanner(null);
    try {
      const compressed = await compressImageForChat(file);
      setPendingAttachment({
        kind: 'image',
        compressed,
        manualAmount: '',
        calcMode: 'auto',
      });
    } catch (err: unknown) {
      setStatusBanner({
        type: 'error',
        text:
          err instanceof Error ? err.message : 'ไม่สามารถโหลดไฟล์รูปภาพได้',
      });
    }
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (sending || analyzingSlip) return;

    const cleanText = textInput.trim();
    if (!pendingAttachment && !cleanText) return;

    if (pendingAttachment?.kind === 'slip') {
      const amt = Number(pendingAttachment.manualAmount);
      if (!Number.isFinite(amt) || amt <= 0) {
        setStatusBanner({
          type: 'error',
          text: 'กรุณาระบุยอดเงินในสลิปมากกว่า 0 บาทก่อนส่ง',
        });
        return;
      }
      setSending(true);
      try {
        await commitSlipOrImageMessage({
          kind: 'slip',
          compressed: pendingAttachment.compressed,
          caption: cleanText,
          slipAmount: amt,
          analysis: pendingAttachment.analysis,
          calcMode: pendingAttachment.calcMode,
        });
        setTextInput('');
        setPendingAttachment(null);
      } finally {
        setSending(false);
      }
      return;
    }

    if (pendingAttachment?.kind === 'image') {
      setSending(true);
      try {
        await commitSlipOrImageMessage({
          kind: 'image',
          compressed: pendingAttachment.compressed,
          caption: cleanText,
          slipAmount: 0,
          calcMode: 'auto',
        });
        setTextInput('');
        setPendingAttachment(null);
      } finally {
        setSending(false);
      }
      return;
    }

    setSending(true);
    setStatusBanner(null);
    try {
      const batch = writeBatch(db);
      const messageRef = doc(collection(db, 'debtors', debtor.id, 'messages'));
      const senderRole =
        viewerRole === 'owner' ? ChatSenderRole.OWNER : ChatSenderRole.CUSTOMER;
      const senderName =
        viewerRole === 'owner'
          ? 'เจ้าของกิจการ (เจ้าหนี้)'
          : debtor.fullName || user.displayName || user.email || 'ลูกค้า';

      batch.set(messageRef, {
        debtorId: debtor.id,
        applicantUid: debtor.applicantUid,
        senderUid: user.uid,
        senderName: senderName.slice(0, FIELD_LIMITS.fullNameMax),
        senderRole,
        messageKind: ChatMessageKind.TEXT,
        text: cleanText.slice(0, FIELD_LIMITS.chatTextMax),
        imageDataUrl: '',
        slipAmount: 0,
        slipBankName: '',
        slipTransferDateTime: '',
        slipReferenceNo: '',
        paymentKind: '',
        calculatedRemaining: currentRemaining,
        calculatedNextDueDate: debtor.nextDueDate || '',
        verifiedByOwner: false,
        createdAt: serverTimestamp(),
      });

      await batch.commit();
      setTextInput('');
    } catch (err) {
      handleFirestoreError(
        err,
        OperationType.WRITE,
        `debtors/${debtor.id}/messages`
      );
    } finally {
      setSending(false);
    }
  };

  const handleOwnerConfirmSlip = async (msg: ChatMessageRecord) => {
    if (viewerRole !== 'owner' || msg.verifiedByOwner || msg.slipAmount <= 0) {
      return;
    }

    setVerifyingMsgId(msg.id);
    setStatusBanner(null);
    try {
      const batch = writeBatch(db);
      const debtorRef = doc(db, 'debtors', debtor.id);
      const messageRef = doc(db, 'debtors', debtor.id, 'messages', msg.id);
      const paymentRef = doc(collection(db, 'debtors', debtor.id, 'payments'));
      const notifRef = doc(collection(db, 'notifications'));

      const isRollover = msg.paymentKind === 'rollover';
      const newTotalPaid = isRollover
        ? debtor.totalPaid
        : debtor.totalPaid + msg.slipAmount;
      const newRemaining = Math.max(0, principal - newTotalPaid);
      const nextStatus = isRollover
        ? debtor.totalPaid > 0
          ? PaymentStatus.PARTIAL
          : PaymentStatus.UNPAID
        : newRemaining <= 0
          ? PaymentStatus.PAID
          : PaymentStatus.PARTIAL;
      const nextDue =
        nextStatus === PaymentStatus.PAID
          ? ''
          : msg.calculatedNextDueDate || debtor.nextDueDate;

      const payNote = isRollover
        ? `[ต่อดอก/สลิปแชท] ${msg.slipBankName || 'โอนเงิน'}`.slice(
            0,
            FIELD_LIMITS.paymentNoteMax
          )
        : `[สลิปแชท] ${msg.slipBankName || 'โอนเงิน'}`.slice(
            0,
            FIELD_LIMITS.paymentNoteMax
          );

      batch.set(paymentRef, {
        debtorId: debtor.id,
        amount: msg.slipAmount,
        paymentMethod: PaymentMethod.TRANSFER,
        note: payNote,
        recordedByUid: user.uid,
        paidAt: serverTimestamp(),
      });

      batch.update(debtorRef, {
        totalPaid: newTotalPaid,
        paymentStatus: nextStatus,
        nextDueDate: nextDue,
        updatedAt: serverTimestamp(),
      });

      batch.update(messageRef, {
        verifiedByOwner: true,
      });

      batch.set(notifRef, {
        type: NotificationType.PAYMENT_RECEIVED,
        title: `ยืนยันยอดสลิป ${formatCurrencyTHB(msg.slipAmount)}: ${debtor.fullName}`.slice(
          0,
          FIELD_LIMITS.titleMax
        ),
        message: `บันทึกยอดเข้าบัญชีแล้ว · คงเหลือ ${formatCurrencyTHB(
          newRemaining
        )} · กำหนดชำระถัดไป ${nextDue ? formatDateISO(nextDue) : 'ปิดยอดแล้ว'}`.slice(
          0,
          FIELD_LIMITS.messageMax
        ),
        debtorId: debtor.id,
        debtorName: debtor.fullName.slice(0, FIELD_LIMITS.fullNameMax),
        isRead: true,
        createdByUid: user.uid,
        createdAt: serverTimestamp(),
        slipAmount: msg.slipAmount,
        calculatedRemaining: newRemaining,
        calculatedNextDueDate: nextDue,
        paymentKind: msg.paymentKind,
      });

      await batch.commit();
      setStatusBanner({
        type: 'success',
        text: `ยืนยันยอดสลิป ${formatCurrencyTHB(
          msg.slipAmount
        )} และอัปเดตยอดคงเหลือ (${formatCurrencyTHB(newRemaining)}) เรียบร้อยแล้ว`,
      });
    } catch (err) {
      handleFirestoreError(
        err,
        OperationType.WRITE,
        `debtors/${debtor.id}/messages/${msg.id}`
      );
    } finally {
      setVerifyingMsgId(null);
    }
  };

  return (
    <div className="flex flex-col bg-white border border-slate-200 rounded-xl overflow-hidden">
      <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <MessageSquare className="w-4 h-4 text-teal-700 shrink-0" />
          <div className="min-w-0">
            <div className="text-sm font-semibold text-slate-900 truncate">
              ช่องสนทนา & สลิปโอนเงิน — {debtor.fullName}
            </div>
            <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-x-2">
              <span>
                คงเหลือปัจจุบัน:{' '}
                <strong className="font-mono tabular-nums text-slate-800">
                  {formatCurrencyTHB(currentRemaining)}
                </strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                กำหนดชำระถัดไป:{' '}
                <strong className="text-slate-800">
                  {debtor.paymentStatus === PaymentStatus.PAID
                    ? 'ชำระครบแล้ว'
                    : formatDateISO(debtor.nextDueDate)}
                </strong>
              </span>
            </div>
          </div>
        </div>

        <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={autoSendVerifiedSlip}
            onChange={(e) => setAutoSendVerifiedSlip(e.target.checked)}
            className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
          />
          <span>ส่งสลิปและแจ้งเตือนทันทีหลังอ่านยอด</span>
        </label>
      </div>

      {statusBanner && (
        <div
          className={`px-4 py-2.5 text-xs flex items-center justify-between gap-2 border-b ${
            statusBanner.type === 'error'
              ? 'bg-rose-50 border-rose-200 text-rose-900'
              : statusBanner.type === 'info'
                ? 'bg-amber-50 border-amber-200 text-amber-900'
                : 'bg-emerald-50 border-emerald-200 text-emerald-900'
          }`}
        >
          <div className="flex items-center gap-2">
            {statusBanner.type === 'error' ? (
              <AlertCircle className="w-4 h-4 shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            )}
            <span>{statusBanner.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setStatusBanner(null)}
            aria-label="ปิดข้อความแจ้งเตือน"
            className="p-0.5 hover:opacity-75 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <div
        className={`${heightClass} overflow-y-auto p-4 space-y-3 bg-slate-50/50`}
      >
        {loading ? (
          <div className="h-full flex items-center justify-center text-xs text-slate-500">
            กำลังโหลดประวัติการสนทนา...
          </div>
        ) : messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-6 space-y-2 text-slate-500">
            <MessageSquare className="w-7 h-7 text-slate-300" />
            <p className="text-xs font-medium text-slate-700">
              ยังไม่มีข้อความสนทนาในรายการนี้
            </p>
            <p className="text-[11px] max-w-sm">
              สามารถพิมพ์ข้อความ แนบรูปภาพทั่วไป หรือกดปุ่ม &quot;ส่งสลิปโอนเงิน&quot; เพื่อให้ระบบอ่านยอดโอน คำนวณยอดคงเหลือ และแจ้งวันชำระครั้งถัดไปโดยอัตโนมัติ
            </p>
          </div>
        ) : (
          messages.map((m) => {
            const isSelf =
              (viewerRole === 'owner' && m.senderRole === ChatSenderRole.OWNER) ||
              (viewerRole === 'customer' &&
                m.senderRole === ChatSenderRole.CUSTOMER);

            return (
              <div
                key={m.id}
                className={`flex flex-col ${isSelf ? 'items-end' : 'items-start'}`}
              >
                <div className="text-[11px] text-slate-500 mb-1 px-1 flex items-center gap-1.5">
                  <span className="font-medium text-slate-700">
                    {m.senderName}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{formatTimestampTH(m.createdAt)}</span>
                </div>

                <div
                  className={`max-w-[85%] sm:max-w-[75%] rounded-xl border p-3 space-y-2.5 ${
                    isSelf
                      ? 'bg-teal-700 text-white border-teal-800'
                      : 'bg-white text-slate-900 border-slate-200'
                  }`}
                >
                  {m.imageDataUrl && (
                    <button
                      type="button"
                      onClick={() => setPreviewImageUrl(m.imageDataUrl)}
                      className="block rounded-lg overflow-hidden border border-black/10 cursor-zoom-in bg-white"
                    >
                      <img
                        src={m.imageDataUrl}
                        alt={
                          m.messageKind === ChatMessageKind.SLIP
                            ? 'สลิปโอนเงิน'
                            : 'รูปภาพแนบในแชท'
                        }
                        className="max-h-60 w-auto object-contain"
                      />
                    </button>
                  )}

                  {m.text && (
                    <p className="text-xs sm:text-sm leading-relaxed whitespace-pre-wrap break-words">
                      {m.text}
                    </p>
                  )}

                  {m.messageKind === ChatMessageKind.SLIP && m.slipAmount > 0 && (
                    <div
                      className={`rounded-lg p-3 text-xs space-y-1.5 border ${
                        isSelf
                          ? 'bg-teal-800/70 border-teal-600 text-teal-50'
                          : 'bg-slate-50 border-slate-200 text-slate-800'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-current/15">
                        <span className="font-semibold flex items-center gap-1.5">
                          <Receipt className="w-3.5 h-3.5" />
                          <span>ผลคำนวณสลิปอัตโนมัติ</span>
                        </span>
                        <span className="font-mono tabular-nums font-bold text-sm">
                          {formatCurrencyTHB(m.slipAmount)}
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px]">
                        <span className="opacity-80">ประเภท:</span>
                        <span className="text-right font-medium">
                          {getSlipPaymentKindLabel(m.paymentKind)}
                        </span>

                        {m.slipBankName && (
                          <>
                            <span className="opacity-80">ช่องทาง/ธนาคาร:</span>
                            <span className="text-right truncate">
                              {m.slipBankName}
                            </span>
                          </>
                        )}

                        {m.slipTransferDateTime && (
                          <>
                            <span className="opacity-80">วันเวลาในสลิป:</span>
                            <span className="text-right font-mono tabular-nums">
                              {m.slipTransferDateTime}
                            </span>
                          </>
                        )}

                        <span className="opacity-80">ยอดคงเหลือใหม่:</span>
                        <span className="text-right font-mono tabular-nums font-semibold">
                          {formatCurrencyTHB(m.calculatedRemaining)}
                        </span>

                        <span className="opacity-80">ชำระครั้งถัดไป:</span>
                        <span className="text-right font-medium">
                          {m.calculatedRemaining <= 0
                            ? 'ชำระครบปิดยอดแล้ว'
                            : formatDateISO(m.calculatedNextDueDate)}
                        </span>
                      </div>

                      <div className="pt-1.5 border-t border-current/15 flex flex-wrap items-center justify-between gap-2">
                        {m.verifiedByOwner ? (
                          <span
                            className={`inline-flex items-center gap-1 text-[11px] font-medium ${
                              isSelf ? 'text-emerald-200' : 'text-emerald-700'
                            }`}
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>ยืนยันยอดและตัดบัญชีแล้ว</span>
                          </span>
                        ) : (
                          <span
                            className={`text-[11px] ${
                              isSelf ? 'text-amber-200' : 'text-amber-700'
                            }`}
                          >
                            ส่งแจ้งเตือนเจ้าหนี้แล้ว (รอยืนยันลงบัญชี)
                          </span>
                        )}

                        {viewerRole === 'owner' && !m.verifiedByOwner && (
                          <button
                            type="button"
                            disabled={verifyingMsgId === m.id}
                            onClick={() => void handleOwnerConfirmSlip(m)}
                            className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold rounded-md transition-colors disabled:opacity-60 cursor-pointer"
                          >
                            {verifyingMsgId === m.id
                              ? 'กำลังอัปเดต...'
                              : 'ยืนยันยอดและอัปเดตบัญชี'}
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}
        <div ref={messagesEndRef} />
      </div>

      {analyzingSlip && (
        <div className="px-4 py-3 bg-teal-50 border-t border-teal-200 flex items-center gap-2.5 text-xs text-teal-900">
          <Loader2 className="w-4 h-4 animate-spin shrink-0 text-teal-700" />
          <span>
            กำลังอ่านยอดเงินจากสลิปและคำนวณยอดคงเหลือ / วันชำระครั้งถัดไปอัตโนมัติ...
          </span>
        </div>
      )}

      {pendingAttachment && (
        <div className="p-3.5 bg-slate-50 border-t border-slate-200 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <img
                src={pendingAttachment.compressed.dataUrl}
                alt="ตัวอย่างรูปภาพก่อนส่ง"
                className="w-16 h-16 object-cover rounded-lg border border-slate-300 bg-white shrink-0"
              />
              <div className="space-y-1">
                <div className="text-xs font-semibold text-slate-900">
                  {pendingAttachment.kind === 'slip'
                    ? 'ตรวจสอบสลิปโอนเงินก่อนส่ง'
                    : 'แนบรูปภาพในห้องสนทนา'}
                </div>
                {pendingAttachment.analysis?.bankName && (
                  <div className="text-[11px] text-slate-600">
                    {pendingAttachment.analysis.bankName}
                    {pendingAttachment.analysis.transferDateTime
                      ? ` · ${pendingAttachment.analysis.transferDateTime}`
                      : ''}
                  </div>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setPendingAttachment(null)}
              aria-label="ยกเลิกรูปภาพที่แนบ"
              className="p-1 text-slate-500 hover:text-slate-800 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {pendingAttachment.kind === 'slip' && slipProjectionPreview && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 bg-white border border-slate-200 rounded-lg p-3 text-xs">
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">
                  ยอดโอนในสลิป (บาท)
                </label>
                <input
                  type="number"
                  min={1}
                  value={pendingAttachment.manualAmount}
                  onChange={(e) =>
                    setPendingAttachment((prev) =>
                      prev ? { ...prev, manualAmount: e.target.value } : null
                    )
                  }
                  placeholder="ระบุยอดโอน"
                  className="w-full px-2.5 py-1.5 text-sm font-mono tabular-nums border border-slate-300 rounded-md"
                />
              </div>

              <div>
                <label className="block text-[11px] text-slate-500 mb-1">
                  รูปแบบการคำนวณ
                </label>
                <select
                  value={pendingAttachment.calcMode}
                  onChange={(e) =>
                    setPendingAttachment((prev) =>
                      prev
                        ? {
                            ...prev,
                            calcMode: e.target.value as
                              | 'auto'
                              | 'rollover'
                              | 'principal',
                          }
                        : null
                    )
                  }
                  className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
                >
                  <option value="auto">
                    อัตโนมัติ (
                    {getSlipPaymentKindLabel(slipProjectionPreview.paymentKind)})
                  </option>
                  <option value="rollover">ต่อดอกเบี้ย</option>
                  <option value="principal">ตัดเงินต้น / ปิดยอด</option>
                </select>
              </div>

              <div className="space-y-0.5 text-[11px] flex flex-col justify-center">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">คงเหลือคำนวณ:</span>
                  <span className="font-mono tabular-nums font-semibold text-slate-900">
                    {formatCurrencyTHB(
                      slipProjectionPreview.calculatedRemaining
                    )}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">ชำระครั้งถัดไป:</span>
                  <span className="font-medium text-teal-800 flex items-center gap-1">
                    <Calendar className="w-3 h-3" />
                    <span>
                      {slipProjectionPreview.calculatedRemaining <= 0
                        ? 'ปิดยอดแล้ว'
                        : formatDateISO(
                            slipProjectionPreview.calculatedNextDueDate
                          )}
                    </span>
                  </span>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      <form
        onSubmit={handleSendMessage}
        className="p-3 bg-white border-t border-slate-200 space-y-2.5"
      >
        <input
          ref={slipInputRef}
          type="file"
          accept="image/*"
          onChange={(e) => void handleSelectSlipFile(e)}
          className="hidden"
        />
        <input
          ref={imageInputRef}
          type="file"
          accept="image/*"
          onChange={(e) => void handleSelectGeneralImage(e)}
          className="hidden"
        />

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={analyzingSlip || sending}
            onClick={() => slipInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-teal-50 border border-teal-300 text-teal-900 text-xs font-medium rounded-lg hover:bg-teal-100 disabled:opacity-60 transition-colors cursor-pointer"
          >
            <Receipt className="w-3.5 h-3.5" />
            <span>ส่งสลิปโอนเงิน (อ่านยอดอัตโนมัติ)</span>
          </button>

          <button
            type="button"
            disabled={analyzingSlip || sending}
            onClick={() => imageInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 border border-slate-200 text-slate-700 text-xs font-medium rounded-lg hover:bg-slate-200 disabled:opacity-60 transition-colors cursor-pointer"
          >
            <ImageIcon className="w-3.5 h-3.5" />
            <span>แนบรูปภาพ</span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          <input
            type="text"
            maxLength={FIELD_LIMITS.chatTextMax}
            value={textInput}
            onChange={(e) => setTextInput(e.target.value)}
            placeholder={
              pendingAttachment?.kind === 'slip'
                ? 'พิมพ์หมายเหตุประกอบสลิป (ถ้ามี)...'
                : 'พิมพ์ข้อความสนทนา...'
            }
            className="flex-1 px-3.5 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-teal-700"
          />
          <button
            type="submit"
            disabled={
              sending ||
              analyzingSlip ||
              (!textInput.trim() && !pendingAttachment)
            }
            className="px-4 py-2 bg-slate-900 text-white text-xs font-semibold rounded-lg hover:bg-slate-800 disabled:opacity-50 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" />
            <span>
              {sending
                ? 'กำลังส่ง...'
                : pendingAttachment?.kind === 'slip'
                  ? 'ส่งสลิป'
                  : 'ส่ง'}
            </span>
          </button>
        </div>
      </form>

      {previewImageUrl && (
        <div
          className="fixed inset-0 z-[60] bg-slate-950/80 flex items-center justify-center p-4"
          onClick={() => setPreviewImageUrl(null)}
        >
          <div
            className="relative max-w-2xl max-h-[90vh] bg-white rounded-xl p-2"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setPreviewImageUrl(null)}
              aria-label="ปิดภาพตัวอย่าง"
              className="absolute -top-3 -right-3 w-8 h-8 rounded-full bg-slate-900 text-white flex items-center justify-center shadow-md hover:bg-slate-800 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
            <img
              src={previewImageUrl}
              alt="ภาพสลิปหรือรูปภาพขนาดเต็ม"
              className="max-h-[84vh] w-auto object-contain rounded-lg"
            />
          </div>
        </div>
      )}
    </div>
  );
}
