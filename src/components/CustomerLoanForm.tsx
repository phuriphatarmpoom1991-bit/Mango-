import React, { useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  collection,
  doc,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import {
  AlertCircle,
  Briefcase,
  Calendar,
  CheckCircle2,
  CreditCard,
  FileCheck2,
  FileUp,
  Globe,
  LayoutDashboard,
  MapPin,
  Navigation,
  PhoneCall,
  Send,
  Share2,
  Trash2,
  Upload,
  User as UserIcon,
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
  FIELD_LIMITS,
  NotificationType,
  PaymentStatus,
} from '../types';
import {
  formatCurrencyTHB,
  formatDateISO,
  formatDateLongTH,
  getTodayISO,
} from '../utils/formatters';
import { compressImageForChat } from '../utils/slipHelper';
import { AddressMapPicker } from './AddressMapPicker';

interface CustomerLoanFormProps {
  user: User | null;
  onOpenCustomerDashboard?: () => void;
  onSuccessSwitchToDashboard?: () => void;
  isOwner: boolean;
}

const AMOUNT_PRESETS = [500, 1000, 3000, 5000, 10000, 30000, 50000];
const MAX_LOAN_AMOUNT = 999999999999;

function sanitizeIntegerInput(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 12);
  if (!digits) return '';
  return digits.replace(/^0+(?=\d)/, '');
}

export function CustomerLoanForm({
  user,
  onOpenCustomerDashboard,
  onSuccessSwitchToDashboard,
  isOwner,
}: CustomerLoanFormProps) {
  // Section 1: Personal
  const [fullName, setFullName] = useState('');
  const [nationalId, setNationalId] = useState('');
  const [phone, setPhone] = useState('');
  const [lineId, setLineId] = useState('');

  // Section 2: Occupation & Income
  const [occupation, setOccupation] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [monthlyIncome, setMonthlyIncome] = useState('');
  const [workPhone, setWorkPhone] = useState('');

  // Section 3: Reference & Social Media Links
  const [referencePhone, setReferencePhone] = useState('');
  const [facebookUrl, setFacebookUrl] = useState('');
  const [instagramUrl, setInstagramUrl] = useState('');
  const [tiktokUrl, setTiktokUrl] = useState('');

  // Section 4: Document Upload
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [documentName, setDocumentName] = useState('');
  const [documentDataUrl, setDocumentDataUrl] = useState('');
  const [uploadingDoc, setUploadingDoc] = useState(false);
  const [docError, setDocError] = useState<string | null>(null);

  // Section 5: Address & Mobile GPS
  const [addressText, setAddressText] = useState('');
  const [mapPlaceName, setMapPlaceName] = useState(
    'กรุงเทพมหานคร (กรุณาดึงพิกัด GPS มือถือหรือปักหมุด)'
  );
  const [lat, setLat] = useState(13.756331);
  const [lng, setLng] = useState(100.501765);
  const [locationConsent, setLocationConsent] = useState(false);
  const [locationConfirmed, setLocationConfirmed] = useState(false);
  const [gpsSource, setGpsSource] = useState<
    'default' | 'mobile_gps' | 'map_pin' | 'search'
  >('default');
  const [gpsAccuracyMeters, setGpsAccuracyMeters] = useState<number | null>(null);

  // Section 6: Loan Date & Requested Amount (>= 1 THB, any amount)
  const [loanDate, setLoanDate] = useState<string>(() => getTodayISO());
  const [requestedAmount, setRequestedAmount] = useState('10000');

  // Section 7: Declaration
  const [acceptedDeclaration, setAcceptedDeclaration] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [submittedId, setSubmittedId] = useState<string | null>(null);

  const documentPreviewNo = useMemo(() => {
    const compact = (loanDate || getTodayISO()).replace(/-/g, '');
    return `CR-${compact}`;
  }, [loanDate]);

  const parsedRequestedAmount = useMemo(() => {
    if (!requestedAmount) return 0;
    const n = Number(requestedAmount);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  }, [requestedAmount]);

  const handleAmountChange = (raw: string) => {
    setRequestedAmount(sanitizeIntegerInput(raw));
  };

  const handleIncomeChange = (raw: string) => {
    setMonthlyIncome(sanitizeIntegerInput(raw));
  };

  const handleDocumentFileChange = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setDocError(null);

    if (!file.type.startsWith('image/')) {
      setDocError(
        'กรุณาอัพโหลดเป็นไฟล์รูปภาพเอกสาร (JPG, PNG, WEBP) เช่น รูปบัตรประชาชน หรือสลิปเงินเดือน'
      );
      e.target.value = '';
      return;
    }

    setUploadingDoc(true);
    try {
      const compressed = await compressImageForChat(file);
      if (compressed.dataUrl.length > FIELD_LIMITS.documentDataUrlMax) {
        setDocError('ขนาดไฟล์รูปภาพใหญ่เกินไป กรุณาเลือกรูปภาพที่มีขนาดเล็กลง');
      } else {
        setDocumentName(file.name.slice(0, FIELD_LIMITS.documentNameMax));
        setDocumentDataUrl(compressed.dataUrl);
      }
    } catch (err: unknown) {
      setDocError(
        err instanceof Error ? err.message : 'ไม่สามารถอ่านไฟล์เอกสารได้'
      );
    } finally {
      setUploadingDoc(false);
      e.target.value = '';
    }
  };

  const handleRemoveDocument = () => {
    setDocumentName('');
    setDocumentDataUrl('');
    setDocError(null);
  };

  const handleLocationChange = ({
    lat: nextLat,
    lng: nextLng,
    placeName,
    formattedAddress,
    forceFillAddress,
    source,
    accuracyMeters,
  }: {
    lat: number;
    lng: number;
    placeName?: string;
    formattedAddress?: string;
    forceFillAddress?: boolean;
    source?: 'mobile_gps' | 'map_pin' | 'search';
    accuracyMeters?: number | null;
  }) => {
    const moved =
      Math.abs(nextLat - lat) > 0.000001 || Math.abs(nextLng - lng) > 0.000001;

    setLat(nextLat);
    setLng(nextLng);

    if (moved) {
      setLocationConfirmed(false);
    }

    if (source) {
      setGpsSource(source);
    }
    if (accuracyMeters !== undefined) {
      setGpsAccuracyMeters(accuracyMeters);
    }
    if (placeName) {
      setMapPlaceName(placeName.slice(0, FIELD_LIMITS.mapPlaceNameMax));
    }
    if (formattedAddress && (forceFillAddress || addressText.trim().length < 5)) {
      setAddressText(formattedAddress.slice(0, FIELD_LIMITS.addressTextMax));
    }
  };

  const handleConsentChange = (consented: boolean) => {
    setLocationConsent(consented);
    if (!consented) {
      setLocationConfirmed(false);
    }
  };

  const handleConfirmLocation = () => {
    setLocationConsent(true);
    setLocationConfirmed(true);
  };

  const validateForm = (): string | null => {
    if (!loanDate || !/^\d{4}-\d{2}-\d{2}$/.test(loanDate)) {
      return 'กรุณาเลือกเอกสารวันที่กู้ให้ถูกต้องจากปฏิทิน';
    }
    const nameTrim = fullName.trim();
    if (
      nameTrim.length < FIELD_LIMITS.fullNameMin ||
      nameTrim.length > FIELD_LIMITS.fullNameMax
    ) {
      return `กรุณากรอกชื่อ-นามสกุลผู้ยื่นคำร้อง (${FIELD_LIMITS.fullNameMin}-${FIELD_LIMITS.fullNameMax} ตัวอักษร)`;
    }
    const idTrim = nationalId.trim();
    if (!FIELD_LIMITS.nationalIdPattern.test(idTrim)) {
      return 'กรุณากรอกเลขประจำตัวประชาชนหรือรหัสอ้างอิงเป็นตัวเลข 5-20 หลัก';
    }
    const phoneTrim = phone.trim();
    if (
      phoneTrim.length < FIELD_LIMITS.phoneMin ||
      phoneTrim.length > FIELD_LIMITS.phoneMax
    ) {
      return 'กรุณากรอกเบอร์โทรศัพท์ที่ติดต่อได้ (8-20 ตัวอักษร)';
    }
    if (lineId.trim().length > FIELD_LIMITS.lineIdMax) {
      return `LINE ID ต้องไม่เกิน ${FIELD_LIMITS.lineIdMax} ตัวอักษร`;
    }
    const occTrim = occupation.trim();
    if (
      occTrim.length < FIELD_LIMITS.occupationMin ||
      occTrim.length > FIELD_LIMITS.occupationMax
    ) {
      return 'กรุณากรอกอาชีพหรือตำแหน่งงาน';
    }
    const compTrim = companyName.trim();
    if (
      compTrim.length < FIELD_LIMITS.companyNameMin ||
      compTrim.length > FIELD_LIMITS.companyNameMax
    ) {
      return 'กรุณากรอกชื่อบริษัทหรือสถานประกอบการ';
    }
    const incomeNum = monthlyIncome === '' ? NaN : Number(monthlyIncome);
    if (!Number.isFinite(incomeNum) || incomeNum < 0 || incomeNum > MAX_LOAN_AMOUNT) {
      return 'กรุณากรอกรายได้เฉลี่ยต่อเดือนเป็นตัวเลขที่ถูกต้อง';
    }
    const refPhoneTrim = referencePhone.trim();
    if (
      refPhoneTrim.length < FIELD_LIMITS.phoneMin ||
      refPhoneTrim.length > FIELD_LIMITS.referencePhoneMax
    ) {
      return 'กรุณากรอกเบอร์โทรศัพท์ของบุคคลอ้างอิง (8-20 ตัวอักษร)';
    }
    if (!locationConsent) {
      return 'กรุณาติ๊กยินยอมให้เข้าถึงตำแหน่ง GPS เพื่อส่งพิกัดตำแหน่งไปยังเจ้าหน้าที่';
    }
    if (!locationConfirmed) {
      return 'กรุณากดปุ่ม "ยืนยันการใช้ตำแหน่งนี้" ในส่วนพิกัด GPS ก่อนยื่นคำร้อง';
    }
    const addrTrim = addressText.trim();
    if (
      addrTrim.length < FIELD_LIMITS.addressTextMin ||
      addrTrim.length > FIELD_LIMITS.addressTextMax
    ) {
      return 'กรุณากดปุ่มเลือกที่อยู่ในตำแหน่งนี้ หรือกรอกที่อยู่ปัจจุบันอย่างน้อย 5 ตัวอักษร';
    }
    if (parsedRequestedAmount < 1 || parsedRequestedAmount > MAX_LOAN_AMOUNT) {
      return 'กรุณากรอกจำนวนเงินที่ยื่นขอสินเชื่อตั้งแต่ 1 บาทขึ้นไป';
    }
    if (!acceptedDeclaration) {
      return 'กรุณาทำเครื่องหมายรับรองความถูกต้องของข้อมูลในส่วนคำรับรองก่อนยื่นคำร้อง';
    }
    return null;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSubmittedId(null);

    const validationError = validateForm();
    if (validationError) {
      setFormError(validationError);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    setSubmitting(true);
    try {
      let currentUser = auth.currentUser;
      if (!currentUser) {
        const signInResult = await signInWithGoogleSafe();
        if (!signInResult.user) {
          setFormError(
            signInResult.errorMessage ||
              'ยกเลิกการเข้าสู่ระบบ กรุณายืนยันตัวตนด้วย Google เพื่อยื่นคำร้องขอสินเชื่อ'
          );
          setSubmitting(false);
          return;
        }
        currentUser = signInResult.user;
      }

      if (!currentUser || !currentUser.email) {
        setFormError(
          'กรุณาเข้าสู่ระบบด้วยบัญชี Google ที่มีอีเมลยืนยันแล้วก่อนยื่นคำร้อง'
        );
        setSubmitting(false);
        return;
      }

      const debtorRef = doc(collection(db, 'debtors'));
      const notifRef = doc(collection(db, 'notifications'));
      const batch = writeBatch(db);

      const cleanName = fullName.trim().slice(0, FIELD_LIMITS.fullNameMax);
      const cleanReqAmount = parsedRequestedAmount;
      const cleanLoanDate = loanDate.slice(0, 20);

      const sourceText =
        gpsSource === 'mobile_gps'
          ? gpsAccuracyMeters !== null
            ? `GPS มือถือ ±${gpsAccuracyMeters}ม.`
            : 'GPS มือถือ'
          : gpsSource === 'search'
            ? 'ค้นหาสถานที่'
            : 'ปักหมุดแผนที่';

      const summaryNote =
        `คำร้องขอสินเชื่อ | วันที่กู้ ${formatDateISO(cleanLoanDate)} | ยืนยันพิกัด GPS ${lat.toFixed(6)}, ${lng.toFixed(6)} (${sourceText})`.slice(
          0,
          FIELD_LIMITS.notesMax
        );

      batch.set(debtorRef, {
        applicantUid: currentUser.uid,
        applicantEmail: currentUser.email.slice(0, 150),
        fullName: cleanName,
        nationalId: nationalId.trim().slice(0, FIELD_LIMITS.nationalIdMax),
        phone: phone.trim().slice(0, FIELD_LIMITS.phoneMax),
        lineId: lineId.trim().slice(0, FIELD_LIMITS.lineIdMax),
        occupation: occupation.trim().slice(0, FIELD_LIMITS.occupationMax),
        companyName: companyName.trim().slice(0, FIELD_LIMITS.companyNameMax),
        monthlyIncome: Math.round(Number(monthlyIncome) || 0),
        workPhone: workPhone.trim().slice(0, FIELD_LIMITS.workPhoneMax),
        addressText: addressText.trim().slice(0, FIELD_LIMITS.addressTextMax),
        mapPlaceName: mapPlaceName.trim().slice(0, FIELD_LIMITS.mapPlaceNameMax),
        lat,
        lng,
        requestedAmount: cleanReqAmount,
        approvedAmount: 0,
        interestRate: 0,
        termMonths: 1,
        totalPaid: 0,
        loanDate: cleanLoanDate,
        nextDueDate: '',
        approvalStatus: ApprovalStatus.PENDING,
        paymentStatus: PaymentStatus.UNPAID,
        notes: summaryNote,
        referencePhone: referencePhone
          .trim()
          .slice(0, FIELD_LIMITS.referencePhoneMax),
        facebookUrl: facebookUrl.trim().slice(0, FIELD_LIMITS.socialUrlMax),
        instagramUrl: instagramUrl.trim().slice(0, FIELD_LIMITS.socialUrlMax),
        tiktokUrl: tiktokUrl.trim().slice(0, FIELD_LIMITS.socialUrlMax),
        documentName: documentName.trim().slice(0, FIELD_LIMITS.documentNameMax),
        documentDataUrl: documentDataUrl.slice(0, FIELD_LIMITS.documentDataUrlMax),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      batch.set(notifRef, {
        type: NotificationType.NEW_APPLICATION,
        title: `คำร้องขอสินเชื่อใหม่จาก ${cleanName}`.slice(
          0,
          FIELD_LIMITS.titleMax
        ),
        message: `ยื่นคำร้องวงเงิน ${formatCurrencyTHB(cleanReqAmount)} วันที่กู้ ${formatDateISO(cleanLoanDate)} · พิกัด GPS ${lat.toFixed(5)}, ${lng.toFixed(5)}`.slice(
          0,
          FIELD_LIMITS.messageMax
        ),
        debtorId: debtorRef.id,
        debtorName: cleanName,
        isRead: false,
        createdByUid: currentUser.uid,
        createdAt: serverTimestamp(),
      });

      try {
        await batch.commit();
      } catch (writeErr) {
        handleFirestoreError(
          writeErr,
          OperationType.WRITE,
          `debtors/${debtorRef.id}`
        );
      }

      setSubmittedId(debtorRef.id);
      setFullName('');
      setNationalId('');
      setPhone('');
      setLineId('');
      setOccupation('');
      setCompanyName('');
      setMonthlyIncome('');
      setWorkPhone('');
      setReferencePhone('');
      setFacebookUrl('');
      setInstagramUrl('');
      setTiktokUrl('');
      setDocumentName('');
      setDocumentDataUrl('');
      setAddressText('');
      setRequestedAmount('10000');
      setLocationConfirmed(false);
      setAcceptedDeclaration(false);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : 'เกิดข้อผิดพลาดในการส่งข้อมูล กรุณาลองใหม่อีกครั้ง';
      setFormError(msg);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
      {/* Formal Credit Application Form Masthead */}
      <section className="bg-white/95 backdrop-blur-[2px] border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
        <div className="bg-slate-900 text-white px-6 py-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <img
              src="/app-logo.jpg"
              alt="โลโก้ ThaiLend Ledger"
              className="w-12 h-12 rounded-xl object-cover border border-white/20 shrink-0 shadow-xs"
            />
            <div>
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-white">
                แบบฟอร์มคำร้องขอสินเชื่อ
              </h1>
              <p className="text-xs sm:text-sm text-slate-300 mt-1">
                แยกหมวดหมู่สีชัดเจน กรอกง่ายครบทุกขั้นตอน ตั้งแต่ข้อมูลส่วนตัว บุคคลอ้างอิง โซเชียลมีเดีย อัพโหลดเอกสาร พิกัด GPS และจำนวนเงินที่ต้องการขอสินเชื่อ
              </p>
            </div>
          </div>

          <div className="flex flex-col sm:items-end gap-1 text-xs shrink-0 border-t sm:border-t-0 border-white/15 pt-3 sm:pt-0">
            <span className="text-slate-400">เลขที่อ้างอิงเอกสาร</span>
            <span className="font-mono font-semibold text-sm text-white tabular-nums">
              {documentPreviewNo}
            </span>
            <span className="text-[11px] text-emerald-300 tabular-nums">
              เอกสารวันที่กู้: {formatDateLongTH(loanDate)}
            </span>
          </div>
        </div>

        {/* Color Legend / Category Quick-Jump Strip */}
        <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center gap-2 text-xs">
          <span className="text-slate-500 font-medium mr-1">หมวดหมู่ในฟอร์ม:</span>
          <a
            href="#section-personal"
            className="px-2.5 py-1 rounded-md bg-blue-600 text-white font-semibold hover:bg-blue-700 transition-colors"
          >
            1. ข้อมูลส่วนตัว
          </a>
          <a
            href="#section-occupation"
            className="px-2.5 py-1 rounded-md bg-emerald-600 text-white font-semibold hover:bg-emerald-700 transition-colors"
          >
            2. อาชีพและรายได้
          </a>
          <a
            href="#section-reference-social"
            className="px-2.5 py-1 rounded-md bg-violet-600 text-white font-semibold hover:bg-violet-700 transition-colors"
          >
            3. บุคคลอ้างอิง &amp; โซเชียล
          </a>
          <a
            href="#section-documents"
            className="px-2.5 py-1 rounded-md bg-amber-500 text-white font-semibold hover:bg-amber-600 transition-colors"
          >
            4. อัพโหลดเอกสาร
          </a>
          <a
            href="#section-address"
            className="px-2.5 py-1 rounded-md bg-teal-600 text-white font-semibold hover:bg-teal-700 transition-colors"
          >
            5. พิกัด GPS &amp; ที่อยู่
          </a>
          <a
            href="#section-loan-amount"
            className="px-2.5 py-1 rounded-md bg-indigo-600 text-white font-semibold hover:bg-indigo-700 transition-colors"
          >
            6. วันที่ &amp; จำนวนเงิน
          </a>
        </div>
      </section>

      {submittedId && (
        <div className="bg-emerald-50 border border-emerald-300 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="text-sm font-bold text-emerald-950">
                ยื่นแบบฟอร์มคำร้องขอสินเชื่อเรียบร้อยแล้ว
              </p>
              <p className="text-xs text-emerald-800">
                เลขที่คำร้อง:{' '}
                <span className="font-mono font-semibold">{submittedId}</span> ·
                ข้อมูล เอกสาร และพิกัด GPS ถูกส่งเข้าสู่ระบบเพื่อรอการพิจารณาแล้ว
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {onOpenCustomerDashboard && (
              <button
                type="button"
                onClick={onOpenCustomerDashboard}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer"
              >
                <LayoutDashboard className="w-3.5 h-3.5" />
                <span>ไปที่แดชบอร์ดของฉัน</span>
              </button>
            )}
            {isOwner && onSuccessSwitchToDashboard && (
              <button
                type="button"
                onClick={onSuccessSwitchToDashboard}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer"
              >
                เปิดดูในแดชบอร์ดหลังบ้าน
              </button>
            )}
          </div>
        </div>
      )}

      {formError && (
        <div className="bg-rose-50 border border-rose-300 rounded-xl p-4 flex items-start gap-3 text-rose-900">
          <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
          <p className="text-sm font-medium">{formError}</p>
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        noValidate
        className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start"
      >
        <div className="lg:col-span-7 space-y-6">
          {/* Section 1: Personal Info (Blue Category) */}
          <section
            id="section-personal"
            className="bg-white/95 backdrop-blur-[2px] border border-blue-200 rounded-xl overflow-hidden scroll-mt-24"
          >
            <div className="px-6 py-3.5 bg-blue-50/90 border-b border-blue-200 flex items-center gap-3">
              <span className="w-8 h-8 rounded-lg bg-blue-600 text-white flex items-center justify-center shrink-0">
                <UserIcon className="w-4 h-4" />
              </span>
              <div>
                <h2 className="text-sm font-bold text-blue-950">
                  ส่วนที่ 1 · ข้อมูลส่วนตัวผู้ยื่นคำร้องขอสินเชื่อ
                </h2>
                <p className="text-[11px] text-blue-700">
                  ระบุชื่อ เลขบัตรประชาชน และช่องทางติดต่อหลักของคุณ
                </p>
              </div>
            </div>

            <div className="p-6 grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  ชื่อ - นามสกุล (ตามบัตรประชาชน) *
                </label>
                <input
                  type="text"
                  required
                  maxLength={FIELD_LIMITS.fullNameMax}
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="เช่น นายสมชาย ใจดี"
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  เลขประจำตัวประชาชน *
                </label>
                <input
                  type="text"
                  required
                  maxLength={FIELD_LIMITS.nationalIdMax}
                  value={nationalId}
                  onChange={(e) => setNationalId(e.target.value)}
                  placeholder="1-1005-00123-45-6"
                  className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  เบอร์โทรศัพท์มือถือ *
                </label>
                <input
                  type="tel"
                  required
                  maxLength={FIELD_LIMITS.phoneMax}
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="081-234-5678"
                  className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  LINE ID (สำหรับติดต่อและรับแจ้งผลการพิจารณา)
                </label>
                <input
                  type="text"
                  maxLength={FIELD_LIMITS.lineIdMax}
                  value={lineId}
                  onChange={(e) => setLineId(e.target.value)}
                  placeholder="ระบุ LINE ID (ถ้ามี)"
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                />
              </div>
            </div>
          </section>

          {/* Section 2: Occupation & Income (Emerald Category) */}
          <section
            id="section-occupation"
            className="bg-white/95 backdrop-blur-[2px] border border-emerald-200 rounded-xl overflow-hidden scroll-mt-24"
          >
            <div className="px-6 py-3.5 bg-emerald-50/90 border-b border-emerald-200 flex items-center gap-3">
              <span className="w-8 h-8 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0">
                <Briefcase className="w-4 h-4" />
              </span>
              <div>
                <h2 className="text-sm font-bold text-emerald-950">
                  ส่วนที่ 2 · ข้อมูลอาชีพและแหล่งที่มาของรายได้
                </h2>
                <p className="text-[11px] text-emerald-700">
                  ข้อมูลการทำงานและรายได้เฉลี่ยต่อเดือนเพื่อประกอบการพิจารณา
                </p>
              </div>
            </div>

            <div className="p-6 grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  อาชีพ / ตำแหน่งงาน *
                </label>
                <input
                  type="text"
                  required
                  maxLength={FIELD_LIMITS.occupationMax}
                  value={occupation}
                  onChange={(e) => setOccupation(e.target.value)}
                  placeholder="เช่น พนักงานบริษัท, ค้าขาย, อาชีพอิสระ"
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  ชื่อบริษัท / สถานประกอบการ *
                </label>
                <input
                  type="text"
                  required
                  maxLength={FIELD_LIMITS.companyNameMax}
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  placeholder="เช่น บจก. เอ็นเตอร์ไพรส์ หรือชื่อร้านค้า"
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  รายได้เฉลี่ยต่อเดือน (บาท) *
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  required
                  value={monthlyIncome}
                  onChange={(e) => handleIncomeChange(e.target.value)}
                  placeholder="เช่น 25000"
                  className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                />
                {monthlyIncome && (
                  <div className="text-[11px] text-emerald-700 font-mono tabular-nums mt-1">
                    {formatCurrencyTHB(Number(monthlyIncome) || 0)} / เดือน
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  เบอร์โทรศัพท์ที่ทำงาน
                </label>
                <input
                  type="tel"
                  maxLength={FIELD_LIMITS.workPhoneMax}
                  value={workPhone}
                  onChange={(e) => setWorkPhone(e.target.value)}
                  placeholder="02-123-4567 (ถ้ามี)"
                  className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                />
              </div>
            </div>
          </section>

          {/* Section 3: Reference Person & Social Media Links (Violet Category) */}
          <section
            id="section-reference-social"
            className="bg-white/95 backdrop-blur-[2px] border border-violet-200 rounded-xl overflow-hidden scroll-mt-24"
          >
            <div className="px-6 py-3.5 bg-violet-50/90 border-b border-violet-200 flex items-center gap-3">
              <span className="w-8 h-8 rounded-lg bg-violet-600 text-white flex items-center justify-center shrink-0">
                <Share2 className="w-4 h-4" />
              </span>
              <div>
                <h2 className="text-sm font-bold text-violet-950">
                  ส่วนที่ 3 · เบอร์โทรบุคคลอ้างอิงและลิงก์บัญชีโซเชียลมีเดีย
                </h2>
                <p className="text-[11px] text-violet-700">
                  ระบุเบอร์โทรศัพท์บุคคลอ้างอิง และลิงก์บัญชี Facebook, Instagram, TikTok ของผู้ยื่นคำร้อง
                </p>
              </div>
            </div>

            <div className="p-6 space-y-4">
              <div>
                <label
                  htmlFor="reference-phone-input"
                  className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 mb-1.5"
                >
                  <PhoneCall className="w-3.5 h-3.5 text-violet-600" />
                  <span>เบอร์โทรศัพท์ของบุคคลอ้างอิง *</span>
                </label>
                <input
                  id="reference-phone-input"
                  type="tel"
                  required
                  maxLength={FIELD_LIMITS.referencePhoneMax}
                  value={referencePhone}
                  onChange={(e) => setReferencePhone(e.target.value)}
                  placeholder="เช่น 089-999-8888 (ญาติ / คนใกล้ชิด / เพื่อนร่วมงาน)"
                  className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums border border-violet-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-violet-600/20 focus:border-violet-600"
                />
              </div>

              <div className="pt-2 border-t border-slate-100 grid grid-cols-1 gap-3.5">
                <div>
                  <label
                    htmlFor="facebook-url-input"
                    className="flex items-center gap-1.5 text-xs font-semibold text-blue-800 mb-1.5"
                  >
                    <Globe className="w-3.5 h-3.5 text-blue-600" />
                    <span>ลิงก์บัญชี Facebook</span>
                  </label>
                  <input
                    id="facebook-url-input"
                    type="url"
                    maxLength={FIELD_LIMITS.socialUrlMax}
                    value={facebookUrl}
                    onChange={(e) => setFacebookUrl(e.target.value)}
                    placeholder="https://www.facebook.com/username"
                    className="w-full px-3.5 py-2.5 text-sm border border-blue-200 bg-blue-50/20 rounded-lg focus:outline-none focus:bg-white focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                  />
                </div>

                <div>
                  <label
                    htmlFor="instagram-url-input"
                    className="flex items-center gap-1.5 text-xs font-semibold text-pink-800 mb-1.5"
                  >
                    <Globe className="w-3.5 h-3.5 text-pink-600" />
                    <span>ลิงก์บัญชี Instagram</span>
                  </label>
                  <input
                    id="instagram-url-input"
                    type="url"
                    maxLength={FIELD_LIMITS.socialUrlMax}
                    value={instagramUrl}
                    onChange={(e) => setInstagramUrl(e.target.value)}
                    placeholder="https://www.instagram.com/username"
                    className="w-full px-3.5 py-2.5 text-sm border border-pink-200 bg-pink-50/20 rounded-lg focus:outline-none focus:bg-white focus:ring-2 focus:ring-pink-600/20 focus:border-pink-600"
                  />
                </div>

                <div>
                  <label
                    htmlFor="tiktok-url-input"
                    className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 mb-1.5"
                  >
                    <Globe className="w-3.5 h-3.5 text-slate-800" />
                    <span>ลิงก์บัญชี TikTok (ติ๊กต๊อก)</span>
                  </label>
                  <input
                    id="tiktok-url-input"
                    type="url"
                    maxLength={FIELD_LIMITS.socialUrlMax}
                    value={tiktokUrl}
                    onChange={(e) => setTiktokUrl(e.target.value)}
                    placeholder="https://www.tiktok.com/@username"
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-300 bg-slate-50/40 rounded-lg focus:outline-none focus:bg-white focus:ring-2 focus:ring-slate-600/20 focus:border-slate-700"
                  />
                </div>
              </div>
            </div>
          </section>

          {/* Section 4: Document Upload (Amber/Orange Category) */}
          <section
            id="section-documents"
            className="bg-white/95 backdrop-blur-[2px] border border-amber-200 rounded-xl overflow-hidden scroll-mt-24"
          >
            <div className="px-6 py-3.5 bg-amber-50/90 border-b border-amber-200 flex items-center gap-3">
              <span className="w-8 h-8 rounded-lg bg-amber-500 text-white flex items-center justify-center shrink-0">
                <FileUp className="w-4 h-4" />
              </span>
              <div>
                <h2 className="text-sm font-bold text-amber-950">
                  ส่วนที่ 4 · ช่องอัพโหลดเอกสาร
                </h2>
                <p className="text-[11px] text-amber-800">
                  อัพโหลดรูปภาพเอกสารประกอบคำร้อง เช่น บัตรประชาชน สลิปเงินเดือน หรือหน้าสมุดบัญชี
                </p>
              </div>
            </div>

            <div className="p-6 space-y-4">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={(e) => void handleDocumentFileChange(e)}
                className="hidden"
                aria-label="ช่องอัพโหลดเอกสาร"
              />

              {!documentDataUrl ? (
                <div className="border-2 border-dashed border-amber-300 bg-amber-50/40 rounded-xl p-6 text-center space-y-3">
                  <div className="w-12 h-12 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center mx-auto">
                    <Upload className="w-6 h-6" />
                  </div>
                  <div className="space-y-1">
                    <div className="text-sm font-bold text-slate-900">
                      ช่องอัพโหลดเอกสาร
                    </div>
                    <p className="text-xs text-slate-600">
                      รองรับไฟล์รูปภาพ JPG, PNG หรือ WEBP (ระบบปรับขนาดให้อัตโนมัติเพื่อส่งเข้าระบบอย่างรวดเร็ว)
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={uploadingDoc}
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-amber-500 hover:bg-amber-600 text-white text-xs sm:text-sm font-semibold rounded-lg transition-colors disabled:opacity-60 cursor-pointer"
                  >
                    <Upload className="w-4 h-4" />
                    <span>
                      {uploadingDoc
                        ? 'กำลังเตรียมไฟล์เอกสาร...'
                        : 'คลิกเพื่ออัพโหลดเอกสาร'}
                    </span>
                  </button>
                </div>
              ) : (
                <div className="border border-amber-200 bg-amber-50/30 rounded-xl p-4 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center gap-4">
                    <img
                      src={documentDataUrl}
                      alt={documentName || 'เอกสารที่อัพโหลด'}
                      referrerPolicy="no-referrer"
                      className="w-full sm:w-28 h-28 object-cover rounded-lg border border-amber-200 bg-white shrink-0"
                    />
                    <div className="flex-1 min-w-0 space-y-1">
                      <div className="text-xs font-bold text-emerald-700 flex items-center gap-1.5">
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        <span>แนบไฟล์ในช่องอัพโหลดเอกสารเรียบร้อยแล้ว</span>
                      </div>
                      <p className="text-xs text-slate-700 font-medium truncate">
                        ชื่อไฟล์: {documentName}
                      </p>
                      <div className="pt-2 flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer"
                        >
                          <Upload className="w-3.5 h-3.5" />
                          <span>เปลี่ยนไฟล์เอกสาร</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleRemoveDocument}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>ลบเอกสาร</span>
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {docError && (
                <p className="text-xs font-medium text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3.5 py-2">
                  {docError}
                </p>
              )}
            </div>
          </section>

          {/* Section 5: Address & Mobile GPS Verification (Teal Category) */}
          <section
            id="section-address"
            className="bg-white/95 backdrop-blur-[2px] border border-teal-200 rounded-xl overflow-hidden scroll-mt-24"
          >
            <div className="px-6 py-3.5 bg-teal-50/90 border-b border-teal-200 flex items-center gap-3">
              <span className="w-8 h-8 rounded-lg bg-teal-600 text-white flex items-center justify-center shrink-0">
                <MapPin className="w-4 h-4" />
              </span>
              <div>
                <h2 className="text-sm font-bold text-teal-950">
                  ส่วนที่ 5 · พิกัดตำแหน่ง GPS มือถือและที่อยู่ปัจจุบัน
                </h2>
                <p className="text-[11px] text-teal-700">
                  ดึงพิกัดมือถือ กดป้อนที่อยู่อัตโนมัติ และกดยืนยันตำแหน่งเพื่อส่งเข้าแดชบอร์ดหลังบ้าน
                </p>
              </div>
            </div>

            <div className="p-6 space-y-5">
              <AddressMapPicker
                lat={lat}
                lng={lng}
                placeName={mapPlaceName}
                locationConsent={locationConsent}
                locationConfirmed={locationConfirmed}
                gpsSource={gpsSource}
                gpsAccuracyMeters={gpsAccuracyMeters}
                onConsentChange={handleConsentChange}
                onLocationChange={handleLocationChange}
                onConfirmLocation={handleConfirmLocation}
              />

              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                  <label className="block text-xs font-semibold text-slate-700">
                    ที่อยู่ปัจจุบันที่ติดต่อได้ (บ้านเลขที่ หมู่ ซอย ถนน ตำบล อำเภอ จังหวัด) *
                  </label>
                  <span className="text-[11px] text-teal-700 font-medium">
                    ป้อนอัตโนมัติได้จากปุ่มสีส้มด้านบน
                  </span>
                </div>
                <textarea
                  required
                  rows={3}
                  maxLength={FIELD_LIMITS.addressTextMax}
                  value={addressText}
                  onChange={(e) => setAddressText(e.target.value)}
                  placeholder="กดปุ่มเลือกที่อยู่ในตำแหน่งนี้เพื่อป้อนที่อยู่อัตโนมัติ หรือพิมพ์บ้านเลขที่/ห้องพักเพิ่มเติม..."
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
                />
              </div>
            </div>
          </section>

          {/* Section 7: Applicant Declaration (Rose Category) */}
          <section className="bg-white/95 backdrop-blur-[2px] border border-rose-200 rounded-xl overflow-hidden">
            <div className="px-6 py-3.5 bg-rose-50/90 border-b border-rose-200 flex items-center gap-3">
              <span className="w-8 h-8 rounded-lg bg-rose-600 text-white flex items-center justify-center shrink-0">
                <FileCheck2 className="w-4 h-4" />
              </span>
              <div>
                <h2 className="text-sm font-bold text-rose-950">
                  ส่วนที่ 7 · คำรับรองและความยินยอมของผู้ยื่นคำร้อง
                </h2>
                <p className="text-[11px] text-rose-700">
                  ตรวจสอบข้อมูลให้ครบถ้วนแล้วติ๊กยืนยันก่อนกดส่งคำร้อง
                </p>
              </div>
            </div>

            <div className="p-6 space-y-4">
              <p className="text-xs text-slate-600 leading-relaxed">
                ข้าพเจ้าขอรับรองว่าข้อมูลส่วนบุคคล ข้อมูลอาชีพ รายได้ เบอร์โทรบุคคลอ้างอิง บัญชีโซเชียลมีเดีย เอกสารที่อัพโหลด ที่อยู่ปัจจุบัน และพิกัด GPS ที่ยืนยันในแบบฟอร์มคำร้องขอสินเชื่อฉบับนี้เป็นความจริงทุกประการ และยินยอมให้ผู้ให้บริการพิจารณาข้อมูลเพื่ออนุมัติสินเชื่อตามความเหมาะสม
              </p>

              <label className="flex items-start gap-3 p-3.5 rounded-lg border border-rose-200 bg-rose-50/40 cursor-pointer hover:bg-rose-50/70 transition-colors">
                <input
                  type="checkbox"
                  checked={acceptedDeclaration}
                  onChange={(e) => setAcceptedDeclaration(e.target.checked)}
                  className="mt-0.5 w-4 h-4 rounded border-rose-300 text-rose-600 focus:ring-rose-500 cursor-pointer"
                />
                <span className="text-xs font-semibold text-slate-800 leading-relaxed">
                  ข้าพเจ้าตรวจสอบข้อมูล เอกสาร และพิกัด GPS ครบถ้วนแล้ว และยอมรับคำรับรองในการยื่นคำร้องฉบับนี้ (ลงวันที่{' '}
                  <span className="font-mono tabular-nums text-rose-700">
                    {formatDateISO(loanDate)}
                  </span>
                  )
                </span>
              </label>
            </div>
          </section>
        </div>

        {/* Section 6: Right Sticky Panel — Loan Date Calendar & Stable Free-Entry Amount (>= 1 THB) */}
        <aside
          id="section-loan-amount"
          className="lg:col-span-5 space-y-5 lg:sticky lg:top-24 scroll-mt-24"
        >
          <div className="bg-white/95 backdrop-blur-[2px] border border-indigo-200 rounded-xl overflow-hidden shadow-xs">
            <div className="px-6 py-3.5 bg-indigo-50/90 border-b border-indigo-200 flex items-center gap-3">
              <span className="w-8 h-8 rounded-lg bg-indigo-600 text-white flex items-center justify-center shrink-0">
                <CreditCard className="w-4 h-4" />
              </span>
              <div>
                <h2 className="text-sm font-bold text-indigo-950">
                  ส่วนที่ 6 · วันที่และจำนวนเงินที่ยื่นขอสินเชื่อ
                </h2>
                <p className="text-[11px] text-indigo-700">
                  กรอกจำนวนเงินเท่าไหร่ก็ได้ ตั้งแต่ 1 บาทขึ้นไป
                </p>
              </div>
            </div>

            <div className="p-6 space-y-5">
              {/* Calendar Loan Date */}
              <div className="bg-blue-50/50 border border-blue-200 rounded-xl p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="loan-date-sidebar"
                    className="flex items-center gap-1.5 text-xs font-bold text-blue-950"
                  >
                    <Calendar className="w-3.5 h-3.5 text-blue-600" />
                    <span>ปฏิทินวันที่ยื่นขอสินเชื่อ / วันที่กู้ *</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => setLoanDate(getTodayISO())}
                    className="px-2.5 py-1 text-[11px] font-semibold bg-blue-600 hover:bg-blue-700 text-white rounded-md transition-colors cursor-pointer"
                  >
                    ใช้วันนี้
                  </button>
                </div>

                <input
                  id="loan-date-sidebar"
                  type="date"
                  required
                  value={loanDate}
                  onChange={(e) => setLoanDate(e.target.value)}
                  className="w-full px-3 py-2.5 text-sm font-mono tabular-nums bg-white border border-blue-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                />

                <div className="text-xs text-slate-600 flex items-center justify-between pt-0.5">
                  <span>วันที่เลือก (พ.ศ.)</span>
                  <span className="font-semibold text-blue-950 tabular-nums">
                    {formatDateLongTH(loanDate)}
                  </span>
                </div>
              </div>

              {/* Stable Free-Entry Requested Loan Amount (>= 1 THB, any amount) */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="requested-amount-input"
                    className="block text-xs font-bold text-indigo-950"
                  >
                    จำนวนเงินที่ยื่นขอสินเชื่อ (บาท) *
                  </label>
                  <span className="text-[11px] font-medium text-indigo-700">
                    ตั้งแต่ 1 บาทขึ้นไป
                  </span>
                </div>

                <div className="relative">
                  <span className="absolute left-4 top-1/2 -translate-y-1/2 text-base font-bold text-indigo-700 pointer-events-none">
                    ฿
                  </span>
                  <input
                    id="requested-amount-input"
                    type="text"
                    inputMode="numeric"
                    autoComplete="off"
                    value={requestedAmount}
                    onChange={(e) => handleAmountChange(e.target.value)}
                    placeholder="กรอกจำนวนเงิน เช่น 1, 500, 12500"
                    className="w-full pl-9 pr-14 py-3.5 text-xl font-mono font-bold tabular-nums bg-white border-2 border-indigo-200 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-600/20 focus:border-indigo-600"
                  />
                  <span className="absolute right-4 top-1/2 -translate-y-1/2 text-xs font-semibold text-slate-500 pointer-events-none">
                    บาท
                  </span>
                </div>

                <div className="flex items-center justify-between text-xs text-slate-600 px-0.5">
                  <span>ยอดที่ระบุ:</span>
                  <span className="font-mono font-bold tabular-nums text-indigo-800">
                    {parsedRequestedAmount > 0
                      ? formatCurrencyTHB(parsedRequestedAmount)
                      : 'กรุณากรอกอย่างน้อย 1 บาท'}
                  </span>
                </div>

                <div className="flex flex-wrap gap-1.5 pt-1">
                  {AMOUNT_PRESETS.map((preset) => {
                    const active = parsedRequestedAmount === preset;
                    return (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setRequestedAmount(String(preset))}
                        className={`px-2.5 py-1.5 text-xs font-mono font-semibold tabular-nums rounded-lg border transition-colors cursor-pointer ${
                          active
                            ? 'bg-indigo-600 text-white border-indigo-600'
                            : 'bg-indigo-50/70 text-indigo-800 border-indigo-200 hover:bg-indigo-100'
                        }`}
                      >
                        {preset.toLocaleString('th-TH')}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Concise Application Summary */}
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
                <div className="flex items-baseline justify-between gap-2 pb-3 border-b border-slate-200">
                  <span className="text-xs font-semibold text-slate-600">
                    ยอดเงินที่ยื่นขอสินเชื่อ
                  </span>
                  <span className="text-2xl font-bold font-mono tabular-nums text-emerald-700">
                    {formatCurrencyTHB(parsedRequestedAmount)}
                  </span>
                </div>

                <dl className="space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-slate-500">วันที่ยื่นขอสินเชื่อ</dt>
                    <dd className="font-mono tabular-nums font-semibold text-slate-900">
                      {formatDateISO(loanDate)}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-slate-500">ผู้ยื่นคำร้อง</dt>
                    <dd className="font-semibold text-slate-900 truncate max-w-[180px]">
                      {fullName.trim() || 'ยังไม่กรอกชื่อ'}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-slate-500">เอกสารประกอบ</dt>
                    <dd
                      className={`font-semibold truncate max-w-[180px] ${
                        documentDataUrl ? 'text-emerald-700' : 'text-slate-500'
                      }`}
                    >
                      {documentDataUrl ? documentName || 'แนบไฟล์แล้ว' : 'ยังไม่ได้แนบ (ไม่บังคับ)'}
                    </dd>
                  </div>
                  <div className="flex items-start justify-between gap-2 pt-2 border-t border-slate-200">
                    <dt className="text-slate-500 flex items-center gap-1 shrink-0">
                      <Navigation className="w-3.5 h-3.5 text-teal-600" />
                      <span>พิกัด GPS มือถือ</span>
                    </dt>
                    <dd className="text-right space-y-0.5">
                      <div
                        className={`font-semibold ${
                          locationConfirmed
                            ? 'text-emerald-700'
                            : 'text-amber-700'
                        }`}
                      >
                        {locationConfirmed
                          ? 'ยืนยันตำแหน่งแล้ว'
                          : 'กรุณากดยืนยันในส่วนที่ 5'}
                      </div>
                      <div className="font-mono tabular-nums text-[11px] text-slate-600">
                        {lat.toFixed(6)}, {lng.toFixed(6)}
                      </div>
                    </dd>
                  </div>
                </dl>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-3.5 px-4 bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold rounded-xl transition-colors flex items-center justify-center gap-2 disabled:opacity-60 shadow-xs cursor-pointer"
              >
                <Send className="w-4 h-4" />
                <span>
                  {submitting
                    ? 'กำลังยื่นคำร้องขอสินเชื่อ...'
                    : user
                      ? 'ยื่นแบบฟอร์มคำร้องขอสินเชื่อ'
                      : 'ยืนยันตัวตนด้วย Google และยื่นคำร้อง'}
                </span>
              </button>
            </div>
          </div>
        </aside>
      </form>
    </div>
  );
}
