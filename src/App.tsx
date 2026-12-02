/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, {
  Component,
  ErrorInfo,
  ReactNode,
  useCallback,
  useEffect,
  useState,
} from 'react';
import { APIProvider } from '@vis.gl/react-google-maps';
import type { User } from 'firebase/auth';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import { LogOut, X } from 'lucide-react';
import { CustomerApplyView } from './components/CustomerApplyView';
import { OwnerDashboard } from './components/OwnerDashboard';
import { auth, signInWithGoogleSafe } from './firebase';
import {
  ADMIN_BACKOFFICE_PATH,
  CUSTOMER_APPLY_PATH,
  isBackofficePath,
  normalizePathname,
  resolveFilteredView,
  useSecurityFilter,
} from './utils/securityFilter';

class AppErrorBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error.message };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Application Error:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-lg w-full p-6 space-y-4">
            <h1 className="text-lg font-bold text-slate-900">
              เกิดข้อผิดพลาดในการเชื่อมต่อข้อมูล
            </h1>
            <p className="text-sm text-slate-600">
              กรุณารีเฟรชหน้าเว็บหรือตรวจสอบสิทธิ์การเข้าใช้งานบัญชี Google ของคุณ
            </p>
            <pre className="text-xs bg-slate-100 p-3 rounded-lg overflow-x-auto text-slate-700 font-mono">
              {this.state.message}
            </pre>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 bg-slate-900 text-white text-xs font-medium rounded-lg hover:bg-slate-800 cursor-pointer"
            >
              โหลดหน้าใหม่
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  const [pathname, setPathname] = useState<string>(() =>
    normalizePathname(window.location.pathname)
  );
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [quotaExceeded, setQuotaExceeded] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const mapsApiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';

  const navigate = useCallback((targetPath: string, replace = false) => {
    const nextPath = normalizePathname(targetPath);
    if (normalizePathname(window.location.pathname) !== nextPath) {
      if (replace) {
        window.history.replaceState(null, '', nextPath);
      } else {
        window.history.pushState(null, '', nextPath);
      }
    }
    setPathname(nextPath);
  }, []);

  useEffect(() => {
    const handlePopState = () => {
      setPathname(normalizePathname(window.location.pathname));
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setAuthReady(true);
      if (u) setAuthError(null);
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    const handleQuota = () => setQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', handleQuota);
    return () => window.removeEventListener('gmp-quota-exceeded', handleQuota);
  }, []);

  const security = useSecurityFilter(user, authReady);

  // Security Filter URL enforcement:
  // - Authenticated non-admin customers attempting to open /admin are immediately
  //   redirected to the isolated /apply customer view.
  // - Verified admins landing on root / are synced to /admin.
  useEffect(() => {
    if (security.checkingRole) return;
    if (security.role === 'customer' && isBackofficePath(pathname)) {
      navigate(CUSTOMER_APPLY_PATH, true);
    } else if (security.role === 'admin' && pathname === '/') {
      navigate(ADMIN_BACKOFFICE_PATH, true);
    }
  }, [security.checkingRole, security.role, pathname, navigate]);

  const activeView = resolveFilteredView(pathname, security);

  const handleAuthAction = async () => {
    setAuthError(null);
    if (user) {
      await signOut(auth);
      navigate(CUSTOMER_APPLY_PATH, true);
    } else {
      const result = await signInWithGoogleSafe();
      if (!result.user && result.errorMessage) {
        setAuthError(result.errorMessage);
      }
    }
  };

  return (
    <AppErrorBoundary>
      <APIProvider
        apiKey={mapsApiKey}
        libraries={['places', 'marker']}
        language="th"
        region="TH"
      >
        <div className="relative min-h-screen flex flex-col text-slate-900">
          <div aria-hidden="true" className="app-logo-backdrop" />
          <div className="relative z-10 min-h-screen flex flex-col">
          {quotaExceeded && (
            <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
              <span>
                Google Maps Platform quota reached. If you are the app owner, visit{' '}
                <a
                  href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline font-semibold text-amber-950 hover:text-amber-800"
                >
                  maps developer site
                </a>{' '}
                for instructions to update your account.
              </span>
            </div>
          )}

          {authError && (
            <div className="bg-rose-50 border-b border-rose-200 text-rose-900 px-4 py-2.5 text-xs flex items-center justify-center gap-3">
              <span>{authError}</span>
              <button
                type="button"
                onClick={() => setAuthError(null)}
                aria-label="ปิดการแจ้งเตือนเข้าสู่ระบบ"
                className="p-0.5 hover:opacity-75 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {activeView === 'customer-apply' ? (
            <CustomerApplyView
              user={user}
              authReady={!security.checkingRole}
              canSeeBackofficeMenu={security.canSeeBackofficeMenu}
              onAuthAction={() => void handleAuthAction()}
              onReturnToBackoffice={
                security.canAccessBackoffice
                  ? () => navigate(ADMIN_BACKOFFICE_PATH)
                  : undefined
              }
            />
          ) : (
            <div className="min-h-screen flex flex-col text-slate-900">
              <header className="bg-white/92 backdrop-blur-sm border-b border-slate-200 sticky top-0 z-40">
                <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
                  <a
                    href={ADMIN_BACKOFFICE_PATH}
                    onClick={(e) => {
                      e.preventDefault();
                      navigate(ADMIN_BACKOFFICE_PATH);
                    }}
                    className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
                  >
                    ThaiLend Ledger
                  </a>

                  {security.canSeeBackofficeMenu && (
                    <nav className="flex items-center gap-6 text-sm font-medium">
                      <button
                        type="button"
                        onClick={() => navigate(ADMIN_BACKOFFICE_PATH)}
                        className="py-1 border-b-2 border-teal-700 text-slate-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        แดชบอร์ดจัดการหลังบ้าน
                      </button>
                      <button
                        type="button"
                        onClick={() => navigate(CUSTOMER_APPLY_PATH)}
                        className="py-1 border-b-2 border-transparent text-slate-600 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        หน้าฟอร์มลูกค้า
                      </button>
                    </nav>
                  )}

                  <div className="flex items-center gap-3 shrink-0">
                    {security.checkingRole ? (
                      <span className="text-xs text-slate-400 whitespace-nowrap">
                        กำลังตรวจสอบสิทธิ์...
                      </span>
                    ) : user ? (
                      <button
                        type="button"
                        onClick={() => void handleAuthAction()}
                        className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <span className="max-w-[140px] truncate">{user.email}</span>
                        <LogOut className="w-3.5 h-3.5" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void handleAuthAction()}
                        className="px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        เข้าสู่ระบบผู้ดูแล
                      </button>
                    )}
                  </div>
                </div>
              </header>

              <div className="flex-1">
                <OwnerDashboard
                  user={user}
                  isOwner={security.canAccessBackoffice}
                  onGoToForm={() => navigate(CUSTOMER_APPLY_PATH)}
                />
              </div>
            </div>
          )}
          </div>
        </div>
      </APIProvider>
    </AppErrorBoundary>
  );
}
