export type ColorTag = {
  id: string;
  name: string;
  color_value: string;
  sort_order: number;
};

export type TextTag = {
  id: string;
  name: string;
  usage_count?: number;
  created_at?: string;
  updated_at?: string;
};

export type Folder = {
  id: string;
  name: string;
  is_default: boolean;
  is_pinned: boolean;
  sort_order?: number;
  created_at: string;
  updated_at: string;
  deleted_at?: string | null;
  color_tags: ColorTag[];
  text_tags: TextTag[];
};

export type Note = {
  id: string;
  folder_id: string;
  folder_name?: string;
  title: string | null;
  content: string;
  is_pinned: boolean;
  sort_order?: number;
  revision: number;
  created_at: string;
  updated_at: string;
  deleted_at?: string | null;
  color_tags: ColorTag[];
  text_tags: TextTag[];
};

export type Backup = {
  id: string;
  version: number;
  file_name: string;
  file_path: string;
  size_bytes: number;
  checksum?: string;
  created_at: string;
};

export type StatusKind = 'ok' | 'busy' | 'warning' | 'error';

export type StatusState = {
  kind: StatusKind;
  text: string;
};

export type Mode = 'normal' | 'search' | 'trash';
