import type { OpsColorOption } from './types';

export const DEFAULT_SAMPLE_SIZE = '140';

export const LOCATION_COLOR_STYLES: Record<
  string,
  { badge: string; softBg: string; border: string; dot: string; activeBtn: string }
> = {
  emerald: {
    badge: 'bg-emerald-100 text-emerald-800 border-emerald-200',
    softBg: 'bg-emerald-50/70',
    border: 'border-emerald-200',
    dot: 'bg-emerald-500',
    activeBtn: 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
  },
  blue: {
    badge: 'bg-blue-100 text-blue-800 border-blue-200',
    softBg: 'bg-blue-50/70',
    border: 'border-blue-200',
    dot: 'bg-blue-500',
    activeBtn: 'bg-blue-600 text-white border-blue-600 shadow-sm'
  },
  violet: {
    badge: 'bg-violet-100 text-violet-800 border-violet-200',
    softBg: 'bg-violet-50/70',
    border: 'border-violet-200',
    dot: 'bg-violet-500',
    activeBtn: 'bg-violet-600 text-white border-violet-600 shadow-sm'
  },
  amber: {
    badge: 'bg-amber-100 text-amber-800 border-amber-200',
    softBg: 'bg-amber-50/70',
    border: 'border-amber-200',
    dot: 'bg-amber-500',
    activeBtn: 'bg-amber-600 text-white border-amber-600 shadow-sm'
  },
  cyan: {
    badge: 'bg-cyan-100 text-cyan-800 border-cyan-200',
    softBg: 'bg-cyan-50/70',
    border: 'border-cyan-200',
    dot: 'bg-cyan-500',
    activeBtn: 'bg-cyan-600 text-white border-cyan-600 shadow-sm'
  },
  indigo: {
    badge: 'bg-indigo-100 text-indigo-800 border-indigo-200',
    softBg: 'bg-indigo-50/70',
    border: 'border-indigo-200',
    dot: 'bg-indigo-500',
    activeBtn: 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
  },
  rose: {
    badge: 'bg-rose-100 text-rose-800 border-rose-200',
    softBg: 'bg-rose-50/70',
    border: 'border-rose-200',
    dot: 'bg-rose-500',
    activeBtn: 'bg-rose-600 text-white border-rose-600 shadow-sm'
  },
  slate: {
    badge: 'bg-slate-100 text-slate-700 border-slate-200',
    softBg: 'bg-slate-50',
    border: 'border-slate-200',
    dot: 'bg-slate-500',
    activeBtn: 'bg-slate-800 text-white border-slate-800 shadow-sm'
  }
};

export function getLocStyle(color: string) {
  return LOCATION_COLOR_STYLES[color] || LOCATION_COLOR_STYLES.slate;
}

export function getSwatchHex(colorName: string): string {
  const name = colorName || '';
  if (name.includes('黑')) return '#1e293b';
  if (name.includes('白') || name.includes('米') || name.includes('杏') || name.includes('乳')) return '#f8fafc';
  if (name.includes('香槟')) return '#e7d3b3';
  if (name.includes('焦糖') || name.includes('咖') || name.includes('棕') || name.includes('驼') || name.includes('美拉德')) return '#9a5b32';
  if (name.includes('卡其')) return '#c2a679';
  if (name.includes('粉') || name.includes('桃') || name.includes('玫')) return '#f472b6';
  if (name.includes('红') || name.includes('酒') || name.includes('枣')) return '#dc2626';
  if (name.includes('蓝') || name.includes('牛仔') || name.includes('藏青')) return '#3b82f6';
  if (name.includes('绿') || name.includes('军') || name.includes('薄荷')) return '#16a34a';
  if (name.includes('黄') || name.includes('姜') || name.includes('鹅黄')) return '#eab308';
  if (name.includes('紫') || name.includes('芋')) return '#8b5cf6';
  if (name.includes('灰') || name.includes('燕麦') || name.includes('银')) return '#94a3b8';
  return '#64748b';
}

/**
 * Clean noisy OPS SKU color labels like "米白色【90白鸭绒】羽绒服" or "灰色2件【双面羊毛大衣+大毛领】"
 * into concise color names ("米白色", "灰色") while preserving fallback if color is purely descriptive.
 */
export function cleanOpsColorName(raw: string): string {
  const s = (raw || '').trim();
  if (!s) return '默认色';
  let cleaned = s
    .replace(/【[^】]*】.*/g, '')
    .replace(/\[[^\]]*\].*/g, '')
    .replace(/（[^）]*）.*/g, '')
    .replace(/\([^)]*\).*/g, '')
    .replace(/(2件套?|3件套?|两件套|三件套|套装).*$/g, '')
    .trim();
  if (!cleaned) cleaned = s.slice(0, 12);
  return cleaned;
}

/**
 * Inspect OPS colors + product name to infer category & clean deduplicated color list.
 */
export function parseOpsStyleDefaults(colors: OpsColorOption[], productName: string): {
  category: '单件' | '套装' | '三件套';
  cleanColors: string[];
  detectedPieces: string[] | null;
} {
  const cleanSet = new Set<string>();
  let isThree = false;
  let isTwo = false;
  let detectedPieces: string[] | null = null;

  for (const c of colors || []) {
    const clean = cleanOpsColorName(c.color);
    if (clean) cleanSet.add(clean);

    const joined = `${c.color || ''} ${c.short_name || ''}`;
    if (c.components && c.components.length >= 3) {
      isThree = true;
      detectedPieces = c.components.slice(0, 3);
    } else if (c.components && c.components.length === 2) {
      isTwo = true;
      detectedPieces = c.components.slice(0, 2);
    } else if (/三件套|3件/.test(joined)) {
      isThree = true;
    } else if (c.is_set || /两件套|2件|套装/.test(joined)) {
      isTwo = true;
      // Try extracting "【A+B】"
      const plusMatch = joined.match(/【([^】+]+)\+([^】+]+)】/);
      if (plusMatch && !detectedPieces) {
        detectedPieces = [plusMatch[1].trim().slice(0, 8), plusMatch[2].trim().slice(0, 8)];
      }
    }
  }

  if (!isThree && !isTwo) {
    if (/三件套|3件套/.test(productName)) isThree = true;
    else if (/两件套|2件套|套装/.test(productName)) isTwo = true;
  }

  const category: '单件' | '套装' | '三件套' = isThree ? '三件套' : isTwo ? '套装' : '单件';
  return {
    category,
    cleanColors: Array.from(cleanSet),
    detectedPieces
  };
}

export function formatTimeAgo(iso: string): string {
  if (!iso) return '-';
  const diffMs = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return '刚刚';
  if (mins < 60) return `${mins}分钟前`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}小时前`;
  const days = Math.floor(hrs / 24);
  return `${days}天前`;
}

export function formatDateTime(iso: string): string {
  if (!iso) return '-';
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function parseEpcsFromText(text: string): string[] {
  const tokens = text
    .split(/[\r\n,;\t\s]+/)
    .map((s) => s.replace(/^["']|["']$/g, '').trim().toUpperCase())
    .filter((s) => s.length >= 6 && /^[0-9A-Z_-]+$/.test(s));
  return Array.from(new Set(tokens));
}

export function playBeep(freq = 920, durationMs = 70) {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    gain.gain.value = 0.08;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    setTimeout(() => {
      osc.stop();
      ctx.close();
    }, durationMs);
  } catch {
    // Ignore audio errors on restricted devices
  }
}

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export function downloadCsv(filename: string, headers: string[], rows: string[][]) {
  const esc = (v: string) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const csv = '\uFEFF' + [headers.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))].join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function compressImageToBlob(file: File, maxDim = 900): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const objUrl = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(objUrl);
      let { width, height } = img;
      if (width > maxDim || height > maxDim) {
        if (width >= height) {
          height = Math.round((height * maxDim) / width);
          width = maxDim;
        } else {
          width = Math.round((width * maxDim) / height);
          height = maxDim;
        }
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(file);
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);
      canvas.toBlob(
        (blob) => {
          if (blob) resolve(blob);
          else resolve(file);
        },
        'image/jpeg',
        0.82
      );
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(objUrl);
      reject(err);
    };
    img.src = objUrl;
  });
}
