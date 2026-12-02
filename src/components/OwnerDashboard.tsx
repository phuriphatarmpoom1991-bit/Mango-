import React, { useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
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
  AlertTriangle,
  Bell,
  Calculator,
  Check,
  CheckCheck,
  ChevronRight,
  Clock,
  Copy,
  ExternalLink,
  Lock,
  MapPin,
  MessageSquare,
  Search,
  ShieldAlert,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
  signInWithGoogleSafe,
} from '../firebase';
import {
  ApprovalStatus,
  DebtorRecord,
  FIELD_LIMITS,
  NotificationRecord,
  NotificationType,
  PaymentStatus,
} from '../types';
import {
  formatCurrencyTHB,
  formatDateISO,
  formatTimestampTH,
  getApprovalMeta,
  getDueDeltaDays,
  getNotificationTypeLabel,
  getPaymentMeta,
} from '../utils/formatters';
import { DebtorChatPanel } from './DebtorChatPanel';
import { DebtorDetailModal } from './DebtorDetailModal';
import { DebtorLocationMap } from './DebtorLocationMap';
import { InterestCalculatorPanel } from './InterestCalculatorPanel';
import { MonthlyLoanChart } from './MonthlyLoanChart';

type DashboardTab = 'debtors' | 'calculator' | 'chats' | 'map' | 'notifications';

interface OwnerDashboardProps {
  user: User | null;
  isOwner: boolean;
  onGoToForm: () => void;
}

export function OwnerDashboard({
  user,
  isOwner,
  onGoToForm,
}: OwnerDashboardProps) {
  const [activeTab, setActiveTab] = useState<DashboardTab>('debtors');
  const [debtors, setDebtors] = useState<DebtorRecord[]>([]);
  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);
  const [loadingDebtors, setLoadingDebtors] = useState(true);
  const [loadingNotifs, setLoadingNotifs] = useState(true);

  const [searchQuery, setSearchQuery] = useState('');
  const [approvalFilter, setApprovalFilter] = useState<'all' | ApprovalStatus>('all');
  const [paymentFilter, setPaymentFilter] = useState<'all' | PaymentStatus>('all');
  const [notifFilter, setNotifFilter] = useState<'all' | 'unread'>('all');

  const [selectedDebtorId, setSelectedDebtorId] = useState<string | null>(null);
  const [selectedDebtorInitialTab, setSelectedDebtorInitialTab] = useState<
    'overview' | 'chat'
  >('overview');
  const [activeChatDebtorId, setActiveChatDebtorId] = useState<string | null>(null);
  const [chatSearchQuery, setChatSearchQuery] = useState('');
  const [busyAlertId, setBusyAlertId] = useState<string | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [copiedApplyLink, setCopiedApplyLink] = useState(false);

  const customerApplyUrl =
    typeof window !== 'undefined' ? `${window.location.origin}/apply` : '/apply';

  const handleCopyApplyLink = async () => {
    try {
      await navigator.clipboard.writeText(customerApplyUrl);
      setCopiedApplyLink(true);
      window.setTimeout(() => setCopiedApplyLink(false), 2000);
    } catch {
      setCopiedApplyLink(false);
    }
  };

  const handleSafeSignIn = async () => {
    setAuthNotice(null);
    const result = await signInWithGoogleSafe();
    if (!result.user && result.errorMessage) {
      setAuthNotice(result.errorMessage);
    }
  };

  useEffect(() => {
    if (!user || !isOwner) {
      setDebtors([]);
      setNotifications([]);
      setLoadingDebtors(false);
      setLoadingNotifs(false);
      return;
    }

    setLoadingDebtors(true);
    const debtorsQuery = query(
      collection(db, 'debtors'),
      orderBy('createdAt', 'desc')
    );

    const unsubDebtors = onSnapshot(
      debtorsQuery,
      (snap) => {
        const list: DebtorRecord[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<DebtorRecord, 'id'>),
        }));
        setDebtors(list);
        setLoadingDebtors(false);
      },
      (err) => {
        setLoadingDebtors(false);
        handleFirestoreError(err, OperationType.LIST, 'debtors');
      }
    );

    setLoadingNotifs(true);
    const notifsQuery = query(
      collection(db, 'notifications'),
      orderBy('createdAt', 'desc')
    );

    const unsubNotifs = onSnapshot(
      notifsQuery,
      (snap) => {
        const list: NotificationRecord[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<NotificationRecord, 'id'>),
        }));
        setNotifications(list);
        setLoadingNotifs(false);
      },
      (err) => {
        setLoadingNotifs(false);
        handleFirestoreError(err, OperationType.LIST, 'notifications');
      }
    );

    return () => {
      unsubDebtors();
      unsubNotifs();
    };
  }, [user, isOwner]);

  const selectedDebtor = useMemo(
    () => debtors.find((d) => d.id === selectedDebtorId) ?? null,
    [debtors, selectedDebtorId]
  );

  const activeChatDebtor = useMemo(() => {
    if (activeChatDebtorId) {
      return debtors.find((d) => d.id === activeChatDebtorId) ?? debtors[0] ?? null;
    }
    return debtors[0] ?? null;
  }, [debtors, activeChatDebtorId]);

  const filteredChatDebtors = useMemo(() => {
    const q = chatSearchQuery.trim().toLowerCase();
    if (!q) return debtors;
    return debtors.filter(
      (d) =>
        d.fullName.toLowerCase().includes(q) ||
        d.phone.toLowerCase().includes(q)
    );
  }, [debtors, chatSearchQuery]);

  const metrics = useMemo(() => {
    let totalApproved = 0;
    let totalPaid = 0;
    let totalRemaining = 0;
    let overdueCount = 0;
    let pendingCount = 0;

    debtors.forEach((d) => {
      if (d.approvalStatus === ApprovalStatus.PENDING) {
        pendingCount += 1;
      }
      if (d.approvalStatus === ApprovalStatus.APPROVED) {
        totalApproved += d.approvedAmount;
        totalPaid += d.totalPaid;
        totalRemaining += Math.max(0, d.approvedAmount - d.totalPaid);
      }
      if (d.paymentStatus === PaymentStatus.OVERDUE) {
        overdueCount += 1;
      }
    });

    return {
      totalApproved,
      totalPaid,
      totalRemaining,
      overdueCount,
      pendingCount,
    };
  }, [debtors]);

  const dueAlerts = useMemo(() => {
    return debtors
      .filter(
        (d) =>
          d.approvalStatus === ApprovalStatus.APPROVED &&
          d.paymentStatus !== PaymentStatus.PAID &&
          Boolean(d.nextDueDate)
      )
      .map((d) => ({
        debtor: d,
        deltaDays: getDueDeltaDays(d.nextDueDate),
      }))
      .filter(
        (item): item is { debtor: DebtorRecord; deltaDays: number } =>
          item.deltaDays !== null && item.deltaDays <= 3
      )
      .sort((a, b) => a.deltaDays - b.deltaDays);
  }, [debtors]);

  const unreadNotifCount = useMemo(
    () => notifications.filter((n) => !n.isRead).length,
    [notifications]
  );

  const filteredDebtors = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const qDigits = q.replace(/\D/g, '');
    return debtors.filter((d) => {
      if (approvalFilter !== 'all' && d.approvalStatus !== approvalFilter) {
        return false;
      }
      if (paymentFilter !== 'all' && d.paymentStatus !== paymentFilter) {
        return false;
      }
      if (!q) return true;
      const phoneDigits = d.phone.replace(/\D/g, '');
      const matchesPhone =
        d.phone.toLowerCase().includes(q) ||
        (qDigits.length > 0 && phoneDigits.includes(qDigits));
      return (
        d.fullName.toLowerCase().includes(q) ||
        matchesPhone ||
        d.nationalId.toLowerCase().includes(q) ||
        d.companyName.toLowerCase().includes(q) ||
        d.occupation.toLowerCase().includes(q)
      );
    });
  }, [debtors, searchQuery, approvalFilter, paymentFilter]);

  const filteredNotifications = useMemo(() => {
    if (notifFilter === 'unread') {
      return notifications.filter((n) => !n.isRead);
    }
    return notifications;
  }, [notifications, notifFilter]);

  const handleMarkNotifRead = async (notifId: string, nextState: boolean) => {
    try {
      await updateDoc(doc(db, 'notifications', notifId), {
        isRead: nextState,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `notifications/${notifId}`);
    }
  };

  const handleMarkAllRead = async () => {
    const unread = notifications.filter((n) => !n.isRead);
    if (unread.length === 0) return;

    try {
      const batch = writeBatch(db);
      unread.forEach((n) => {
        batch.update(doc(db, 'notifications', n.id), { isRead: true });
      });
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'notifications');
    }
  };

  const handleDeleteNotification = async (notifId: string) => {
    try {
      await deleteDoc(doc(db, 'notifications', notifId));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `notifications/${notifId}`);
    }
  };

  const handleFlagOverdueAndNotify = async (
    debtor: DebtorRecord,
    deltaDays: number
  ) => {
    const uid = auth.currentUser?.uid;
    if (!uid) return;
    setBusyAlertId(debtor.id);

    try {
      const batch = writeBatch(db);
      const isPast = deltaDays < 0;
      const notifRef = doc(collection(db, 'notifications'));

      if (isPast && debtor.paymentStatus !== PaymentStatus.OVERDUE) {
        batch.update(doc(db, 'debtors', debtor.id), {
          paymentStatus: PaymentStatus.OVERDUE,
          updatedAt: serverTimestamp(),
        });
      }

      batch.set(notifRef, {
        type: isPast ? NotificationType.OVERDUE_ALERT : NotificationType.DUE_SOON,
        title: (isPast
          ? `ลูกหนี้เกินกำหนดชำระ ${Math.abs(deltaDays)} วัน: ${debtor.fullName}`
          : `ใกล้ครบกำหนดชำระใน ${deltaDays} วัน: ${debtor.fullName}`
        ).slice(0, FIELD_LIMITS.titleMax),
        message: `ยอดคงเหลือ ${formatCurrencyTHB(
          Math.max(0, debtor.approvedAmount - debtor.totalPaid)
        )} · เบอร์โทร ${debtor.phone}`.slice(0, FIELD_LIMITS.messageMax),
        debtorId: debtor.id,
        debtorName: debtor.fullName.slice(0, FIELD_LIMITS.fullNameMax),
        isRead: false,
        createdByUid: uid,
        createdAt: serverTimestamp(),
      });

      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `debtors/${debtor.id}`);
    } finally {
      setBusyAlertId(null);
    }
  };

  if (!user) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16">
        <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-5">
          <div className="w-12 h-12 rounded-xl bg-slate-100 text-slate-800 flex items-center justify-center mx-auto">
            <Lock className="w-6 h-6" />
          </div>
          <div className="space-y-2">
            <h1 className="text-xl font-bold text-slate-900">
              ระบบจัดการหลังบ้าน (สำหรับเจ้าของกิจการ)
            </h1>
            <p className="text-sm text-slate-600">
              กรุณาเข้าสู่ระบบด้วยบัญชีผู้ดูแลระบบที่ได้รับอนุญาต เพื่อจัดการรายชื่อลูกหนี้ สถานะการชำระเงิน และระบบแจ้งเตือน
            </p>
          </div>
          {authNotice && (
            <div className="bg-rose-50 border border-rose-200 text-rose-800 text-xs rounded-lg px-3.5 py-2">
              {authNotice}
            </div>
          )}
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => void handleSafeSignIn()}
              className="px-5 py-2.5 bg-slate-900 text-white text-sm font-medium rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
            >
              เข้าสู่ระบบด้วย Google
            </button>
            <button
              type="button"
              onClick={onGoToForm}
              className="px-5 py-2.5 bg-white border border-slate-300 text-slate-700 text-sm font-medium rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
            >
              กลับไปหน้าฟอร์มลูกค้า
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!isOwner) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16">
        <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-5">
          <div className="w-12 h-12 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center mx-auto border border-amber-200">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <div className="space-y-2">
            <h1 className="text-xl font-bold text-slate-900">
              สงวนสิทธิ์เฉพาะเจ้าของกิจการ
            </h1>
            <p className="text-sm text-slate-600">
              บัญชีปัจจุบัน (<span className="font-mono">{user.email}</span>) ไม่มีสิทธิ์เข้าถึงระบบหลังบ้าน ระบบจำกัดการเข้าถึงเฉพาะผู้ดูแลที่ได้รับอนุญาตเท่านั้น
            </p>
          </div>
          {authNotice && (
            <div className="bg-rose-50 border border-rose-200 text-rose-800 text-xs rounded-lg px-3.5 py-2">
              {authNotice}
            </div>
          )}
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => void handleSafeSignIn()}
              className="px-5 py-2.5 bg-slate-900 text-white text-sm font-medium rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
            >
              เปลี่ยนบัญชี Google
            </button>
            <button
              type="button"
              onClick={onGoToForm}
              className="px-5 py-2.5 bg-white border border-slate-300 text-slate-700 text-sm font-medium rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
            >
              ไปหน้าฟอร์มขอสินเชื่อ
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col lg:flex-row min-h-[calc(100vh-4rem)]">
      <aside className="w-full lg:w-64 shrink-0 bg-white/92 backdrop-blur-sm border-b lg:border-b-0 lg:border-r border-slate-200 p-4 lg:p-5 space-y-6">
        <div className="space-y-1">
          <div className="text-xs text-slate-500">ส่วนที่ 2 · เจ้าของกิจการ</div>
          <div className="text-sm font-semibold text-slate-900 truncate">
            จัดการพอร์ตลูกหนี้
          </div>
        </div>

        <nav className="flex lg:flex-col gap-1.5 overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveTab('debtors')}
            className={`flex items-center justify-between gap-2 px-3 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'debtors'
                ? 'bg-slate-900 text-white'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            <span className="flex items-center gap-2.5">
              <Users className="w-4 h-4" />
              <span>รายชื่อลูกหนี้ทั้งหมด</span>
            </span>
            <span className="font-mono tabular-nums text-xs opacity-80">
              {debtors.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('calculator')}
            className={`flex items-center justify-between gap-2 px-3 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'calculator'
                ? 'bg-slate-900 text-white'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            <span className="flex items-center gap-2.5">
              <Calculator className="w-4 h-4" />
              <span>คำนวณอัตราดอกเบี้ย</span>
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('chats')}
            className={`flex items-center justify-between gap-2 px-3 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'chats'
                ? 'bg-slate-900 text-white'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            <span className="flex items-center gap-2.5">
              <MessageSquare className="w-4 h-4" />
              <span>แชทและสลิปลูกค้า</span>
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('map')}
            className={`flex items-center justify-between gap-2 px-3 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'map'
                ? 'bg-slate-900 text-white'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            <span className="flex items-center gap-2.5">
              <MapPin className="w-4 h-4" />
              <span>แผนที่พิกัดลูกหนี้</span>
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('notifications')}
            className={`flex items-center justify-between gap-2 px-3 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'notifications'
                ? 'bg-slate-900 text-white'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            <span className="flex items-center gap-2.5">
              <Bell className="w-4 h-4" />
              <span>ระบบแจ้งเตือน</span>
            </span>
            {(unreadNotifCount > 0 || dueAlerts.length > 0) && (
              <span
                className={`font-mono tabular-nums text-xs font-semibold ${
                  activeTab === 'notifications' ? 'text-amber-300' : 'text-rose-600'
                }`}
              >
                {unreadNotifCount + dueAlerts.length}
              </span>
            )}
          </button>
        </nav>

        <div className="hidden lg:block pt-5 border-t border-slate-100 space-y-2 text-xs text-slate-500">
          <div className="flex items-center justify-between">
            <span>รอพิจารณาอนุมัติ</span>
            <span className="font-mono tabular-nums font-semibold text-amber-700">
              {metrics.pendingCount} ราย
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span>ครบกำหนด / เกินกำหนด</span>
            <span className="font-mono tabular-nums font-semibold text-rose-700">
              {dueAlerts.length} ราย
            </span>
          </div>
        </div>

        <div className="pt-4 border-t border-slate-100 space-y-2">
          <div className="text-xs font-medium text-slate-700">
            ลิงก์หน้าฟอร์มสำหรับส่งลูกค้า
          </div>
          <p className="text-[11px] text-slate-500 leading-relaxed">
            ลูกค้าทั่วไปจะเห็นเฉพาะหน้ากรอกข้อมูลและไม่เห็นเมนูหลังบ้าน
          </p>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void handleCopyApplyLink()}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
            >
              {copiedApplyLink ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-700" />
                  <span className="text-emerald-700">คัดลอกแล้ว</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>คัดลอกลิงก์ /apply</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={onGoToForm}
              title="เปิดดูหน้าฟอร์มลูกค้า"
              aria-label="เปิดดูหน้าฟอร์มลูกค้า"
              className="p-1.5 text-slate-600 bg-white border border-slate-200 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
            >
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </aside>

      <main className="flex-1 p-4 sm:p-6 lg:p-8 space-y-6 max-w-7xl w-full mx-auto">
        <section
          aria-label="ค้นหาลูกหนี้ด่วน"
          className="bg-white border border-slate-200 rounded-xl overflow-hidden"
        >
          <div className="p-3.5 sm:px-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  const next = e.target.value;
                  setSearchQuery(next);
                  if (next.trim() && activeTab !== 'debtors') {
                    setActiveTab('debtors');
                  }
                }}
                placeholder="ค้นหาลูกหนี้ด้วยชื่อ หรือเบอร์โทรศัพท์..."
                aria-label="ค้นหาลูกหนี้ด้วยชื่อหรือเบอร์โทรศัพท์"
                className="w-full pl-10 pr-10 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-teal-700 focus:ring-2 focus:ring-teal-600/15 transition-colors"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="ล้างคำค้นหา"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <div className="flex items-center justify-between sm:justify-end gap-3 text-xs text-slate-500 shrink-0">
              <span className="font-mono tabular-nums whitespace-nowrap">
                {searchQuery.trim()
                  ? `พบ ${filteredDebtors.length} จาก ${debtors.length} ราย`
                  : `ลูกหนี้ทั้งหมด ${debtors.length} ราย`}
              </span>
              {searchQuery.trim() && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="text-teal-700 hover:text-teal-900 font-medium whitespace-nowrap cursor-pointer"
                >
                  ล้างคำค้นหา
                </button>
              )}
            </div>
          </div>

          {searchQuery.trim().length > 0 && (
            <div className="border-t border-slate-100 bg-slate-50/50">
              {filteredDebtors.length === 0 ? (
                <div className="px-4 py-3 text-xs text-slate-500">
                  ไม่พบลูกหนี้ที่ตรงกับ &ldquo;{searchQuery.trim()}&rdquo;
                </div>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {filteredDebtors.slice(0, 5).map((d) => {
                    const principal =
                      d.approvedAmount > 0 ? d.approvedAmount : d.requestedAmount;
                    const remaining = Math.max(0, principal - d.totalPaid);
                    const payMeta = getPaymentMeta(d.paymentStatus);
                    return (
                      <li key={d.id}>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedDebtorInitialTab('overview');
                            setSelectedDebtorId(d.id);
                          }}
                          className="w-full px-4 py-2.5 flex items-center justify-between gap-4 text-left hover:bg-white transition-colors cursor-pointer"
                        >
                          <div className="min-w-0 flex items-center gap-3">
                            <span className="text-sm font-medium text-slate-900 truncate">
                              {d.fullName}
                            </span>
                            <span className="text-xs font-mono tabular-nums text-slate-500 shrink-0">
                              {d.phone}
                            </span>
                          </div>
                          <div className="flex items-center gap-3 shrink-0 text-xs">
                            <span className="font-mono tabular-nums font-medium text-slate-800">
                              เหลือ {formatCurrencyTHB(remaining)}
                            </span>
                            <span className={`font-medium hidden sm:inline ${payMeta.textClass}`}>
                              {payMeta.label}
                            </span>
                            <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                          </div>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}
        </section>

        {dueAlerts.length > 0 && activeTab !== 'notifications' && (
          <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-xs sm:text-sm text-amber-950">
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
              <span>
                พบลูกหนี้ใกล้ครบกำหนดหรือเกินกำหนดชำระ{' '}
                <strong className="font-mono tabular-nums">{dueAlerts.length}</strong> รายการ
              </span>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab('notifications')}
              className="text-xs font-semibold text-amber-900 hover:text-amber-950 inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>ตรวจสอบการแจ้งเตือน</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <div className="text-xs text-slate-500">ยอดปล่อยกู้อนุมัติรวม</div>
            <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1.5">
              {formatCurrencyTHB(metrics.totalApproved)}
            </div>
            <div className="text-xs text-slate-500 mt-1">
              รออนุมัติ {metrics.pendingCount} ราย
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <div className="text-xs text-slate-500">ยอดรับชำระคืนสะสม</div>
            <div className="text-2xl font-bold font-mono tabular-nums text-emerald-700 mt-1.5">
              {formatCurrencyTHB(metrics.totalPaid)}
            </div>
            <div className="text-xs text-slate-500 mt-1">
              บันทึกจากทุกบัญชีที่อนุมัติ
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <div className="text-xs text-slate-500">ยอดค้างชำระคงเหลือ</div>
            <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1.5">
              {formatCurrencyTHB(metrics.totalRemaining)}
            </div>
            <div className="text-xs text-slate-500 mt-1">
              เงินต้นคงค้างในระบบ
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <div className="text-xs text-slate-500">สถานะค้างชำระ / เกินกำหนด</div>
            <div className="text-2xl font-bold font-mono tabular-nums text-rose-700 mt-1.5">
              {metrics.overdueCount} ราย
            </div>
            <div className="text-xs text-slate-500 mt-1">
              แจ้งเตือนยังไม่อ่าน {unreadNotifCount} รายการ
            </div>
          </div>
        </section>

        {activeTab === 'debtors' && (
          <section className="space-y-4">
            <MonthlyLoanChart debtors={debtors} loading={loadingDebtors} />

            <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                <span>รายชื่อลูกหนี้</span>
                <span className="text-xs font-mono font-normal tabular-nums text-slate-500">
                  ({filteredDebtors.length} ราย)
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                  {(
                    [
                      ['all', 'ทั้งหมด'],
                      [ApprovalStatus.PENDING, 'รอพิจารณา'],
                      [ApprovalStatus.APPROVED, 'อนุมัติแล้ว'],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setApprovalFilter(val)}
                      className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        approvalFilter === val
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <select
                  value={paymentFilter}
                  onChange={(e) =>
                    setPaymentFilter(e.target.value as 'all' | PaymentStatus)
                  }
                  className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-200 rounded-lg text-slate-700"
                >
                  <option value="all">สถานะชำระเงิน: ทั้งหมด</option>
                  <option value={PaymentStatus.UNPAID}>ยังไม่ชำระ</option>
                  <option value={PaymentStatus.PARTIAL}>ชำระบางส่วน</option>
                  <option value={PaymentStatus.PAID}>ชำระครบแล้ว</option>
                  <option value={PaymentStatus.OVERDUE}>ค้างชำระ / เกินกำหนด</option>
                </select>
              </div>
            </div>

            {loadingDebtors ? (
              <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
                <div className="h-9 bg-slate-100 rounded animate-pulse" />
                <div className="h-9 bg-slate-100 rounded animate-pulse" />
                <div className="h-9 bg-slate-100 rounded animate-pulse" />
              </div>
            ) : filteredDebtors.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-xl p-12 text-center space-y-3">
                <p className="text-sm font-medium text-slate-800">
                  {debtors.length === 0
                    ? 'ยังไม่มีข้อมูลลูกหนี้ในระบบ'
                    : 'ไม่พบรายชื่อลูกหนี้ที่ตรงกับเงื่อนไขการค้นหา'}
                </p>
                <p className="text-xs text-slate-500">
                  {debtors.length === 0
                    ? 'เมื่อลูกค้ากรอกฟอร์มขอสินเชื่อในส่วนที่ 1 รายชื่อจะปรากฏที่นี่แบบเรียลไทม์'
                    : 'ลองปรับตัวกรองหรือล้างคำค้นหา'}
                </p>
                {debtors.length === 0 ? (
                  <button
                    type="button"
                    onClick={onGoToForm}
                    className="mt-2 px-4 py-2 bg-teal-700 text-white text-xs font-medium rounded-lg hover:bg-teal-800 transition-colors cursor-pointer"
                  >
                    ไปหน้าแบบฟอร์มลูกค้า
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setApprovalFilter('all');
                      setPaymentFilter('all');
                    }}
                    className="mt-2 px-4 py-2 bg-slate-900 text-white text-xs font-medium rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
                  >
                    ล้างคำค้นหาและตัวกรอง
                  </button>
                )}
              </div>
            ) : (
              <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                      <th className="py-3 px-4">ลูกหนี้ / อาชีพ</th>
                      <th className="py-3 px-4">ติดต่อ</th>
                      <th className="py-3 px-4 text-right">ยอดขอกู้ / อนุมัติ</th>
                      <th className="py-3 px-4 text-right">ชำระแล้ว / คงเหลือ</th>
                      <th className="py-3 px-4">วันที่กู้ / กำหนดชำระ</th>
                      <th className="py-3 px-4">การอนุมัติ</th>
                      <th className="py-3 px-4">สถานะชำระเงิน</th>
                      <th className="py-3 px-4 text-right">จัดการ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {filteredDebtors.map((d) => {
                      const appMeta = getApprovalMeta(d.approvalStatus);
                      const payMeta = getPaymentMeta(d.paymentStatus);
                      const principal =
                        d.approvedAmount > 0 ? d.approvedAmount : d.requestedAmount;
                      const remaining = Math.max(0, principal - d.totalPaid);
                      const delta = getDueDeltaDays(d.nextDueDate);

                      return (
                        <tr
                          key={d.id}
                          onClick={() => {
                            setSelectedDebtorInitialTab('overview');
                            setSelectedDebtorId(d.id);
                          }}
                          className="hover:bg-slate-50/80 transition-colors cursor-pointer"
                        >
                          <td className="py-3 px-4">
                            <div className="font-medium text-slate-900">
                              {d.fullName}
                            </div>
                            <div className="text-xs text-slate-500">
                              {d.occupation} · {d.companyName}
                            </div>
                          </td>
                          <td className="py-3 px-4 text-xs text-slate-700 font-mono tabular-nums whitespace-nowrap">
                            {d.phone}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                            <div className="font-medium text-slate-900">
                              {formatCurrencyTHB(
                                d.approvedAmount > 0
                                  ? d.approvedAmount
                                  : d.requestedAmount
                              )}
                            </div>
                            {d.approvedAmount > 0 &&
                              d.approvedAmount !== d.requestedAmount && (
                                <div className="text-[11px] text-slate-400">
                                  ขอ {formatCurrencyTHB(d.requestedAmount)}
                                </div>
                              )}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                            <div className="text-emerald-700 font-medium">
                              {formatCurrencyTHB(d.totalPaid)}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              เหลือ {formatCurrencyTHB(remaining)}
                            </div>
                          </td>
                          <td className="py-3 px-4 text-xs whitespace-nowrap tabular-nums">
                            {d.loanDate && (
                              <div className="text-[11px] text-slate-500">
                                กู้ {formatDateISO(d.loanDate)}
                              </div>
                            )}
                            <div className="text-slate-800 font-medium">
                              ครบ {formatDateISO(d.nextDueDate)}
                            </div>
                            {delta !== null &&
                              d.approvalStatus === ApprovalStatus.APPROVED &&
                              d.paymentStatus !== PaymentStatus.PAID && (
                                <div
                                  className={
                                    delta < 0
                                      ? 'text-rose-600 font-medium'
                                      : delta <= 3
                                        ? 'text-amber-700 font-medium'
                                        : 'text-slate-400'
                                  }
                                >
                                  {delta < 0
                                    ? `เกินกำหนด ${Math.abs(delta)} วัน`
                                    : delta === 0
                                      ? 'ครบกำหนดวันนี้'
                                      : `อีก ${delta} วัน`}
                                </div>
                              )}
                          </td>
                          <td className={`py-3 px-4 text-xs font-medium whitespace-nowrap ${appMeta.textClass}`}>
                            {appMeta.label}
                          </td>
                          <td className={`py-3 px-4 text-xs font-medium whitespace-nowrap ${payMeta.textClass}`}>
                            {payMeta.label}
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSelectedDebtorInitialTab('chat');
                                  setSelectedDebtorId(d.id);
                                }}
                                className="px-2.5 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 border border-teal-200 rounded-md hover:bg-teal-100 cursor-pointer"
                              >
                                แชท
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSelectedDebtorInitialTab('overview');
                                  setSelectedDebtorId(d.id);
                                }}
                                className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-100 cursor-pointer"
                              >
                                รายละเอียด
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}

        {activeTab === 'calculator' && (
          <InterestCalculatorPanel
            debtors={debtors}
            onOpenDebtor={(debtorId) => {
              setSelectedDebtorInitialTab('overview');
              setSelectedDebtorId(debtorId);
            }}
          />
        )}

        {activeTab === 'chats' && (
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="p-3.5 border-b border-slate-200 space-y-2.5">
                <div className="text-sm font-semibold text-slate-900">
                  เลือกลูกหนี้เพื่อสนทนา
                </div>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={chatSearchQuery}
                    onChange={(e) => setChatSearchQuery(e.target.value)}
                    placeholder="ค้นหาชื่อหรือเบอร์โทร..."
                    className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-teal-700"
                  />
                </div>
              </div>

              <div className="divide-y divide-slate-100 max-h-[540px] overflow-y-auto">
                {filteredChatDebtors.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-500">
                    ไม่พบรายชื่อลูกหนี้
                  </div>
                ) : (
                  filteredChatDebtors.map((d) => {
                    const principal =
                      d.approvedAmount > 0 ? d.approvedAmount : d.requestedAmount;
                    const rem = Math.max(0, principal - d.totalPaid);
                    const isSelected = activeChatDebtor?.id === d.id;
                    return (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() => setActiveChatDebtorId(d.id)}
                        className={`w-full text-left p-3.5 transition-colors cursor-pointer ${
                          isSelected ? 'bg-teal-50/80' : 'hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-medium text-slate-900 truncate">
                            {d.fullName}
                          </span>
                          <span className="text-xs font-mono tabular-nums font-semibold text-teal-800 shrink-0">
                            {formatCurrencyTHB(rem)}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5 flex items-center justify-between">
                          <span className="font-mono">{d.phone}</span>
                          <span>
                            {d.nextDueDate
                              ? `ครบ ${formatDateISO(d.nextDueDate)}`
                              : 'ยังไม่กำหนดวัน'}
                          </span>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            <div className="lg:col-span-8">
              {activeChatDebtor ? (
                <DebtorChatPanel
                  debtor={activeChatDebtor}
                  user={user}
                  viewerRole="owner"
                  heightClass="h-[480px]"
                />
              ) : (
                <div className="bg-white border border-slate-200 rounded-xl p-12 text-center text-sm text-slate-500">
                  ยังไม่มีรายชื่อลูกหนี้ในระบบสำหรับสนทนา
                </div>
              )}
            </div>
          </section>
        )}

        {activeTab === 'map' && (
          <section className="space-y-4">
            <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  แผนที่พิกัดที่อยู่ลูกหนี้ทั้งหมด ({debtors.length} ราย)
                </h2>
                <p className="text-xs text-slate-500">
                  คลิกที่หมุดเพื่อดูยอดค้างชำระ เบอร์โทรศัพท์ และเปิดรายละเอียดลูกหนี้
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600">
                <span>สีแดง: ค้างชำระ</span>
                <span aria-hidden="true">·</span>
                <span>สีส้ม: ยังไม่ชำระ</span>
                <span aria-hidden="true">·</span>
                <span>สีฟ้า: ชำระบางส่วน</span>
                <span aria-hidden="true">·</span>
                <span>สีเขียว: ชำระครบแล้ว</span>
              </div>
            </div>

            <DebtorLocationMap
              debtors={debtors}
              heightClass="h-[520px]"
              onOpenDetail={(d) => setSelectedDebtorId(d.id)}
            />
          </section>
        )}

        {activeTab === 'notifications' && (
          <section className="space-y-6">
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2">
                  <Clock className="w-4 h-4 text-amber-700" />
                  <h2 className="text-sm font-semibold text-slate-900">
                    ลูกหนี้ที่ใกล้ครบกำหนดหรือเกินกำหนดชำระ ({dueAlerts.length} ราย)
                  </h2>
                </div>
              </div>

              {dueAlerts.length === 0 ? (
                <p className="text-xs text-slate-500">
                  ไม่มีรายการที่ครบกำหนดภายใน 3 วันหรือเกินกำหนดชำระในขณะนี้
                </p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {dueAlerts.map(({ debtor, deltaDays }) => {
                    const remaining = Math.max(
                      0,
                      debtor.approvedAmount - debtor.totalPaid
                    );
                    const isOverdue = deltaDays < 0;
                    return (
                      <div
                        key={debtor.id}
                        className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="space-y-0.5">
                          <div className="text-sm font-medium text-slate-900">
                            {debtor.fullName}{' '}
                            <span
                              className={`text-xs font-semibold ${
                                isOverdue ? 'text-rose-700' : 'text-amber-700'
                              }`}
                            >
                              ({isOverdue
                                ? `เกินกำหนด ${Math.abs(deltaDays)} วัน`
                                : deltaDays === 0
                                  ? 'ครบกำหนดวันนี้'
                                  : `ครบกำหนดใน ${deltaDays} วัน`})
                            </span>
                          </div>
                          <div className="text-xs text-slate-500">
                            กำหนดชำระ {formatDateISO(debtor.nextDueDate)} · คงเหลือ{' '}
                            <span className="font-mono tabular-nums font-medium text-slate-800">
                              {formatCurrencyTHB(remaining)}
                            </span>{' '}
                            · โทร <span className="font-mono">{debtor.phone}</span>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={busyAlertId === debtor.id}
                            onClick={() =>
                              void handleFlagOverdueAndNotify(debtor, deltaDays)
                            }
                            className="px-3 py-1.5 bg-amber-600 text-white text-xs font-medium rounded-lg hover:bg-amber-700 disabled:opacity-60 transition-colors cursor-pointer"
                          >
                            {isOverdue
                              ? 'บันทึกสถานะค้างชำระและแจ้งเตือน'
                              : 'สร้างแจ้งเตือนทวงถาม'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setSelectedDebtorId(debtor.id)}
                            className="px-3 py-1.5 bg-white border border-slate-200 text-slate-700 text-xs font-medium rounded-lg hover:bg-slate-50 cursor-pointer"
                          >
                            ดูข้อมูล
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
                <div className="flex items-center gap-3">
                  <h2 className="text-sm font-semibold text-slate-900">
                    ประวัติการแจ้งเตือนระบบ ({notifications.length})
                  </h2>
                  <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                    <button
                      type="button"
                      onClick={() => setNotifFilter('all')}
                      className={`px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer ${
                        notifFilter === 'all'
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600'
                      }`}
                    >
                      ทั้งหมด
                    </button>
                    <button
                      type="button"
                      onClick={() => setNotifFilter('unread')}
                      className={`px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer ${
                        notifFilter === 'unread'
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600'
                      }`}
                    >
                      ยังไม่อ่าน ({unreadNotifCount})
                    </button>
                  </div>
                </div>

                {unreadNotifCount > 0 && (
                  <button
                    type="button"
                    onClick={() => void handleMarkAllRead()}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-700 hover:text-teal-900 cursor-pointer"
                  >
                    <CheckCheck className="w-4 h-4" />
                    <span>ทำเครื่องหมายอ่านทั้งหมดแล้ว</span>
                  </button>
                )}
              </div>

              {loadingNotifs ? (
                <p className="text-xs text-slate-500">กำลังโหลดการแจ้งเตือน...</p>
              ) : filteredNotifications.length === 0 ? (
                <p className="text-xs text-slate-500 py-4 text-center">
                  ไม่มีรายการแจ้งเตือนในหมวดหมู่นี้
                </p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {filteredNotifications.map((n) => (
                    <div
                      key={n.id}
                      className={`py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                        !n.isRead ? 'bg-slate-50/70 -mx-3 px-3 rounded-lg' : ''
                      }`}
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                          <span className="font-medium text-teal-800">
                            {getNotificationTypeLabel(n.type)}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{formatTimestampTH(n.createdAt)}</span>
                          {!n.isRead && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-semibold text-rose-600">ใหม่</span>
                            </>
                          )}
                        </div>
                        <div className="text-sm font-medium text-slate-900">
                          {n.title}
                        </div>
                        <div className="text-xs text-slate-600">{n.message}</div>
                        {n.type === NotificationType.SLIP_SUBMITTED &&
                          typeof n.slipAmount === 'number' &&
                          n.slipAmount > 0 && (
                            <div className="pt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-700">
                              <span>
                                ยอดในสลิป:{' '}
                                <strong className="font-mono tabular-nums text-emerald-700">
                                  {formatCurrencyTHB(n.slipAmount)}
                                </strong>
                              </span>
                              {typeof n.calculatedRemaining === 'number' && (
                                <span>
                                  ยอดคงเหลืออัตโนมัติ:{' '}
                                  <strong className="font-mono tabular-nums text-slate-900">
                                    {formatCurrencyTHB(n.calculatedRemaining)}
                                  </strong>
                                </span>
                              )}
                              <span>
                                ชำระครั้งถัดไป:{' '}
                                <strong className="text-teal-800">
                                  {n.calculatedRemaining === 0
                                    ? 'ชำระครบปิดยอดแล้ว'
                                    : formatDateISO(n.calculatedNextDueDate || '')}
                                </strong>
                              </span>
                            </div>
                          )}
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            if (!n.isRead) void handleMarkNotifRead(n.id, true);
                            setSelectedDebtorInitialTab(
                              n.type === NotificationType.SLIP_SUBMITTED
                                ? 'chat'
                                : 'overview'
                            );
                            setSelectedDebtorId(n.debtorId);
                          }}
                          className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-200 text-slate-700 rounded-md hover:bg-slate-50 cursor-pointer"
                        >
                          {n.type === NotificationType.SLIP_SUBMITTED
                            ? 'เปิดแชทตรวจสลิป'
                            : 'เปิดลูกหนี้'}
                        </button>
                        {!n.isRead && (
                          <button
                            type="button"
                            onClick={() => void handleMarkNotifRead(n.id, true)}
                            title="ทำเครื่องหมายว่าอ่านแล้ว"
                            className="p-1.5 text-teal-700 hover:bg-teal-50 rounded-md cursor-pointer"
                          >
                            <Check className="w-4 h-4" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleDeleteNotification(n.id)}
                          title="ลบการแจ้งเตือน"
                          className="p-1.5 text-slate-400 hover:text-rose-600 rounded-md cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        )}
      </main>

      {selectedDebtor && (
        <DebtorDetailModal
          debtor={selectedDebtor}
          initialTab={selectedDebtorInitialTab}
          onClose={() => setSelectedDebtorId(null)}
        />
      )}
    </div>
  );
}
