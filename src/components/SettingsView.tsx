import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  Cloud,
  Plus,
  Trash2,
  Download,
  History,
  RefreshCw,
  AlertTriangle,
  BookOpen,
  Copy,
  Check
} from 'lucide-react';
import type { BootstrapData, MovementLog } from '../types';
import { api } from '../api';
import { copyToClipboard, downloadCsv, formatDateTime, getLocStyle } from '../utils';

interface Props {
  data: BootstrapData;
  onRefresh: () => Promise<void>;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}

const COLOR_OPTIONS = [
  { value: 'blue', label: '蓝色' },
  { value: 'violet', label: '紫色' },
  { value: 'amber', label: '琥珀橙' },
  { value: 'cyan', label: '青蓝' },
  { value: 'indigo', label: '靛蓝' },
  { value: 'rose', label: '玫红' },
  { value: 'emerald', label: '翠绿' },
  { value: 'slate', label: '灰色' }
];

export const SettingsView: React.FC<Props> = ({ data, onRefresh, onToast }) => {
  const cloudUrl = `${window.location.origin}${window.location.pathname}`;
  const [qrSvg, setQrSvg] = useState('');
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [newLocName, setNewLocName] = useState('');
  const [newLocColor, setNewLocColor] = useState('blue');
  const [newLocTrackOverdue, setNewLocTrackOverdue] = useState(true);
  const [newLocUnavailable, setNewLocUnavailable] = useState(false);
  const [overdueHours, setOverdueHours] = useState(String(data.settings.overdue_hours));
  const [studioName, setStudioName] = useState(data.settings.studio_name);
  const [logs, setLogs] = useState<MovementLog[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    QRCode.toString(cloudUrl, {
      type: 'svg',
      margin: 1,
      width: 220,
      color: { dark: '#0f172a', light: '#ffffff' }
    })
      .then(svg => { if (!cancelled) setQrSvg(svg); })
      .catch(() => { if (!cancelled) setQrSvg(''); });
    return () => { cancelled = true; };
  }, [cloudUrl]);

  useEffect(() => {
    let cancelled = false;
    api.getLogs(undefined, 80)
      .then(r => { if (!cancelled) setLogs(r.logs); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [data.items.length]);

  async function handleCopyUrl() {
    if (await copyToClipboard(cloudUrl)) {
      setCopiedUrl(true);
      onToast('已复制系统网址，可直接发到直播间微信群！');
      setTimeout(() => setCopiedUrl(false), 1800);
    }
  }

  async function handleAddLocation() {
    if (!newLocName.trim()) return;
    setBusy(true);
    try {
      await api.addLocation(newLocName.trim(), newLocColor, newLocTrackOverdue, newLocUnavailable);
      setNewLocName('');
      await onRefresh();
      onToast('已新增区域');
    } catch (err) {
      onToast(err instanceof Error ? err.message : '添加失败', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteLocation(id: string, name: string) {
    if (!window.confirm(`确定删除区域「${name}」？`)) return;
    setBusy(true);
    try {
      await api.deleteLocation(id);
      await onRefresh();
      onToast(`已删除「${name}」`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : '删除失败', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveSettings() {
    setBusy(true);
    try {
      await api.updateSettings({
        overdue_hours: Number(overdueHours) || 24,
        studio_name: studioName.trim()
      });
      await onRefresh();
      onToast('系统设置已保存');
    } catch (err) {
      onToast(err instanceof Error ? err.message : '保存失败', 'error');
    } finally {
      setBusy(false);
    }
  }

  function handleExportBackup() {
    downloadCsv(
      `LENAKIDS样衣库备份_${new Date().toISOString().slice(0, 10)}.csv`,
      ['款号', '款名', '类型', '颜色', '尺码', '组成', '当前位置', 'EPC标签号', '来源', '最后经手人', '最后更新时间', '备注'],
      data.items.map((it) => [
        it.style_no,
        it.style_name,
        it.style_category,
        it.color,
        it.size,
        it.piece_type,
        it.location_name,
        it.epc || '',
        it.source === 'ops' ? 'OPS' : '手工',
        it.last_operator,
        formatDateTime(it.last_seen_at),
        it.note || ''
      ])
    );
    onToast('已导出完整样衣 CSV 备份');
  }

  async function handleClearDemo() {
    if (!window.confirm('确定清空当前所有样衣与流转记录（开始录入你们的真实样衣）？')) return;
    setBusy(true);
    try {
      await api.clearDemo();
      await onRefresh();
      setLogs([]);
      onToast('已清空所有样衣数据，可以开始录入真实样衣啦！');
    } catch (err) {
      onToast(err instanceof Error ? err.message : '清空失败', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function handleResetDemo() {
    if (!window.confirm('加载内置真实 OPS 演示数据（全部 140 码）会覆盖当前记录，确认继续？')) return;
    setBusy(true);
    try {
      await api.resetDemo();
      await onRefresh();
      const logRes = await api.getLogs(undefined, 80);
      setLogs(logRes.logs);
      onToast('已加载 140 码演示数据（含真实 OPS 款图）');
    } catch (err) {
      onToast(err instanceof Error ? err.message : '加载演示数据失败', 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      {/* Cloud QR Code + C72 Guide */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm flex flex-col sm:flex-row gap-4 items-center">
          <div className="shrink-0 bg-white p-2 rounded-xl border border-slate-200">
            {qrSvg ? (
              <div className="w-36 h-36 [&>svg]:w-full [&>svg]:h-full" dangerouslySetInnerHTML={{ __html: qrSvg }} />
            ) : (
              <div className="w-36 h-36 bg-slate-100 rounded-lg animate-pulse" />
            )}
          </div>
          <div className="space-y-2 text-center sm:text-left min-w-0 flex-1">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-full">
              <Cloud className="w-3.5 h-3.5" />
              云端实时同步 · 免登录 · 4G/5G/Wi-Fi 随时打开
            </div>
            <h3 className="font-bold text-slate-900">手机 / 成为 C72 扫码直接打开</h3>
            <p className="text-xs text-slate-500">
              不需要电脑开机，也不需要注册账号！发到团队群里，三个直播间、办公室仓库和 C72 手持机实时共用一套云端数据：
            </p>
            <div className="flex items-center gap-2 bg-slate-100 px-3 py-1.5 rounded-lg">
              <span className="font-mono text-xs font-bold text-slate-900 truncate flex-1">{cloudUrl}</span>
              <button
                onClick={handleCopyUrl}
                className="shrink-0 inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:underline"
              >
                {copiedUrl ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                复制
              </button>
            </div>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm space-y-2.5">
          <div className="font-bold text-slate-900 flex items-center gap-1.5">
            <BookOpen className="w-4 h-4 text-blue-600" />
            成为 C72 手持机 3 步快速接入指南
          </div>
          <ol className="text-xs text-slate-600 space-y-2 list-decimal list-inside leading-relaxed">
            <li>
              <strong className="text-slate-800">开启模拟键盘直扫：</strong>打开 C72 桌面的「<strong>键盘助手</strong>」，在「功能」里勾选 <strong>UHF</strong>，在「应用设置」里把后缀设为 <strong>回车 (Enter)</strong>。
            </li>
            <li>
              <strong className="text-slate-800">连扫刷新房间位置：</strong>在 C72 浏览器打开本云端网址 → 点「<strong>C72 群扫</strong>」→ 选当前直播间 → 扣住手柄扳机扫一排衣架 5 秒，点「一键更新」即同步给所有人。
            </li>
            <li>
              <strong className="text-slate-800">单件雷达“滴滴”寻衣：</strong>在「查样衣」或「找衣清单」点 <strong>复制 EPC</strong> → 打开 C72 里的「AppCenter / UHF」→ 切到<strong>雷达寻物</strong>粘贴 EPC，靠近衣架就会滴滴加速报警。
            </li>
          </ol>
        </div>
      </div>

      {/* Areas & General settings */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm space-y-3">
          <h3 className="font-bold text-slate-900 text-sm">样衣区域管理（共 {data.locations.length} 个区域）</h3>
          <div className="space-y-1.5">
            {data.locations.map((loc) => {
              const st = getLocStyle(loc.color);
              return (
                <div
                  key={loc.id}
                  className="flex items-center justify-between px-3 py-2 rounded-xl border border-slate-200 bg-slate-50/50"
                >
                  <div className="flex items-center gap-1.5 flex-wrap text-xs sm:text-sm">
                    <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${st.dot}`} />
                    <span className="font-medium text-slate-800">{loc.name}</span>
                    {loc.is_home && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700 font-medium">
                        主库区
                      </span>
                    )}
                    {loc.track_overdue && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 font-medium">
                        超时预警
                      </span>
                    )}
                    {loc.is_unavailable && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 font-medium">
                        不在现场
                      </span>
                    )}
                    <span className="text-xs text-slate-400">({data.stats.by_location[loc.id] || 0}件)</span>
                  </div>
                  {!loc.is_home && (
                    <button
                      disabled={busy}
                      onClick={() => handleDeleteLocation(loc.id, loc.name)}
                      className="p-1.5 text-slate-400 hover:text-red-600"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          <div className="pt-2 border-t border-slate-100 space-y-2">
            <div className="flex gap-2">
              <input
                type="text"
                value={newLocName}
                onChange={(e) => setNewLocName(e.target.value)}
                placeholder="新增区域（如：拍摄间 / 熨烫区）"
                className="flex-1 px-3 py-2 rounded-xl border border-slate-200 text-xs outline-none focus:border-blue-500"
              />
              <select
                value={newLocColor}
                onChange={(e) => setNewLocColor(e.target.value)}
                className="px-2.5 py-2 rounded-xl border border-slate-200 text-xs bg-white"
              >
                {COLOR_OPTIONS.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
              <button
                disabled={busy || !newLocName.trim()}
                onClick={handleAddLocation}
                className="px-3.5 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 disabled:opacity-50 inline-flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" />
                添加
              </button>
            </div>
            <div className="flex flex-wrap gap-4 text-xs text-slate-600">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={newLocTrackOverdue}
                  onChange={(e) => setNewLocTrackOverdue(e.target.checked)}
                />
                该区域超期未归时提醒
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={newLocUnavailable}
                  onChange={(e) => setNewLocUnavailable(e.target.checked)}
                />
                标记为“不在现场/不可取”（如外借/归档）
              </label>
            </div>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm space-y-3">
          <h3 className="font-bold text-slate-900 text-sm">预警参数与数据管理</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-500 mb-1">系统标题</label>
              <input
                type="text"
                value={studioName}
                onChange={(e) => setStudioName(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs outline-none"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">直播间/寄回超时提醒（小时）</label>
              <input
                type="number"
                min={1}
                max={720}
                value={overdueHours}
                onChange={(e) => setOverdueHours(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs outline-none"
              />
            </div>
          </div>
          <div className="flex flex-wrap gap-2 pt-1">
            <button
              disabled={busy}
              onClick={handleSaveSettings}
              className="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700"
            >
              保存设置
            </button>
            <button
              onClick={handleExportBackup}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Download className="w-3.5 h-3.5" />
              导出全部样衣 CSV
            </button>
          </div>

          <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-slate-500 flex items-center gap-1">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-500" />
              测试体验完后，可一键清空再录入你们的真实样衣
            </span>
            <div className="flex gap-2">
              <button
                disabled={busy}
                onClick={handleResetDemo}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-700 hover:bg-slate-50"
              >
                <RefreshCw className="w-3 h-3" />
                加载 140 码演示数据
              </button>
              <button
                disabled={busy}
                onClick={handleClearDemo}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-700 hover:bg-rose-100"
              >
                <Trash2 className="w-3 h-3" />
                清空所有数据
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Global Movement Logs */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="font-bold text-slate-900 text-sm flex items-center gap-1.5">
            <History className="w-4 h-4 text-slate-500" />
            全站最近流转记录（最近 {logs.length} 条）
          </h3>
          <span className="text-xs text-emerald-600 inline-flex items-center gap-1 font-medium">
            <Cloud className="w-3.5 h-3.5" />
            Supabase 云端实时持久化
          </span>
        </div>
        {logs.length === 0 ? (
          <div className="text-xs text-slate-400 py-4 text-center">暂无流转日志</div>
        ) : (
          <div className="max-h-72 overflow-y-auto divide-y divide-slate-100">
            {logs.map((log) => (
              <div key={log.id} className="py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-slate-400 font-mono shrink-0">{formatDateTime(log.created_at)}</span>
                  <span className="font-semibold text-slate-800">{log.item_label}</span>
                  <span className="text-slate-600">
                    {log.from_location ? `${log.from_location} → ` : ''}
                    <strong>{log.to_location}</strong>
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px]">
                    {log.action === 'rfid_scan'
                      ? 'C72群扫'
                      : log.action === 'manual_move'
                      ? '手动移房'
                      : log.action === 'recycle'
                      ? '回收解绑'
                      : '入库绑标'}
                  </span>
                  <span className="text-slate-500">{log.operator}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
