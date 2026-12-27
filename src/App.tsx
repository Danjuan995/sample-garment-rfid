import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Search,
  Radio,
  Tag,
  ClipboardCheck,
  Settings,
  RefreshCw,
  User,
  Shirt,
  Cloud
} from 'lucide-react';
import type { BootstrapData } from './types';
import { api } from './api';
import { SearchView } from './components/SearchView';
import { ScanView } from './components/ScanView';
import { BindView } from './components/BindView';
import { PicklistView } from './components/PicklistView';
const SettingsView = React.lazy(() => import('./components/SettingsView').then(m => ({ default: m.SettingsView })));

type TabKey = 'search' | 'scan' | 'bind' | 'picklist' | 'settings';

export default function App() {
  const [tab, setTab] = useState<TabKey>('search');
  const [data, setData] = useState<BootstrapData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [operator, setOperator] = useState(() => localStorage.getItem('rfid_operator') || '小雨');
  const [prefillEpc, setPrefillEpc] = useState<string | undefined>(undefined);
  const [prefillStyleNo, setPrefillStyleNo] = useState<string | undefined>(undefined);
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);

  const requestId = useRef(0);
  const toastTimer = useRef<ReturnType<typeof setTimeout>>();

  const showToast = useCallback((msg: string, type: 'success' | 'error' = 'success') => {
    setToast({ msg, type });
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 3400);
  }, []);

  const loadData = useCallback(
    async (quiet = false) => {
      const id = ++requestId.current;
      if (!quiet) setRefreshing(true);
      try {
        const res = await api.bootstrap();
        if (id === requestId.current) setData(res);
      } catch (err) {
        if (id === requestId.current) showToast(err instanceof Error ? err.message : '加载云端数据失败', 'error');
      } finally {
        if (id === requestId.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [showToast]
  );

  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    async function poll(quiet = true) {
      await loadData(quiet);
      if (!stopped) timer = setTimeout(poll, 20000);
    }
    void poll(false);
    return () => {
      stopped = true;
      requestId.current++;
      clearTimeout(timer);
      clearTimeout(toastTimer.current);
    };
  }, [loadData]);

  function handleOperatorChange(val: string) {
    setOperator(val);
    localStorage.setItem('rfid_operator', val);
  }

  function handleJumpBind(opts?: { epc?: string; styleNo?: string }) {
    if (opts?.epc) setPrefillEpc(opts.epc);
    if (opts?.styleNo) setPrefillStyleNo(opts.styleNo);
    setTab('bind');
  }

  const navItems: { key: TabKey; label: string; shortLabel: string; icon: React.ReactNode }[] = [
    { key: 'search', label: '查样衣看板', shortLabel: '查样衣', icon: <Search className="w-4 h-4" /> },
    { key: 'scan', label: 'C72 群扫刷新', shortLabel: 'C72群扫', icon: <Radio className="w-4 h-4" /> },
    { key: 'bind', label: '绑标 & 录款', shortLabel: '绑标录款', icon: <Tag className="w-4 h-4" /> },
    { key: 'picklist', label: '播前找衣清单', shortLabel: '找衣清单', icon: <ClipboardCheck className="w-4 h-4" /> },
    { key: 'settings', label: '扫码 & 设置', shortLabel: '设置', icon: <Settings className="w-4 h-4" /> }
  ];

  if (!loading && !data && !refreshing) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-3 text-sm text-slate-600">
        <p role="alert">连接样衣库失败，请检查网络后重试。</p>
        <button className="rounded-lg bg-slate-900 px-4 py-2 text-white" onClick={() => loadData()}>
          重新加载
        </button>
      </div>
    );
  }

  if (loading || !data) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-2 bg-slate-50 text-slate-500 text-sm">
        <RefreshCw className="w-5 h-5 animate-spin text-blue-600" />
        <span>正在连接云端样衣库...</span>
      </div>
    );
  }

  return (
    <div className="min-h-screen pb-20 md:pb-8">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200">
        <div className="max-w-6xl mx-auto px-3 sm:px-5 h-14 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0 shadow-sm">
              <Shirt className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h1 className="font-bold text-sm sm:text-base text-slate-900 truncate">
                {data.settings.studio_name}
              </h1>
              <div className="text-[11px] text-slate-400 hidden sm:flex items-center gap-1.5">
                <Cloud className="w-3 h-3 text-emerald-500" />
                <span>云端免登录实时同步 · 默认 140 码 · C72 隔空群扫 + OPS 选款</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="flex items-center gap-1.5 bg-slate-100 rounded-xl px-2.5 py-1.5">
              <User className="w-3.5 h-3.5 text-slate-500" />
              <input
                type="text"
                value={operator}
                onChange={(e) => handleOperatorChange(e.target.value)}
                title="当前操作人姓名（免登录，仅记入流转日志）"
                className="w-14 sm:w-20 bg-transparent text-xs font-medium text-slate-800 outline-none"
                placeholder="操作人"
              />
            </div>
            <button
              onClick={() => loadData()}
              disabled={refreshing}
              className="p-2 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50"
              title="手动刷新最新位置"
            >
              <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin text-blue-600' : ''}`} />
            </button>
          </div>
        </div>

        {/* Desktop Nav Tabs */}
        <div className="hidden md:block border-t border-slate-100 bg-white">
          <div className="max-w-6xl mx-auto px-5 flex items-center gap-1 py-1.5">
            {navItems.map((item) => {
              const active = tab === item.key;
              return (
                <button
                  key={item.key}
                  onClick={() => setTab(item.key)}
                  className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold transition ${
                    active
                      ? 'bg-slate-900 text-white shadow-sm'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  {item.icon}
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-6xl mx-auto px-3 sm:px-5 py-4">
        {tab === 'search' && (
          <SearchView
            data={data}
            operator={operator}
            onRefresh={() => loadData(true)}
            onToast={showToast}
            onJumpBind={handleJumpBind}
          />
        )}
        {tab === 'scan' && (
          <ScanView
            data={data}
            operator={operator}
            onRefresh={() => loadData(true)}
            onToast={showToast}
            onJumpBind={(epc) => handleJumpBind({ epc })}
          />
        )}
        {tab === 'bind' && (
          <BindView
            data={data}
            operator={operator}
            prefillEpc={prefillEpc}
            prefillStyleNo={prefillStyleNo}
            onClearPrefill={() => {
              setPrefillEpc(undefined);
              setPrefillStyleNo(undefined);
            }}
            onRefresh={() => loadData(true)}
            onToast={showToast}
          />
        )}
        {tab === 'picklist' && (
          <PicklistView
            data={data}
            operator={operator}
            onRefresh={() => loadData(true)}
            onToast={showToast}
            onJumpBindStyle={(styleNo) => handleJumpBind({ styleNo })}
          />
        )}
        {tab === 'settings' && (
          <React.Suspense fallback={<p role="status">正在加载设置…</p>}>
            <SettingsView data={data} onRefresh={() => loadData(true)} onToast={showToast} />
          </React.Suspense>
        )}
      </main>

      {/* Mobile / C72 Bottom Nav */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 z-30 bg-white border-t border-slate-200 px-1 py-1.5 flex items-center justify-around shadow-lg">
        {navItems.map((item) => {
          const active = tab === item.key;
          return (
            <button
              key={item.key}
              onClick={() => setTab(item.key)}
              className={`flex flex-col items-center gap-0.5 px-2 py-1 rounded-xl text-[11px] font-semibold transition ${
                active ? 'text-blue-600 bg-blue-50' : 'text-slate-500'
              }`}
            >
              {item.icon}
              <span>{item.shortLabel}</span>
            </button>
          );
        })}
      </nav>

      {/* Toast */}
      {toast && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-xl shadow-xl text-xs font-semibold text-white max-w-[92vw] text-center bg-slate-900 border border-slate-700">
          <span className={toast.type === 'error' ? 'text-rose-300' : 'text-emerald-300'}>
            {toast.type === 'error' ? '⚠ ' : '✓ '}
          </span>
          {toast.msg}
        </div>
      )}
    </div>
  );
}
