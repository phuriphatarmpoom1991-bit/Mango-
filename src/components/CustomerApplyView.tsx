import React, { useState } from 'react';
import type { User } from 'firebase/auth';
import {
  ArrowLeft,
  FileText,
  LayoutDashboard,
  LogOut,
} from 'lucide-react';
import { CustomerDashboard } from './CustomerDashboard';
import { CustomerLoanForm } from './CustomerLoanForm';

interface CustomerApplyViewProps {
  user: User | null;
  authReady: boolean;
  canSeeBackofficeMenu: boolean;
  onAuthAction: () => void;
  onReturnToBackoffice?: () => void;
}

type CustomerPortalTab = 'form' | 'dashboard';

/**
 * Dedicated standalone Customer Portal (/apply and public root).
 * Provides two clear customer views:
 *   1. แบบฟอร์มขอสินเชื่อ (Credit Application Form)
 *   2. แดชบอร์ดของฉัน (Customer Personal Dashboard)
 * Back-office management menus are never rendered for guests or non-admin customers.
 */
export function CustomerApplyView({
  user,
  authReady,
  canSeeBackofficeMenu,
  onAuthAction,
  onReturnToBackoffice,
}: CustomerApplyViewProps) {
  const [portalTab, setPortalTab] = useState<CustomerPortalTab>('form');

  const scrollToSection = (sectionId: string) => {
    if (portalTab !== 'form') {
      setPortalTab('form');
      window.setTimeout(() => {
        const el = document.getElementById(sectionId);
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 60);
      return;
    }
    const el = document.getElementById(sectionId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <div className="min-h-screen flex flex-col text-slate-900">
      <header className="bg-white/95 backdrop-blur-sm border-b border-slate-200 sticky top-0 z-40">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
          <a
            href="#customer-form-top"
            onClick={(e) => {
              e.preventDefault();
              setPortalTab('form');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            ThaiLend Ledger
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
            <button
              type="button"
              onClick={() => {
                setPortalTab('form');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                portalTab === 'form'
                  ? 'border-emerald-600 text-emerald-800 font-semibold'
                  : 'border-transparent hover:text-slate-900'
              }`}
            >
              แบบฟอร์มขอสินเชื่อ
            </button>
            <button
              type="button"
              onClick={() => {
                setPortalTab('dashboard');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                portalTab === 'dashboard'
                  ? 'border-blue-600 text-blue-800 font-semibold'
                  : 'border-transparent hover:text-slate-900'
              }`}
            >
              แดชบอร์ดของฉัน
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('section-documents')}
              className="py-1 border-b-2 border-transparent hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              อัพโหลดเอกสาร
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('section-address')}
              className="py-1 border-b-2 border-transparent hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              พิกัด GPS
            </button>
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            {canSeeBackofficeMenu && onReturnToBackoffice && (
              <button
                type="button"
                onClick={onReturnToBackoffice}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-indigo-600 rounded-lg hover:bg-indigo-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>กลับระบบหลังบ้าน</span>
              </button>
            )}

            {!authReady ? (
              <span className="text-xs text-slate-400 whitespace-nowrap">
                กำลังตรวจสอบ...
              </span>
            ) : user ? (
              <button
                type="button"
                onClick={onAuthAction}
                className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span className="max-w-[140px] truncate">{user.email}</span>
                <LogOut className="w-3.5 h-3.5" />
              </button>
            ) : (
              <button
                type="button"
                onClick={onAuthAction}
                className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                เข้าสู่ระบบ Google
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Clear, Colorful Customer Portal Mode Switcher */}
      <div className="max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-8 pt-6">
        <div className="bg-white/95 backdrop-blur-[2px] border border-slate-200 rounded-2xl p-2 grid grid-cols-2 gap-2 shadow-xs">
          <button
            type="button"
            onClick={() => setPortalTab('form')}
            className={`flex items-center justify-center gap-2 py-3 px-4 rounded-xl text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              portalTab === 'form'
                ? 'bg-emerald-600 text-white shadow-xs'
                : 'bg-emerald-50/70 text-emerald-900 hover:bg-emerald-100'
            }`}
          >
            <FileText className="w-4 h-4 shrink-0" />
            <span>แบบฟอร์มยื่นขอสินเชื่อ</span>
          </button>
          <button
            type="button"
            onClick={() => setPortalTab('dashboard')}
            className={`flex items-center justify-center gap-2 py-3 px-4 rounded-xl text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              portalTab === 'dashboard'
                ? 'bg-blue-600 text-white shadow-xs'
                : 'bg-blue-50/70 text-blue-900 hover:bg-blue-100'
            }`}
          >
            <LayoutDashboard className="w-4 h-4 shrink-0" />
            <span>แดชบอร์ดของฉัน</span>
          </button>
        </div>
      </div>

      <main id="customer-form-top" className="flex-1">
        {portalTab === 'dashboard' ? (
          <CustomerDashboard
            user={user}
            onAuthAction={onAuthAction}
            onGoToForm={() => {
              setPortalTab('form');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          />
        ) : (
          <CustomerLoanForm
            user={user}
            isOwner={canSeeBackofficeMenu}
            onOpenCustomerDashboard={() => {
              setPortalTab('dashboard');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onSuccessSwitchToDashboard={
              canSeeBackofficeMenu ? onReturnToBackoffice : undefined
            }
          />
        )}
      </main>

      <footer className="border-t border-slate-200 bg-white/92 backdrop-blur-sm mt-12">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-5 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500">
          <span>
            ThaiLend Ledger · ระบบคำร้องขอสินเชื่อและแดชบอร์ดลูกค้าออนไลน์
          </span>
          <span>
            ข้อมูลส่วนบุคคลและเอกสารของคุณถูกจัดเก็บและป้องกันสิทธิ์เฉพาะบัญชีของคุณเท่านั้น
          </span>
        </div>
      </footer>
    </div>
  );
}
