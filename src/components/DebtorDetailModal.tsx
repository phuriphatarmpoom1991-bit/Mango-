import React, { useEffect, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  Briefcase,
  Calendar,
  CheckCircle2,
  ExternalLink,
  FileImage,
  Globe,
  MapPin,
  MessageSquare,
  Phone,
  PhoneCall,
  Receipt,
  Trash2,
  User as UserIcon,
  X,
  XCircle,
} from 'lucide-react';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import {
  ApprovalStatus,
  DebtorRecord,
  FIELD_LIMITS,
  NotificationType,
  PaymentMethod,
  PaymentRecord,
  PaymentStatus,
} from '../types';
import {
  addDaysToISO,
  diffDaysBetweenISO,
  formatCurrencyTHB,
  formatDateISO,
  formatTimestampTH,
  getApprovalMeta,
  getDefaultDueDate,
  getPaymentMeta,
  getPaymentMethodLabel,
  getTodayISO,
  toISODateString,
} from '../utils/formatters';
import { DebtorChatPanel } from './DebtorChatPanel';
import { DebtorLocationMap } from './DebtorLocationMap';

interface DebtorDetailModalProps {
  debtor: DebtorRecord;
  initialTab?: 'overview' | 'chat';
  onClose: () => void;
}

function toSafeHttpUrl(raw?: string): string | null {
  const trimmed = (raw || '').trim();
  if (!trimmed) return null;
  const candidate = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : trimmed.includes('.')
      ? `https://${trimmed}`
      : '';
  if (!candidate) return null;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function DebtorDetailModal({
  debtor,
  initialTab = 'overview',
  onClose,
}: DebtorDetailModalProps) {
  const [modalTab, setModalTab] = useState<'overview' | 'chat'>(initialTab);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [loadingPayments, setLoadingPayments] = useState(true);

  const resolveInitialLoanDate = (rec: DebtorRecord) =>
    rec.loanDate ||
    (rec.createdAt ? toISODateString(rec.createdAt.toDate()) : getTodayISO());

  const [approvedAmount, setApprovedAmount] = useState(
    String(debtor.approvedAmount > 0 ? debtor.approvedAmount : debtor.requestedAmount)
  );
  const [interestRate, setInterestRate] = useState(String(debtor.interestRate || 1.5));
  const [termMonths, setTermMonths] = useState(String(debtor.termMonths || 12));
  const [loanDate, setLoanDate] = useState(() => resolveInitialLoanDate(debtor));
  const [nextDueDate, setNextDueDate] = useState(
    debtor.nextDueDate || getDefaultDueDate(30)
  );
  const [notes, setNotes] = useState(debtor.notes || '');

  const [payAmount, setPayAmount] = useState('');
  const [payType, setPayType] = useState<'principal' | 'rollover'>('principal');
  const [payMethod, setPayMethod] = useState<PaymentMethod>(PaymentMethod.PROMPTPAY);
  const [payNote, setPayNote] = useState('');
  const [payNextDueDate, setPayNextDueDate] = useState(
    debtor.nextDueDate || getDefaultDueDate(7)
  );
  const [statusOverride, setStatusOverride] = useState<PaymentStatus>(debtor.paymentStatus);

  const [busy, setBusy] = useState(false);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    setApprovedAmount(
      String(debtor.approvedAmount > 0 ? debtor.approvedAmount : debtor.requestedAmount)
    );
    setInterestRate(String(debtor.interestRate || 1.5));
    setTermMonths(String(debtor.termMonths || 12));
    setLoanDate(resolveInitialLoanDate(debtor));
    setNextDueDate(debtor.nextDueDate || getDefaultDueDate(30));
    setPayNextDueDate(debtor.nextDueDate || getDefaultDueDate(30));
    setNotes(debtor.notes || '');
    setStatusOverride(debtor.paymentStatus);
  }, [debtor]);

  useEffect(() => {
    setModalTab(initialTab);
  }, [initialTab, debtor.id]);

  useEffect(() => {
    const q = query(
      collection(db, 'debtors', debtor.id, 'payments'),
      orderBy('paidAt', 'desc')
    );

    const unsub = onSnapshot(
      q,
      (snap) => {
        const list: PaymentRecord[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<PaymentRecord, 'id'>),
        }));
        setPayments(list);
        setLoadingPayments(false);
      },
      (err) => {
        setLoadingPayments(false);
        handleFirestoreError(err, OperationType.LIST, `debtors/${debtor.id}/payments`);
      }
    );

    return () => unsub();
  }, [debtor.id]);

  const principal =
    debtor.approvedAmount > 0 ? debtor.approvedAmount : debtor.requestedAmount;
  const remaining = Math.max(0, principal - debtor.totalPaid);
  const approvalMeta = getApprovalMeta(debtor.approvalStatus);
  const paymentMeta = getPaymentMeta(debtor.paymentStatus);

  const handleReviewDecision = async (decision: ApprovalStatus) => {
    setBusy(true);
    setActionMsg(null);
    const debtorRef = doc(db, 'debtors', debtor.id);
    const nextApproved =
      decision === ApprovalStatus.APPROVED ? Math.max(0, Number(approvedAmount) || 0) : 0;

    try {
      await updateDoc(debtorRef, {
        approvalStatus: decision,
        approvedAmount: nextApproved,
        interestRate: Math.max(0, Number(interestRate) || 0),
        termMonths: Math.max(1, Math.min(120, Math.round(Number(termMonths) || 12))),
        loanDate: loanDate.slice(0, 20),
        nextDueDate: decision === ApprovalStatus.APPROVED ? nextDueDate : '',
        paymentStatus:
          decision === ApprovalStatus.APPROVED ? debtor.paymentStatus : PaymentStatus.UNPAID,
        notes: notes.trim().slice(0, FIELD_LIMITS.notesMax),
        updatedAt: serverTimestamp(),
      });
      setActionMsg(
        decision === ApprovalStatus.APPROVED
          ? 'บันทึกการอนุมัติสินเชื่อเรียบร้อยแล้ว'
          : 'บันทึกสถานะไม่อนุมัติเรียบร้อยแล้ว'
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `debtors/${debtor.id}`);
    } finally {
      setBusy(false);
    }
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    const amountNum = Number(payAmount);
    if (!Number.isFinite(amountNum) || amountNum <= 0) {
      setActionMsg('กรุณากรอกยอดเงินที่ชำระมากกว่า 0 บาท');
      return;
    }
    const uid = auth.currentUser?.uid;
    if (!uid) return;

    setBusy(true);
    setActionMsg(null);
    try {
      const debtorRef = doc(db, 'debtors', debtor.id);
      const paymentRef = doc(collection(db, 'debtors', debtor.id, 'payments'));
      const notifRef = doc(collection(db, 'notifications'));
      const batch = writeBatch(db);

      const isRollover = payType === 'rollover';
      const roundedAmount = Math.round(amountNum);
      const newTotalPaid = isRollover
        ? debtor.totalPaid
        : debtor.totalPaid + roundedAmount;
      const targetAmount =
        debtor.approvedAmount > 0 ? debtor.approvedAmount : debtor.requestedAmount;
      const nextStatus = isRollover
        ? debtor.totalPaid > 0
          ? PaymentStatus.PARTIAL
          : PaymentStatus.UNPAID
        : newTotalPaid >= targetAmount
          ? PaymentStatus.PAID
          : PaymentStatus.PARTIAL;

      const finalNote = isRollover
        ? `[ต่อดอก] ${payNote.trim() || 'ต่อดอกเลื่อนกำหนดชำระ'}`.slice(
            0,
            FIELD_LIMITS.paymentNoteMax
          )
        : payNote.trim().slice(0, FIELD_LIMITS.paymentNoteMax);

      batch.set(paymentRef, {
        debtorId: debtor.id,
        amount: roundedAmount,
        paymentMethod: payMethod,
        note: finalNote,
        recordedByUid: uid,
        paidAt: serverTimestamp(),
      });

      batch.update(debtorRef, {
        totalPaid: newTotalPaid,
        paymentStatus: nextStatus,
        nextDueDate: nextStatus === PaymentStatus.PAID ? '' : payNextDueDate,
        notes: notes.trim().slice(0, FIELD_LIMITS.notesMax),
        updatedAt: serverTimestamp(),
      });

      batch.set(notifRef, {
        type: NotificationType.PAYMENT_RECEIVED,
        title: `รับชำระเงินจาก ${debtor.fullName}`.slice(0, FIELD_LIMITS.titleMax),
        message: `รับชำระ ${formatCurrencyTHB(Math.round(amountNum))} (${getPaymentMethodLabel(
          payMethod
        )})`.slice(0, FIELD_LIMITS.messageMax),
        debtorId: debtor.id,
        debtorName: debtor.fullName.slice(0, FIELD_LIMITS.fullNameMax),
        isRead: true,
        createdByUid: uid,
        createdAt: serverTimestamp(),
      });

      await batch.commit();
      setPayAmount('');
      setPayNote('');
      setActionMsg('บันทึกการรับชำระเงินเรียบร้อยแล้ว');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `debtors/${debtor.id}/payments`);
    } finally {
      setBusy(false);
    }
  };

  const handleUpdatePaymentStatus = async () => {
    setBusy(true);
    setActionMsg(null);
    const debtorRef = doc(db, 'debtors', debtor.id);
    try {
      await updateDoc(debtorRef, {
        totalPaid: debtor.totalPaid,
        paymentStatus: statusOverride,
        nextDueDate: payNextDueDate,
        notes: notes.trim().slice(0, FIELD_LIMITS.notesMax),
        updatedAt: serverTimestamp(),
      });
      setActionMsg('อัปเดตสถานะการชำระเงินและหมายเหตุแล้ว');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `debtors/${debtor.id}`);
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteDebtor = async () => {
    setBusy(true);
    try {
      await deleteDoc(doc(db, 'debtors', debtor.id));
      onClose();
    } catch (err) {
      setBusy(false);
      handleFirestoreError(err, OperationType.DELETE, `debtors/${debtor.id}`);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-[1px] flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
    >
      <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden shadow-2xl">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4 bg-white">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <span className="font-mono">{debtor.id}</span>
              <span aria-hidden="true">·</span>
              <span className={`font-medium ${approvalMeta.textClass}`}>
                {approvalMeta.label}
              </span>
              <span aria-hidden="true">·</span>
              <span className={`font-medium ${paymentMeta.textClass}`}>
                {paymentMeta.label}
              </span>
            </div>
            <h2 className="text-lg font-bold text-slate-900 truncate mt-0.5">
              {debtor.fullName}
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="ปิดหน้าต่าง"
            className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-6 py-2 border-b border-slate-200 bg-slate-50 flex items-center gap-2">
          <button
            type="button"
            onClick={() => setModalTab('overview')}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
              modalTab === 'overview'
                ? 'bg-slate-900 text-white'
                : 'text-slate-600 hover:bg-slate-200/70'
            }`}
          >
            ข้อมูลและการชำระเงิน
          </button>
          <button
            type="button"
            onClick={() => setModalTab('chat')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
              modalTab === 'chat'
                ? 'bg-teal-700 text-white'
                : 'text-slate-600 hover:bg-slate-200/70'
            }`}
          >
            <MessageSquare className="w-3.5 h-3.5" />
            <span>ห้องสนทนา & สลิปโอนเงิน</span>
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-8">
          {modalTab === 'chat' && auth.currentUser ? (
            <DebtorChatPanel
              debtor={debtor}
              user={auth.currentUser}
              viewerRole="owner"
              heightClass="h-[440px]"
            />
          ) : (
            <>
          {actionMsg && (
            <div className="bg-teal-50 border border-teal-200 text-teal-900 text-xs font-medium px-4 py-3 rounded-lg">
              {actionMsg}
            </div>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pb-6 border-b border-slate-100">
            <div>
              <div className="text-xs text-slate-500">ยอดที่ขอกู้</div>
              <div className="text-base font-semibold font-mono tabular-nums text-slate-900 mt-1">
                {formatCurrencyTHB(debtor.requestedAmount)}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">ยอดอนุมัติ</div>
              <div className="text-base font-semibold font-mono tabular-nums text-slate-900 mt-1">
                {debtor.approvedAmount > 0 ? formatCurrencyTHB(debtor.approvedAmount) : '—'}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">ชำระแล้วสะสม</div>
              <div className="text-base font-semibold font-mono tabular-nums text-emerald-700 mt-1">
                {formatCurrencyTHB(debtor.totalPaid)}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">ยอดคงเหลือ</div>
              <div className="text-base font-semibold font-mono tabular-nums text-rose-700 mt-1">
                {formatCurrencyTHB(remaining)}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="space-y-4">
              <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                <UserIcon className="w-4 h-4 text-teal-700" />
                <span>ข้อมูลส่วนตัวและการทำงาน</span>
              </h3>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-xs">
                <div>
                  <dt className="text-slate-500">เลขบัตรประชาชน</dt>
                  <dd className="font-mono tabular-nums text-slate-900 mt-0.5">
                    {debtor.nationalId}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">เบอร์โทรศัพท์</dt>
                  <dd className="font-mono tabular-nums text-slate-900 mt-0.5 flex items-center gap-1">
                    <Phone className="w-3 h-3 text-slate-400" />
                    <span>{debtor.phone}</span>
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">LINE ID</dt>
                  <dd className="text-slate-900 mt-0.5">{debtor.lineId || '—'}</dd>
                </div>
                <div>
                  <dt className="text-slate-500">อีเมลบัญชี</dt>
                  <dd className="text-slate-900 mt-0.5 truncate">{debtor.applicantEmail}</dd>
                </div>
                <div>
                  <dt className="text-slate-500">อาชีพ</dt>
                  <dd className="text-slate-900 mt-0.5 flex items-center gap-1">
                    <Briefcase className="w-3 h-3 text-slate-400" />
                    <span>{debtor.occupation}</span>
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">สถานที่ทำงาน</dt>
                  <dd className="text-slate-900 mt-0.5">{debtor.companyName}</dd>
                </div>
                <div>
                  <dt className="text-slate-500">รายได้ต่อเดือน</dt>
                  <dd className="font-mono tabular-nums text-slate-900 mt-0.5">
                    {formatCurrencyTHB(debtor.monthlyIncome)}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">เบอร์ที่ทำงาน</dt>
                  <dd className="font-mono tabular-nums text-slate-900 mt-0.5">
                    {debtor.workPhone || '—'}
                  </dd>
                </div>
                <div className="col-span-2 pt-1 border-t border-slate-100">
                  <dt className="text-slate-500">เบอร์โทรบุคคลอ้างอิง</dt>
                  <dd className="font-mono tabular-nums text-violet-900 font-semibold mt-0.5 flex items-center gap-1.5">
                    <PhoneCall className="w-3.5 h-3.5 text-violet-600" />
                    <span>{debtor.referencePhone || '—'}</span>
                  </dd>
                </div>
              </dl>

              {(debtor.facebookUrl || debtor.instagramUrl || debtor.tiktokUrl) && (
                <div className="pt-2 space-y-1.5">
                  <div className="text-xs text-slate-500 flex items-center gap-1.5">
                    <Globe className="w-3.5 h-3.5 text-violet-600" />
                    <span>บัญชีโซเชียลมีเดียที่ลูกค้าแจ้งไว้</span>
                  </div>
                  <div className="bg-violet-50/40 border border-violet-200 rounded-lg p-3 space-y-1.5 text-xs">
                    {[
                      { label: 'Facebook', value: debtor.facebookUrl, tone: 'text-blue-700' },
                      { label: 'Instagram', value: debtor.instagramUrl, tone: 'text-pink-700' },
                      { label: 'TikTok', value: debtor.tiktokUrl, tone: 'text-slate-900' },
                    ]
                      .filter((entry) => Boolean(entry.value?.trim()))
                      .map((entry) => {
                        const safeHref = toSafeHttpUrl(entry.value);
                        return (
                          <div
                            key={entry.label}
                            className="flex items-center justify-between gap-2"
                          >
                            <span className={`font-semibold shrink-0 ${entry.tone}`}>
                              {entry.label}:
                            </span>
                            {safeHref ? (
                              <a
                                href={safeHref}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-blue-700 hover:underline truncate"
                              >
                                <span className="truncate">{entry.value}</span>
                                <ExternalLink className="w-3 h-3 shrink-0" />
                              </a>
                            ) : (
                              <span className="text-slate-800 truncate">
                                {entry.value}
                              </span>
                            )}
                          </div>
                        );
                      })}
                  </div>
                </div>
              )}

              <div className="pt-2">
                <div className="text-xs text-slate-500 flex items-center gap-1.5 mb-1">
                  <MapPin className="w-3.5 h-3.5 text-teal-700" />
                  <span>ที่อยู่ปัจจุบัน</span>
                </div>
                <p className="text-xs text-slate-800 leading-relaxed bg-slate-50 border border-slate-200 rounded-lg p-3">
                  {debtor.addressText}
                </p>
              </div>
            </div>

            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                  <MapPin className="w-4 h-4 text-teal-700" />
                  <span>พิกัด GPS ที่ลูกค้ายืนยันส่งเข้ามา</span>
                </h3>
                <span className="text-[11px] font-mono tabular-nums text-teal-800 font-medium">
                  {debtor.lat.toFixed(6)}, {debtor.lng.toFixed(6)}
                </span>
              </div>
              <DebtorLocationMap
                debtors={[debtor]}
                heightClass="h-[240px]"
                singleDebtorMode={true}
              />
              {debtor.mapPlaceName && (
                <p className="text-[11px] text-slate-500 truncate">
                  ตำแหน่งอ้างอิง: {debtor.mapPlaceName}
                </p>
              )}

              {debtor.documentDataUrl && (
                <div className="pt-3 border-t border-slate-100 space-y-2">
                  <div className="text-xs font-semibold text-amber-900 flex items-center gap-1.5">
                    <FileImage className="w-3.5 h-3.5 text-amber-600" />
                    <span>
                      เอกสารที่ลูกค้าอัพโหลด:{' '}
                      <span className="font-normal text-slate-600">
                        {debtor.documentName || 'ไฟล์เอกสารแนบ'}
                      </span>
                    </span>
                  </div>
                  <div className="bg-amber-50/40 border border-amber-200 rounded-lg p-2.5 flex justify-center">
                    <img
                      src={debtor.documentDataUrl}
                      alt={debtor.documentName || 'เอกสารประกอบคำร้อง'}
                      referrerPolicy="no-referrer"
                      className="max-h-52 rounded-md object-contain bg-white border border-amber-100"
                    />
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-6 border-t border-slate-200">
            <div className="space-y-4">
              <h3 className="text-sm font-semibold text-slate-900">
                การพิจารณาอนุมัติและเงื่อนไขสินเชื่อ
              </h3>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-600 mb-1">
                    ยอดอนุมัติ (บาท)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={approvedAmount}
                    onChange={(e) => setApprovedAmount(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-600 mb-1">
                    ดอกเบี้ย (%)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min={0}
                    value={interestRate}
                    onChange={(e) => setInterestRate(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-600 mb-1">
                    เอกสารวันที่กู้ (เริ่มคำนวณ)
                  </label>
                  <input
                    type="date"
                    value={loanDate}
                    onChange={(e) => setLoanDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs text-slate-600">
                      กำหนดชำระงวดแรก/ถัดไป
                    </label>
                    <div className="flex items-center gap-1">
                      {[7, 15, 30].map((d) => (
                        <button
                          key={d}
                          type="button"
                          onClick={() => setNextDueDate(addDaysToISO(loanDate, d))}
                          className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-slate-600 hover:bg-slate-200 cursor-pointer"
                        >
                          +{d}ว
                        </button>
                      ))}
                    </div>
                  </div>
                  <input
                    type="date"
                    value={nextDueDate}
                    onChange={(e) => setNextDueDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="col-span-2">
                  <label className="block text-xs text-slate-600 mb-1">
                    จำนวนงวด (เดือน)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={120}
                    value={termMonths}
                    onChange={(e) => setTermMonths(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              {(() => {
                const spanDays = diffDaysBetweenISO(loanDate, nextDueDate);
                const estPrincipal = Math.max(0, Number(approvedAmount) || 0);
                const estRate = Math.max(0, Number(interestRate) || 0);
                const estInterest = Math.round(estPrincipal * (estRate / 100));
                const dailyAvg =
                  spanDays !== null && spanDays > 0
                    ? Math.round((estInterest / spanDays) * 100) / 100
                    : null;
                return (
                  <div className="bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5 text-xs space-y-1">
                    <div className="flex items-center justify-between text-slate-600">
                      <span>ระยะเวลาคำนวณ (จากวันที่กู้ถึงวันครบกำหนด)</span>
                      <span className="font-mono tabular-nums font-semibold text-slate-900">
                        {spanDays !== null && spanDays >= 0
                          ? `${spanDays} วัน`
                          : 'ตรวจสอบวันที่'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-slate-600">
                      <span>ดอกเบี้ยคำนวณ ({estRate}%)</span>
                      <span className="font-mono tabular-nums font-semibold text-teal-800">
                        {formatCurrencyTHB(estInterest)}
                        {dailyAvg !== null && (
                          <span className="text-[11px] font-normal text-slate-500 ml-1">
                            ({dailyAvg.toLocaleString('th-TH')} บ./วัน)
                          </span>
                        )}
                      </span>
                    </div>
                  </div>
                );
              })()}

              <div>
                <label className="block text-xs text-slate-600 mb-1">
                  หมายเหตุสำหรับเจ้าของ
                </label>
                <textarea
                  rows={2}
                  maxLength={FIELD_LIMITS.notesMax}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="บันทึกเพิ่มเติมเกี่ยวกับลูกหนี้รายนี้..."
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleReviewDecision(ApprovalStatus.APPROVED)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-700 text-white text-xs font-medium rounded-lg hover:bg-emerald-800 disabled:opacity-60 transition-colors cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>อนุมัติสินเชื่อ</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleReviewDecision(ApprovalStatus.REJECTED)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-white border border-rose-300 text-rose-700 text-xs font-medium rounded-lg hover:bg-rose-50 disabled:opacity-60 transition-colors cursor-pointer"
                >
                  <XCircle className="w-3.5 h-3.5" />
                  <span>ไม่อนุมัติ</span>
                </button>
              </div>
            </div>

            <div className="space-y-4">
              <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                <Receipt className="w-4 h-4 text-teal-700" />
                <span>บันทึกการรับชำระเงิน / อัปเดตสถานะ</span>
              </h3>

              <form onSubmit={handleRecordPayment} className="space-y-3 bg-slate-50 border border-slate-200 rounded-xl p-4">
                <div className="grid grid-cols-2 gap-1 p-1 bg-slate-200/70 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setPayType('principal')}
                    className={`py-1.5 px-2 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                      payType === 'principal'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    ตัดเงินต้น / ปิดยอด
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPayType('rollover');
                      if (!payAmount && remaining > 0) {
                        const suggested = Math.round(
                          remaining * ((Number(interestRate) || 0) / 100)
                        );
                        if (suggested > 0) setPayAmount(String(suggested));
                      }
                    }}
                    className={`py-1.5 px-2 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                      payType === 'rollover'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    รับชำระต่อดอก
                  </button>
                </div>

                {payType === 'rollover' && (
                  <div className="text-[11px] text-teal-800 bg-teal-50 border border-teal-200 rounded-lg px-3 py-2 flex items-center justify-between gap-2">
                    <span>
                      ดอกเบี้ย {Number(interestRate) || 0}% ของยอดคงเหลือ{' '}
                      <strong className="font-mono tabular-nums">
                        {formatCurrencyTHB(
                          Math.round(remaining * ((Number(interestRate) || 0) / 100))
                        )}
                      </strong>
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setPayAmount(
                          String(
                            Math.round(remaining * ((Number(interestRate) || 0) / 100))
                          )
                        )
                      }
                      className="font-semibold underline cursor-pointer shrink-0"
                    >
                      ใช้ยอดนี้
                    </button>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-slate-600 mb-1">
                      {payType === 'rollover' ? 'ยอดต่อดอก (บาท)' : 'ยอดเงินที่รับชำระ (บาท)'}
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={payAmount}
                      onChange={(e) => setPayAmount(e.target.value)}
                      placeholder={payType === 'rollover' ? 'เช่น 200' : 'เช่น 1000'}
                      className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-600 mb-1">
                      ช่องทางชำระเงิน
                    </label>
                    <select
                      value={payMethod}
                      onChange={(e) => setPayMethod(e.target.value as PaymentMethod)}
                      className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                    >
                      <option value={PaymentMethod.PROMPTPAY}>พร้อมเพย์ (PromptPay)</option>
                      <option value={PaymentMethod.TRANSFER}>โอนผ่านธนาคาร</option>
                      <option value={PaymentMethod.CASH}>เงินสด</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="block text-xs text-slate-600">
                        กำหนดชำระรอบถัดไป
                      </label>
                      <div className="flex items-center gap-1">
                        {[7, 15, 30].map((d) => (
                          <button
                            key={d}
                            type="button"
                            onClick={() => setPayNextDueDate(getDefaultDueDate(d))}
                            className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-white border border-slate-200 text-slate-600 hover:bg-slate-100 cursor-pointer"
                          >
                            +{d}ว
                          </button>
                        ))}
                      </div>
                    </div>
                    <input
                      type="date"
                      value={payNextDueDate}
                      onChange={(e) => setPayNextDueDate(e.target.value)}
                      className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-600 mb-1">
                      หมายเหตุงวด/รอบนี้
                    </label>
                    <input
                      type="text"
                      maxLength={FIELD_LIMITS.paymentNoteMax}
                      value={payNote}
                      onChange={(e) => setPayNote(e.target.value)}
                      placeholder={payType === 'rollover' ? 'เช่น ต่อดอก 7 วัน' : 'เช่น งวดที่ 1'}
                      className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full py-2 px-4 bg-slate-900 text-white text-xs font-semibold rounded-lg hover:bg-slate-800 disabled:opacity-60 transition-colors cursor-pointer"
                >
                  {payType === 'rollover'
                    ? '+ บันทึกรับชำระต่อดอกและเลื่อนวันครบกำหนด'
                    : '+ บันทึกรับชำระเงิน'}
                </button>
              </form>

              <div className="flex items-end gap-2 pt-1">
                <div className="flex-1">
                  <label className="block text-xs text-slate-600 mb-1">
                    ปรับสถานะการชำระเงินโดยตรง
                  </label>
                  <select
                    value={statusOverride}
                    onChange={(e) => setStatusOverride(e.target.value as PaymentStatus)}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                  >
                    <option value={PaymentStatus.UNPAID}>ยังไม่ชำระ</option>
                    <option value={PaymentStatus.PARTIAL}>ชำระบางส่วน</option>
                    <option value={PaymentStatus.PAID}>ชำระครบแล้ว</option>
                    <option value={PaymentStatus.OVERDUE}>ค้างชำระ / เกินกำหนด</option>
                  </select>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleUpdatePaymentStatus()}
                  className="px-4 py-2 bg-white border border-slate-300 text-slate-800 text-xs font-medium rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap cursor-pointer"
                >
                  บันทึกสถานะ
                </button>
              </div>
            </div>
          </div>

          <div className="pt-6 border-t border-slate-200 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
              <Calendar className="w-4 h-4 text-slate-500" />
              <span>ประวัติการรับชำระเงิน ({payments.length} รายการ)</span>
            </h3>

            {loadingPayments ? (
              <p className="text-xs text-slate-500">กำลังโหลดประวัติการชำระเงิน...</p>
            ) : payments.length === 0 ? (
              <p className="text-xs text-slate-500">ยังไม่มีรายการชำระเงิน</p>
            ) : (
              <div className="border border-slate-200 rounded-lg overflow-hidden">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-slate-500">
                      <th className="py-2.5 px-3">วันที่รับชำระ</th>
                      <th className="py-2.5 px-3">ช่องทาง</th>
                      <th className="py-2.5 px-3">หมายเหตุ</th>
                      <th className="py-2.5 px-3 text-right">จำนวนเงิน</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {payments.map((p) => (
                      <tr key={p.id}>
                        <td className="py-2.5 px-3 text-slate-600 whitespace-nowrap">
                          {formatTimestampTH(p.paidAt)}
                        </td>
                        <td className="py-2.5 px-3 text-slate-800">
                          {getPaymentMethodLabel(p.paymentMethod)}
                        </td>
                        <td className="py-2.5 px-3 text-slate-600">{p.note || '—'}</td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-emerald-700">
                          {formatCurrencyTHB(p.amount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="pt-4 border-t border-slate-200 flex items-center justify-between gap-4">
            <div className="text-xs text-slate-500 flex flex-wrap items-center gap-x-3 gap-y-1 tabular-nums">
              <span>เอกสารวันที่กู้: {formatDateISO(debtor.loanDate || '')}</span>
              <span aria-hidden="true">·</span>
              <span>กำหนดชำระล่าสุด: {formatDateISO(debtor.nextDueDate)}</span>
            </div>

            {!confirmDelete ? (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="inline-flex items-center gap-1.5 text-xs text-rose-600 hover:text-rose-800 font-medium cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>ลบข้อมูลลูกหนี้</span>
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <span className="text-xs text-rose-700 font-medium">ยืนยันการลบ?</span>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleDeleteDebtor()}
                  className="px-3 py-1.5 bg-rose-600 text-white text-xs font-medium rounded-md hover:bg-rose-700 cursor-pointer"
                >
                  ลบถาวร
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="px-3 py-1.5 bg-slate-100 text-slate-700 text-xs font-medium rounded-md hover:bg-slate-200 cursor-pointer"
                >
                  ยกเลิก
                </button>
              </div>
            )}
          </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
