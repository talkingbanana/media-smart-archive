export type MediaKind = 'image' | 'video' | 'audio' | 'document' | 'link' | 'other';

export interface AiAnalysis {
  file_id: string;
  detected_type: MediaKind;
  summary: string;
  tags: string[];
  suggested_course: string;
  suggested_project: string;
  confidence: number; // 0~1
  metadata: Record<string, string | number>;
  source: 'rule' | 'ai';
  needs_review: boolean; // true면 "확인 필요"
}

export interface MediaItem {
  id: string;
  name: string;
  kind: MediaKind;
  mime: string;
  size: number;
  url?: string; // 링크 항목
  createdAt: number;
  folderId: string | null;
  tags: string[];
  course: string;
  project: string;
  summary: string;
  analysis?: AiAnalysis;
  confirmed: boolean; // 사용자가 분류를 확인했는지
}

export interface Folder {
  id: string;
  name: string;
}

export interface AiSettings {
  enabled: boolean; // AI 검색/분류 사용 여부
  endpoint: string;
  model: string;
  apiKey: string;
}
