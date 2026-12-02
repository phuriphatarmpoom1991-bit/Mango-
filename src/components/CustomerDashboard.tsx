import React, { useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import {
  Calendar,
  CheckCircle2,
  Clock,
  FileImage,
  FilePlus2,
  LayoutDashboard,
  LogIn,
  MapPin,
  MessageSquare,
  Wallet,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { ApprovalStatus, DebtorRecord, PaymentStatus } from '../types';
import {
  formatCurrencyTHB,
  formatDateISO,
  formatTimestampTH,
  getApprovalMeta,
  getDueDeltaDays,
  getPaymentMeta,
} from '../utils/formatters';
import { DebtorChatPanel } from './DebtorChatPanel';

interface CustomerDashboardProps {
  user: User | null;
  onAuthAction: () => void;
  onGoToForm: () => void;
}

type CustomerFilter = 'all' | 'pending' | 'approved' | 'paid';

export function CustomerDashboard({
  user,
  onAuthAction,
  onGoToForm,
}: CustomerDashboardProps) {
  const [applications, setApplications] = useState<DebtorRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState<CustomerFilter>('all');
  const [chatDebtorId, setChatDebtorId] = useState<string | null>(null);
  const [previewDoc, setPreviewDoc] = useState<{
    name: string;
    dataUrl: string;
  } | null>(null);

  useEffect(() => {
    if (!user) {
      setApplications([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    const q = query(
      collection(db, 'debtors'),
      where('applicantUid', '==', user.uid)
    );

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const items: DebtorRecord[] = snapshot.docs
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<DebtorRecord, 'id'>),
          }))
          .sort(
            (a, b) =>
              (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0)
          );
        setApplications(items);
        setLoading(false);
      },
      (error) => {
        setLoading(false);
        handleFirestoreError(error, OperationType.LIST, 'debtors');
      }
    );

    return () => unsubscribe();
  }, [user]);

  const activeChatDebtor = useMemo(
    () => applications.find((item) => item.id === chatDebtorId) ?? null,
    [applications, chatDebtorId]
  );

  const summary = useMemo(() => {
    let totalApproved = 0;
    let totalPaid = 0;
    let totalRemaining = 0;
    let pendingCount = 0;
    let approvedCount = 0;

    applications.forEach((item) => {
      if (item.approvalStatus === ApprovalStatus.PENDING) {
        pendingCount += 1;
      }
      if (item.approvalStatus === ApprovalStatus.APPROVED) {
        approvedCount += 1;
        totalApproved += item.approvedAmount;
        totalPaid += item.totalPaid;
        totalRemaining += Math.max(0, item.approvedAmount - item.totalPaid);
      }
    });

    return {
      totalCount: applications.length,
      pendingCount,
      approvedCount,
      totalApproved,
      totalPaid,
      totalRemaining,
    };
  }, [applications]);

  const filteredApps = useMemo(() => {
    return applications.filter((item) => {
      if (filter === 'pending') return item.approvalStatus === ApprovalStatus.PENDING;
      if (filter === 'approved')
        return (
          item.approvalStatus === ApprovalStatus.APPROVED &&
          item.paymentStatus !== PaymentStatus.PAID
        );
      if (filter === 'paid') return item.paymentStatus === PaymentStatus.PAID;
      return true;
    });
  }, [applications, filter]);

  if (!user) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
        <div className="bg-white/95 backdrop-blur-[2px] border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
          <div className="bg-blue-600 text-white px-6 py-6 flex items-center gap-4">
            <div className="w-12 h-12 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
              <LayoutDashboard className="w-6 h-6 text-white" />
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight">
                แดชบอร์ดติดตามสินเชื่อของลูกค้า
              </h1>
              <p className="text-xs sm:text-sm text-blue-100 mt-0.5">
                ดูสถานะคำร้อง ยอดคงเหลือ วันครบกำหนดชำระ และส่งสลิปโอนเงินกับเจ้าหน้าที่ได้ง่ายในหน้าเดียว
              </p>
            </div>
          </div>

          <div className="p-6 sm:p-8 space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-left">
              <div className="p-4 rounded-xl bg-blue-50/70 border border-blue-100 space-y-1">
                <div className="text-xs font-bold text-blue-800">
                  1. เช็กสถานะเรียลไทม์
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  รู้ทันทีว่าคำร้องของคุณอยู่ในขั้นรอพิจารณาหรืออนุมัติแล้ว
                </p>
              </div>
              <div className="p-4 rounded-xl bg-emerald-50/70 border border-emerald-100 space-y-1">
                <div className="text-xs font-bold text-emerald-800">
                  2. สรุปยอดชัดเจน
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  เห็นยอดอนุมัติ ยอดที่ชำระแล้ว และวันครบกำหนดรอบถัดไปชัดเจน
                </p>
              </div>
              <div className="p-4 rounded-xl bg-amber-50/70 border border-amber-100 space-y-1">
                <div className="text-xs font-bold text-amber-900">
                  3. แชทและส่งสลิปง่าย
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  กดปุ่มแชทเพื่อสอบถามหรือแนบสลิปโอนเงินส่งตรงถึงเจ้าหน้าที่ได้ทันที
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={onAuthAction}
                className="inline-flex items-center justify-center gap-2 px-5 py-3 bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <LogIn className="w-4 h-4" />
                <span>เข้าสู่ระบบด้วย Google เพื่อดูแดชบอร์ด</span>
              </button>
              <button
                type="button"
                onClick={onGoToForm}
                className="inline-flex items-center justify-center gap-2 px-5 py-3 bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <FilePlus2 className="w-4 h-4" />
                <span>ยื่นคำร้องขอสินเชื่อใหม่</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      {/* Friendly Welcome Header */}
      <section className="bg-white/95 backdrop-blur-[2px] border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
        <div className="bg-slate-900 text-white px-6 py-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0">
              <LayoutDashboard className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight">
                แดชบอร์ดของฉัน
              </h1>
              <p className="text-xs sm:text-sm text-slate-300 mt-0.5">
                บัญชีผู้ใช้: <span className="font-mono text-white">{user.email}</span> · ติดตามสถานะคำร้องและยอดชำระของคุณได้แบบเรียลไทม์
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onGoToForm}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FilePlus2 className="w-4 h-4" />
            <span>ยื่นคำร้องขอสินเชื่อใหม่</span>
          </button>
        </div>

        {/* Simple 3-Step Visual Roadmap */}
        <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div className="flex items-center gap-2.5">
            <span className="w-6 h-6 rounded-lg bg-blue-600 text-white font-mono font-bold flex items-center justify-center shrink-0">
              1
            </span>
            <span className="text-slate-700">
              <strong className="text-slate-900">ยื่นแบบฟอร์ม</strong> พร้อมแนบเอกสารและยืนยัน GPS
            </span>
          </div>
          <div className="flex items-center gap-2.5">
            <span className="w-6 h-6 rounded-lg bg-amber-500 text-white font-mono font-bold flex items-center justify-center shrink-0">
              2
            </span>
            <span className="text-slate-700">
              <strong className="text-slate-900">รอผลพิจารณา</strong> เจ้าหน้าที่จะแจ้งยอดอนุมัติที่นี่
            </span>
          </div>
          <div className="flex items-center gap-2.5">
            <span className="w-6 h-6 rounded-lg bg-emerald-600 text-white font-mono font-bold flex items-center justify-center shrink-0">
              3
            </span>
            <span className="text-slate-700">
              <strong className="text-slate-900">ชำระและส่งสลิป</strong> ผ่านปุ่มแชทในการ์ดคำร้องของคุณ
            </span>
          </div>
        </div>
      </section>

      {/* 4 Clear Color-Coded KPI Cards */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white/95 backdrop-blur-[2px] border border-blue-200 rounded-xl p-5 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-blue-800">
              คำร้องทั้งหมดของคุณ
            </span>
            <span className="w-8 h-8 rounded-lg bg-blue-100 text-blue-700 flex items-center justify-center">
              <Clock className="w-4 h-4" />
            </span>
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900">
            {summary.totalCount} รายการ
          </div>
          <div className="text-xs text-slate-500">
            รอพิจารณา {summary.pendingCount} · อนุมัติแล้ว {summary.approvedCount}
          </div>
        </div>

        <div className="bg-white/95 backdrop-blur-[2px] border border-emerald-200 rounded-xl p-5 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-emerald-800">
              วงเงินที่ได้รับอนุมัติรวม
            </span>
            <span className="w-8 h-8 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center">
              <CheckCircle2 className="w-4 h-4" />
            </span>
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-emerald-700">
            {formatCurrencyTHB(summary.totalApproved)}
          </div>
          <div className="text-xs text-slate-500">
            รวมทุกคำร้องที่อนุมัติแล้ว
          </div>
        </div>

        <div className="bg-white/95 backdrop-blur-[2px] border border-teal-200 rounded-xl p-5 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-teal-800">
              ยอดที่คุณชำระคืนแล้ว
            </span>
            <span className="w-8 h-8 rounded-lg bg-teal-100 text-teal-700 flex items-center justify-center">
              <Wallet className="w-4 h-4" />
            </span>
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-teal-700">
            {formatCurrencyTHB(summary.totalPaid)}
          </div>
          <div className="text-xs text-slate-500">
            อัปเดตเมื่อเจ้าหน้าที่ยืนยันสลิป
          </div>
        </div>

        <div className="bg-white/95 backdrop-blur-[2px] border border-amber-200 rounded-xl p-5 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-amber-900">
              ยอดค้างชำระคงเหลือ
            </span>
            <span className="w-8 h-8 rounded-lg bg-amber-100 text-amber-700 flex items-center justify-center">
              <Calendar className="w-4 h-4" />
            </span>
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-amber-800">
            {formatCurrencyTHB(summary.totalRemaining)}
          </div>
          <div className="text-xs text-slate-500">
            ยอดเงินต้นคงเหลือปัจจุบัน
          </div>
        </div>
      </section>

      {/* Filter Toolbar */}
      <section className="space-y-4">
        <div className="bg-white/95 backdrop-blur-[2px] border border-slate-200 rounded-xl px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              รายการคำร้องขอสินเชื่อของคุณ
            </h2>
            <p className="text-xs text-slate-500">
              กดปุ่ม &ldquo;แชท / ส่งสลิปโอนเงิน&rdquo; ในแต่ละรายการเพื่อติดต่อเจ้าหน้าที่ได้ทันที
            </p>
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
            {(
              [
                ['all', 'ทั้งหมด'],
                ['pending', 'รอพิจารณา'],
                ['approved', 'กำลังผ่อนชำระ'],
                ['paid', 'ชำระครบแล้ว'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setFilter(val)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  filter === val
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Loading / Empty / Cards */}
        {loading ? (
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
            <div className="h-24 bg-slate-100 rounded-lg animate-pulse" />
            <div className="h-24 bg-slate-100 rounded-lg animate-pulse" />
          </div>
        ) : filteredApps.length === 0 ? (
          <div className="bg-white/95 backdrop-blur-[2px] border border-slate-200 rounded-xl p-10 text-center space-y-3">
            <p className="text-sm font-semibold text-slate-800">
              {applications.length === 0
                ? 'คุณยังไม่มีรายการคำร้องขอสินเชื่อในระบบ'
                : 'ไม่พบคำร้องในหมวดหมู่นี้'}
            </p>
            <p className="text-xs text-slate-500">
              {applications.length === 0
                ? 'เริ่มต้นกรอกแบบฟอร์มขอสินเชื่อเพื่อรับการพิจารณาจากเจ้าหน้าที่ได้เลย'
                : 'ลองเปลี่ยนตัวกรองสถานะด้านบนเพื่อดูรายการอื่น'}
            </p>
            <div className="pt-2">
              {applications.length === 0 ? (
                <button
                  type="button"
                  onClick={onGoToForm}
                  className="inline-flex items-center gap-2 px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-xl transition-colors cursor-pointer"
                >
                  <FilePlus2 className="w-4 h-4" />
                  <span>ไปหน้าแบบฟอร์มขอสินเชื่อ</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setFilter('all')}
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer"
                >
                  แสดงทั้งหมด
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {filteredApps.map((item) => {
              const appMeta = getApprovalMeta(item.approvalStatus);
              const payMeta = getPaymentMeta(item.paymentStatus);
              const principal =
                item.approvedAmount > 0
                  ? item.approvedAmount
                  : item.requestedAmount;
              const remaining = Math.max(0, principal - item.totalPaid);
              const progressPct =
                item.approvedAmount > 0
                  ? Math.min(100, Math.round((item.totalPaid / item.approvedAmount) * 100))
                  : 0;
              const delta = getDueDeltaDays(item.nextDueDate);

              const headerTone =
                item.approvalStatus === ApprovalStatus.APPROVED
                  ? item.paymentStatus === PaymentStatus.PAID
                    ? 'bg-emerald-50 border-b border-emerald-200'
                    : item.paymentStatus === PaymentStatus.OVERDUE
                      ? 'bg-rose-50 border-b border-rose-200'
                      : 'bg-blue-50 border-b border-blue-200'
                  : item.approvalStatus === ApprovalStatus.REJECTED
                    ? 'bg-slate-100 border-b border-slate-200'
                    : 'bg-amber-50 border-b border-amber-200';

              return (
                <article
                  key={item.id}
                  className="bg-white/95 backdrop-blur-[2px] border border-slate-200 rounded-xl overflow-hidden flex flex-col justify-between"
                >
                  <div>
                    <div
                      className={`px-5 py-3.5 flex items-center justify-between gap-3 ${headerTone}`}
                    >
                      <div className="min-w-0">
                        <h3 className="text-sm font-bold text-slate-900 truncate">
                          {item.fullName}
                        </h3>
                        <div className="text-[11px] text-slate-600 flex flex-wrap items-center gap-1.5 mt-0.5 tabular-nums">
                          <span>
                            วันที่กู้:{' '}
                            {item.loanDate
                              ? formatDateISO(item.loanDate)
                              : formatTimestampTH(item.createdAt)}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className={`font-semibold ${appMeta.textClass}`}>
                            {appMeta.label}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className={`font-semibold ${payMeta.textClass}`}>
                            {payMeta.label}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="p-5 space-y-4">
                      <div className="grid grid-cols-2 gap-3 text-xs">
                        <div className="bg-slate-50 rounded-lg p-3 border border-slate-100">
                          <div className="text-slate-500">จำนวนเงินที่ยื่นขอ</div>
                          <div className="text-base font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                            {formatCurrencyTHB(item.requestedAmount)}
                          </div>
                        </div>
                        <div className="bg-slate-50 rounded-lg p-3 border border-slate-100">
                          <div className="text-slate-500">ยอดอนุมัติ</div>
                          <div className="text-base font-bold font-mono tabular-nums text-emerald-700 mt-0.5">
                            {item.approvedAmount > 0
                              ? formatCurrencyTHB(item.approvedAmount)
                              : 'รอการพิจารณา'}
                          </div>
                        </div>
                        <div className="bg-slate-50 rounded-lg p-3 border border-slate-100">
                          <div className="text-slate-500">ชำระคืนแล้ว</div>
                          <div className="text-sm font-bold font-mono tabular-nums text-teal-700 mt-0.5">
                            {formatCurrencyTHB(item.totalPaid)}
                          </div>
                        </div>
                        <div className="bg-slate-50 rounded-lg p-3 border border-slate-100">
                          <div className="text-slate-500">ยอดคงเหลือ</div>
                          <div className="text-sm font-bold font-mono tabular-nums text-rose-700 mt-0.5">
                            {item.approvalStatus === ApprovalStatus.APPROVED
                              ? formatCurrencyTHB(remaining)
                              : '—'}
                          </div>
                        </div>
                      </div>

                      {item.approvalStatus === ApprovalStatus.APPROVED && (
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between text-xs">
                            <span className="text-slate-600">ความคืบหน้าการชำระคืน</span>
                            <span className="font-mono tabular-nums font-semibold text-emerald-700">
                              {progressPct}%
                            </span>
                          </div>
                          <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-emerald-600 rounded-full transition-all"
                              style={{ width: `${progressPct}%` }}
                            />
                          </div>
                        </div>
                      )}

                      <div className="pt-2 border-t border-slate-100 space-y-1.5 text-xs text-slate-600">
                        <div className="flex items-center justify-between gap-2">
                          <span className="flex items-center gap-1.5 text-slate-500">
                            <Calendar className="w-3.5 h-3.5 text-blue-600" />
                            <span>กำหนดชำระถัดไป</span>
                          </span>
                          <span className="font-medium text-slate-900 tabular-nums">
                            {item.nextDueDate ? formatDateISO(item.nextDueDate) : 'ยังไม่กำหนด'}
                            {delta !== null &&
                              item.approvalStatus === ApprovalStatus.APPROVED &&
                              item.paymentStatus !== PaymentStatus.PAID && (
                                <span
                                  className={`ml-1.5 font-semibold ${
                                    delta < 0
                                      ? 'text-rose-600'
                                      : delta <= 3
                                        ? 'text-amber-700'
                                        : 'text-emerald-700'
                                  }`}
                                >
                                  (
                                  {delta < 0
                                    ? `เกิน ${Math.abs(delta)} วัน`
                                    : delta === 0
                                      ? 'วันนี้'
                                      : `อีก ${delta} วัน`}
                                  )
                                </span>
                              )}
                          </span>
                        </div>

                        <div className="flex items-center justify-between gap-2">
                          <span className="flex items-center gap-1.5 text-slate-500">
                            <MapPin className="w-3.5 h-3.5 text-teal-600" />
                            <span>พิกัด GPS ที่ส่งไว้</span>
                          </span>
                          <span className="font-mono tabular-nums text-[11px] text-slate-700">
                            {item.lat.toFixed(5)}, {item.lng.toFixed(5)}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="px-5 py-3.5 bg-slate-50/80 border-t border-slate-200 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setChatDebtorId(item.id)}
                      className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                      <span>แชท / ส่งสลิปโอนเงิน</span>
                    </button>

                    {item.documentDataUrl && (
                      <button
                        type="button"
                        onClick={() =>
                          setPreviewDoc({
                            name: item.documentName || 'เอกสารประกอบคำร้อง',
                            dataUrl: item.documentDataUrl!,
                          })
                        }
                        className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 bg-amber-500 hover:bg-amber-600 text-white text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <FileImage className="w-3.5 h-3.5" />
                        <span>ดูเอกสาร</span>
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Chat & Slip Modal */}
      {activeChatDebtor && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-[1px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-2xl bg-white rounded-2xl shadow-2xl overflow-hidden border border-slate-200">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-3 bg-blue-600 text-white">
              <div className="text-sm font-semibold">
                แชทกับเจ้าหน้าที่และส่งสลิปโอนเงิน · {activeChatDebtor.fullName}
              </div>
              <button
                type="button"
                onClick={() => setChatDebtorId(null)}
                aria-label="ปิดหน้าต่างสนทนา"
                className="p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/15 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-3 bg-slate-50">
              <DebtorChatPanel
                debtor={activeChatDebtor}
                user={user}
                viewerRole="customer"
                heightClass="h-[430px]"
              />
            </div>
          </div>
        </div>
      )}

      {/* Uploaded Document Lightbox Modal */}
      {previewDoc && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-[1px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setPreviewDoc(null)}
        >
          <div
            className="w-full max-w-xl bg-white rounded-2xl overflow-hidden shadow-2xl border border-slate-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 bg-amber-500 text-white flex items-center justify-between gap-3">
              <span className="text-sm font-semibold truncate">
                เอกสารที่อัพโหลด: {previewDoc.name}
              </span>
              <button
                type="button"
                onClick={() => setPreviewDoc(null)}
                aria-label="ปิดตัวอย่างเอกสาร"
                className="p-1.5 rounded-lg hover:bg-white/15 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 bg-slate-100 flex items-center justify-center max-h-[75vh] overflow-auto">
              <img
                src={previewDoc.dataUrl}
                alt={previewDoc.name}
                referrerPolicy="no-referrer"
                className="max-w-full max-h-[65vh] rounded-lg object-contain border border-slate-200 bg-white"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
