import { useEffect, useMemo, useRef, useState } from 'react';
import type { AiSettings, Folder, MediaItem, MediaKind } from './lib/types';
import { analyzeByRules, analyzeWithAi, detectKind, matchesQuery } from './lib/ai';
import { deleteBlob, getBlobUrl, loadFolders, loadItems, loadSettings, putBlob, saveFolders, saveItems, saveSettings, uid } from './lib/store';

const KIND_LABEL: Record<MediaKind, string> = { image: '사진', video: '영상', audio: '오디오', document: '문서', link: '링크', other: '기타' };
const SUPPORTED = '사진·영상·오디오·PDF·텍스트·문서 파일과 웹 링크를 지원합니다.';
type View = 'dashboard' | 'library' | 'settings';
type Sort = 'new' | 'old' | 'name' | 'size';

const fmtSize = (n: number) => (n < 1024 ? `${n}B` : n < 1048576 ? `${(n / 1024).toFixed(1)}KB` : `${(n / 1048576).toFixed(1)}MB`);
const fmtDate = (t: number) => new Date(t).toLocaleDateString('ko-KR');

export default function App() {
  const [view, setView] = useState<View>('dashboard');
  const [items, setItems] = useState<MediaItem[]>(loadItems);
  const [folders, setFolders] = useState<Folder[]>(loadFolders);
  const [settings, setSettings] = useState<AiSettings>(loadSettings);
  const [query, setQuery] = useState('');
  const [kindFilter, setKindFilter] = useState<'all' | MediaKind>('all');
  const [folderFilter, setFolderFilter] = useState<string>('all');
  const [tagFilter, setTagFilter] = useState<string>('');
  const [sort, setSort] = useState<Sort>('new');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [linkUrl, setLinkUrl] = useState('');
  const [newFolder, setNewFolder] = useState('');
  const [dragging, setDragging] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => saveItems(items), [items]);
  useEffect(() => saveFolders(folders), [folders]);
  useEffect(() => saveSettings(settings), [settings]);

  const selected = items.find((i) => i.id === selectedId) ?? null;
  const allTags = useMemo(() => [...new Set(items.flatMap((i) => i.tags))].sort(), [items]);
  const reviewCount = items.filter((i) => !i.confirmed).length;

  const visible = useMemo(() => {
    let list = items.filter(
      (i) =>
        (kindFilter === 'all' || i.kind === kindFilter) &&
        (folderFilter === 'all' || i.folderId === folderFilter) &&
        (!tagFilter || i.tags.includes(tagFilter)) &&
        (!query || matchesQuery(i, query, settings.enabled)),
    );
    list = [...list].sort((a, b) =>
      sort === 'new' ? b.createdAt - a.createdAt : sort === 'old' ? a.createdAt - b.createdAt : sort === 'name' ? a.name.localeCompare(b.name) : b.size - a.size,
    );
    return list;
  }, [items, kindFilter, folderFilter, tagFilter, query, sort, settings.enabled]);

  async function addFiles(files: FileList | File[]) {
    const list = [...files];
    if (!list.length) return;
    const added: MediaItem[] = [];
    let dup = 0;
    for (const file of list) {
      if (items.some((i) => i.name === file.name && i.size === file.size) || added.some((i) => i.name === file.name && i.size === file.size)) { dup++; continue; }
      const base: MediaItem = {
        id: uid(), name: file.name, kind: detectKind(file.type, file.name), mime: file.type, size: file.size,
        createdAt: file.lastModified || Date.now(), folderId: folderFilter !== 'all' ? folderFilter : null,
        tags: [], course: '', project: '', summary: '', confirmed: false,
      };
      try { await putBlob(base.id, file); } catch { setNotice('파일 저장에 실패한 항목이 있습니다. 브라우저 저장 공간을 확인해 주세요.'); }
      let analysis;
      try { analysis = settings.enabled ? await analyzeWithAi(base, settings) : analyzeByRules(base); }
      catch { analysis = analyzeByRules(base); setNotice('AI 분석에 실패해 규칙 기반 분류로 대체했습니다.'); }
      added.push({ ...base, tags: analysis.tags, course: analysis.suggested_course, project: analysis.suggested_project, summary: analysis.summary, analysis });
    }
    if (added.length) setItems((prev) => [...added, ...prev]);
    setNotice(`${added.length}개 추가됨${dup ? ` · 중복 ${dup}개 건너뜀` : ''}. 분류를 확인해 주세요.`);
    setView('library');
  }

  async function addLink() {
    const url = linkUrl.trim();
    if (!/^https?:\/\//.test(url)) { setNotice('http:// 또는 https:// 로 시작하는 링크를 입력해 주세요.'); return; }
    const base: MediaItem = {
      id: uid(), name: url.replace(/^https?:\/\//, '').slice(0, 60), kind: 'link', mime: 'text/uri-list', size: 0, url,
      createdAt: Date.now(), folderId: null, tags: [], course: '', project: '', summary: '', confirmed: false,
    };
    let analysis;
    try { analysis = settings.enabled ? await analyzeWithAi(base, settings) : analyzeByRules(base); }
    catch { analysis = analyzeByRules(base); }
    setItems((prev) => [{ ...base, tags: analysis.tags, course: analysis.suggested_course, project: analysis.suggested_project, summary: analysis.summary, analysis }, ...prev]);
    setLinkUrl(''); setView('library'); setNotice('링크가 추가됐습니다. 분류를 확인해 주세요.');
  }

  const patch = (id: string, p: Partial<MediaItem>) => setItems((prev) => prev.map((i) => (i.id === id ? { ...i, ...p } : i)));
  async function remove(item: MediaItem) {
    await deleteBlob(item.id);
    setItems((prev) => prev.filter((i) => i.id !== item.id));
    setSelectedId(null); setNotice('삭제했습니다.');
  }

  return (
    <div className="app">
      <a className="skip" href="#main">본문으로 건너뛰기</a>
      <header>
        <h1>MediaFlow AI</h1>
        <p>흩어진 미디어 소스를 프로젝트 맥락으로 연결하는 AI 아카이브</p>
        <nav aria-label="주요 화면">
          {([['dashboard', '대시보드'], ['library', '라이브러리'], ['settings', '설정']] as Array<[View, string]>).map(([v, label]) => (
            <button key={v} aria-current={view === v ? 'page' : undefined} className={view === v ? 'active' : ''} onClick={() => setView(v)}>{label}</button>
          ))}
        </nav>
      </header>

      <main id="main">
        {notice && <p role="status" className="notice">{notice}</p>}

        <section
          className={`dropzone${dragging ? ' dragging' : ''}`}
          aria-label="파일 업로드"
          onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => { e.preventDefault(); setDragging(false); void addFiles(e.dataTransfer.files); }}
        >
          <p><strong>파일을 끌어다 놓거나</strong> 선택해서 올리면 AI가 과목·프로젝트·태그를 제안합니다.</p>
          <p className="muted">{SUPPORTED}</p>
          <button onClick={() => fileRef.current?.click()}>파일 선택</button>
          <input ref={fileRef} type="file" multiple hidden onChange={(e) => { if (e.target.files) void addFiles(e.target.files); e.target.value = ''; }} />
          <div className="link-row">
            <label htmlFor="link">링크 추가</label>
            <input id="link" value={linkUrl} onChange={(e) => setLinkUrl(e.target.value)} placeholder="https://…" onKeyDown={(e) => e.key === 'Enter' && void addLink()} />
            <button onClick={() => void addLink()}>추가</button>
          </div>
        </section>

        {view === 'dashboard' && (
          <section aria-label="대시보드">
            <div className="stats">
              <div><strong>{items.length}</strong><span>전체 항목</span></div>
              <div><strong>{reviewCount}</strong><span>확인 필요</span></div>
              <div><strong>{folders.length}</strong><span>폴더</span></div>
              <div><strong>{allTags.length}</strong><span>태그</span></div>
            </div>
            <h2>종류별 현황</h2>
            <ul className="kind-list">
              {(Object.keys(KIND_LABEL) as MediaKind[]).map((k) => (
                <li key={k}><button onClick={() => { setKindFilter(k); setView('library'); }}>{KIND_LABEL[k]} {items.filter((i) => i.kind === k).length}개</button></li>
              ))}
            </ul>
            <h2>최근 항목</h2>
            {items.length === 0 ? <p className="muted">아직 항목이 없습니다. 위에서 첫 파일을 올려 보세요.</p> : (
              <ul className="recent">{items.slice(0, 5).map((i) => (
                <li key={i.id}><button onClick={() => { setSelectedId(i.id); setView('library'); }}>{i.name}</button> <span className="muted">{KIND_LABEL[i.kind]} · {fmtDate(i.createdAt)}{i.confirmed ? '' : ' · 확인 필요'}</span></li>
              ))}</ul>
            )}
          </section>
        )}

        {view === 'library' && (
          <section aria-label="라이브러리">
            <div className="toolbar">
              <label>검색 <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={settings.enabled ? 'AI 검색: 자연어로 입력' : '파일명·태그·과목'} /></label>
              <label>종류 <select value={kindFilter} onChange={(e) => setKindFilter(e.target.value as 'all' | MediaKind)}>
                <option value="all">전체</option>{(Object.keys(KIND_LABEL) as MediaKind[]).map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
              </select></label>
              <label>폴더 <select value={folderFilter} onChange={(e) => setFolderFilter(e.target.value)}>
                <option value="all">전체</option>{folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
              </select></label>
              <label>정렬 <select value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
                <option value="new">최신순</option><option value="old">오래된순</option><option value="name">이름순</option><option value="size">크기순</option>
              </select></label>
              <label className="check"><input type="checkbox" checked={settings.enabled} onChange={(e) => setSettings({ ...settings, enabled: e.target.checked })} /> AI 검색</label>
            </div>

            <div className="folder-row">
              <label htmlFor="new-folder">새 폴더</label>
              <input id="new-folder" value={newFolder} onChange={(e) => setNewFolder(e.target.value)} />
              <button onClick={() => { if (newFolder.trim()) { setFolders([...folders, { id: uid(), name: newFolder.trim() }]); setNewFolder(''); } }}>폴더 만들기</button>
              {allTags.length > 0 && <span className="tags">태그: {allTags.map((t) => (
                <button key={t} className={tagFilter === t ? 'chip active' : 'chip'} onClick={() => setTagFilter(tagFilter === t ? '' : t)}>{t}</button>
              ))}</span>}
            </div>

            {query && <p className="muted">{settings.enabled ? 'AI 검색 결과' : '일반 검색 결과'} {visible.length}건</p>}
            {visible.length === 0 ? <p className="muted">{items.length === 0 ? '아직 항목이 없습니다.' : '조건에 맞는 항목이 없습니다. 검색어나 필터를 바꿔 보세요.'}</p> : (
              <ul className="grid">
                {visible.map((i) => (
                  <li key={i.id} className="card">
                    <Thumb item={i} />
                    <button className="card-title" onClick={() => setSelectedId(i.id)}>{i.name}</button>
                    <p className="muted">{KIND_LABEL[i.kind]} · {fmtSize(i.size)} · {fmtDate(i.createdAt)}</p>
                    <p>{i.course || '분류 불가'}{i.confirmed ? '' : ' · 확인 필요'}</p>
                    <p className="tags">{i.tags.map((t) => <span key={t} className="chip">{t}</span>)}</p>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        {view === 'settings' && (
          <section aria-label="설정" className="settings">
            <h2>AI 설정</h2>
            <p className="muted">키가 없으면 규칙 기반 분류로 동작합니다. 키를 입력하면 OpenAI 호환 엔드포인트로 실제 AI 분류를 호출합니다. 키는 이 브라우저에만 저장됩니다.</p>
            <label className="check"><input type="checkbox" checked={settings.enabled} onChange={(e) => setSettings({ ...settings, enabled: e.target.checked })} /> AI 분류·AI 검색 사용</label>
            <label>엔드포인트 <input value={settings.endpoint} onChange={(e) => setSettings({ ...settings, endpoint: e.target.value })} /></label>
            <label>모델 <input value={settings.model} onChange={(e) => setSettings({ ...settings, model: e.target.value })} /></label>
            <label>API 키 <input type="password" value={settings.apiKey} onChange={(e) => setSettings({ ...settings, apiKey: e.target.value })} placeholder="비워 두면 규칙 기반" /></label>
          </section>
        )}
      </main>

      {selected && (
        <Detail item={selected} folders={folders} onClose={() => setSelectedId(null)} onPatch={patch} onRemove={() => void remove(selected)} />
      )}
      <footer className="muted">데이터는 이 브라우저(IndexedDB/localStorage)에만 저장됩니다.</footer>
    </div>
  );
}

function Thumb({ item }: { item: MediaItem }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let alive = true; let obj: string | null = null;
    if (item.kind === 'image') void getBlobUrl(item.id).then((u) => { if (alive) { obj = u; setUrl(u); } });
    return () => { alive = false; if (obj) URL.revokeObjectURL(obj); };
  }, [item.id, item.kind]);
  if (url) return <img className="thumb" src={url} alt={`${item.name} 미리보기`} />;
  return <div className="thumb placeholder" aria-hidden="true">{KIND_LABEL[item.kind]}</div>;
}

function Detail({ item, folders, onClose, onPatch, onRemove }: {
  item: MediaItem; folders: Folder[]; onClose: () => void;
  onPatch: (id: string, p: Partial<MediaItem>) => void; onRemove: () => void;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const [tagInput, setTagInput] = useState('');
  useEffect(() => {
    let obj: string | null = null;
    if (!item.url) void getBlobUrl(item.id).then((u) => { obj = u; setUrl(u); });
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => { if (obj) URL.revokeObjectURL(obj); window.removeEventListener('keydown', onKey); };
  }, [item.id, item.url, onClose]);

  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-label={`${item.name} 상세`}>
      <div className="dialog">
        <button className="close" onClick={onClose} aria-label="닫기">×</button>
        <h2>{item.name}</h2>
        {item.kind === 'image' && url && <img className="preview" src={url} alt={`${item.name} 미리보기`} />}
        {item.kind === 'video' && url && <video className="preview" src={url} controls />}
        {item.kind === 'audio' && url && <audio src={url} controls />}
        {item.kind === 'document' && url && item.mime === 'application/pdf' && <iframe className="preview" src={url} title={`${item.name} 미리보기`} />}
        {item.kind === 'link' && item.url && <p><a href={item.url} target="_blank" rel="noreferrer">{item.url}</a></p>}
        {!url && !item.url && <p className="muted">미리보기를 표시할 수 없는 형식입니다.</p>}

        <dl className="meta">
          <div><dt>종류</dt><dd>{KIND_LABEL[item.kind]} ({item.mime || 'unknown'})</dd></div>
          <div><dt>크기</dt><dd>{fmtSize(item.size)}</dd></div>
          <div><dt>날짜</dt><dd>{fmtDate(item.createdAt)}</dd></div>
          {item.analysis && <div><dt>AI 신뢰도</dt><dd>{Math.round(item.analysis.confidence * 100)}% ({item.analysis.source === 'ai' ? 'AI' : '규칙 기반'}){item.analysis.needs_review ? ' · 확인 필요' : ''}</dd></div>}
        </dl>

        <label>요약 <textarea value={item.summary} onChange={(e) => onPatch(item.id, { summary: e.target.value })} rows={2} /></label>
        <label>과목 <input value={item.course} onChange={(e) => onPatch(item.id, { course: e.target.value })} /></label>
        <label>프로젝트 <input value={item.project} onChange={(e) => onPatch(item.id, { project: e.target.value })} /></label>
        <label>폴더 <select value={item.folderId ?? ''} onChange={(e) => onPatch(item.id, { folderId: e.target.value || null })}>
          <option value="">폴더 없음</option>{folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
        </select></label>

        <div>
          <p>태그</p>
          <p className="tags">{item.tags.map((t) => (
            <span key={t} className="chip">{t} <button aria-label={`${t} 태그 삭제`} onClick={() => onPatch(item.id, { tags: item.tags.filter((x) => x !== t) })}>×</button></span>
          ))}</p>
          <div className="link-row">
            <input aria-label="새 태그" value={tagInput} onChange={(e) => setTagInput(e.target.value)} placeholder="새 태그" />
            <button onClick={() => { const t = tagInput.trim(); if (t && !item.tags.includes(t)) onPatch(item.id, { tags: [...item.tags, t] }); setTagInput(''); }}>태그 추가</button>
          </div>
        </div>

        {item.analysis && <details><summary>AI 분석 JSON</summary><pre>{JSON.stringify(item.analysis, null, 2)}</pre></details>}
        <div className="actions">
          <button className="primary" onClick={() => { onPatch(item.id, { confirmed: true }); onClose(); }}>분류 확인 완료</button>
          <button onClick={onRemove}>삭제</button>
        </div>
      </div>
    </div>
  );
}
