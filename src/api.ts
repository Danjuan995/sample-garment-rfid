import { supabase, STORAGE_BUCKET } from './supabase';
import type {
  BootstrapData,
  GarmentItem,
  LocationItem,
  MovementLog,
  OpsBatchMatch,
  OpsStyleMatch,
  ScanCommitResult,
  StyleRecord
} from './types';
import { compressImageToBlob, DEFAULT_SAMPLE_SIZE } from './utils';

function makeId(prefix = 'it'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function normalizeEpc(epc?: string | null): string | null {
  if (!epc) return null;
  const cleaned = epc.trim().toUpperCase();
  return cleaned.length > 0 ? cleaned : null;
}

export const api = {
  async bootstrap(): Promise<BootstrapData> {
    const [locRes, styleRes, itemRes, setRes] = await Promise.all([
      supabase.from('sample_rfid_locations').select('*').order('sort_order', { ascending: true }),
      supabase.from('sample_rfid_styles').select('*').order('updated_at', { ascending: false }),
      supabase
        .from('sample_rfid_items')
        .select('*')
        .eq('status', 'active')
        .order('created_at', { ascending: false }),
      supabase.from('sample_rfid_settings').select('*')
    ]);

    if (locRes.error) throw new Error(`读取区域失败：${locRes.error.message}`);
    if (styleRes.error) throw new Error(`读取款式失败：${styleRes.error.message}`);
    if (itemRes.error) throw new Error(`读取样衣失败：${itemRes.error.message}`);
    if (setRes.error) throw new Error(`读取配置失败：${setRes.error.message}`);

    const locations = (locRes.data || []) as LocationItem[];
    const styles = (styleRes.data || []) as StyleRecord[];
    const rawItems = itemRes.data || [];

    const settingsMap: Record<string, string> = {};
    for (const s of setRes.data || []) {
      settingsMap[s.key] = s.value;
    }
    const overdueHours = Number(settingsMap.overdue_hours || 24);
    const studioName = settingsMap.studio_name || '样衣雷达 · LENAKIDS 样衣管理';

    const locById = new Map(locations.map((l) => [l.id, l]));
    const styleByNo = new Map(styles.map((s) => [s.style_no, s]));

    // Build set_group location spread map
    const setGroupLocs = new Map<string, Set<string>>();
    const setGroupCounts = new Map<string, number>();
    for (const r of rawItems) {
      if (r.set_group) {
        if (!setGroupLocs.has(r.set_group)) setGroupLocs.set(r.set_group, new Set());
        setGroupLocs.get(r.set_group)!.add(r.location_id);
        setGroupCounts.set(r.set_group, (setGroupCounts.get(r.set_group) || 0) + 1);
      }
    }

    const nowMs = Date.now();
    const byLocation: Record<string, number> = {};
    for (const l of locations) byLocation[l.id] = 0;

    let taggedCount = 0;
    let overdueCount = 0;
    let unavailableCount = 0;
    const scatteredGroupSet = new Set<string>();
    const activeStyleNos = new Set<string>();

    const items: GarmentItem[] = rawItems.map((r) => {
      const loc = locById.get(r.location_id) || {
        id: r.location_id,
        name: r.location_id,
        color: 'slate',
        is_home: false,
        track_overdue: false,
        is_unavailable: false,
        sort_order: 99
      };
      const st = styleByNo.get(r.style_no);
      const hours = Math.max(0, (nowMs - new Date(r.last_seen_at).getTime()) / 3600000);
      const isOverdue = Boolean(loc.track_overdue) && hours >= overdueHours;
      const isUnavailable = Boolean(loc.is_unavailable);

      const groupLocs = r.set_group ? Array.from(setGroupLocs.get(r.set_group) || []) : [r.location_id];
      const setCount = r.set_group ? setGroupCounts.get(r.set_group) || 1 : 1;
      const isScattered = Boolean(r.set_group) && setCount > 1 && groupLocs.length > 1;

      if (r.epc) taggedCount++;
      if (isOverdue) overdueCount++;
      if (isUnavailable) unavailableCount++;
      if (isScattered && r.set_group) scatteredGroupSet.add(r.set_group);
      activeStyleNos.add(r.style_no);
      byLocation[r.location_id] = (byLocation[r.location_id] || 0) + 1;

      return {
        id: r.id,
        style_no: r.style_no,
        style_name: st?.name || r.style_no,
        style_category: st?.category || '单件',
        style_image: st?.image_url || '',
        color: r.color,
        size: r.size || DEFAULT_SAMPLE_SIZE,
        piece_type: r.piece_type || '单件',
        set_group: r.set_group || '',
        epc: r.epc || null,
        location_id: r.location_id,
        location_name: loc.name,
        location_color: loc.color,
        is_home: Boolean(loc.is_home),
        track_overdue: Boolean(loc.track_overdue),
        is_unavailable: isUnavailable,
        last_seen_at: r.last_seen_at,
        last_operator: r.last_operator || '系统',
        status: r.status,
        source: r.source || 'manual',
        note: r.note || '',
        created_at: r.created_at,
        hours_since_seen: hours,
        is_overdue: isOverdue,
        is_scattered_set: isScattered,
        set_piece_count: setCount,
        set_location_ids: groupLocs
      };
    });

    return {
      locations,
      styles,
      items,
      settings: {
        overdue_hours: overdueHours,
        studio_name: studioName
      },
      stats: {
        total_styles: activeStyleNos.size,
        total_items: items.length,
        tagged_items: taggedCount,
        untagged_items: items.length - taggedCount,
        overdue_items: overdueCount,
        unavailable_items: unavailableCount,
        scattered_sets: scatteredGroupSet.size,
        by_location: byLocation
      }
    };
  },

  async lookupOpsStyles(query: string, limit = 12): Promise<OpsStyleMatch[]> {
    const q = query.trim();
    if (!q) return [];
    const { data, error } = await supabase.rpc('sample_rfid_lookup_ops_styles', {
      p_query: q,
      p_limit: limit
    });
    if (error) throw new Error(`查询 OPS 款式失败：${error.message}`);
    return (data || []) as OpsStyleMatch[];
  },

  async lookupOpsBatch(styleNos: string[]): Promise<OpsBatchMatch[]> {
    const cleaned = Array.from(new Set(styleNos.map((s) => s.trim()).filter(Boolean)));
    if (cleaned.length === 0) return [];
    const { data, error } = await supabase.rpc('sample_rfid_lookup_ops_batch', {
      p_style_nos: cleaned
    });
    if (error) return [];
    return (data || []) as OpsBatchMatch[];
  },

  async getLogs(itemId?: string, limit = 80): Promise<{ logs: MovementLog[] }> {
    let q = supabase
      .from('sample_rfid_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(limit);
    if (itemId) q = q.eq('item_id', itemId);
    const { data, error } = await q;
    if (error) throw new Error(`读取日志失败：${error.message}`);
    return { logs: (data || []) as MovementLog[] };
  },

  async uploadImage(file: File): Promise<{ url: string }> {
    const compressed = await compressImageToBlob(file, 900);
    const filePath = `styles/${Date.now()}_${Math.random().toString(36).slice(2, 8)}.jpg`;
    const { error } = await supabase.storage.from(STORAGE_BUCKET).upload(filePath, compressed, {
      contentType: 'image/jpeg',
      upsert: true
    });
    if (error) throw new Error(`上传图片失败：${error.message}`);
    const { data } = supabase.storage.from(STORAGE_BUCKET).getPublicUrl(filePath);
    return { url: data.publicUrl };
  },

  async batchCreateStyle(payload: {
    style_no: string;
    name: string;
    category: string;
    image_url?: string;
    ops_synced?: boolean;
    note?: string;
    operator?: string;
    items: {
      color: string;
      size: string;
      piece_type: string;
      epc?: string;
      location_id?: string;
      source?: string;
      note?: string;
    }[];
  }): Promise<{ ok: boolean; created_count: number }> {
    const styleNo = payload.style_no.trim();
    if (!styleNo) throw new Error('款号不能为空');
    const op = payload.operator?.trim() || '操作员';
    const nowIso = new Date().toISOString();

    // Check EPC duplicates within batch and against DB
    const epcs = payload.items.map((x) => normalizeEpc(x.epc)).filter(Boolean) as string[];
    const epcSet = new Set(epcs);
    if (epcSet.size !== epcs.length) {
      throw new Error('本次清单里存在重复的 EPC 标签号，请检查后再提交');
    }
    if (epcs.length > 0) {
      const { data: conflicts, error: cErr } = await supabase
        .from('sample_rfid_items')
        .select('style_no, color, piece_type, epc')
        .in('epc', epcs)
        .eq('status', 'active');
      if (cErr) throw new Error(cErr.message);
      if (conflicts && conflicts.length > 0) {
        const c = conflicts[0];
        throw new Error(`标签 ${c.epc} 已绑定在 ${c.style_no}（${c.color}·${c.piece_type}），请先回收解绑再复用`);
      }
    }

    // Fetch location names for logs
    const { data: locs } = await supabase.from('sample_rfid_locations').select('id, name');
    const locMap = new Map((locs || []).map((l) => [l.id, l.name]));

    // Upsert style
    const { error: styleErr } = await supabase.from('sample_rfid_styles').upsert(
      {
        style_no: styleNo,
        name: payload.name.trim() || styleNo,
        category: payload.category || '单件',
        image_url: payload.image_url || '',
        ops_synced: Boolean(payload.ops_synced),
        note: payload.note || '',
        updated_at: nowIso
      },
      { onConflict: 'style_no' }
    );
    if (styleErr) throw new Error(`保存款式失败：${styleErr.message}`);

    // Determine set_group per color+size when there are multiple pieces in that color+size
    const groupKeyCounts = new Map<string, number>();
    for (const it of payload.items) {
      const gk = `${styleNo}::${it.color.trim() || '默认色'}::${it.size.trim() || DEFAULT_SAMPLE_SIZE}`;
      groupKeyCounts.set(gk, (groupKeyCounts.get(gk) || 0) + 1);
    }

    const itemRows = payload.items.map((it) => {
      const color = it.color.trim() || '默认色';
      const size = it.size.trim() || DEFAULT_SAMPLE_SIZE;
      const piece = it.piece_type.trim() || '单件';
      const gk = `${styleNo}::${color}::${size}`;
      const isSet = (groupKeyCounts.get(gk) || 0) > 1 || (payload.category !== '单件' && piece !== '单件');
      return {
        id: makeId('it'),
        style_no: styleNo,
        color,
        size,
        piece_type: piece,
        set_group: isSet ? gk : '',
        epc: normalizeEpc(it.epc),
        location_id: it.location_id || 'main',
        last_seen_at: nowIso,
        last_operator: op,
        status: 'active',
        source: it.source || (payload.ops_synced ? 'ops' : 'manual'),
        note: it.note || ''
      };
    });

    const { error: itemErr } = await supabase.from('sample_rfid_items').insert(itemRows);
    if (itemErr) throw new Error(`录入样衣失败：${itemErr.message}`);

    const logRows = itemRows.map((r) => ({
      item_id: r.id,
      style_no: r.style_no,
      item_label: `${r.style_no} ${r.color}·${r.piece_type}(${r.size})`,
      epc: r.epc || '',
      from_location: '',
      to_location: locMap.get(r.location_id) || r.location_id,
      operator: op,
      action: 'bind'
    }));
    await supabase.from('sample_rfid_logs').insert(logRows);

    return { ok: true, created_count: itemRows.length };
  },

  async updateItem(
    id: string,
    payload: {
      color?: string;
      size?: string;
      piece_type?: string;
      epc?: string | null;
      location_id?: string;
      operator?: string;
      note?: string;
    }
  ): Promise<{ ok: boolean }> {
    const op = payload.operator?.trim() || '操作员';
    const { data: existing, error: fetchErr } = await supabase
      .from('sample_rfid_items')
      .select('*')
      .eq('id', id)
      .single();
    if (fetchErr || !existing) throw new Error('样衣不存在或已被删除');

    const patch: Record<string, unknown> = {};
    if (payload.color !== undefined) patch.color = payload.color.trim() || existing.color;
    if (payload.size !== undefined) patch.size = payload.size.trim() || DEFAULT_SAMPLE_SIZE;
    if (payload.piece_type !== undefined) patch.piece_type = payload.piece_type.trim() || existing.piece_type;
    if (payload.note !== undefined) patch.note = payload.note;

    if (payload.epc !== undefined) {
      const nextEpc = normalizeEpc(payload.epc);
      if (nextEpc && nextEpc !== existing.epc) {
        const { data: conflict } = await supabase
          .from('sample_rfid_items')
          .select('id, style_no, color, piece_type')
          .eq('epc', nextEpc)
          .eq('status', 'active')
          .neq('id', id)
          .maybeSingle();
        if (conflict) {
          throw new Error(`标签 ${nextEpc} 已被 ${conflict.style_no}（${conflict.color}·${conflict.piece_type}）占用`);
        }
      }
      patch.epc = nextEpc;
    }

    const moved = Boolean(payload.location_id && payload.location_id !== existing.location_id);
    if (payload.location_id) {
      patch.location_id = payload.location_id;
      patch.last_seen_at = new Date().toISOString();
      patch.last_operator = op;
    }

    const { error: updErr } = await supabase.from('sample_rfid_items').update(patch).eq('id', id);
    if (updErr) throw new Error(`更新失败：${updErr.message}`);

    if (moved) {
      const { data: locs } = await supabase.from('sample_rfid_locations').select('id, name');
      const locMap = new Map((locs || []).map((l) => [l.id, l.name]));
      await supabase.from('sample_rfid_logs').insert({
        item_id: id,
        style_no: existing.style_no,
        item_label: `${existing.style_no} ${existing.color}·${existing.piece_type}(${existing.size})`,
        epc: (patch.epc as string) ?? existing.epc ?? '',
        from_location: locMap.get(existing.location_id) || existing.location_id,
        to_location: locMap.get(payload.location_id!) || payload.location_id!,
        operator: op,
        action: 'manual_move'
      });
    }

    return { ok: true };
  },

  async batchMoveItems(item_ids: string[], location_id: string, operator?: string): Promise<{ ok: boolean; moved_count: number }> {
    if (item_ids.length === 0) return { ok: true, moved_count: 0 };
    const op = operator?.trim() || '操作员';
    const nowIso = new Date().toISOString();

    const [{ data: items, error: fetchErr }, { data: locs }] = await Promise.all([
      supabase.from('sample_rfid_items').select('*').in('id', item_ids),
      supabase.from('sample_rfid_locations').select('id, name')
    ]);
    if (fetchErr) throw new Error(fetchErr.message);

    const locMap = new Map((locs || []).map((l) => [l.id, l.name]));
    const targetName = locMap.get(location_id) || location_id;

    const { error: updErr } = await supabase
      .from('sample_rfid_items')
      .update({ location_id, last_seen_at: nowIso, last_operator: op })
      .in('id', item_ids);
    if (updErr) throw new Error(`批量移房失败：${updErr.message}`);

    const logRows = (items || []).map((it) => ({
      item_id: it.id,
      style_no: it.style_no,
      item_label: `${it.style_no} ${it.color}·${it.piece_type}(${it.size})`,
      epc: it.epc || '',
      from_location: locMap.get(it.location_id) || it.location_id,
      to_location: targetName,
      operator: op,
      action: 'manual_move'
    }));
    if (logRows.length > 0) {
      await supabase.from('sample_rfid_logs').insert(logRows);
    }

    return { ok: true, moved_count: logRows.length };
  },

  async deleteItem(id: string): Promise<{ ok: boolean }> {
    const { error } = await supabase.from('sample_rfid_items').delete().eq('id', id);
    if (error) throw new Error(`删除失败：${error.message}`);
    return { ok: true };
  },

  async recycleEpc(
    epc: string,
    archive = true,
    operator?: string
  ): Promise<{ ok: boolean; freed_epc: string; released_item: { style_no: string; color: string; piece_type: string } }> {
    const cleaned = normalizeEpc(epc);
    if (!cleaned) throw new Error('请输入有效的 EPC 编码');
    const op = operator?.trim() || '操作员';

    const { data: item, error } = await supabase
      .from('sample_rfid_items')
      .select('*')
      .eq('epc', cleaned)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!item) throw new Error(`未找到绑定了标签 ${cleaned} 的样衣`);

    const patch: Record<string, unknown> = {
      epc: null,
      last_operator: op,
      last_seen_at: new Date().toISOString()
    };
    if (archive) patch.status = 'archived';

    const { error: updErr } = await supabase.from('sample_rfid_items').update(patch).eq('id', item.id);
    if (updErr) throw new Error(updErr.message);

    await supabase.from('sample_rfid_logs').insert({
      item_id: item.id,
      style_no: item.style_no,
      item_label: `${item.style_no} ${item.color}·${item.piece_type}(${item.size})`,
      epc: cleaned,
      from_location: item.location_id,
      to_location: archive ? '已归档/标签回收' : '仅解绑标签',
      operator: op,
      action: 'recycle'
    });

    return {
      ok: true,
      freed_epc: cleaned,
      released_item: {
        style_no: item.style_no,
        color: item.color,
        piece_type: item.piece_type
      }
    };
  },

  async commitScan(location_id: string, epcs: string[], operator?: string): Promise<ScanCommitResult> {
    const op = operator?.trim() || 'C72盘点';
    const cleanedEpcs = Array.from(new Set(epcs.map((e) => e.trim().toUpperCase()).filter(Boolean)));
    if (cleanedEpcs.length === 0) throw new Error('没有有效的 EPC 标签');
    const nowIso = new Date().toISOString();

    const [{ data: locs }, { data: allActiveItems, error: itErr }, { data: allStyles }] = await Promise.all([
      supabase.from('sample_rfid_locations').select('id, name'),
      supabase.from('sample_rfid_items').select('*').eq('status', 'active'),
      supabase.from('sample_rfid_styles').select('style_no, name')
    ]);
    if (itErr) throw new Error(itErr.message);

    const locMap = new Map((locs || []).map((l) => [l.id, l.name]));
    const styleNameMap = new Map((allStyles || []).map((s) => [s.style_no, s.name]));
    const targetName = locMap.get(location_id) || location_id;

    const byEpc = new Map<string, (typeof allActiveItems)[number]>();
    for (const it of allActiveItems || []) {
      if (it.epc) byEpc.set(it.epc.toUpperCase(), it);
    }

    const matched: ScanCommitResult['matched'] = [];
    const unknown_epcs: string[] = [];
    const matchedIds: string[] = [];
    const scannedSet = new Set(cleanedEpcs);

    for (const epc of cleanedEpcs) {
      const it = byEpc.get(epc);
      if (!it) {
        unknown_epcs.push(epc);
        continue;
      }
      matchedIds.push(it.id);
      matched.push({
        id: it.id,
        style_no: it.style_no,
        style_name: styleNameMap.get(it.style_no) || it.style_no,
        color: it.color,
        size: it.size,
        piece_type: it.piece_type,
        epc,
        from_location: locMap.get(it.location_id) || it.location_id,
        to_location: targetName,
        moved: it.location_id !== location_id
      });
    }

    if (matchedIds.length > 0) {
      const { error: updErr } = await supabase
        .from('sample_rfid_items')
        .update({ location_id, last_seen_at: nowIso, last_operator: op })
        .in('id', matchedIds);
      if (updErr) throw new Error(`刷新位置失败：${updErr.message}`);

      const logRows = matched.map((m) => ({
        item_id: m.id,
        style_no: m.style_no,
        item_label: `${m.style_no} ${m.color}·${m.piece_type}(${m.size})`,
        epc: m.epc,
        from_location: m.from_location,
        to_location: targetName,
        operator: op,
        action: 'rfid_scan'
      }));
      await supabase.from('sample_rfid_logs').insert(logRows);
    }

    // Items previously registered in this room (with an EPC) that were NOT detected in this scan
    const missing_from_room = (allActiveItems || [])
      .filter((it) => it.location_id === location_id && it.epc && !scannedSet.has(it.epc.toUpperCase()))
      .map((it) => ({
        id: it.id,
        style_no: it.style_no,
        style_name: styleNameMap.get(it.style_no) || it.style_no,
        color: it.color,
        size: it.size,
        piece_type: it.piece_type,
        epc: it.epc as string,
        last_seen_at: it.last_seen_at
      }));

    return {
      ok: true,
      target_location: targetName,
      scanned_total: cleanedEpcs.length,
      matched_count: matched.length,
      moved_count: matched.filter((m) => m.moved).length,
      matched,
      unknown_epcs,
      missing_from_room
    };
  },

  async importCsv(
    rows: {
      style_no: string;
      name?: string;
      category?: string;
      color?: string;
      size?: string;
      piece_type?: string;
      location?: string;
      epc?: string;
    }[],
    operator?: string
  ): Promise<{ ok: boolean; imported: number; skipped: string[] }> {
    const op = operator?.trim() || '批量导入';
    const nowIso = new Date().toISOString();

    const [{ data: locs }, { data: existingEpcs }] = await Promise.all([
      supabase.from('sample_rfid_locations').select('id, name'),
      supabase.from('sample_rfid_items').select('epc').eq('status', 'active').not('epc', 'is', null)
    ]);

    const locIdByName = new Map((locs || []).map((l) => [l.name, l.id]));
    const locIdSet = new Set((locs || []).map((l) => l.id));
    const usedEpcs = new Set((existingEpcs || []).map((x) => (x.epc || '').toUpperCase()));

    const stylesToUpsert = new Map<string, { style_no: string; name: string; category: string; updated_at: string }>();
    const groupCounts = new Map<string, number>();

    for (const r of rows) {
      const sno = (r.style_no || '').trim();
      if (!sno) continue;
      const color = (r.color || '默认色').trim();
      const size = (r.size || DEFAULT_SAMPLE_SIZE).trim();
      const gk = `${sno}::${color}::${size}`;
      groupCounts.set(gk, (groupCounts.get(gk) || 0) + 1);
    }

    const itemsToInsert: Record<string, unknown>[] = [];
    const logsToInsert: Record<string, unknown>[] = [];
    const skipped: string[] = [];

    for (const r of rows) {
      const sno = (r.style_no || '').trim();
      if (!sno) continue;
      const epc = normalizeEpc(r.epc);
      if (epc && usedEpcs.has(epc)) {
        skipped.push(`${sno}(${epc} 重复)`);
        continue;
      }
      if (epc) usedEpcs.add(epc);

      const color = (r.color || '默认色').trim();
      const size = (r.size || DEFAULT_SAMPLE_SIZE).trim();
      const piece = (r.piece_type || '单件').trim();
      const locRaw = (r.location || '样衣主区').trim();
      const locId = locIdByName.get(locRaw) || (locIdSet.has(locRaw) ? locRaw : 'main');
      const gk = `${sno}::${color}::${size}`;
      const isSet = (groupCounts.get(gk) || 0) > 1 || piece !== '单件';

      const cat = r.category || (isSet ? '套装' : '单件');
      if (!stylesToUpsert.has(sno)) {
        stylesToUpsert.set(sno, {
          style_no: sno,
          name: (r.name || sno).trim(),
          category: cat,
          updated_at: nowIso
        });
      }

      const id = makeId('imp');
      itemsToInsert.push({
        id,
        style_no: sno,
        color,
        size,
        piece_type: piece,
        set_group: isSet ? gk : '',
        epc,
        location_id: locId,
        last_seen_at: nowIso,
        last_operator: op,
        status: 'active',
        source: 'manual',
        note: ''
      });
      logsToInsert.push({
        item_id: id,
        style_no: sno,
        item_label: `${sno} ${color}·${piece}(${size})`,
        epc: epc || '',
        from_location: '',
        to_location: locRaw,
        operator: op,
        action: 'import'
      });
    }

    if (stylesToUpsert.size > 0) {
      const { error: sErr } = await supabase
        .from('sample_rfid_styles')
        .upsert(Array.from(stylesToUpsert.values()), { onConflict: 'style_no' });
      if (sErr) throw new Error(sErr.message);
    }

    if (itemsToInsert.length > 0) {
      const { error: iErr } = await supabase.from('sample_rfid_items').insert(itemsToInsert);
      if (iErr) throw new Error(iErr.message);
      await supabase.from('sample_rfid_logs').insert(logsToInsert);
    }

    return { ok: true, imported: itemsToInsert.length, skipped };
  },

  async addLocation(
    name: string,
    color: string,
    track_overdue = true,
    is_unavailable = false
  ): Promise<{ ok: boolean; id: string }> {
    const cleaned = name.trim();
    if (!cleaned) throw new Error('区域名称不能为空');
    const id = `loc_${Date.now().toString(36)}`;
    const { data: existing } = await supabase
      .from('sample_rfid_locations')
      .select('sort_order')
      .order('sort_order', { ascending: false })
      .limit(1);
    const nextOrder = ((existing && existing[0]?.sort_order) || 8) + 1;

    const { error } = await supabase.from('sample_rfid_locations').insert({
      id,
      name: cleaned,
      color: color || 'blue',
      is_home: false,
      track_overdue,
      is_unavailable,
      sort_order: nextOrder
    });
    if (error) throw new Error(`新增区域失败：${error.message}`);
    return { ok: true, id };
  },

  async deleteLocation(id: string): Promise<{ ok: boolean }> {
    const { count } = await supabase
      .from('sample_rfid_items')
      .select('*', { count: 'exact', head: true })
      .eq('location_id', id)
      .eq('status', 'active');
    if ((count || 0) > 0) {
      throw new Error(`该区域下还有 ${count} 件在库样衣，请先移走再删除`);
    }
    const { error } = await supabase.from('sample_rfid_locations').delete().eq('id', id).eq('is_home', false);
    if (error) throw new Error(`删除区域失败：${error.message}`);
    return { ok: true };
  },

  async updateSettings(payload: { overdue_hours?: number; studio_name?: string }): Promise<{ ok: boolean }> {
    const nowIso = new Date().toISOString();
    const upserts: { key: string; value: string; updated_at: string }[] = [];
    if (payload.overdue_hours !== undefined) {
      upserts.push({ key: 'overdue_hours', value: String(payload.overdue_hours), updated_at: nowIso });
    }
    if (payload.studio_name !== undefined && payload.studio_name.trim()) {
      upserts.push({ key: 'studio_name', value: payload.studio_name.trim(), updated_at: nowIso });
    }
    if (upserts.length > 0) {
      const { error } = await supabase.from('sample_rfid_settings').upsert(upserts, { onConflict: 'key' });
      if (error) throw new Error(`保存设置失败：${error.message}`);
    }
    return { ok: true };
  },

  async clearDemo(): Promise<{ ok: boolean }> {
    // Delete logs -> items -> styles
    await supabase.from('sample_rfid_logs').delete().neq('id', -1);
    await supabase.from('sample_rfid_items').delete().neq('id', '');
    await supabase.from('sample_rfid_styles').delete().neq('style_no', '');
    return { ok: true };
  },

  async resetDemo(): Promise<{ ok: boolean }> {
    await this.clearDemo();

    const now = Date.now();
    const hoursAgo = (h: number) => new Date(now - h * 3600000).toISOString();

    // Fetch real OPS images/names for 3 real LENAKIDS styles so demo looks authentic!
    const opsMatches = await this.lookupOpsBatch(['26120412', '26121704', '26120703']);
    const opsMap = new Map(opsMatches.map((m) => [m.style_no, m]));

    const demoStyles = [
      {
        style_no: '26120412',
        name: opsMap.get('26120412')?.product_name || '双面羊毛大衣两件套（大衣+大毛领）',
        category: '套装',
        image_url: opsMap.get('26120412')?.image_url || '',
        ops_synced: true,
        note: 'OPS 同步款 · 上下/配件分离演示'
      },
      {
        style_no: '26121704',
        name: opsMap.get('26121704')?.product_name || '气质公主风 90白鸭绒羽绒服',
        category: '单件',
        image_url: opsMap.get('26121704')?.image_url || '',
        ops_synced: true,
        note: '含 1 个 OPS 未上架补充色（雾霾蓝）'
      },
      {
        style_no: '26120703',
        name: opsMap.get('26120703')?.product_name || '高充绒鹅绒服（女宝）',
        category: '单件',
        image_url: opsMap.get('26120703')?.image_url || '',
        ops_synced: true,
        note: ''
      },
      {
        style_no: '26129901',
        name: '新款打样·法式学院风针织套装（未上OPS）',
        category: '套装',
        image_url: '',
        ops_synced: false,
        note: '纯手工建档新款示例'
      }
    ];

    const { error: sErr } = await supabase.from('sample_rfid_styles').upsert(demoStyles, { onConflict: 'style_no' });
    if (sErr) throw new Error(sErr.message);

    const demoItems = [
      // 26120412 - Scattered set demo (140): 大衣 in 大号直播间 (overdue 30h), 毛领 in 小也直播间!
      {
        id: 'demo_01',
        style_no: '26120412',
        color: '灰色',
        size: '140',
        piece_type: '双面羊毛大衣',
        set_group: '26120412::灰色::140',
        epc: 'E280117026120412000001',
        location_id: 'room_big',
        last_seen_at: hoursAgo(30),
        last_operator: '小雨',
        status: 'active',
        source: 'ops',
        note: '演示：超时未归 + 散套'
      },
      {
        id: 'demo_02',
        style_no: '26120412',
        color: '灰色',
        size: '140',
        piece_type: '大毛领',
        set_group: '26120412::灰色::140',
        epc: 'E280117026120412000002',
        location_id: 'room_xiaoye',
        last_seen_at: hoursAgo(3),
        last_operator: '小也助播',
        status: 'active',
        source: 'ops',
        note: '演示：与大衣分开在不同直播间'
      },
      // 26121704 - Multiple colors including a non-OPS color!
      {
        id: 'demo_03',
        style_no: '26121704',
        color: '米白色',
        size: '140',
        piece_type: '单件',
        set_group: '',
        epc: 'E280117026121704000001',
        location_id: 'main',
        last_seen_at: hoursAgo(2),
        last_operator: '小余',
        status: 'active',
        source: 'ops',
        note: ''
      },
      {
        id: 'demo_04',
        style_no: '26121704',
        color: '黑色',
        size: '140',
        piece_type: '单件',
        set_group: '',
        epc: 'E280117026121704000002',
        location_id: 'room_xiaoyu',
        last_seen_at: hoursAgo(5),
        last_operator: '小余',
        status: 'active',
        source: 'ops',
        note: ''
      },
      {
        id: 'demo_05',
        style_no: '26121704',
        color: '雾霾蓝',
        size: '140',
        piece_type: '单件',
        set_group: '',
        epc: 'E280117026121704000003',
        location_id: 'office_a',
        last_seen_at: hoursAgo(40),
        last_operator: '样衣管理员',
        status: 'active',
        source: 'manual',
        note: 'OPS 暂未上架的新颜色样衣'
      },
      // 26120703 - One in supplier_return (unavailable), one in warehouse_archive (unavailable), one in main
      {
        id: 'demo_06',
        style_no: '26120703',
        color: '粉色',
        size: '140',
        piece_type: '单件',
        set_group: '',
        epc: 'E280117026120703000001',
        location_id: 'main',
        last_seen_at: hoursAgo(1),
        last_operator: '小雨',
        status: 'active',
        source: 'ops',
        note: ''
      },
      {
        id: 'demo_07',
        style_no: '26120703',
        color: '蓝色',
        size: '140',
        piece_type: '单件',
        set_group: '',
        epc: 'E280117026120703000002',
        location_id: 'supplier_return',
        last_seen_at: hoursAgo(36),
        last_operator: '采买',
        status: 'active',
        source: 'ops',
        note: '寄回供应商改领口版型'
      },
      {
        id: 'demo_08',
        style_no: '26120703',
        color: '香槟色',
        size: '140',
        piece_type: '单件',
        set_group: '',
        epc: 'E280117026120703000003',
        location_id: 'warehouse_archive',
        last_seen_at: hoursAgo(72),
        last_operator: '仓库',
        status: 'active',
        source: 'ops',
        note: '大货品控留档样'
      },
      // 26129901 - Manual unreleased set in office_b (1 untagged)
      {
        id: 'demo_09',
        style_no: '26129901',
        color: '藏青色',
        size: '140',
        piece_type: '上装',
        set_group: '26129901::藏青色::140',
        epc: 'E280117026129901000001',
        location_id: 'office_b',
        last_seen_at: hoursAgo(4),
        last_operator: '小雨',
        status: 'active',
        source: 'manual',
        note: ''
      },
      {
        id: 'demo_10',
        style_no: '26129901',
        color: '藏青色',
        size: '140',
        piece_type: '下装',
        set_group: '26129901::藏青色::140',
        epc: null,
        location_id: 'office_b',
        last_seen_at: hoursAgo(4),
        last_operator: '小雨',
        status: 'active',
        source: 'manual',
        note: '演示：待补绑标签'
      }
    ];

    const { error: iErr } = await supabase.from('sample_rfid_items').insert(demoItems);
    if (iErr) throw new Error(iErr.message);

    await supabase.from('sample_rfid_logs').insert([
      {
        item_id: 'demo_01',
        style_no: '26120412',
        item_label: '26120412 灰色·双面羊毛大衣(140)',
        epc: 'E280117026120412000001',
        from_location: '样衣主区',
        to_location: '大号直播间',
        operator: '小雨',
        action: 'rfid_scan',
        created_at: hoursAgo(30)
      },
      {
        item_id: 'demo_02',
        style_no: '26120412',
        item_label: '26120412 灰色·大毛领(140)',
        epc: 'E280117026120412000002',
        from_location: '大号直播间',
        to_location: '小也直播间',
        operator: '小也助播',
        action: 'rfid_scan',
        created_at: hoursAgo(3)
      },
      {
        item_id: 'demo_07',
        style_no: '26120703',
        item_label: '26120703 蓝色·单件(140)',
        epc: 'E280117026120703000002',
        from_location: '样衣主区',
        to_location: '供应商寄回',
        operator: '采买',
        action: 'manual_move',
        created_at: hoursAgo(36)
      }
    ]);

    return { ok: true };
  }
};
