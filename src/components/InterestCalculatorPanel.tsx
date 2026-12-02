import React, { useMemo, useState } from 'react';
import {
  Calculator,
  Calendar,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  RotateCcw,
  UserCheck,
} from 'lucide-react';
import { DebtorRecord } from '../types';
import {
  addDaysToISO,
  addMonthsToISO,
  diffDaysBetweenISO,
  formatCurrencyTHB,
  formatDateISO,
  formatDateLongTH,
  getTodayISO,
  toISODateString,
} from '../utils/formatters';

interface InterestCalculatorPanelProps {
  debtors: DebtorRecord[];
  onOpenDebtor: (debtorId: string) => void;
}

const AMOUNT_PRESETS = [1000, 3000, 5000, 10000, 30000, 50000];
const DAY_CYCLE_PRESETS = [7, 10, 15, 30];
const TERM_PRESETS = [3, 6, 12, 18, 24];

export function InterestCalculatorPanel({
  debtors,
  onOpenDebtor,
}: InterestCalculatorPanelProps) {
  const [selectedDebtorId, setSelectedDebtorId] = useState<string>('');
  const [loanDate, setLoanDate] = useState<string>(() => getTodayISO());
  const [calcTargetDate, setCalcTargetDate] = useState<string>(() =>
    addDaysToISO(getTodayISO(), 7)
  );
  const [principalInput, setPrincipalInput] = useState('10000');
  const [calcMethod, setCalcMethod] = useState<'cycle' | 'flat' | 'reducing'>(
    'cycle'
  );
  const [calcInterestRate, setCalcInterestRate] = useState('20');
  const [cycleDays, setCycleDays] = useState('7');
  const [termMonths, setTermMonths] = useState('12');
  const [showSchedule, setShowSchedule] = useState(true);

  const selectedDebtor = useMemo(
    () => debtors.find((d) => d.id === selectedDebtorId) ?? null,
    [debtors, selectedDebtorId]
  );

  const handleSelectDebtor = (debtorId: string) => {
    setSelectedDebtorId(debtorId);
    const found = debtors.find((d) => d.id === debtorId);
    if (!found) return;

    const amount =
      found.approvedAmount > 0 ? found.approvedAmount : found.requestedAmount;
    const baseDate =
      found.loanDate ||
      (found.createdAt ? toISODateString(found.createdAt.toDate()) : getTodayISO());

    setPrincipalInput(String(amount));
    setLoanDate(baseDate);

    if (found.interestRate > 0) {
      setCalcInterestRate(String(found.interestRate));
    }
    if (found.termMonths > 1) {
      setTermMonths(String(found.termMonths));
    }

    if (found.nextDueDate) {
      setCalcTargetDate(found.nextDueDate);
      const span = diffDaysBetweenISO(baseDate, found.nextDueDate);
      if (span !== null && span >= 1 && span <= 365) {
        setCycleDays(String(span));
      }
    } else if (calcMethod === 'cycle') {
      const days = Math.max(1, Math.min(365, Math.round(Number(cycleDays) || 7)));
      setCalcTargetDate(addDaysToISO(baseDate, days));
    } else {
      setCalcTargetDate(addMonthsToISO(baseDate, 1));
    }
  };

  const handleLoanDateChange = (nextDate: string) => {
    setLoanDate(nextDate);
    if (!nextDate) return;
    if (calcMethod === 'cycle') {
      const days = Math.max(1, Math.min(365, Math.round(Number(cycleDays) || 7)));
      setCalcTargetDate(addDaysToISO(nextDate, days));
    } else {
      setCalcTargetDate(addMonthsToISO(nextDate, 1));
    }
  };

  const handleCycleDaysChange = (nextDaysStr: string) => {
    setCycleDays(nextDaysStr);
    const parsed = Math.round(Number(nextDaysStr));
    if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 365 && loanDate) {
      setCalcTargetDate(addDaysToISO(loanDate, parsed));
    }
  };

  const handleCalcTargetDateChange = (nextTarget: string) => {
    setCalcTargetDate(nextTarget);
    if (!loanDate || !nextTarget) return;
    const diff = diffDaysBetweenISO(loanDate, nextTarget);
    if (calcMethod === 'cycle' && diff !== null && diff >= 1 && diff <= 365) {
      setCycleDays(String(diff));
    }
  };

  const handleMethodSwitch = (nextMethod: 'cycle' | 'flat' | 'reducing') => {
    setCalcMethod(nextMethod);
    const baseDate = loanDate || getTodayISO();
    if (nextMethod === 'cycle') {
      if (Number(calcInterestRate) <= 3) {
        setCalcInterestRate('20');
      }
      const days = Math.max(1, Math.min(365, Math.round(Number(cycleDays) || 7)));
      setCalcTargetDate(addDaysToISO(baseDate, days));
    } else {
      if (Number(calcInterestRate) >= 10) {
        setCalcInterestRate('1.5');
      }
      setCalcTargetDate(addMonthsToISO(baseDate, 1));
    }
  };

  const handleReset = () => {
    const today = getTodayISO();
    setSelectedDebtorId('');
    setPrincipalInput('10000');
    setLoanDate(today);
    setCalcMethod('cycle');
    setCalcInterestRate('20');
    setCycleDays('7');
    setTermMonths('12');
    setCalcTargetDate(addDaysToISO(today, 7));
  };

  const calculatedDaySpan = useMemo(() => {
    if (!loanDate || !calcTargetDate) return null;
    return diffDaysBetweenISO(loanDate, calcTargetDate);
  }, [loanDate, calcTargetDate]);

  const loanCalculation = useMemo(() => {
    const principal = Number(principalInput);
    const months = Math.round(Number(termMonths));
    const days = Math.max(1, Math.round(Number(cycleDays) || 0));
    const ratePct = Number(calcInterestRate);
    const baseLoanDate = loanDate || getTodayISO();
    const firstDueDate =
      calcMethod === 'cycle'
        ? calcTargetDate || addDaysToISO(baseLoanDate, days)
        : calcTargetDate || addMonthsToISO(baseLoanDate, 1);

    if (
      !Number.isFinite(principal) ||
      principal <= 0 ||
      !Number.isFinite(ratePct) ||
      ratePct < 0 ||
      (calcMethod !== 'cycle' && (!Number.isFinite(months) || months <= 0))
    ) {
      return {
        primaryAmount: 0,
        interestPerCycle: 0,
        dailyAverageInterest: 0,
        totalInterest: 0,
        totalPayable: 0,
        validDays: days,
        firstDueDate,
        finalDueDate: firstDueDate,
        cycleRows: [] as {
          cycle: number;
          dayCount: number;
          dueDate: string;
          rolloverFee: number;
          cumulativeInterest: number;
          closeAmount: number;
        }[],
        schedule: [] as {
          month: number;
          dueDate: string;
          payment: number;
          principalPart: number;
          interestPart: number;
          balance: number;
        }[],
      };
    }

    const r = ratePct / 100;

    if (calcMethod === 'cycle') {
      const interestPerCycle = principal * r;
      const totalClose = principal + interestPerCycle;
      const dailyAverageInterest = interestPerCycle / days;
      const cycleRows = Array.from({ length: 6 }, (_, i) => {
        const cycle = i + 1;
        const totalDays = cycle * days;
        return {
          cycle,
          dayCount: totalDays,
          dueDate: addDaysToISO(baseLoanDate, totalDays),
          rolloverFee: Math.round(interestPerCycle),
          cumulativeInterest: Math.round(interestPerCycle * cycle),
          closeAmount: Math.round(principal + interestPerCycle),
        };
      });

      return {
        primaryAmount: Math.round(interestPerCycle),
        interestPerCycle: Math.round(interestPerCycle),
        dailyAverageInterest: Math.round(dailyAverageInterest * 100) / 100,
        totalInterest: Math.round(interestPerCycle),
        totalPayable: Math.round(totalClose),
        validDays: days,
        firstDueDate: cycleRows[0]?.dueDate || firstDueDate,
        finalDueDate: cycleRows[0]?.dueDate || firstDueDate,
        cycleRows,
        schedule: [],
      };
    }

    const schedule: {
      month: number;
      dueDate: string;
      payment: number;
      principalPart: number;
      interestPart: number;
      balance: number;
    }[] = [];

    const firstDateBase = calcTargetDate || addMonthsToISO(baseLoanDate, 1);

    if (calcMethod === 'flat') {
      const totalInterest = principal * r * months;
      const totalPayable = principal + totalInterest;
      const monthlyPayment = totalPayable / months;
      const monthlyPrincipal = principal / months;
      const monthlyInterest = totalInterest / months;
      let balance = principal;

      for (let m = 1; m <= months; m += 1) {
        balance = Math.max(0, balance - monthlyPrincipal);
        schedule.push({
          month: m,
          dueDate: m === 1 ? firstDateBase : addMonthsToISO(firstDateBase, m - 1),
          payment: Math.round(monthlyPayment),
          principalPart: Math.round(monthlyPrincipal),
          interestPart: Math.round(monthlyInterest),
          balance: m === months ? 0 : Math.round(balance),
        });
      }

      return {
        primaryAmount: Math.round(monthlyPayment),
        interestPerCycle: Math.round(monthlyInterest),
        dailyAverageInterest: 0,
        totalInterest: Math.round(totalInterest),
        totalPayable: Math.round(totalPayable),
        validDays: days,
        firstDueDate: schedule[0]?.dueDate || firstDateBase,
        finalDueDate: schedule[schedule.length - 1]?.dueDate || firstDateBase,
        cycleRows: [],
        schedule,
      };
    }

    // Reducing balance (Effective rate PMT)
    const monthlyPayment =
      r === 0
        ? principal / months
        : (principal * r * Math.pow(1 + r, months)) /
          (Math.pow(1 + r, months) - 1);
    const totalPayable = monthlyPayment * months;
    const totalInterest = totalPayable - principal;
    let balance = principal;

    for (let m = 1; m <= months; m += 1) {
      const interestPart = balance * r;
      const principalPart =
        m === months ? balance : Math.max(0, monthlyPayment - interestPart);
      balance = Math.max(0, balance - principalPart);
      schedule.push({
        month: m,
        dueDate: m === 1 ? firstDateBase : addMonthsToISO(firstDateBase, m - 1),
        payment: Math.round(monthlyPayment),
        principalPart: Math.round(principalPart),
        interestPart: Math.round(interestPart),
        balance: m === months ? 0 : Math.round(balance),
      });
    }

    return {
      primaryAmount: Math.round(monthlyPayment),
      interestPerCycle: Math.round(totalInterest / months),
      dailyAverageInterest: 0,
      totalInterest: Math.round(totalInterest),
      totalPayable: Math.round(totalPayable),
      validDays: days,
      firstDueDate: schedule[0]?.dueDate || firstDateBase,
      finalDueDate: schedule[schedule.length - 1]?.dueDate || firstDateBase,
      cycleRows: [],
      schedule,
    };
  }, [
    principalInput,
    termMonths,
    cycleDays,
    calcInterestRate,
    calcMethod,
    loanDate,
    calcTargetDate,
  ]);

  return (
    <section className="space-y-5">
      {/* Header & Debtor Quick-Load Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Calculator className="w-4 h-4 text-teal-700" />
            <h2 className="text-base font-semibold text-slate-900">
              เครื่องมือคำนวณอัตราดอกเบี้ยและกำหนดชำระ (ระบบหลังบ้าน)
            </h2>
          </div>
          <p className="text-xs text-slate-500">
            คำนวณยอดต่อดอกรายวัน ดอกเบี้ยคงที่ หรือลดต้นลดดอก พร้อมปฏิทินคำนวณวันครบกำหนดสำหรับเจ้าหน้าที่
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-2">
            <UserCheck className="w-4 h-4 text-slate-400 shrink-0" />
            <select
              value={selectedDebtorId}
              onChange={(e) => handleSelectDebtor(e.target.value)}
              aria-label="ดึงข้อมูลลูกหนี้มาคำนวณ"
              className="px-3 py-2 text-xs font-medium bg-slate-50 border border-slate-200 rounded-lg text-slate-800 max-w-[240px]"
            >
              <option value="">-- ดึงข้อมูลจากคำร้องลูกหนี้ (ไม่บังคับ) --</option>
              {debtors.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.fullName} ({formatCurrencyTHB(d.approvedAmount > 0 ? d.approvedAmount : d.requestedAmount)})
                </option>
              ))}
            </select>
          </div>

          {selectedDebtor && (
            <button
              type="button"
              onClick={() => onOpenDebtor(selectedDebtor.id)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-teal-50 text-teal-800 border border-teal-200 rounded-lg hover:bg-teal-100 transition-colors cursor-pointer"
            >
              <span>เปิดหน้าอนุมัติลูกหนี้</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
          )}

          <button
            type="button"
            onClick={handleReset}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-600 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>ล้างค่า</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Calculator Inputs */}
        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-5 space-y-5">
          {/* Calculation Mode Switch */}
          <div className="space-y-2">
            <label className="block text-xs font-semibold text-slate-700">
              รูปแบบการคิดอัตราดอกเบี้ย
            </label>
            <div className="grid grid-cols-3 gap-1.5 p-1 bg-slate-100 rounded-lg">
              {(
                [
                  ['cycle', 'ต่อดอกรายวัน'],
                  ['flat', 'รายเดือนคงที่'],
                  ['reducing', 'ลดต้นลดดอก'],
                ] as const
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => handleMethodSwitch(mode)}
                  className={`py-2 px-2 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                    calcMethod === mode
                      ? 'bg-slate-900 text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Principal Input */}
          <div className="space-y-2">
            <label className="block text-xs font-semibold text-slate-700">
              วงเงินต้น / ยอดปล่อยกู้ (บาท)
            </label>
            <input
              type="number"
              min={1}
              max={100000000}
              step="100"
              value={principalInput}
              onChange={(e) => setPrincipalInput(e.target.value)}
              className="w-full px-3.5 py-2.5 text-base font-mono font-semibold tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-700"
            />
            <div className="flex flex-wrap gap-1.5">
              {AMOUNT_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setPrincipalInput(String(preset))}
                  className={`px-2.5 py-1 text-xs font-mono tabular-nums rounded-md border transition-colors cursor-pointer ${
                    Number(principalInput) === preset
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {preset.toLocaleString('th-TH')}
                </button>
              ))}
            </div>
          </div>

          {/* Calendar Date Pickers */}
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-800">
              <span className="flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-teal-700" />
                <span>ปฏิทินคำนวณวันของยอดกู้</span>
              </span>
              {calculatedDaySpan !== null && (
                <span
                  className={`font-mono tabular-nums ${
                    calculatedDaySpan < 1 ? 'text-rose-700' : 'text-teal-800'
                  }`}
                >
                  {calculatedDaySpan >= 1
                    ? `ระยะเวลา ${calculatedDaySpan} วัน`
                    : 'วันที่ครบกำหนดต้องอยู่หลังวันที่กู้'}
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  วันที่เริ่มกู้ (คำนวณตั้งแต่วันที่)
                </label>
                <input
                  type="date"
                  value={loanDate}
                  onChange={(e) => handleLoanDateChange(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700"
                />
                <div className="text-[11px] text-slate-500 mt-1">
                  {formatDateLongTH(loanDate)}
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  {calcMethod === 'cycle'
                    ? 'วันที่ครบกำหนด / คำนวณวัน'
                    : 'วันที่ครบกำหนดชำระงวดแรก'}
                </label>
                <input
                  type="date"
                  value={calcTargetDate}
                  min={loanDate || undefined}
                  onChange={(e) => handleCalcTargetDateChange(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700"
                />
                <div className="text-[11px] text-slate-500 mt-1">
                  {formatDateLongTH(calcTargetDate)}
                </div>
              </div>
            </div>
          </div>

          {/* Interest Rate & Cycle/Term */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <label className="block text-xs font-semibold text-slate-700">
                {calcMethod === 'cycle'
                  ? 'อัตราดอกเบี้ยต่อรอบ (%)'
                  : 'อัตราดอกเบี้ยต่อเดือน (%)'}
              </label>
              <input
                type="number"
                min={0}
                max={100}
                step="0.5"
                value={calcInterestRate}
                onChange={(e) => setCalcInterestRate(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm font-mono font-semibold tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700"
              />
              <div className="flex flex-wrap gap-1.5">
                {(calcMethod === 'cycle' ? [10, 15, 20, 25, 30] : [1, 1.5, 2, 3, 5]).map(
                  (rate) => (
                    <button
                      key={rate}
                      type="button"
                      onClick={() => setCalcInterestRate(String(rate))}
                      className={`px-2 py-1 text-[11px] font-mono tabular-nums rounded border cursor-pointer ${
                        Number(calcInterestRate) === rate
                          ? 'bg-teal-700 text-white border-teal-700'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {rate}%
                    </button>
                  )
                )}
              </div>
            </div>

            {calcMethod === 'cycle' ? (
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-slate-700">
                  ระยะเวลาต่อรอบ (วัน)
                </label>
                <input
                  type="number"
                  min={1}
                  max={365}
                  value={cycleDays}
                  onChange={(e) => handleCycleDaysChange(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm font-mono font-semibold tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700"
                />
                <div className="flex flex-wrap gap-1.5">
                  {DAY_CYCLE_PRESETS.map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => handleCycleDaysChange(String(d))}
                      className={`px-2 py-1 text-[11px] font-mono tabular-nums rounded border cursor-pointer ${
                        Number(cycleDays) === d
                          ? 'bg-teal-700 text-white border-teal-700'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {d} วัน
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-slate-700">
                  จำนวนงวดผ่อนชำระ (เดือน)
                </label>
                <input
                  type="number"
                  min={1}
                  max={120}
                  value={termMonths}
                  onChange={(e) => setTermMonths(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm font-mono font-semibold tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700"
                />
                <div className="flex flex-wrap gap-1.5">
                  {TERM_PRESETS.map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setTermMonths(String(m))}
                      className={`px-2 py-1 text-[11px] font-mono tabular-nums rounded border cursor-pointer ${
                        Number(termMonths) === m
                          ? 'bg-teal-700 text-white border-teal-700'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {m} ด.
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right: Results & Dated Schedule */}
        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-5 space-y-5">
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="flex items-baseline justify-between gap-2 pb-3 border-b border-slate-200">
              <span className="text-xs font-medium text-slate-600">
                {calcMethod === 'cycle'
                  ? `ยอดต่อดอกเบี้ยต่อรอบ (${loanCalculation.validDays} วัน)`
                  : 'ค่างวดผ่อนชำระโดยประมาณ / เดือน'}
              </span>
              <span className="text-2xl font-bold font-mono tabular-nums text-teal-800">
                {formatCurrencyTHB(loanCalculation.primaryAmount)}
              </span>
            </div>

            <dl className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <dt className="text-slate-500">เงินต้น</dt>
                <dd className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
                  {formatCurrencyTHB(Number(principalInput) || 0)}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">
                  {calcMethod === 'cycle' ? 'ดอกเบี้ยเฉลี่ยต่อวัน' : 'ดอกเบี้ยรวมตลอดสัญญา'}
                </dt>
                <dd className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
                  {calcMethod === 'cycle'
                    ? `${loanCalculation.dailyAverageInterest.toLocaleString('th-TH')} บ./วัน`
                    : formatCurrencyTHB(loanCalculation.totalInterest)}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">
                  {calcMethod === 'cycle' ? 'ยอดปิดบัญชี (ต้น + ดอก 1 รอบ)' : 'ยอดชำระรวมทั้งหมด'}
                </dt>
                <dd className="font-mono tabular-nums font-semibold text-emerald-700 mt-0.5">
                  {formatCurrencyTHB(loanCalculation.totalPayable)}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">
                  {calcMethod === 'cycle' ? 'ครบกำหนดรอบแรก' : 'วันครบกำหนดงวดแรก'}
                </dt>
                <dd className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
                  {formatDateISO(loanCalculation.firstDueDate)}
                </dd>
              </div>
            </dl>
          </div>

          {/* Expandable Dated Schedule */}
          {(loanCalculation.cycleRows.length > 0 ||
            loanCalculation.schedule.length > 0) && (
            <div>
              <button
                type="button"
                onClick={() => setShowSchedule((prev) => !prev)}
                className="w-full py-2 text-xs font-medium text-teal-700 hover:text-teal-900 flex items-center justify-between border-b border-slate-200 cursor-pointer"
              >
                <span>
                  {calcMethod === 'cycle'
                    ? `ตารางจำลองรอบต่อดอกตามปฏิทิน (ทุก ${loanCalculation.validDays} วัน)`
                    : `ตารางกำหนดผ่อนชำระรายงวด (${loanCalculation.schedule.length} งวด)`}
                </span>
                {showSchedule ? (
                  <ChevronUp className="w-4 h-4" />
                ) : (
                  <ChevronDown className="w-4 h-4" />
                )}
              </button>

              {showSchedule && calcMethod === 'cycle' && (
                <div className="mt-3 border border-slate-200 rounded-lg overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                      <tr>
                        <th className="py-2 px-3">รอบ</th>
                        <th className="py-2 px-3">วันที่ครบกำหนด</th>
                        <th className="py-2 px-3 text-right">ต่อดอก</th>
                        <th className="py-2 px-3 text-right">ดอกสะสม</th>
                        <th className="py-2 px-3 text-right">ยอดปิด</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                      {loanCalculation.cycleRows.map((row) => (
                        <tr key={row.cycle} className="hover:bg-slate-50/70">
                          <td className="py-2 px-3 text-slate-600">{row.cycle}</td>
                          <td className="py-2 px-3 text-slate-800 font-sans whitespace-nowrap">
                            {formatDateISO(row.dueDate)}{' '}
                            <span className="text-slate-400 font-mono">
                              ({row.dayCount}ว)
                            </span>
                          </td>
                          <td className="py-2 px-3 text-right font-medium text-teal-700">
                            {row.rolloverFee.toLocaleString('th-TH')}
                          </td>
                          <td className="py-2 px-3 text-right text-slate-600">
                            {row.cumulativeInterest.toLocaleString('th-TH')}
                          </td>
                          <td className="py-2 px-3 text-right font-semibold text-slate-900">
                            {row.closeAmount.toLocaleString('th-TH')}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {showSchedule && calcMethod !== 'cycle' && (
                <div className="mt-3 border border-slate-200 rounded-lg overflow-hidden max-h-72 overflow-y-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="sticky top-0 bg-slate-50 text-slate-600 border-b border-slate-200">
                      <tr>
                        <th className="py-2 px-3">งวด</th>
                        <th className="py-2 px-3">วันครบกำหนด</th>
                        <th className="py-2 px-3 text-right">ค่างวด</th>
                        <th className="py-2 px-3 text-right">ดอกเบี้ย</th>
                        <th className="py-2 px-3 text-right">คงเหลือ</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                      {loanCalculation.schedule.map((row) => (
                        <tr key={row.month} className="hover:bg-slate-50/70">
                          <td className="py-2 px-3 text-slate-600">{row.month}</td>
                          <td className="py-2 px-3 text-slate-800 font-sans whitespace-nowrap">
                            {formatDateISO(row.dueDate)}
                          </td>
                          <td className="py-2 px-3 text-right font-semibold text-slate-900">
                            {row.payment.toLocaleString('th-TH')}
                          </td>
                          <td className="py-2 px-3 text-right text-slate-500">
                            {row.interestPart.toLocaleString('th-TH')}
                          </td>
                          <td className="py-2 px-3 text-right text-slate-700">
                            {row.balance.toLocaleString('th-TH')}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
