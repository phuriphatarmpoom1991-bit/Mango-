import React, { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { BarChart3, TrendingUp } from 'lucide-react';
import { ApprovalStatus, DebtorRecord } from '../types';
import { formatCurrencyTHB } from '../utils/formatters';

interface MonthlyLoanChartProps {
  debtors: DebtorRecord[];
  loading?: boolean;
}

interface MonthlyBucket {
  monthKey: string;
  monthLabel: string;
  requestedTotal: number;
  approvedTotal: number;
  paidTotal: number;
  applicationCount: number;
  approvedCount: number;
}

function formatThaiShortMonth(year: number, monthIndex: number): string {
  const d = new Date(year, monthIndex, 1);
  return new Intl.DateTimeFormat('th-TH', {
    month: 'short',
    year: '2-digit',
  }).format(d);
}

function formatAxisCurrency(value: number): string {
  if (value === 0) return '0';
  if (value >= 1_000_000) {
    return `${(value / 1_000_000).toFixed(value % 1_000_000 === 0 ? 0 : 1)}M`;
  }
  if (value >= 1_000) {
    return `${Math.round(value / 1_000)}k`;
  }
  return String(value);
}

interface ChartTooltipProps {
  active?: boolean;
  payload?: Array<{
    payload?: MonthlyBucket;
  }>;
}

function CustomMonthlyTooltip({ active, payload }: ChartTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const item = payload[0]?.payload;
  if (!item) return null;

  return (
    <div className="bg-white border border-slate-200 rounded-xl shadow-lg px-3.5 py-3 text-xs space-y-2 min-w-[210px]">
      <div className="flex items-center justify-between gap-4 border-b border-slate-100 pb-1.5">
        <span className="font-semibold text-slate-900">{item.monthLabel}</span>
        <span className="text-slate-500 font-mono tabular-nums">
          {item.applicationCount} คำขอ (อนุมัติ {item.approvedCount})
        </span>
      </div>

      <div className="space-y-1">
        <div className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5 text-slate-600">
            <span className="w-2 h-2 rounded-sm bg-slate-400 inline-block" />
            <span>ยอดขอกู้รวม</span>
          </span>
          <span className="font-mono tabular-nums font-semibold text-slate-800">
            {formatCurrencyTHB(item.requestedTotal)}
          </span>
        </div>

        <div className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5 text-slate-600">
            <span className="w-2 h-2 rounded-sm bg-teal-700 inline-block" />
            <span>ยอดอนุมัติปล่อยกู้</span>
          </span>
          <span className="font-mono tabular-nums font-semibold text-teal-800">
            {formatCurrencyTHB(item.approvedTotal)}
          </span>
        </div>

        <div className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5 text-slate-600">
            <span className="w-2 h-2 rounded-sm bg-emerald-600 inline-block" />
            <span>รับชำระคืนสะสม</span>
          </span>
          <span className="font-mono tabular-nums font-semibold text-emerald-700">
            {formatCurrencyTHB(item.paidTotal)}
          </span>
        </div>
      </div>
    </div>
  );
}

export function MonthlyLoanChart({ debtors, loading = false }: MonthlyLoanChartProps) {
  const [rangeMonths, setRangeMonths] = useState<6 | 12>(6);
  const [chartType, setChartType] = useState<'bar' | 'area'>('bar');

  const { monthlyData, periodTotals } = useMemo(() => {
    const now = new Date();
    let anchorYear = now.getFullYear();
    let anchorMonth = now.getMonth();

    const byKey = new Map<string, MonthlyBucket>();

    debtors.forEach((d) => {
      const dt = d.createdAt ? d.createdAt.toDate() : null;
      if (!dt || Number.isNaN(dt.getTime())) return;

      const y = dt.getFullYear();
      const m = dt.getMonth();
      if (y > anchorYear || (y === anchorYear && m > anchorMonth)) {
        anchorYear = y;
        anchorMonth = m;
      }

      const key = `${y}-${String(m + 1).padStart(2, '0')}`;
      const current = byKey.get(key) ?? {
        monthKey: key,
        monthLabel: formatThaiShortMonth(y, m),
        requestedTotal: 0,
        approvedTotal: 0,
        paidTotal: 0,
        applicationCount: 0,
        approvedCount: 0,
      };

      current.requestedTotal += Number(d.requestedAmount) || 0;
      current.applicationCount += 1;

      if (d.approvalStatus === ApprovalStatus.APPROVED) {
        current.approvedTotal += Number(d.approvedAmount) || 0;
        current.paidTotal += Number(d.totalPaid) || 0;
        current.approvedCount += 1;
      }

      byKey.set(key, current);
    });

    const buckets: MonthlyBucket[] = [];
    for (let offset = rangeMonths - 1; offset >= 0; offset -= 1) {
      const slotDate = new Date(anchorYear, anchorMonth - offset, 1);
      const y = slotDate.getFullYear();
      const m = slotDate.getMonth();
      const key = `${y}-${String(m + 1).padStart(2, '0')}`;
      const existing = byKey.get(key);
      buckets.push(
        existing ?? {
          monthKey: key,
          monthLabel: formatThaiShortMonth(y, m),
          requestedTotal: 0,
          approvedTotal: 0,
          paidTotal: 0,
          applicationCount: 0,
          approvedCount: 0,
        }
      );
    }

    const totals = buckets.reduce(
      (acc, b) => {
        acc.requested += b.requestedTotal;
        acc.approved += b.approvedTotal;
        acc.paid += b.paidTotal;
        acc.count += b.applicationCount;
        return acc;
      },
      { requested: 0, approved: 0, paid: 0, count: 0 }
    );

    return { monthlyData: buckets, periodTotals: totals };
  }, [debtors, rangeMonths]);

  return (
    <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-100 pb-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-teal-700" />
            <h2 className="text-base font-semibold text-slate-900">
              กราฟสรุปยอดสินเชื่อรายเดือน
            </h2>
          </div>
          <p className="text-xs text-slate-500">
            เปรียบเทียบแนวโน้มยอดขอกู้ ยอดอนุมัติปล่อยกู้ และยอดรับชำระคืนสะสมย้อนหลัง {rangeMonths} เดือน
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => setRangeMonths(6)}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                rangeMonths === 6
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              6 เดือน
            </button>
            <button
              type="button"
              onClick={() => setRangeMonths(12)}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                rangeMonths === 12
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              12 เดือน
            </button>
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => setChartType('bar')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                chartType === 'bar'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5" />
              <span>กราฟแท่ง</span>
            </button>
            <button
              type="button"
              onClick={() => setChartType('area')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                chartType === 'area'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <TrendingUp className="w-3.5 h-3.5" />
              <span>แนวโน้มเส้น</span>
            </button>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-4 text-xs">
        <div className="flex flex-wrap items-center gap-5">
          <div className="flex items-center gap-2 text-slate-600">
            <span className="w-2.5 h-2.5 rounded-sm bg-slate-400 inline-block" />
            <span>ยอดขอกู้:</span>
            <strong className="font-mono tabular-nums text-slate-900">
              {formatCurrencyTHB(periodTotals.requested)}
            </strong>
          </div>
          <div className="flex items-center gap-2 text-slate-600">
            <span className="w-2.5 h-2.5 rounded-sm bg-teal-700 inline-block" />
            <span>ยอดอนุมัติ:</span>
            <strong className="font-mono tabular-nums text-teal-800">
              {formatCurrencyTHB(periodTotals.approved)}
            </strong>
          </div>
          <div className="flex items-center gap-2 text-slate-600">
            <span className="w-2.5 h-2.5 rounded-sm bg-emerald-600 inline-block" />
            <span>รับชำระคืน:</span>
            <strong className="font-mono tabular-nums text-emerald-700">
              {formatCurrencyTHB(periodTotals.paid)}
            </strong>
          </div>
        </div>

        <div className="text-slate-500 font-mono tabular-nums">
          รวม {periodTotals.count} คำขอในช่วง {rangeMonths} เดือน
        </div>
      </div>

      {loading ? (
        <div className="h-[280px] bg-slate-50 rounded-lg animate-pulse" />
      ) : debtors.length === 0 ? (
        <div className="h-[240px] flex flex-col items-center justify-center text-center bg-slate-50/70 border border-dashed border-slate-200 rounded-xl px-6">
          <p className="text-sm font-medium text-slate-700">
            ยังไม่มีข้อมูลสินเชื่อสำหรับแสดงกราฟรายเดือน
          </p>
          <p className="text-xs text-slate-500 mt-1">
            เมื่อลูกค้าส่งคำขอสินเชื่อและมีการอนุมัติ ระบบจะสรุปแนวโน้มรายเดือนโดยอัตโนมัติ
          </p>
        </div>
      ) : (
        <div className="w-full h-[280px]">
          <ResponsiveContainer width="100%" height="100%" minWidth={0}>
            {chartType === 'bar' ? (
              <BarChart
                data={monthlyData}
                margin={{ top: 8, right: 12, left: 0, bottom: 0 }}
                barGap={4}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis
                  dataKey="monthLabel"
                  tick={{ fill: '#64748B', fontSize: 12 }}
                  axisLine={{ stroke: '#CBD5E1' }}
                  tickLine={false}
                />
                <YAxis
                  tickFormatter={formatAxisCurrency}
                  tick={{ fill: '#64748B', fontSize: 12 }}
                  axisLine={false}
                  tickLine={false}
                  width={52}
                />
                <Tooltip
                  cursor={{ fill: '#F1F5F9' }}
                  content={<CustomMonthlyTooltip />}
                />
                <Bar
                  dataKey="requestedTotal"
                  name="ยอดขอกู้"
                  fill="#94A3B8"
                  radius={[4, 4, 0, 0]}
                  maxBarSize={28}
                />
                <Bar
                  dataKey="approvedTotal"
                  name="ยอดอนุมัติ"
                  fill="#0F766E"
                  radius={[4, 4, 0, 0]}
                  maxBarSize={28}
                />
                <Bar
                  dataKey="paidTotal"
                  name="รับชำระคืน"
                  fill="#16A34A"
                  radius={[4, 4, 0, 0]}
                  maxBarSize={28}
                />
              </BarChart>
            ) : (
              <AreaChart
                data={monthlyData}
                margin={{ top: 8, right: 12, left: 0, bottom: 0 }}
              >
                <defs>
                  <linearGradient id="gradApproved" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#0F766E" stopOpacity={0.22} />
                    <stop offset="95%" stopColor="#0F766E" stopOpacity={0.02} />
                  </linearGradient>
                  <linearGradient id="gradPaid" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#16A34A" stopOpacity={0.2} />
                    <stop offset="95%" stopColor="#16A34A" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis
                  dataKey="monthLabel"
                  tick={{ fill: '#64748B', fontSize: 12 }}
                  axisLine={{ stroke: '#CBD5E1' }}
                  tickLine={false}
                />
                <YAxis
                  tickFormatter={formatAxisCurrency}
                  tick={{ fill: '#64748B', fontSize: 12 }}
                  axisLine={false}
                  tickLine={false}
                  width={52}
                />
                <Tooltip content={<CustomMonthlyTooltip />} />
                <Area
                  type="monotone"
                  dataKey="requestedTotal"
                  name="ยอดขอกู้"
                  stroke="#94A3B8"
                  strokeWidth={2}
                  fill="none"
                  dot={{ r: 3, fill: '#94A3B8' }}
                  activeDot={{ r: 5 }}
                />
                <Area
                  type="monotone"
                  dataKey="approvedTotal"
                  name="ยอดอนุมัติ"
                  stroke="#0F766E"
                  strokeWidth={2.5}
                  fill="url(#gradApproved)"
                  dot={{ r: 3.5, fill: '#0F766E' }}
                  activeDot={{ r: 5.5 }}
                />
                <Area
                  type="monotone"
                  dataKey="paidTotal"
                  name="รับชำระคืน"
                  stroke="#16A34A"
                  strokeWidth={2}
                  fill="url(#gradPaid)"
                  dot={{ r: 3, fill: '#16A34A' }}
                  activeDot={{ r: 5 }}
                />
              </AreaChart>
            )}
          </ResponsiveContainer>
        </div>
      )}
    </section>
  );
}
