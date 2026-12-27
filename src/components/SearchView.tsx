import React, { useEffect, useMemo, useState } from 'react';
import {
  Search,
  AlertTriangle,
  Clock,
  Tag,
  Copy,
  Check,
  ArrowRightLeft,
  Layers,
  List,
  X,
  Trash2,
  History,
  Radio,
  Sparkles,
  Ban,
  Plus
} from 'lucide-react';
import type { BootstrapData, GarmentItem, MovementLog } from '../types';
import { api } from '../api';
import { copyToClipboard, formatDateTime, formatTimeAgo, getLocStyle, getSwatchHex } from '../utils';

interface Props {
  data: BootstrapData;
  operator: string;
  onRefresh: () => Promise<void>;
  onToast: (msg: string, type?: 'success' | 'error') => void;
  onJumpBind: (opts?: { epc?: string; styleNo?: string }) => void;
}

type FilterMode = 'all' | 'scattered' | 'overdue' | 'unavailable' | 'untagged';

export const SearchView: React.FC<Props> = ({ data, operator, onRefresh, onToast, onJumpBind }) => {
  const [query, setQuery] = useState('');
  const [selectedLoc, setSelectedLoc] = useState<string>('all');
  const [filterMode, setFilterMode] = useState<FilterMode>('all');
  const [viewMode, setViewMode] = useState<'grouped' | 'flat'>('grouped');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [activeItem, setActiveItem] = useState<GarmentItem | null>(null);
  const [itemLogs, setItemLogs] = useState<MovementLog[]>([]);
  const [logStatus, setLogStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [editEpc, setEditEpc] = useState('');
  const [editNote, setEditNote] = useState('');
  const [saving, setSaving] = useState(false);

  const locNameById = useMemo(
    () => new Map(data.locations.map((l) => [l.id, l.name])),
    [data.locations]
  );

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    return data.items.filter((it) => {
      if (selectedLoc !== 'all' && it.location_id !== selectedLoc) return false;
      if (filterMode === 'scattered' && !it.is_scattered_set) return false;
      if (filterMode === 'overdue' && !it.is_overdue) return false;
      if (filterMode === 'unavailable' && !it.is_unavailable) return false;
      if (filterMode === 'untagged' && it.epc) return false;
      if (!q) return true;
      return (
        it.style_no.toLowerCase().includes(q) ||
        it.style_name.toLowerCase().includes(q) ||
        it.color.toLowerCase().includes(q) ||
        it.piece_type.toLowerCase().includes(q) ||
        it.location_name.toLowerCase().includes(q) ||
        it.last_operator.toLowerCase().includes(q) ||
        (it.epc || '').toLowerCase().includes(q)
      );
    });
  }, [data.items, query, selectedLoc, filterMode]);

  const groupedByStyle = useMemo(() => {
    const map = new Map<
      string,
      {
        style_no: string;
        style_name: string;
        category: string;
        image: string;
        items: GarmentItem[];
        hasScattered: boolean;
        hasOverdue: boolean;
        locations: Set<string>;
      }
    >();
    for (const it of filteredItems) {
      let g = map.get(it.style_no);
      if (!g) {
        g = {
          style_no: it.style_no,
          style_name: it.style_name,
          category: it.style_category,
          image: it.style_image,
          items: [],
          hasScattered: false,
          hasOverdue: false,
          locations: new Set()
        };
        map.set(it.style_no, g);
      }
      g.items.push(it);
      if (it.is_scattered_set) g.hasScattered = true;
      if (it.is_overdue) g.hasOverdue = true;
      g.locations.add(it.location_name);
    }
    return Array.from(map.values()).sort((a, b) => {
      if (a.hasScattered !== b.hasScattered) return a.hasScattered ? -1 : 1;
      if (a.hasOverdue !== b.hasOverdue) return a.hasOverdue ? -1 : 1;
      return a.style_no.localeCompare(b.style_no);
    });
  }, [filteredItems]);

  async function handleCopyEpc(e: React.MouseEvent, item: GarmentItem) {
    e.stopPropagation();
    if (!item.epc) return;
    const ok = await copyToClipboard(item.epc);
    if (ok) {
      setCopiedId(item.id);
      onToast(`已复制 EPC：${item.epc}，可粘贴到 C72 雷达寻物`);
      setTimeout(() => setCopiedId(null), 1800);
    }
  }

  function openDetail(item: GarmentItem) {
    setActiveItem(item);
    setEditEpc(item.epc || '');
    setEditNote(item.note || '');
    setLogStatus('loading');
  }

  useEffect(() => {
    if (!activeItem) return;
    let cancelled = false;
    setLogStatus('loading');
    api.getLogs(activeItem.id, 15).then(res => {
      if (cancelled) return;
      setItemLogs(res.logs);
      setLogStatus('ready');
    }).catch(() => {
      if (!cancelled) setLogStatus('error');
    });
    return () => { cancelled = true; };
  }, [activeItem]);

  async function handleQuickMove(item: GarmentItem, targetLocId: string) {
    if (item.location_id === targetLocId) return;
    setSaving(true);
    try {
      await api.updateItem(item.id, { location_id: targetLocId, operator });
      await onRefresh();
      const locName = locNameById.get(targetLocId) || targetLocId;
      onToast(`已将 ${item.style_no}（${item.color}·${item.piece_type}）移至「${locName}」`);
      setActiveItem(current => current?.id === item.id
        ? { ...current, location_id: targetLocId, location_name: locName }
        : current);
    } catch (err) {
      onToast(err instanceof Error ? err.message : '移动失败', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveMeta() {
    if (!activeItem) return;
    setSaving(true);
    try {
      await api.updateItem(activeItem.id, {
        epc: editEpc.trim() || null,
        note: editNote,
        operator
      });
      await onRefresh();
      onToast('已保存标签与备注信息');
      setActiveItem(current => current?.id === activeItem.id ? null : current);
    } catch (err) {
      onToast(err instanceof Error ? err.message : '保存失败', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteItem(item: GarmentItem) {
    if (!window.confirm(`确定删除样衣 ${item.style_no}（${item.color}·${item.piece_type}）？`)) return;
    setSaving(true);
    try {
      await api.deleteItem(item.id);
      await onRefresh();
      setActiveItem(current => current?.id === item.id ? null : current);
      onToast('已删除该样衣');
    } catch (err) {
      onToast(err instanceof Error ? err.message : '删除失败', 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4">
      {/* 8 Locations + All summary strip */}
      <div className="grid grid-cols-3 sm:grid-cols-3 md:grid-cols-5 lg:grid-cols-9 gap-2">
        <button
          onClick={() => setSelectedLoc('all')}
          className={`text-left rounded-xl border p-2.5 transition ${
            selectedLoc === 'all'
              ? 'bg-slate-900 text-white border-slate-900 shadow-sm'
              : 'bg-white text-slate-800 border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="text-[11px] opacity-75 truncate">全部样衣</div>
          <div className="mt-1 flex items-baseline justify-between gap-1">
            <span className="text-xl font-bold">{data.stats.total_items}</span>
            <span className="text-[11px] opacity-70">{data.stats.total_styles}款</span>
          </div>
        </button>

        {data.locations.map((loc) => {
          const st = getLocStyle(loc.color);
          const count = data.stats.by_location[loc.id] || 0;
          const isSelected = selectedLoc === loc.id;
          return (
            <button
              key={loc.id}
              onClick={() => setSelectedLoc(isSelected ? 'all' : loc.id)}
              className={`text-left rounded-xl border p-2.5 transition ${
                isSelected ? st.activeBtn : `bg-white text-slate-800 border-slate-200 hover:${st.border}`
              }`}
            >
              <div className="flex items-center gap-1 text-[11px] font-medium">
                <span className={`w-2 h-2 rounded-full shrink-0 ${isSelected ? 'bg-white' : st.dot}`} />
                <span className="truncate">{loc.name}</span>
              </div>
              <div className="mt-1 flex items-baseline justify-between gap-1">
                <span className="text-xl font-bold">{count}</span>
                <span className="text-[10px] opacity-70">{loc.is_unavailable ? '不可取' : '件'}</span>
              </div>
            </button>
          );
        })}
      </div>

      {/* Search & Alert Filters */}
      <div className="bg-white rounded-2xl border border-slate-200 p-3.5 shadow-sm space-y-3">
        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜款号（如 26120412）/ 款名 / 颜色 / EPC 尾号 / 经手人..."
              className="w-full pl-10 pr-9 py-2.5 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-blue-500 focus:ring-2 focus:ring-blue-100 outline-none text-sm"
            />
            {query && (
              <button
                onClick={() => setQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-xl shrink-0">
            <button
              onClick={() => setViewMode('grouped')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                viewMode === 'grouped' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              按款聚合
            </button>
            <button
              onClick={() => setViewMode('flat')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                viewMode === 'flat' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              <List className="w-3.5 h-3.5" />
              单件明细
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setFilterMode('all')}
            className={`px-3 py-1.5 rounded-full text-xs font-medium border transition ${
              filterMode === 'all'
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
            }`}
          >
            全部状态 ({data.stats.total_items})
          </button>
          <button
            onClick={() => setFilterMode(filterMode === 'scattered' ? 'all' : 'scattered')}
            className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-medium border transition ${
              filterMode === 'scattered'
                ? 'bg-red-600 text-white border-red-600'
                : 'bg-red-50 text-red-700 border-red-200 hover:bg-red-100'
            }`}
          >
            <AlertTriangle className="w-3.5 h-3.5" />
            散套/上下装分离 ({data.stats.scattered_sets} 套)
          </button>
          <button
            onClick={() => setFilterMode(filterMode === 'overdue' ? 'all' : 'overdue')}
            className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-medium border transition ${
              filterMode === 'overdue'
                ? 'bg-amber-600 text-white border-amber-600'
                : 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100'
            }`}
          >
            <Clock className="w-3.5 h-3.5" />
            直播间/寄回超时 &gt;{data.settings.overdue_hours}h ({data.stats.overdue_items})
          </button>
          <button
            onClick={() => setFilterMode(filterMode === 'unavailable' ? 'all' : 'unavailable')}
            className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-medium border transition ${
              filterMode === 'unavailable'
                ? 'bg-rose-600 text-white border-rose-600'
                : 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100'
            }`}
          >
            <Ban className="w-3.5 h-3.5" />
            不在现场/留档 ({data.stats.unavailable_items})
          </button>
          <button
            onClick={() => setFilterMode(filterMode === 'untagged' ? 'all' : 'untagged')}
            className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-medium border transition ${
              filterMode === 'untagged'
                ? 'bg-slate-700 text-white border-slate-700'
                : 'bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-200'
            }`}
          >
            <Tag className="w-3.5 h-3.5" />
            待绑标 ({data.stats.untagged_items})
          </button>
        </div>
      </div>

      {/* Results */}
      {filteredItems.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-slate-500 space-y-3">
          <Sparkles className="w-8 h-8 mx-auto text-slate-300" />
          <div className="font-medium text-slate-700">
            {data.items.length === 0 ? '云端样衣库还是空的' : '没有找到符合条件的样衣'}
          </div>
          <div className="text-xs">
            {data.items.length === 0
              ? '可以直接去「绑标 & 录款」从 OPS 一键选款，或去「扫码 & 设置」加载演示样衣体验'
              : '试试清空筛选条件，或点下面直接去建档'}
          </div>
          <button
            onClick={() => onJumpBind(query.trim() ? { styleNo: query.trim() } : undefined)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700"
          >
            <Plus className="w-3.5 h-3.5" />
            {query.trim() ? `去录入款号「${query.trim()}」` : '去绑标 & 录款'}
          </button>
        </div>
      ) : viewMode === 'grouped' ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
          {groupedByStyle.map((group) => {
            const setGroups = new Map<string, GarmentItem[]>();
            for (const it of group.items) {
              const key = it.set_group || `single_${it.id}`;
              const arr = setGroups.get(key) || [];
              arr.push(it);
              setGroups.set(key, arr);
            }

            return (
              <div
                key={group.style_no}
                className={`bg-white rounded-2xl border shadow-sm overflow-hidden ${
                  group.hasScattered ? 'border-red-300' : 'border-slate-200'
                }`}
              >
                {/* Style header */}
                <div className="p-3.5 border-b border-slate-100 flex items-start gap-3">
                  {group.image ? (
                    <img
                      src={group.image}
                      alt={group.style_no}
                      className="w-14 h-14 rounded-xl object-cover border border-slate-200 shrink-0 bg-slate-100"
                    />
                  ) : (
                    <div className="w-14 h-14 rounded-xl bg-gradient-to-br from-slate-100 to-slate-200 flex flex-col items-center justify-center shrink-0 text-slate-600 font-bold text-xs">
                      <span>{group.category}</span>
                      <span className="text-[10px] font-normal text-slate-500">{group.items.length}件</span>
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono font-bold text-base text-slate-900">{group.style_no}</span>
                      <span className="px-2 py-0.5 text-[11px] font-medium rounded-md bg-slate-100 text-slate-600">
                        {group.category}
                      </span>
                      {group.hasScattered && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold rounded-md bg-red-100 text-red-700">
                          <AlertTriangle className="w-3 h-3" />
                          散套预警
                        </span>
                      )}
                      {group.hasOverdue && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold rounded-md bg-amber-100 text-amber-800">
                          <Clock className="w-3 h-3" />
                          超时未归
                        </span>
                      )}
                    </div>
                    <div className="text-sm text-slate-600 truncate mt-0.5">{group.style_name}</div>
                    <div className="text-xs text-slate-400 mt-1">
                      分布：{Array.from(group.locations).join(' / ')}
                    </div>
                  </div>
                </div>

                {/* Items grouped by set/color */}
                <div className="divide-y divide-slate-100">
                  {Array.from(setGroups.entries()).map(([setKey, subItems]) => {
                    const scattered = subItems.some((s) => s.is_scattered_set);
                    const locNames = Array.from(
                      new Set(subItems[0]?.set_location_ids.map((id) => locNameById.get(id) || id))
                    );

                    return (
                      <div key={setKey} className={scattered ? 'bg-red-50/40' : ''}>
                        {scattered && (
                          <div className="px-3.5 pt-2 pb-1 flex items-center gap-1.5 text-xs font-medium text-red-700">
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                            <span>
                              「{subItems[0].color} · {subItems[0].size}」套件分散：分处 {locNames.join(' + ')}
                            </span>
                          </div>
                        )}
                        {subItems.map((it) => {
                          const locSt = getLocStyle(it.location_color);
                          return (
                            <div
                              key={it.id}
                              onClick={() => openDetail(it)}
                              className="px-3.5 py-2.5 flex items-center justify-between gap-2 hover:bg-slate-50 cursor-pointer transition"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <span
                                  className="w-4 h-4 rounded-full border border-slate-300 shrink-0"
                                  style={{ backgroundColor: getSwatchHex(it.color) }}
                                  title={it.color}
                                />
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span className="font-medium text-sm text-slate-900">{it.color}</span>
                                    <span className="text-xs text-slate-500">{it.size}</span>
                                    <span className="px-1.5 py-0.5 text-[11px] rounded bg-slate-100 text-slate-700 font-medium">
                                      {it.piece_type}
                                    </span>
                                    {it.is_unavailable && (
                                      <span className="px-1.5 py-0.5 text-[10px] rounded bg-rose-100 text-rose-700 font-semibold">
                                        不在现场
                                      </span>
                                    )}
                                    {it.is_overdue && (
                                      <span className="text-[11px] text-amber-700 font-medium">
                                        ({Math.floor(it.hours_since_seen)}h未归)
                                      </span>
                                    )}
                                  </div>
                                  <div className="flex items-center gap-2 text-[11px] text-slate-400 mt-0.5">
                                    <span>
                                      {formatTimeAgo(it.last_seen_at)} · {it.last_operator}
                                    </span>
                                    {it.epc ? (
                                      <span className="font-mono text-slate-500">
                                        EPC:{it.epc.slice(-6)}
                                      </span>
                                    ) : (
                                      <span className="text-rose-500 font-medium">未绑标</span>
                                    )}
                                  </div>
                                </div>
                              </div>

                              <div className="flex items-center gap-1.5 shrink-0">
                                <span
                                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold border ${locSt.badge}`}
                                >
                                  {it.location_name}
                                </span>
                                {it.epc && (
                                  <button
                                    onClick={(e) => handleCopyEpc(e, it)}
                                    title="复制完整 EPC 给 C72 雷达寻衣"
                                    className="p-1.5 rounded-lg border border-slate-200 text-slate-500 hover:bg-blue-50 hover:text-blue-600 hover:border-blue-200 transition"
                                  >
                                    {copiedId === it.id ? (
                                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                                    ) : (
                                      <Copy className="w-3.5 h-3.5" />
                                    )}
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden divide-y divide-slate-100">
          {filteredItems.map((it) => {
            const locSt = getLocStyle(it.location_color);
            return (
              <div
                key={it.id}
                onClick={() => openDetail(it)}
                className="p-3.5 flex items-center justify-between gap-3 hover:bg-slate-50 cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  {it.style_image ? (
                    <img
                      src={it.style_image}
                      alt={it.style_no}
                      className="w-10 h-10 rounded-lg object-cover border border-slate-200 shrink-0"
                    />
                  ) : (
                    <span
                      className="w-5 h-5 rounded-full border border-slate-300 shrink-0"
                      style={{ backgroundColor: getSwatchHex(it.color) }}
                    />
                  )}
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-mono font-bold text-sm text-slate-900">{it.style_no}</span>
                      <span className="text-sm text-slate-700">{it.color}</span>
                      <span className="text-xs px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                        {it.piece_type} · {it.size}
                      </span>
                      {it.is_scattered_set && (
                        <span className="text-[11px] px-1.5 py-0.5 rounded bg-red-100 text-red-700 font-medium">
                          散套
                        </span>
                      )}
                      {it.is_unavailable && (
                        <span className="text-[11px] px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 font-medium">
                          不在现场
                        </span>
                      )}
                      {it.is_overdue && (
                        <span className="text-[11px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 font-medium">
                          超时{Math.floor(it.hours_since_seen)}h
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-400 truncate mt-0.5">
                      {it.style_name} · {formatTimeAgo(it.last_seen_at)} ({it.last_operator}) ·{' '}
                      {it.epc ? `EPC:${it.epc}` : '未绑标签'}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <span className={`px-2.5 py-1 rounded-lg text-xs font-semibold border ${locSt.badge}`}>
                    {it.location_name}
                  </span>
                  {it.epc && (
                    <button
                      onClick={(e) => handleCopyEpc(e, it)}
                      className="p-1.5 rounded-lg border border-slate-200 text-slate-500 hover:text-blue-600"
                    >
                      {copiedId === it.id ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Detail & Quick Move Modal */}
      {activeItem && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setActiveItem(null)}
        >
          <div
            className="bg-white w-full sm:max-w-lg rounded-t-2xl sm:rounded-2xl max-h-[90vh] overflow-y-auto shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-4 border-b border-slate-100 flex items-center justify-between sticky top-0 bg-white z-10">
              <div className="flex items-center gap-3 min-w-0">
                {activeItem.style_image && (
                  <img
                    src={activeItem.style_image}
                    alt={activeItem.style_no}
                    className="w-11 h-11 rounded-xl object-cover border border-slate-200 shrink-0"
                  />
                )}
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono font-bold text-lg">{activeItem.style_no}</span>
                    <span className="px-2 py-0.5 text-xs rounded-md bg-slate-100 text-slate-700">
                      {activeItem.color} · {activeItem.piece_type} · {activeItem.size}
                    </span>
                  </div>
                  <div className="text-xs text-slate-500 truncate mt-0.5">{activeItem.style_name}</div>
                </div>
              </div>
              <button
                onClick={() => setActiveItem(null)}
                className="p-2 rounded-xl hover:bg-slate-100 text-slate-500 shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 space-y-4">
              {/* Quick Room Transfer */}
              <div>
                <div className="text-xs font-semibold text-slate-600 mb-2 flex items-center gap-1.5">
                  <ArrowRightLeft className="w-3.5 h-3.5" />
                  一键手动移房（点一下立刻更新云端位置）
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-2 gap-2">
                  {data.locations.map((loc) => {
                    const st = getLocStyle(loc.color);
                    const active = activeItem.location_id === loc.id;
                    return (
                      <button
                        key={loc.id}
                        disabled={saving}
                        onClick={() => handleQuickMove(activeItem, loc.id)}
                        className={`px-3 py-2.5 rounded-xl text-xs font-semibold border transition text-left flex items-center justify-between ${
                          active ? st.activeBtn : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        <span className="truncate">{loc.name}</span>
                        {active && <span className="text-[10px] opacity-90 shrink-0">当前</span>}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* EPC Binding & Radar Copy */}
              <div className="bg-slate-50 rounded-xl p-3.5 border border-slate-200 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                    <Radio className="w-3.5 h-3.5 text-blue-600" />
                    RFID 标签 EPC 编码（点框后拿 C72 一扫即绑）
                  </span>
                  {editEpc && (
                    <button
                      onClick={(e) => handleCopyEpc(e, { ...activeItem, epc: editEpc })}
                      className="text-xs text-blue-600 font-medium inline-flex items-center gap-1 hover:underline"
                    >
                      <Copy className="w-3 h-3" />
                      复制去寻衣
                    </button>
                  )}
                </div>
                <input
                  type="text"
                  value={editEpc}
                  onChange={(e) => setEditEpc(e.target.value.toUpperCase())}
                  placeholder="未绑标：光标点此，扣动 C72 扳机扫电子标签..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white font-mono text-xs focus:border-blue-500 outline-none"
                />
                <input
                  type="text"
                  value={editNote}
                  onChange={(e) => setEditNote(e.target.value)}
                  placeholder="备注（如：寄回供应商改领口、拉链微瑕等）"
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs focus:border-blue-500 outline-none"
                />
                <div className="flex items-center justify-between pt-1">
                  <button
                    disabled={saving}
                    onClick={() => handleDeleteItem(activeItem)}
                    className="inline-flex items-center gap-1 text-xs text-red-600 hover:text-red-700 px-2 py-1.5"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    删除此件
                  </button>
                  <button
                    disabled={saving}
                    onClick={handleSaveMeta}
                    className="px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 disabled:opacity-50"
                  >
                    保存修改
                  </button>
                </div>
              </div>

              {/* Movement Logs */}
              <div>
                <div className="text-xs font-semibold text-slate-600 mb-2 flex items-center gap-1.5">
                  <History className="w-3.5 h-3.5" />
                  最近流转轨迹
                </div>
                {logStatus === 'loading' ? (
                  <div className="text-xs text-slate-400 py-2">正在加载流转记录…</div>
                ) : logStatus === 'error' ? (
                  <div className="text-xs text-amber-700 py-2">流转记录加载失败，请重新打开详情</div>
                ) : itemLogs.length === 0 ? (
                  <div className="text-xs text-slate-400 py-2">暂无流转记录</div>
                ) : (
                  <div className="space-y-1.5 max-h-44 overflow-y-auto">
                    {itemLogs.map((log) => (
                      <div
                        key={log.id}
                        className="text-xs bg-slate-50 rounded-lg px-3 py-2 flex items-center justify-between gap-2"
                      >
                        <div className="truncate">
                          <span className="text-slate-400">{formatDateTime(log.created_at)}</span>{' '}
                          <span className="text-slate-700 font-medium">
                            {log.from_location ? `${log.from_location} → ` : ''}
                            {log.to_location}
                          </span>
                        </div>
                        <span className="text-[11px] text-slate-500 shrink-0">{log.operator}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
