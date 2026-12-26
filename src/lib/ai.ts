import type { AiAnalysis, AiSettings, MediaItem, MediaKind } from './types';

// 실제 AI 연동 지점: 설정에 API 키가 있으면 OpenAI 호환 chat completions 엔드포인트를 호출하고,
// 없으면 규칙 기반 분석으로 동작한다. 두 경로 모두 같은 AiAnalysis JSON 스키마를 반환한다.

export function detectKind(mime: string, name: string): MediaKind {
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('video/')) return 'video';
  if (mime.startsWith('audio/')) return 'audio';
  if (mime === 'application/pdf' || mime.startsWith('text/') || /\.(docx?|pptx?|xlsx?|hwp|md)$/i.test(name)) return 'document';
  return 'other';
}

const COURSE_RULES: Array<[RegExp, string]> = [
  [/광고|캠페인|브랜드|advert/i, '광고와 미디어'],
  [/영상|편집|프리미어|premiere|video|촬영/i, '기초 편집론'],
  [/서체|폰트|타이포|레터링|font|typography/i, '서체조사'],
  [/ai|챗gpt|chatgpt|프롬프트|prompt/i, 'AI 기초와 윤리'],
  [/영어|english/i, '대학영어'],
  [/글쓰기|원고|essay/i, '글쓰기'],
];

const TAG_RULES: Array<[RegExp, string]> = [
  [/스크린샷|screenshot|캡처/i, '스크린샷'],
  [/과제|assignment|숙제/i, '과제'],
  [/발표|presentation|ppt/i, '발표'],
  [/레퍼런스|reference|참고/i, '레퍼런스'],
  [/포스터|poster/i, '포스터'],
  [/로고|logo/i, '로고'],
  [/회의|meeting/i, '회의'],
];

function tokenize(name: string): string[] {
  return name.replace(/\.[^.]+$/, '').split(/[\s_\-()[\]]+/).filter((t) => t.length >= 2);
}

export function analyzeByRules(item: Pick<MediaItem, 'id' | 'name' | 'kind' | 'mime' | 'size' | 'createdAt' | 'url'>): AiAnalysis {
  const hay = `${item.name} ${item.url ?? ''}`;
  const course = COURSE_RULES.find(([re]) => re.test(hay))?.[1] ?? '분류 불가';
  const tags = new Set<string>(TAG_RULES.filter(([re]) => re.test(hay)).map(([, t]) => t));
  tokenize(item.name).slice(0, 3).forEach((t) => tags.add(t));
  if (item.kind !== 'other') tags.add({ image: '사진', video: '영상', audio: '오디오', document: '문서', link: '링크', other: '기타' }[item.kind]);
  const matched = course !== '분류 불가';
  const confidence = matched ? 0.72 : tags.size > 1 ? 0.45 : 0.25;
  return {
    file_id: item.id,
    detected_type: item.kind,
    summary: matched
      ? `파일명에서 "${course}" 맥락이 감지됐습니다. 확인 후 확정해 주세요.`
      : '확인 필요: 파일명만으로 맥락을 확정하기 어려워 분류 불가로 표시했습니다.',
    tags: [...tags].slice(0, 6),
    suggested_course: course,
    suggested_project: '확인 필요',
    confidence,
    metadata: { mime: item.mime || 'unknown', size: item.size, created_at: new Date(item.createdAt).toISOString() },
    source: 'rule',
    needs_review: !matched || confidence < 0.6,
  };
}

const AI_PROMPT = `너는 미디어 아카이브 분류기다. 주어진 파일 정보를 분석해 아래 JSON만 출력해라. 확실하지 않으면 suggested_course에 "분류 불가", summary에 "확인 필요"를 포함해라. 환각으로 지어내지 마라.
{"detected_type":"image|video|audio|document|link|other","summary":"한 문장 요약","tags":["태그"],"suggested_course":"과목 또는 분류 불가","suggested_project":"프로젝트 또는 확인 필요","confidence":0.0}`;

export async function analyzeWithAi(
  item: Pick<MediaItem, 'id' | 'name' | 'kind' | 'mime' | 'size' | 'createdAt' | 'url'>,
  settings: AiSettings,
  fetchFn: typeof fetch = fetch,
): Promise<AiAnalysis> {
  if (!settings.apiKey) return analyzeByRules(item);
  const res = await fetchFn(settings.endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${settings.apiKey}` },
    body: JSON.stringify({
      model: settings.model,
      messages: [
        { role: 'system', content: AI_PROMPT },
        { role: 'user', content: JSON.stringify({ name: item.name, mime: item.mime, size: item.size, url: item.url ?? null }) },
      ],
      response_format: { type: 'json_object' },
    }),
  });
  if (!res.ok) throw new Error(`AI 요청 실패 (${res.status})`);
  const data = await res.json();
  const parsed = JSON.parse(data.choices?.[0]?.message?.content ?? '{}');
  const confidence = Math.min(1, Math.max(0, Number(parsed.confidence ?? 0)));
  return {
    file_id: item.id,
    detected_type: parsed.detected_type ?? item.kind,
    summary: String(parsed.summary ?? '확인 필요'),
    tags: Array.isArray(parsed.tags) ? parsed.tags.map(String).slice(0, 8) : [],
    suggested_course: String(parsed.suggested_course ?? '분류 불가'),
    suggested_project: String(parsed.suggested_project ?? '확인 필요'),
    confidence,
    metadata: { mime: item.mime || 'unknown', size: item.size },
    source: 'ai',
    needs_review: confidence < 0.6 || parsed.suggested_course === '분류 불가',
  };
}

// 선택형 AI 검색: 자연어 질의를 확장 키워드로 바꿔 로컬에서 매칭한다.
// 실제 임베딩 검색으로 교체할 지점은 이 함수다.
const SYNONYMS: Record<string, string[]> = {
  사진: ['image', '사진', '스크린샷'], 영상: ['video', '영상', '편집'], 과제: ['과제', 'assignment', '발표'],
  광고: ['광고', '캠페인', '브랜드'], 서체: ['서체', '폰트', '레터링', '타이포'],
};

export function expandQuery(q: string): string[] {
  const terms = new Set(tokenize(q.toLowerCase()));
  for (const [k, vs] of Object.entries(SYNONYMS)) if (q.includes(k)) vs.forEach((v) => terms.add(v));
  return [...terms];
}

export function matchesQuery(item: MediaItem, q: string, aiSearch: boolean): boolean {
  const hay = [item.name, item.summary, item.course, item.project, ...item.tags].join(' ').toLowerCase();
  if (!aiSearch) return hay.includes(q.toLowerCase());
  return expandQuery(q).some((t) => hay.includes(t.toLowerCase()));
}
