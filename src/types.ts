export interface LocationItem {
  id: string;
  name: string;
  color: string;
  is_home: boolean;
  track_overdue: boolean;
  is_unavailable: boolean;
  sort_order: number;
}

export interface StyleRecord {
  style_no: string;
  name: string;
  category: string;
  image_url: string;
  ops_synced: boolean;
  note: string;
  created_at: string;
  updated_at: string;
}

export interface GarmentItem {
  id: string;
  style_no: string;
  style_name: string;
  style_category: string;
  style_image: string;
  color: string;
  size: string;
  piece_type: string;
  set_group: string;
  epc: string | null;
  location_id: string;
  location_name: string;
  location_color: string;
  is_home: boolean;
  track_overdue: boolean;
  is_unavailable: boolean;
  last_seen_at: string;
  last_operator: string;
  status: string;
  source: string;
  note: string;
  created_at: string;
  hours_since_seen: number;
  is_overdue: boolean;
  is_scattered_set: boolean;
  set_piece_count: number;
  set_location_ids: string[];
}

export interface MovementLog {
  id: number;
  item_id: string;
  style_no: string;
  item_label: string;
  epc: string;
  from_location: string;
  to_location: string;
  operator: string;
  action: 'bind' | 'rfid_scan' | 'manual_move' | 'recycle' | 'import' | string;
  created_at: string;
}

export interface SettingsState {
  overdue_hours: number;
  studio_name: string;
}

export interface BootstrapData {
  locations: LocationItem[];
  styles: StyleRecord[];
  items: GarmentItem[];
  settings: SettingsState;
  stats: {
    total_styles: number;
    total_items: number;
    tagged_items: number;
    untagged_items: number;
    overdue_items: number;
    unavailable_items: number;
    scattered_sets: number;
    by_location: Record<string, number>;
  };
}

export interface OpsColorOption {
  color: string;
  short_name: string;
  components: string[];
  is_set: boolean;
  image_url: string;
}

export interface OpsStyleMatch {
  style_no: string;
  product_name: string;
  image_url: string;
  colors: OpsColorOption[];
}

export interface OpsBatchMatch {
  style_no: string;
  product_name: string;
  image_url: string;
}

export interface ScanCommitResult {
  ok: boolean;
  target_location: string;
  scanned_total: number;
  matched_count: number;
  moved_count: number;
  matched: {
    id: string;
    style_no: string;
    style_name: string;
    color: string;
    size: string;
    piece_type: string;
    epc: string;
    from_location: string;
    to_location: string;
    moved: boolean;
  }[];
  unknown_epcs: string[];
  missing_from_room: {
    id: string;
    style_no: string;
    style_name: string;
    color: string;
    size: string;
    piece_type: string;
    epc: string;
    last_seen_at: string;
  }[];
}
