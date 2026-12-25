import React, { useEffect, useRef, useState } from 'react';
import {
  Tag,
  Plus,
  Upload,
  Camera,
  RotateCcw,
  CheckCircle2,
  Download,
  Trash2,
  Zap,
  Database,
  Search,
  Sparkles,
  X,
  Loader2
} from 'lucide-react';
import type { BootstrapData, OpsStyleMatch } from '../types';
import { api } from '../api';
import {
  DEFAULT_SAMPLE_SIZE,
  downloadCsv,
  getSwatchHex,
  parseOpsStyleDefaults,
  playBeep
} from '../utils';

interface Props {
  data: BootstrapData;
  operator: string;
  prefillEpc?: string;
  prefillStyleNo?: string;
  onClearPrefill: () => void;
  onRefresh: () => Promise<void>;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}

const PRESET_COLORS = [
  '黑色',
  '米白色',
  '白色',
  '灰色',
  '焦糖色',
  '卡其色',
  '粉色',
  '红色',
  '蓝色',
  '雾霾蓝',
  '藏青色',
  '香槟色'
];

const PIECE_PRESETS: Record<string, string[]> = {
  单件: ['单件'],
  套装: ['上装', '下装'],
  三件套: ['外套', '内搭', '下装']
};

interface DraftRow {
  key: string;
  color: string;
  size: string;
  piece_type: string;
  epc: string;
  location_id: string;
  source: 'ops' | 'manual';
}

export const BindView: React.FC<Props> = ({
  data,
  operator,
  prefillEpc,
  prefillStyleNo,
  onClearPrefill,
  onRefresh,
  onToast
}) => {
  const [subTab, setSubTab] = useState<'pipeline' | 'import' | 'recycle'>('pipeline');

  // OPS lookup state (optional helper!)
  const [opsQuery, setOpsQuery] = useState('');
  const [opsLoading, setOpsLoading] = useState(false);
  const [opsResults, setOpsResults] = useState<OpsStyleMatch[]>([]);
  const [opsSearched, setOpsSearched] = useState(false);
  const [selectedOps, setSelectedOps] = useState<OpsStyleMatch | null>(null);
  const [opsColorSet, setOpsColorSet] = useState<Set<string>>(new Set());

  // Pipeline form state — default size 140!
  const [styleNo, setStyleNo] = useState('');
  const [styleName, setStyleName] = useState('');
  const [category, setCategory] = useState<'单件' | '套装' | '三件套'>('单件');
  const [defaultSize, setDefaultSize] = useState(DEFAULT_SAMPLE_SIZE);
  const [defaultLoc, setDefaultLoc] = useState('main');
  const [selectedColors, setSelectedColors] = useState<string[]>(['黑色']);
  const [customColor, setCustomColor] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [uploadingImg, setUploadingImg] = useState(false);
  const [note, setNote] = useState('');
  const [rows, setRows] = useState<DraftRow[]>([
    {
      key: 'r1',
      color: '黑色',
      size: DEFAULT_SAMPLE_SIZE,
      piece_type: '单件',
      epc: '',
      location_id: 'main',
      source: 'manual'
    }
  ]);
  const [saving, setSaving] = useState(false);

  const epcInputsRef = useRef<(HTMLInputElement | null)[]>([]);

  // Import state
  const [pasteText, setPasteText] = useState('');
  const [importing, setImporting] = useState(false);

  // Recycle state
  const [recycleEpc, setRecycleEpc] = useState('');
  const [recycleArchive, setRecycleArchive] = useState(true);
  const [recycling, setRecycling] = useState(false);

  // Debounced live OPS search
  useEffect(() => {
    const q = opsQuery.trim();
    if (q.length < 2) {
      setOpsResults([]);
      setOpsSearched(false);
      return;
    }
    const timer = setTimeout(async () => {
      setOpsLoading(true);
      try {
        const res = await api.lookupOpsStyles(q, 10);
        setOpsResults(res);
        setOpsSearched(true);
      } catch {
        setOpsResults([]);
      } finally {
        setOpsLoading(false);
      }
    }, 280);
    return () => clearTimeout(timer);
  }, [opsQuery]);

  // Handle jump-to-bind from ScanView or PicklistView
  useEffect(() => {
    if (prefillEpc || prefillStyleNo) {
      setSubTab('pipeline');
      if (prefillEpc) {
        setRows((prev) => {
          if (prev.length === 0) {
            return [
              {
                key: 'pre',
                color: '黑色',
                size: defaultSize,
                piece_type: '单件',
                epc: prefillEpc,
                location_id: defaultLoc,
                source: 'manual'
              }
            ];
          }
          const copy = [...prev];
          copy[0] = { ...copy[0], epc: prefillEpc };
          return copy;
        });
      }
      if (prefillStyleNo) {
        setStyleNo(prefillStyleNo);
        setOpsQuery(prefillStyleNo);
      }
      onClearPrefill();
    }
  }, [prefillEpc, prefillStyleNo, defaultSize, defaultLoc, onClearPrefill]);

  function regenerateRows(
    nextCategory: '单件' | '套装' | '三件套',
    nextColors: string[],
    nextSize: string,
    nextLoc: string,
    customPieces?: string[] | null,
    knownOpsColors?: Set<string>
  ) {
    const pieces =
      customPieces && customPieces.length > 0 ? customPieces : PIECE_PRESETS[nextCategory] || ['单件'];
    const colors = nextColors.length > 0 ? nextColors : ['默认色'];
    const opsSet = knownOpsColors ?? opsColorSet;
    const existingMap = new Map(rows.map((r) => [`${r.color}::${r.piece_type}`, r.epc]));
    const next: DraftRow[] = [];
    let idx = 0;
    for (const c of colors) {
      for (const p of pieces) {
        next.push({
          key: `row_${Date.now()}_${idx++}`,
          color: c,
          size: nextSize,
          piece_type: p,
          epc: existingMap.get(`${c}::${p}`) || '',
          location_id: nextLoc,
          source: opsSet.has(c) ? 'ops' : 'manual'
        });
      }
    }
    setRows(next);
  }

  function applyOpsMatch(match: OpsStyleMatch) {
    const parsed = parseOpsStyleDefaults(match.colors, match.product_name);
    const colors = parsed.cleanColors.length > 0 ? parsed.cleanColors : ['默认色'];
    const nextOpsColorSet = new Set(parsed.cleanColors);

    setSelectedOps(match);
    setOpsColorSet(nextOpsColorSet);
    setStyleNo(match.style_no);
    setStyleName(match.product_name);
    setImageUrl(match.image_url || '');
    setCategory(parsed.category);
    setSelectedColors(colors);
    regenerateRows(parsed.category, colors, defaultSize, defaultLoc, parsed.detectedPieces, nextOpsColorSet);
    setOpsResults([]);
    setOpsSearched(false);
    onToast(`已从 OPS 带入 ${match.style_no}（${colors.length} 个颜色，默认 ${defaultSize} 码）`);
  }

  function clearOpsSelection() {
    setSelectedOps(null);
    setOpsColorSet(new Set());
  }

  function toggleColor(c: string) {
    const exists = selectedColors.includes(c);
    const next = exists ? selectedColors.filter((x) => x !== c) : [...selectedColors, c];
    setSelectedColors(next);
    regenerateRows(category, next, defaultSize, defaultLoc);
  }

  function addCustomColor() {
    const c = customColor.trim();
    if (!c) return;
    const next = selectedColors.includes(c) ? selectedColors : [...selectedColors, c];
    setSelectedColors(next);
    setCustomColor('');
    regenerateRows(category, next, defaultSize, defaultLoc);
  }

  async function handleImagePick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingImg(true);
    try {
      const res = await api.uploadImage(file);
      setImageUrl(res.url);
      onToast('款图已上传到云端');
    } catch (err) {
      onToast(err instanceof Error ? err.message : '图片上传失败', 'error');
    } finally {
      setUploadingImg(false);
      e.target.value = '';
    }
  }

  function handleEpcKeyDown(idx: number, e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter') {
      e.preventDefault();
      playBeep(1100, 55);
      const nextInput = epcInputsRef.current[idx + 1];
      if (nextInput) {
        nextInput.focus();
        nextInput.select();
      }
    }
  }

  async function handleSubmitPipeline() {
    if (!styleNo.trim()) {
      onToast('请先输入款号', 'error');
      return;
    }
    if (rows.length === 0) {
      onToast('请至少保留一行样衣明细', 'error');
      return;
    }
    setSaving(true);
    try {
      const res = await api.batchCreateStyle({
        style_no: styleNo.trim(),
        name: styleName.trim() || styleNo.trim(),
        category,
        image_url: imageUrl,
        ops_synced: Boolean(selectedOps),
        note,
        operator,
        items: rows.map((r) => ({
          color: r.color,
          size: r.size || DEFAULT_SAMPLE_SIZE,
          piece_type: r.piece_type,
          epc: r.epc.trim() || undefined,
          location_id: r.location_id,
          source: r.source
        }))
      });
      await onRefresh();
      playBeep(1360, 100);
      onToast(`入库成功！款号 ${styleNo.trim()} 共录入 ${res.created_count} 件样衣`);
      setStyleNo('');
      setStyleName('');
      setImageUrl('');
      setNote('');
      setSelectedOps(null);
      setOpsColorSet(new Set());
      setOpsQuery('');
      setRows((prev) => prev.map((r) => ({ ...r, epc: '' })));
    } catch (err) {
      onToast(err instanceof Error ? err.message : '入库失败', 'error');
    } finally {
      setSaving(false);
    }
  }

  function parseTableText(raw: string) {
    const lines = raw
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) return [];
    const parsed = [];
    for (let i = 0; i < lines.length; i++) {
      const cols = lines[i].includes('\t') ? lines[i].split('\t') : lines[i].split(',');
      const c = cols.map((s) => s.replace(/^["']|["']$/g, '').trim());
      if (i === 0 && (c[0].includes('款号') || c[0].toLowerCase() === 'style_no')) continue;
      if (!c[0]) continue;
      parsed.push({
        style_no: c[0],
        name: c[1] || c[0],
        color: c[2] || '默认色',
        size: c[3] || DEFAULT_SAMPLE_SIZE,
        piece_type: c[4] || '单件',
        location: c[5] || '样衣主区',
        epc: c[6] || ''
      });
    }
    return parsed;
  }

  async function handleImportSubmit() {
    const parsed = parseTableText(pasteText);
    if (parsed.length === 0) {
      onToast('未解析到有效行，请检查格式', 'error');
      return;
    }
    setImporting(true);
    try {
      const res = await api.importCsv(parsed, operator);
      await onRefresh();
      onToast(
        `批量导入完成：成功 ${res.imported} 件${res.skipped.length ? `，跳过 ${res.skipped.length} 条冲突` : ''}`
      );
      setPasteText('');
    } catch (err) {
      onToast(err instanceof Error ? err.message : '导入失败', 'error');
    } finally {
      setImporting(false);
    }
  }

  function handleDownloadTemplate() {
    downloadCsv(
      '样衣批量导入模板_140码.csv',
      ['款号', '款名', '颜色', '尺码', '组成(单件/上装/下装/外套/内搭)', '初始位置', 'EPC标签号(可留空)'],
      [
        ['26129901', '撞色条纹针织套装', '藏青色', '140', '上装', '样衣主区', ''],
        ['26129901', '撞色条纹针织套装', '藏青色', '140', '下装', '样衣主区', ''],
        ['26129902', '加厚羊羔毛马甲', '米白色', '140', '单件', '样衣主区', '']
      ]
    );
  }

  async function handleRecycle() {
    if (!recycleEpc.trim()) {
      onToast('请先扫描或输入要回收的 EPC 编码', 'error');
      return;
    }
    setRecycling(true);
    try {
      const res = await api.recycleEpc(recycleEpc.trim(), recycleArchive, operator);
      await onRefresh();
      playBeep(1180, 90);
      onToast(
        `已解绑 ${res.released_item.style_no}（${res.released_item.color}·${res.released_item.piece_type}），标签 ${res.freed_epc} 可立即复用！`
      );
      setRecycleEpc('');
    } catch (err) {
      onToast(err instanceof Error ? err.message : '解绑失败', 'error');
    } finally {
      setRecycling(false);
    }
  }

  // Merge preset colors + any OPS colors + selected custom colors for clean pill bar
  const allDisplayColors = Array.from(new Set([...Array.from(opsColorSet), ...PRESET_COLORS, ...selectedColors]));

  return (
    <div className="space-y-4">
      {/* Sub-navigation */}
      <div className="flex flex-wrap gap-2 bg-white p-2 rounded-2xl border border-slate-200 shadow-sm">
        <button
          onClick={() => setSubTab('pipeline')}
          className={`flex-1 min-w-[120px] py-2.5 px-3 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition ${
            subTab === 'pipeline' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <Zap className="w-4 h-4" />
          OPS 选款 / 一叮绑标
        </button>
        <button
          onClick={() => setSubTab('import')}
          className={`flex-1 min-w-[120px] py-2.5 px-3 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition ${
            subTab === 'import' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <Upload className="w-4 h-4" />
          Excel/CSV 批量导款
        </button>
        <button
          onClick={() => setSubTab('recycle')}
          className={`flex-1 min-w-[120px] py-2.5 px-3 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition ${
            subTab === 'recycle' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <RotateCcw className="w-4 h-4" />
          淘汰标签回收复用
        </button>
      </div>

      {subTab === 'pipeline' && (
        <div className="space-y-4">
          {/* Optional OPS Product Picker */}
          <div className="bg-gradient-to-br from-blue-50/80 to-indigo-50/50 rounded-2xl border border-blue-200 p-4 shadow-sm space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="w-8 h-8 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0">
                  <Database className="w-4 h-4" />
                </span>
                <div>
                  <h3 className="font-bold text-slate-900 text-sm">
                    从 OPS 商品库一键带入（可选 · 没上 OPS 的新款直接跳过往下填）
                  </h3>
                  <p className="text-xs text-slate-600">
                    搜款号自动带出款图、款名、已有颜色；若样衣多了 OPS 未上架的新颜色，直接在下面点选或输入补充即可
                  </p>
                </div>
              </div>
              {selectedOps && (
                <button
                  onClick={clearOpsSelection}
                  className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-800 px-2 py-1 rounded-lg bg-white border border-slate-200"
                >
                  <X className="w-3.5 h-3.5" />
                  取消关联 OPS
                </button>
              )}
            </div>

            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={opsQuery}
                onChange={(e) => setOpsQuery(e.target.value)}
                placeholder="输入 OPS 款号或商品关键词（如 26120412、26121704、羽绒服）..."
                className="w-full pl-10 pr-10 py-2.5 rounded-xl border border-blue-200 bg-white focus:border-blue-500 focus:ring-2 focus:ring-blue-100 outline-none text-sm"
              />
              {opsLoading && (
                <Loader2 className="w-4 h-4 text-blue-600 animate-spin absolute right-3.5 top-1/2 -translate-y-1/2" />
              )}
              {!opsLoading && opsQuery && (
                <button
                  onClick={() => {
                    setOpsQuery('');
                    setOpsResults([]);
                    setOpsSearched(false);
                  }}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            {selectedOps && (
              <div className="bg-emerald-50 border border-emerald-200 rounded-xl px-3.5 py-2.5 flex items-center gap-2.5 text-xs text-emerald-900">
                <Sparkles className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>
                  已带入 OPS 款号 <strong className="font-mono">{selectedOps.style_no}</strong>（默认尺码已设为{' '}
                  <strong>{defaultSize}</strong>）。如果实际样衣还有 OPS 没上的颜色（例如只上了红色但手里还有蓝色），直接点下方颜色或输入自定义色补充！
                </span>
              </div>
            )}

            {opsResults.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-72 overflow-y-auto pt-1">
                {opsResults.map((m) => {
                  const parsed = parseOpsStyleDefaults(m.colors, m.product_name);
                  return (
                    <button
                      key={m.style_no}
                      onClick={() => applyOpsMatch(m)}
                      className="text-left bg-white hover:bg-blue-50/70 border border-slate-200 hover:border-blue-400 rounded-xl p-2.5 flex items-center gap-3 transition shadow-xs"
                    >
                      {m.image_url ? (
                        <img
                          src={m.image_url}
                          alt={m.style_no}
                          className="w-12 h-12 rounded-lg object-cover border border-slate-200 shrink-0 bg-slate-100"
                        />
                      ) : (
                        <div className="w-12 h-12 rounded-lg bg-slate-100 flex items-center justify-center text-[10px] text-slate-400 shrink-0">
                          无图
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono font-bold text-sm text-slate-900">{m.style_no}</span>
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-blue-100 text-blue-700 font-semibold">
                            {parsed.category}
                          </span>
                          <span className="text-[10px] text-slate-400">{parsed.cleanColors.length}色</span>
                        </div>
                        <div className="text-xs text-slate-600 truncate mt-0.5">{m.product_name}</div>
                        {parsed.cleanColors.length > 0 && (
                          <div className="flex flex-wrap gap-1 mt-1">
                            {parsed.cleanColors.slice(0, 5).map((c) => (
                              <span
                                key={c}
                                className="text-[10px] px-1.5 py-0.2 rounded bg-slate-100 text-slate-600"
                              >
                                {c}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {opsSearched && !opsLoading && opsResults.length === 0 && (
              <div className="text-xs text-slate-500 bg-white/80 rounded-xl px-3 py-2 border border-slate-200">
                OPS 里暂未查到「{opsQuery}」—— 没关系，直接把款号填在下面手工建档即可！
              </div>
            )}
          </div>

          {/* Main Pipeline Form */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">款号 *</label>
                <input
                  type="text"
                  value={styleNo}
                  onChange={(e) => setStyleNo(e.target.value)}
                  placeholder="例如：26120412"
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-200 font-mono text-sm focus:border-blue-500 outline-none"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-600 mb-1">款名 / 卖点简称</label>
                <input
                  type="text"
                  value={styleName}
                  onChange={(e) => setStyleName(e.target.value)}
                  placeholder="从 OPS 自动带入，或手工填写（可不填，默认同款号）"
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm focus:border-blue-500 outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">默认尺码 (140) & 款图</label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={defaultSize}
                    onChange={(e) => {
                      setDefaultSize(e.target.value);
                      setRows((prev) => prev.map((r) => ({ ...r, size: e.target.value })));
                    }}
                    placeholder="140"
                    className="w-20 px-3 py-2.5 rounded-xl border border-slate-200 text-sm font-semibold focus:border-blue-500 outline-none"
                  />
                  <label className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-dashed border-slate-300 text-xs font-medium text-slate-600 hover:bg-slate-50 cursor-pointer">
                    <Camera className="w-4 h-4" />
                    {uploadingImg ? '上传中...' : imageUrl ? '更换款图' : '拍/传款图'}
                    <input
                      type="file"
                      accept="image/*"
                      capture="environment"
                      onChange={handleImagePick}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>
            </div>

            {imageUrl && (
              <div className="flex items-center gap-3">
                <img
                  src={imageUrl}
                  alt="preview"
                  className="w-16 h-16 rounded-xl object-cover border border-slate-200 bg-slate-100"
                />
                <div className="text-xs text-slate-500">
                  <div>{selectedOps ? '已使用 OPS 商品主图' : '已上传自定义款图'}</div>
                  <button onClick={() => setImageUrl('')} className="text-red-600 hover:underline mt-0.5">
                    移除图片
                  </button>
                </div>
              </div>
            )}

            {/* Category & Initial Location */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                  套装组成（自动关联上下装，防拆散！）
                </label>
                <div className="flex gap-2">
                  {(['单件', '套装', '三件套'] as const).map((cat) => (
                    <button
                      key={cat}
                      onClick={() => {
                        setCategory(cat);
                        regenerateRows(cat, selectedColors, defaultSize, defaultLoc);
                      }}
                      className={`flex-1 py-2 px-3 rounded-xl text-xs font-semibold border transition ${
                        category === cat
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {cat}
                      <span className="block text-[10px] opacity-80 font-normal">
                        {PIECE_PRESETS[cat].join('+')}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">初始入库区域</label>
                <select
                  value={defaultLoc}
                  onChange={(e) => {
                    setDefaultLoc(e.target.value);
                    setRows((prev) => prev.map((r) => ({ ...r, location_id: e.target.value })));
                  }}
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm bg-white"
                >
                  {data.locations.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Multi-color pills (OPS colors + custom/unlisted colors freely combinable!) */}
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                勾选颜色（多选自动生成流水线；OPS 未上架的新色直接点选或自定义添加）
              </label>
              <div className="flex flex-wrap gap-1.5 items-center">
                {allDisplayColors.map((c) => {
                  const active = selectedColors.includes(c);
                  const isFromOps = opsColorSet.has(c);
                  return (
                    <button
                      key={c}
                      onClick={() => toggleColor(c)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border transition ${
                        active
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <span
                        className="w-2.5 h-2.5 rounded-full border border-slate-300"
                        style={{ backgroundColor: getSwatchHex(c) }}
                      />
                      <span>{c}</span>
                      {isFromOps && (
                        <span
                          className={`text-[9px] px-1 rounded ${
                            active ? 'bg-blue-500 text-white' : 'bg-blue-50 text-blue-600'
                          }`}
                        >
                          OPS
                        </span>
                      )}
                    </button>
                  );
                })}
                <div className="inline-flex items-center gap-1">
                  <input
                    type="text"
                    value={customColor}
                    onChange={(e) => setCustomColor(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && addCustomColor()}
                    placeholder="补充其他颜色..."
                    className="w-28 px-2.5 py-1.5 rounded-full border border-slate-200 text-xs outline-none focus:border-blue-500"
                  />
                  <button
                    onClick={addCustomColor}
                    className="p-1.5 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700"
                    title="添加颜色"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>

            {/* Pipeline EPC table */}
            <div className="border border-slate-200 rounded-xl overflow-hidden">
              <div className="bg-slate-50 px-3.5 py-2.5 border-b border-slate-200 flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-800">
                  流水线绑标清单（共 {rows.length} 件 · 点第1行 EPC 框后拿 C72 依次“叮”扫自动跳下一行）
                </span>
                <button
                  onClick={() =>
                    setRows((prev) => [
                      ...prev,
                      {
                        key: `manual_${Date.now()}`,
                        color: selectedColors[0] || '默认色',
                        size: defaultSize,
                        piece_type: '单件',
                        epc: '',
                        location_id: defaultLoc,
                        source: 'manual'
                      }
                    ])
                  }
                  className="text-xs font-semibold text-blue-600 hover:underline inline-flex items-center gap-0.5 shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" /> 加一行
                </button>
              </div>
              <div className="divide-y divide-slate-100">
                {rows.map((r, idx) => (
                  <div key={r.key} className="p-2.5 flex flex-wrap sm:flex-nowrap items-center gap-2">
                    <span className="w-6 text-center text-xs text-slate-400 font-mono">{idx + 1}</span>
                    <input
                      type="text"
                      value={r.color}
                      onChange={(e) =>
                        setRows((prev) => prev.map((x) => (x.key === r.key ? { ...x, color: e.target.value } : x)))
                      }
                      className="w-24 px-2 py-1.5 rounded-lg border border-slate-200 text-xs"
                      placeholder="颜色"
                    />
                    <input
                      type="text"
                      value={r.piece_type}
                      onChange={(e) =>
                        setRows((prev) =>
                          prev.map((x) => (x.key === r.key ? { ...x, piece_type: e.target.value } : x))
                        )
                      }
                      className="w-24 px-2 py-1.5 rounded-lg border border-slate-200 text-xs"
                      placeholder="组成"
                    />
                    <input
                      type="text"
                      value={r.size}
                      onChange={(e) =>
                        setRows((prev) => prev.map((x) => (x.key === r.key ? { ...x, size: e.target.value } : x)))
                      }
                      className="w-16 px-2 py-1.5 rounded-lg border border-slate-200 text-xs text-center font-mono"
                      placeholder="140"
                    />
                    <input
                      ref={(el) => {
                        epcInputsRef.current[idx] = el;
                      }}
                      type="text"
                      value={r.epc}
                      onChange={(e) =>
                        setRows((prev) =>
                          prev.map((x) => (x.key === r.key ? { ...x, epc: e.target.value.toUpperCase() } : x))
                        )
                      }
                      onKeyDown={(e) => handleEpcKeyDown(idx, e)}
                      placeholder="点此拿 C72 扫标签（可留空先建档）"
                      className="flex-1 min-w-[180px] px-3 py-1.5 rounded-lg border border-blue-300 bg-blue-50/30 focus:bg-white focus:border-blue-600 font-mono text-xs outline-none"
                    />
                    <span
                      className={`hidden md:inline-block text-[10px] px-1.5 py-0.5 rounded shrink-0 ${
                        r.source === 'ops' ? 'bg-blue-50 text-blue-600' : 'bg-amber-50 text-amber-700'
                      }`}
                    >
                      {r.source === 'ops' ? 'OPS' : '自添'}
                    </span>
                    <button
                      onClick={() => setRows((prev) => prev.filter((x) => x.key !== r.key))}
                      className="p-1.5 text-slate-400 hover:text-red-600"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2 pt-1">
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="款式备注（可选，例如：样衣大货一致 / 仅用于主推直播）"
                className="flex-1 px-3 py-2.5 rounded-xl border border-slate-200 text-xs outline-none"
              />
              <button
                disabled={saving}
                onClick={handleSubmitPipeline}
                className="px-6 py-3 rounded-xl bg-blue-600 text-white text-sm font-bold hover:bg-blue-700 shadow-sm disabled:opacity-50 inline-flex items-center justify-center gap-1.5"
              >
                <CheckCircle2 className="w-4 h-4" />
                {saving ? '保存中...' : `确认入库（${rows.length} 件样衣）`}
              </button>
            </div>
          </div>
        </div>
      )}

      {subTab === 'import' && (
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-bold text-slate-900">从 Excel 直接复制粘贴 / 导入 CSV（默认尺码 140）</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                列顺序：款号, 款名, 颜色, 尺码(留空默认140), 组成(单件/上装/下装/外套/内搭), 初始位置, EPC(可留空)
              </p>
            </div>
            <div className="flex gap-2">
              <button
                onClick={handleDownloadTemplate}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <Download className="w-3.5 h-3.5" />
                下载 140 码模板
              </button>
              <label className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-medium cursor-pointer hover:bg-slate-800">
                <Upload className="w-3.5 h-3.5" />
                选 CSV 文件
                <input
                  type="file"
                  accept=".csv,.txt"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    const rd = new FileReader();
                    rd.onload = () => setPasteText(String(rd.result || ''));
                    rd.readAsText(f);
                    e.target.value = '';
                  }}
                  className="hidden"
                />
              </label>
            </div>
          </div>

          <textarea
            rows={7}
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
            placeholder={`可直接从 Excel 选中多行 Ctrl+C 粘贴到这里，例如：\n26129901,条纹针织套装,藏青色,140,上装,样衣主区,\n26129901,条纹针织套装,藏青色,140,下装,样衣主区,`}
            className="w-full p-3 rounded-xl border border-slate-200 font-mono text-xs bg-slate-50 focus:bg-white focus:border-blue-500 outline-none"
          />
          <div className="flex justify-end">
            <button
              disabled={importing || !pasteText.trim()}
              onClick={handleImportSubmit}
              className="px-5 py-2.5 rounded-xl bg-blue-600 text-white text-sm font-bold hover:bg-blue-700 disabled:opacity-50"
            >
              {importing ? '导入中...' : '一键批量导入'}
            </button>
          </div>
        </div>
      )}

      {subTab === 'recycle' && (
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm space-y-3">
          <div className="flex items-center gap-2">
            <Tag className="w-5 h-5 text-emerald-600" />
            <div>
              <h3 className="font-bold text-slate-900">淘汰样衣 · 电子标签回收解绑</h3>
              <p className="text-xs text-slate-500">
                样衣不播了，剪断胶针拆下可复用标签，拿 C72 扫一下这里即可一键解绑，标签立刻给新款循环用！
              </p>
            </div>
          </div>

          <div className="flex gap-2">
            <input
              type="text"
              value={recycleEpc}
              onChange={(e) => setRecycleEpc(e.target.value.toUpperCase())}
              onKeyDown={(e) => e.key === 'Enter' && handleRecycle()}
              placeholder="点此输入框，拿 C72 扫拆下来的旧标签..."
              className="flex-1 px-4 py-3 rounded-xl border-2 border-emerald-400 bg-emerald-50/30 font-mono text-sm outline-none focus:bg-white focus:border-emerald-600"
            />
            <button
              disabled={recycling}
              onClick={handleRecycle}
              className="px-5 py-3 rounded-xl bg-emerald-600 text-white text-sm font-bold hover:bg-emerald-700 disabled:opacity-50 shrink-0"
            >
              解绑回收
            </button>
          </div>

          <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
            <input
              type="checkbox"
              checked={recycleArchive}
              onChange={(e) => setRecycleArchive(e.target.checked)}
              className="rounded"
            />
            同时将原样衣归档（从日常查询看板中隐藏；取消勾选则仅清空标签、保留样衣档案）
          </label>
        </div>
      )}
    </div>
  );
};
