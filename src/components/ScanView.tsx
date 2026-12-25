import React, { useMemo, useRef, useState } from 'react';
import {
  Radio,
  Upload,
  Volume2,
  VolumeX,
  CheckCircle2,
  AlertCircle,
  HelpCircle,
  Trash2,
  Play,
  ArrowRight
} from 'lucide-react';
import type { BootstrapData, ScanCommitResult } from '../types';
import { api } from '../api';
import { getLocStyle, parseEpcsFromText, playBeep } from '../utils';

interface Props {
  data: BootstrapData;
  operator: string;
  onRefresh: () => Promise<void>;
  onToast: (msg: string, type?: 'success' | 'error') => void;
  onJumpBind: (epc: string) => void;
}

export const ScanView: React.FC<Props> = ({ data, operator, onRefresh, onToast, onJumpBind }) => {
  const [targetLoc, setTargetLoc] = useState<string>(
    data.locations.find((l) => l.id === 'room_big')?.id || data.locations[1]?.id || 'main'
  );
  const [soundOn, setSoundOn] = useState(true);
  const [streamInput, setStreamInput] = useState('');
  const [scannedEpcs, setScannedEpcs] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [commitResult, setCommitResult] = useState<ScanCommitResult | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const itemByEpc = useMemo(() => {
    const m = new Map<string, (typeof data.items)[number]>();
    for (const it of data.items) {
      if (it.epc) m.set(it.epc.toUpperCase(), it);
    }
    return m;
  }, [data.items]);

  const targetLocName = data.locations.find((l) => l.id === targetLoc)?.name || targetLoc;

  function addEpcs(newEpcs: string[]) {
    if (newEpcs.length === 0) return;
    setScannedEpcs((prev) => {
      const set = new Set(prev);
      let added = 0;
      for (const e of newEpcs) {
        if (!set.has(e)) {
          set.add(e);
          added++;
        }
      }
      if (added > 0 && soundOn) {
        const hasKnown = newEpcs.some((e) => itemByEpc.has(e));
        playBeep(hasKnown ? 1050 : 520, 65);
      }
      return Array.from(set);
    });
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter' || e.key === 'Tab') {
      e.preventDefault();
      const parsed = parseEpcsFromText(streamInput);
      addEpcs(parsed);
      setStreamInput('');
    }
  }

  function handlePaste(e: React.ClipboardEvent<HTMLInputElement>) {
    const pasted = e.clipboardData.getData('text');
    const parsed = parseEpcsFromText(pasted);
    if (parsed.length > 1 || pasted.includes('\n')) {
      e.preventDefault();
      addEpcs(parsed);
      setStreamInput('');
      onToast(`已粘贴解析 ${parsed.length} 个 EPC 编码`);
    }
  }

  function handleFileImport(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result || '');
      const parsed = parseEpcsFromText(text);
      addEpcs(parsed);
      onToast(`从文件提取了 ${parsed.length} 个不重复 EPC 编码`);
    };
    reader.readAsText(file);
    e.target.value = '';
  }

  function handleSimulateDemoScan() {
    const sampleEpcs = data.items
      .filter((i) => i.epc)
      .slice(0, 4)
      .map((i) => i.epc as string);
    sampleEpcs.push('E2801170NEW998877665501');
    addEpcs(sampleEpcs);
    onToast(`模拟 C72 扫入 ${sampleEpcs.length} 个标签（含 1 个未建档新标）`);
  }

  async function handleCommit() {
    const extra = parseEpcsFromText(streamInput);
    const all = Array.from(new Set([...scannedEpcs, ...extra]));
    if (all.length === 0) {
      onToast('请先用 C72 扫入至少一个标签', 'error');
      return;
    }
    setSubmitting(true);
    try {
      const res = await api.commitScan(targetLoc, all, operator);
      setCommitResult(res);
      setScannedEpcs([]);
      setStreamInput('');
      await onRefresh();
      if (soundOn) playBeep(1320, 120);
      onToast(`已刷新 ${res.matched_count} 件样衣位置 →「${res.target_location}」`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : '提交失败', 'error');
    } finally {
      setSubmitting(false);
    }
  }

  const matchedPreview = scannedEpcs.filter((e) => itemByEpc.has(e));
  const unknownPreview = scannedEpcs.filter((e) => !itemByEpc.has(e));

  return (
    <div className="space-y-4">
      {/* Step 1: Select area */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-bold text-slate-900 text-base">第 1 步：选择当前正在扫描的直播间 / 仓库区域</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              扫完一整排后，所有识别到的样衣都会自动更新到你选中的区域并实时同步上云
            </p>
          </div>
          <button
            onClick={() => setSoundOn((v) => !v)}
            className="p-2 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50"
            title={soundOn ? '关闭提示音' : '开启提示音'}
          >
            {soundOn ? <Volume2 className="w-4 h-4 text-blue-600" /> : <VolumeX className="w-4 h-4" />}
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {data.locations.map((loc) => {
            const st = getLocStyle(loc.color);
            const active = targetLoc === loc.id;
            return (
              <button
                key={loc.id}
                onClick={() => {
                  setTargetLoc(loc.id);
                  inputRef.current?.focus();
                }}
                className={`py-2.5 px-3 rounded-xl border text-xs sm:text-sm font-semibold transition flex items-center justify-center gap-1.5 ${
                  active ? st.activeBtn : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                <span className={`w-2 h-2 rounded-full shrink-0 ${active ? 'bg-white' : st.dot}`} />
                <span className="truncate">{loc.name}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Step 2: C72 Trigger input */}
      <div className="bg-white rounded-2xl border border-blue-200 p-4 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="w-8 h-8 rounded-xl bg-blue-100 text-blue-700 flex items-center justify-center">
              <Radio className="w-4 h-4" />
            </span>
            <div>
              <h2 className="font-bold text-slate-900 text-base">第 2 步：扣住 C72 扳机扫一排衣架</h2>
              <p className="text-xs text-slate-500">
                支持 C72「键盘助手」连续直扫，也支持导入 C72 导出的 TXT / CSV 盘点文件
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer">
              <Upload className="w-3.5 h-3.5" />
              导入 TXT/CSV
              <input type="file" accept=".txt,.csv" onChange={handleFileImport} className="hidden" />
            </label>
            <button
              onClick={handleSimulateDemoScan}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-blue-200 bg-blue-50 text-xs font-medium text-blue-700 hover:bg-blue-100"
            >
              <Play className="w-3 h-3" />
              模拟扫入演示
            </button>
          </div>
        </div>

        <div className="flex gap-2">
          <input
            ref={inputRef}
            type="text"
            autoFocus
            value={streamInput}
            onChange={(e) => setStreamInput(e.target.value)}
            onKeyDown={handleKeyDown}
            onPaste={handlePaste}
            placeholder="光标保持在此处 → 扣住成为 C72 手柄扳机即可连扫入列（回车自动解析）..."
            className="flex-1 px-4 py-3.5 rounded-xl border-2 border-blue-400 bg-blue-50/30 focus:bg-white focus:border-blue-600 outline-none font-mono text-sm"
          />
          <button
            onClick={() => {
              const parsed = parseEpcsFromText(streamInput);
              addEpcs(parsed);
              setStreamInput('');
              inputRef.current?.focus();
            }}
            className="px-4 py-2 rounded-xl bg-slate-800 text-white text-sm font-medium hover:bg-slate-700 shrink-0"
          >
            加入
          </button>
        </div>

        {/* Live Scanned Queue */}
        {scannedEpcs.length > 0 && (
          <div className="space-y-3 pt-2">
            <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 rounded-xl px-3.5 py-2.5 border border-slate-200">
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <span className="font-bold text-slate-900">本次已扫：{scannedEpcs.length} 个标签</span>
                <span className="text-emerald-700 font-medium">已匹配样衣：{matchedPreview.length} 件</span>
                {unknownPreview.length > 0 && (
                  <span className="text-amber-700 font-medium">未建档新标：{unknownPreview.length} 个</span>
                )}
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setScannedEpcs([])}
                  className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-red-600 px-2 py-1"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  清空
                </button>
                <button
                  disabled={submitting}
                  onClick={handleCommit}
                  className="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs sm:text-sm font-bold hover:bg-blue-700 shadow-sm disabled:opacity-50"
                >
                  {submitting
                    ? '更新中...'
                    : `一键更新这 ${matchedPreview.length} 件 →「${targetLocName}」`}
                </button>
              </div>
            </div>

            <div className="max-h-64 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-xl">
              {scannedEpcs.map((epc) => {
                const it = itemByEpc.get(epc);
                return (
                  <div key={epc} className="px-3 py-2 flex items-center justify-between gap-2 text-xs">
                    {it ? (
                      <div className="min-w-0">
                        <span className="font-mono font-bold text-slate-900">{it.style_no}</span>{' '}
                        <span className="text-slate-700">
                          {it.color} · {it.piece_type} · {it.size}
                        </span>
                        <span className="ml-2 text-slate-400">
                          ({it.location_name} → {targetLocName})
                        </span>
                      </div>
                    ) : (
                      <div className="min-w-0 flex items-center gap-1.5 text-amber-700">
                        <HelpCircle className="w-3.5 h-3.5 shrink-0" />
                        <span className="font-mono truncate">{epc}</span>
                        <span>（尚未绑档）</span>
                      </div>
                    )}
                    <button
                      onClick={() => setScannedEpcs((prev) => prev.filter((x) => x !== epc))}
                      className="text-slate-400 hover:text-red-600 px-1"
                    >
                      移除
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Commit Result Summary */}
      {commitResult && (
        <div className="bg-white rounded-2xl border border-emerald-200 p-4 shadow-sm space-y-4">
          <div className="flex items-center gap-2 text-emerald-700 font-bold">
            <CheckCircle2 className="w-5 h-5" />
            <span>
              盘点提交完成！已刷新「{commitResult.target_location}」共 {commitResult.matched_count} 件样衣
              （跨区移入 {commitResult.moved_count} 件）
            </span>
          </div>

          {commitResult.unknown_epcs.length > 0 && (
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 space-y-2">
              <div className="text-xs font-semibold text-amber-900 flex items-center gap-1.5">
                <HelpCircle className="w-4 h-4" />
                扫到 {commitResult.unknown_epcs.length} 个未建档标签（点右侧直接去绑款号）
              </div>
              <div className="space-y-1.5">
                {commitResult.unknown_epcs.map((epc) => (
                  <div
                    key={epc}
                    className="flex items-center justify-between bg-white rounded-lg px-3 py-1.5 border border-amber-200/70"
                  >
                    <span className="font-mono text-xs text-slate-800">{epc}</span>
                    <button
                      onClick={() => onJumpBind(epc)}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:text-blue-700"
                    >
                      去绑标 <ArrowRight className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {commitResult.missing_from_room.length > 0 && (
            <div className="bg-rose-50 border border-rose-200 rounded-xl p-3 space-y-2">
              <div className="text-xs font-semibold text-rose-900 flex items-center gap-1.5">
                <AlertCircle className="w-4 h-4" />
                区域盘亏提醒：以下 {commitResult.missing_from_room.length} 件原本登记在「
                {commitResult.target_location}」，但刚才未扫到（可能已被拿去别的区域）
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                {commitResult.missing_from_room.map((m) => (
                  <div key={m.id} className="bg-white rounded-lg px-3 py-1.5 border border-rose-200/70 text-xs">
                    <span className="font-mono font-bold text-slate-900">{m.style_no}</span>{' '}
                    <span className="text-slate-700">
                      {m.color} · {m.piece_type} ({m.size})
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
