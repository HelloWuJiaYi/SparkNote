export type Folder = {
  id: string;
  name: string;
  parent_id: string | null;
  is_default: boolean;
  is_pinned: boolean;
  sort_order?: number;
  created_at: string;
  updated_at: string;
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
export type StatusState = { kind: 'ok' | 'busy' | 'unsaved' | 'warning' | 'error'; text: string };

export type TodoPriority = 'low' | 'normal' | 'urgent';
export type Todo = {
  id: string;
  text: string;
  completed: boolean;
  priority: TodoPriority;
  sort_order: number;
  revision: number;
  created_at: string;
  updated_at: string;
};
