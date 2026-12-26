import { describe, expect, it } from 'vitest';
import { analyzeByRules, detectKind, expandQuery, matchesQuery } from './ai';
import type { MediaItem } from './types';

const base = { id: 'x', mime: 'image/png', size: 100, createdAt: 0 };

describe('detectKind', () => {
  it('mime으로 종류를 판정한다', () => {
    expect(detectKind('image/png', 'a.png')).toBe('image');
    expect(detectKind('video/mp4', 'a.mp4')).toBe('video');
    expect(detectKind('application/pdf', 'a.pdf')).toBe('document');
    expect(detectKind('', 'a.pptx')).toBe('document');
    expect(detectKind('', 'a.bin')).toBe('other');
  });
});

describe('analyzeByRules', () => {
  it('과목 맥락을 감지하고 스키마를 지킨다', () => {
    const r = analyzeByRules({ ...base, name: '광고 캠페인 포스터 과제.png', kind: 'image' });
    expect(r.suggested_course).toBe('광고와 미디어');
    expect(r.tags).toContain('과제');
    expect(r.confidence).toBeGreaterThan(0.6);
    expect(r.file_id).toBe('x');
  });
  it('확실하지 않으면 분류 불가·확인 필요로 표시한다', () => {
    const r = analyzeByRules({ ...base, name: 'IMG_0001.png', kind: 'image' });
    expect(r.suggested_course).toBe('분류 불가');
    expect(r.needs_review).toBe(true);
    expect(r.summary).toContain('확인 필요');
  });
});

describe('search', () => {
  const item = { name: '포스터 최종.png', summary: '', course: '광고와 미디어', project: '', tags: ['과제'] } as MediaItem;
  it('일반 검색은 부분 일치를 쓴다', () => {
    expect(matchesQuery(item, '포스터', false)).toBe(true);
    expect(matchesQuery(item, '영상', false)).toBe(false);
  });
  it('AI 검색은 질의를 확장한다', () => {
    expect(expandQuery('광고 자료')).toContain('캠페인');
    expect(matchesQuery(item, '광고 자료', true)).toBe(true);
  });
});
