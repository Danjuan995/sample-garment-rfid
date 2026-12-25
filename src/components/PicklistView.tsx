import React, { useEffect, useMemo, useState } from 'react';
import {
  ClipboardCheck,
  AlertTriangle,
  CheckCircle2,
  MapPin,
  Sparkles,
  Copy,
  Check,
  Ban,
  PlusCircle,
  X,
  ArrowRightLeft
} from 'lucide-react';
import type { BootstrapData, GarmentItem, OpsBatchMatch } from '../types';
import { api } from '../api';
import { copyToClipboard, formatTimeAgo, getLocStyle, getSwatchHex } from '../utils';

interface Props {
  data: BootstrapData;
  operator: string;
  onRefresh: () => Promise<void>;
  onToast: (msg: string, type?: 'success' | 'error') => void;
  onJumpBindStyle: (styleNo: string) => void;
}

export const PicklistView: React.FC<Props> = ({
  data,
  operator,
  onRefresh,
  onToast,
  onJumpBindStyle
}) => {
  const [rawInput, setRawInput] = useState('');
  const [checkedIds, setCheckedIds] = useState<Set<string>>(new Set());
  const [movingLocId, setMovingLocId] = useState<string | null>(null);
  const [copiedEpc, setCopiedEpc] = useState<string | null>(null);
  const [opsFallbackMap, setOpsFallbackMap] = useState<Map<string, OpsBatchMatch>>(new Map());

  const requestedStyles = useMemo(() => {
    const tokens = rawInput
      .split(/[\r\n,，、;\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    return Array.from(new Set(tokens));
  }, [rawInput]);

  const locOrderMap = useMemo(
    () => new Map(data.locations.map((l, idx) => [l.id, idx])),
    [data.locations]
  );

  const analysis = useMemo(() => {
    const itemsByStyle = new Map<string, GarmentItem[]>();
    for (const it of data.items) {
      const arr = itemsByStyle.get(it.style_no) || [];
      arr.push(it);
      itemsByStyle.set(it.style_no, arr);
    }

    const notFoundStyles: string[] = [];
    const matchedItems: GarmentItem[] = [];

    for (const sno of requestedStyles) {
      const found = itemsByStyle.get(sno);
      if (!found || found.length === 0) {
        notFoundStyles.push(sno);
      } else {
        matchedItems.push(...found);
      }
    }

    // Split into available (in-studio/office) vs unavailable (supplier_return / warehouse_archive)
    const availableItems = matchedItems.filter((i) => !i.is_unavailable);
    const unavailableItems = matchedItems.filter((i) => i.is_unavailable);

    // Group available items by their CURRENT location (sorted by location sort_order)
    const byLoc = new Map<string, { locName: string; locColor: string; items: GarmentItem[] }>();
    for (const it of availableItems) {
      const existing = byLoc.get(it.location_id) || {
        locName: it.location_name,
        locColor: it.location_color,
        items: []
      };
      existing.items.push(it);
      byLoc.set(it.location_id, existing);
    }
    const locationGroups = Array.from(byLoc.entries()).sort(
      (a, b) => (locOrderMap.get(a[0]) ?? 99) - (locOrderMap.get(b[0]) ?? 99)
    );

    // Scattered sets among selected styles
    const scatteredSetMap = new Map<string, GarmentItem[]>();
    for (const it of matchedItems) {
      if (it.is_scattered_set && it.set_group) {
        const arr = scatteredSetMap.get(it.set_group) || [];
        arr.push(it);
        scatteredSetMap.set(it.set_group, arr);
      }
    }

    const checkedAvailableCount = availableItems.filter((i) => checkedIds.has(i.id)).length;

    return {
      notFoundStyles,
      matchedItems,
      availableItems,
      unavailableItems,
      locationGroups,
      scatteredSets: Array.from(scatteredSetMap.values()),
      checkedAvailableCount
    };
  }, [data.items, requestedStyles, checkedIds, locOrderMap]);

  // Lookup OPS metadata for any requested styles that aren't in sample_rfid_items yet!
  useEffect(() => {
    if (analysis.notFoundStyles.length === 0) {
      setOpsFallbackMap(new Map());
      return;
    }
    let cancelled = false;
    api
      .lookupOpsBatch(analysis.notFoundStyles)
      .then((res) => {
        if (cancelled) return;
        setOpsFallbackMap(new Map(res.map((r) => [r.style_no, r])));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [analysis.notFoundStyles.join(',')]);

  function toggleStyleQuick(styleNo: string) {
    const exists = requestedStyles.includes(styleNo);
    const next = exists ? requestedStyles.filter((x) => x !== styleNo) : [...requestedStyles, styleNo];
    setRawInput(next.join('\n'));
  }

  function fillDemoList() {
    const sample = data.styles.slice(0, 4).map((s) => s.style_no);
    if (sample.length === 0) {
      setRawInput('26120412\n26121704\n26120703');
    } else {
      setRawInput(sample.join('\n'));
    }
  }

  function toggleChecked(id: string) {
    setCheckedIds((prev) => {
      const n = new Set(prev);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }

  async function handleOptionalBatchMove(targetLocId: string, targetLocName: string) {
    const ids = analysis.availableItems.filter((x) => checkedIds.has(x.id)).map((x) => x.id);
    if (ids.length === 0) return;
    setMovingLocId(targetLocId);
    try {
      const res = await api.batchMoveItems(ids, targetLocId, operator);
      await onRefresh();
      setCheckedIds(new Set());
      onToast(`已将装车的 ${res.moved_count} 件样衣更新位置 →「${targetLocName}」`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : '操作失败', 'error');
    } finally {
      setMovingLocId(null);
    }
  }

  const progressPct =
    analysis.availableItems.length > 0
      ? Math.round((analysis.checkedAvailableCount / analysis.availableItems.length) * 100)
      : 0;

  return (
    <div className="space-y-4">
      {/* Input Box (No Broadcast Room Selector — pure real-world picklist!) */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="w-8 h-8 rounded-xl bg-violet-100 text-violet-700 flex items-center justify-center shrink-0">
              <ClipboardCheck className="w-4 h-4" />
            </span>
            <div>
              <h2 className="font-bold text-slate-900 text-base">播前找衣清单 · 一秒生成跨区域寻衣路线</h2>
              <p className="text-xs text-slate-500">
                直接粘贴本场排品款号，自动告诉你每件样衣现在挂在哪个区域、有没有散套或已寄回供应商，找到一件勾一件装车
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {rawInput && (
              <button
                onClick={() => {
                  setRawInput('');
                  setCheckedIds(new Set());
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-500 hover:bg-slate-50"
              >
                <X className="w-3.5 h-3.5" />
                清空
              </button>
            )}
            <button
              onClick={fillDemoList}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-violet-200 bg-violet-50 text-xs font-semibold text-violet-700 hover:bg-violet-100"
            >
              <Sparkles className="w-3.5 h-3.5" />
              填入演示选品单
            </button>
          </div>
        </div>

        <textarea
          rows={3}
          value={rawInput}
          onChange={(e) => setRawInput(e.target.value)}
          placeholder="把今晚要播的款号直接复制粘贴到这里（一行一个，或空格/逗号隔开都可以），也可以直接点下方款号快速勾选..."
          className="w-full p-3 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-violet-500 font-mono text-xs outline-none"
        />

        {data.styles.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-slate-400 mr-1">快捷点选已入库款号：</span>
            {data.styles.slice(0, 14).map((s) => {
              const selected = requestedStyles.includes(s.style_no);
              return (
                <button
                  key={s.style_no}
                  onClick={() => toggleStyleQuick(s.style_no)}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-mono border transition ${
                    selected
                      ? 'bg-violet-600 text-white border-violet-600'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {s.style_no}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {requestedStyles.length > 0 && (
        <>
          {/* Progress & Summary Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="bg-white rounded-xl border border-slate-200 p-3">
              <div className="text-xs text-slate-500">本场选品 / 现场可取</div>
              <div className="mt-1 text-xl font-bold text-slate-900">
                {requestedStyles.length} 款 / {analysis.availableItems.length} 件
              </div>
            </div>

            <div className="bg-emerald-50 rounded-xl border border-emerald-200 p-3">
              <div className="flex items-center justify-between text-xs text-emerald-700">
                <span>已找到装车</span>
                <span className="font-bold">{progressPct}%</span>
              </div>
              <div className="mt-1 text-xl font-bold text-emerald-800">
                {analysis.checkedAvailableCount} / {analysis.availableItems.length} 件
              </div>
              <div className="mt-1.5 h-1.5 bg-emerald-200/70 rounded-full overflow-hidden">
                <div
                  className="h-full bg-emerald-600 rounded-full transition-all"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>

            <div className="bg-red-50 rounded-xl border border-red-200 p-3">
              <div className="text-xs text-red-700">散套预警</div>
              <div className="mt-1 text-xl font-bold text-red-700">{analysis.scatteredSets.length} 套</div>
            </div>

            <div className="bg-amber-50 rounded-xl border border-amber-200 p-3">
              <div className="text-xs text-amber-800">不在现场 / 未建档</div>
              <div className="mt-1 text-xl font-bold text-amber-800">
                {analysis.unavailableItems.length} 件 / {analysis.notFoundStyles.length} 款
              </div>
            </div>
          </div>

          {/* Priority Warnings: Scattered Sets / Unavailable / Unbound */}
          {(analysis.scatteredSets.length > 0 ||
            analysis.unavailableItems.length > 0 ||
            analysis.notFoundStyles.length > 0) && (
            <div className="space-y-3">
              {/* 1. Scattered sets */}
              {analysis.scatteredSets.length > 0 && (
                <div className="bg-red-50 border border-red-200 rounded-2xl p-3.5 space-y-2">
                  <div className="font-bold text-red-800 text-xs sm:text-sm flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    散套预警：以下套装的上下装/配件分处不同区域，取衣时别漏件！
                  </div>
                  {analysis.scatteredSets.map((setItems, i) => (
                    <div
                      key={i}
                      className="text-xs text-red-800 bg-white rounded-xl px-3 py-2 border border-red-200 flex flex-wrap items-center gap-2"
                    >
                      <span className="font-mono font-bold">{setItems[0].style_no}</span>
                      <span className="font-medium">
                        （{setItems[0].color} · {setItems[0].size}）：
                      </span>
                      {setItems.map((piece) => (
                        <span
                          key={piece.id}
                          className="px-2 py-0.5 rounded bg-red-100 text-red-800 font-medium"
                        >
                          {piece.piece_type} → {piece.location_name}
                        </span>
                      ))}
                    </div>
                  ))}
                </div>
              )}

              {/* 2. Unavailable items (supplier_return / warehouse_archive) */}
              {analysis.unavailableItems.length > 0 && (
                <div className="bg-rose-50 border border-rose-200 rounded-2xl p-3.5 space-y-2">
                  <div className="font-bold text-rose-800 text-xs sm:text-sm flex items-center gap-1.5">
                    <Ban className="w-4 h-4 shrink-0" />
                    不在现场（暂不可取）：以下 {analysis.unavailableItems.length} 件在「供应商寄回」或「仓库留档归样」，不用满屋子找啦
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {analysis.unavailableItems.map((it) => (
                      <div
                        key={it.id}
                        className="bg-white rounded-xl px-3 py-2 border border-rose-200/80 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          {it.style_image && (
                            <img
                              src={it.style_image}
                              alt={it.style_no}
                              className="w-8 h-8 rounded-lg object-cover border border-slate-200 shrink-0"
                            />
                          )}
                          <div className="min-w-0">
                            <div className="font-mono font-bold text-slate-900">
                              {it.style_no} · {it.color} ({it.piece_type})
                            </div>
                            <div className="text-[11px] text-slate-500 truncate">
                              {it.note || `${formatTimeAgo(it.last_seen_at)} · ${it.last_operator}`}
                            </div>
                          </div>
                        </div>
                        <span className="px-2 py-0.5 rounded-md bg-rose-100 text-rose-700 font-semibold shrink-0">
                          {it.location_name}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* 3. Unbound style numbers (with OPS lookup!) */}
              {analysis.notFoundStyles.length > 0 && (
                <div className="bg-amber-50 border border-amber-200 rounded-2xl p-3.5 space-y-2">
                  <div className="font-bold text-amber-900 text-xs sm:text-sm flex items-center gap-1.5">
                    <PlusCircle className="w-4 h-4 shrink-0" />
                    样衣库未建档（{analysis.notFoundStyles.length} 款）：点右侧可直接带入 OPS 数据建档绑标
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {analysis.notFoundStyles.map((sno) => {
                      const ops = opsFallbackMap.get(sno);
                      return (
                        <div
                          key={sno}
                          className="bg-white rounded-xl px-3 py-2 border border-amber-200 flex items-center justify-between gap-2"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            {ops?.image_url ? (
                              <img
                                src={ops.image_url}
                                alt={sno}
                                className="w-9 h-9 rounded-lg object-cover border border-slate-200 shrink-0"
                              />
                            ) : (
                              <div className="w-9 h-9 rounded-lg bg-slate-100 flex items-center justify-center text-[10px] text-slate-400 shrink-0">
                                未录
                              </div>
                            )}
                            <div className="min-w-0">
                              <div className="font-mono font-bold text-xs text-slate-900">{sno}</div>
                              <div className="text-[11px] text-slate-500 truncate">
                                {ops ? `OPS：${ops.product_name}` : 'OPS 与样衣库均未建档'}
                              </div>
                            </div>
                          </div>
                          <button
                            onClick={() => onJumpBindStyle(sno)}
                            className="shrink-0 px-2.5 py-1.5 rounded-lg bg-blue-600 text-white text-[11px] font-semibold hover:bg-blue-700"
                          >
                            去绑标
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Cross-location Find-Garments Map */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-bold text-slate-900 flex items-center gap-1.5 text-sm sm:text-base">
                <MapPin className="w-4 h-4 text-blue-600" />
                按当前所在区域分组的找衣地图（找到一件点一下打勾装车）
              </h3>
              {analysis.availableItems.length > 0 &&
                analysis.checkedAvailableCount === analysis.availableItems.length && (
                  <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-full border border-emerald-200">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    本场可取样衣已全部找齐！
                  </span>
                )}
            </div>

            {analysis.locationGroups.length === 0 ? (
              <div className="py-6 text-center text-slate-500 text-sm">
                当前选品单中没有在现场可取的已建档样衣
              </div>
            ) : (
              <div className="space-y-3">
                {analysis.locationGroups.map(([locId, grp]) => {
                  const st = getLocStyle(grp.locColor);
                  const doneInLoc = grp.items.filter((x) => checkedIds.has(x.id)).length;
                  const allInLoc = doneInLoc === grp.items.length;

                  return (
                    <div key={locId} className={`rounded-xl border ${st.border} overflow-hidden`}>
                      <div
                        className={`px-3.5 py-2.5 ${st.softBg} border-b ${st.border} flex items-center justify-between`}
                      >
                        <span className="font-bold text-xs sm:text-sm text-slate-800 flex items-center gap-1.5">
                          <span className={`w-2.5 h-2.5 rounded-full ${st.dot}`} />
                          去「{grp.locName}」取 {grp.items.length} 件
                          <span className="text-xs font-normal text-slate-500 ml-1">
                            （已找 {doneInLoc}/{grp.items.length}）
                          </span>
                        </span>
                        <button
                          onClick={() =>
                            setCheckedIds((prev) => {
                              const n = new Set(prev);
                              for (const x of grp.items) {
                                if (allInLoc) n.delete(x.id);
                                else n.add(x.id);
                              }
                              return n;
                            })
                          }
                          className="text-xs font-semibold text-blue-600 hover:underline"
                        >
                          {allInLoc ? '取消全选' : '本区全找齐'}
                        </button>
                      </div>

                      <div className="divide-y divide-slate-100 bg-white">
                        {grp.items.map((it) => {
                          const checked = checkedIds.has(it.id);
                          return (
                            <div
                              key={it.id}
                              onClick={() => toggleChecked(it.id)}
                              className={`px-3.5 py-2.5 flex items-center justify-between gap-2.5 cursor-pointer transition ${
                                checked ? 'bg-emerald-50/50' : 'hover:bg-slate-50'
                              }`}
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => {}}
                                  className="w-4 h-4 rounded accent-emerald-600 shrink-0"
                                />
                                {it.style_image ? (
                                  <img
                                    src={it.style_image}
                                    alt={it.style_no}
                                    className={`w-10 h-10 rounded-lg object-cover border border-slate-200 shrink-0 ${
                                      checked ? 'opacity-50' : ''
                                    }`}
                                  />
                                ) : (
                                  <span
                                    className="w-4 h-4 rounded-full border border-slate-300 shrink-0"
                                    style={{ backgroundColor: getSwatchHex(it.color) }}
                                  />
                                )}
                                <div className={`text-xs min-w-0 ${checked ? 'line-through text-slate-400' : ''}`}>
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span className="font-mono font-bold text-slate-900">{it.style_no}</span>
                                    <span className="font-medium text-slate-800">{it.color}</span>
                                    <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 text-[11px]">
                                      {it.piece_type} · {it.size}
                                    </span>
                                    {it.is_scattered_set && (
                                      <span className="px-1.5 py-0.5 rounded bg-red-100 text-red-700 text-[10px] font-semibold no-underline">
                                        散套
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-[11px] text-slate-400 truncate mt-0.5">
                                    {it.style_name} · {formatTimeAgo(it.last_seen_at)} ({it.last_operator})
                                  </div>
                                </div>
                              </div>

                              {it.epc && (
                                <button
                                  onClick={async (e) => {
                                    e.stopPropagation();
                                    if (await copyToClipboard(it.epc!)) {
                                      setCopiedEpc(it.id);
                                      onToast(`已复制 EPC：${it.epc}，可去 C72 雷达“滴滴”定位`);
                                      setTimeout(() => setCopiedEpc(null), 1500);
                                    }
                                  }}
                                  className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-[11px] font-medium text-slate-600 hover:text-blue-600 hover:border-blue-200 bg-white"
                                >
                                  {copiedEpc === it.id ? (
                                    <Check className="w-3 h-3 text-emerald-600" />
                                  ) : (
                                    <Copy className="w-3 h-3" />
                                  )}
                                  寻衣EPC
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Optional lightweight batch-move bar ONLY when user has checked >= 1 item */}
          {analysis.checkedAvailableCount > 0 && (
            <div className="bg-slate-900 text-white rounded-2xl p-3.5 shadow-lg space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-1.5 font-semibold">
                  <ArrowRightLeft className="w-4 h-4 text-emerald-400" />
                  <span>
                    已装车 {analysis.checkedAvailableCount} 件 · 拉去直播间后可用 C72 整排一扫；也可顺手点下面一键改位置（可选）：
                  </span>
                </div>
                <button
                  onClick={() => setCheckedIds(new Set())}
                  className="text-slate-400 hover:text-white underline"
                >
                  清空勾选
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {data.locations
                  .filter((l) => !l.is_unavailable)
                  .map((l) => (
                    <button
                      key={l.id}
                      disabled={movingLocId !== null}
                      onClick={() => handleOptionalBatchMove(l.id, l.name)}
                      className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-blue-600 text-white text-xs font-semibold border border-white/15 transition disabled:opacity-50"
                    >
                      {movingLocId === l.id ? '更新中...' : `→ ${l.name}`}
                    </button>
                  ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};
