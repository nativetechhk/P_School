'use client';

import { useEffect, useState, useCallback, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { api } from '@/lib/client';

interface Work { id: string; who: string; promptZh?: string; url: string; thumbUrl?: string; teacherHeart: number; status: string }
interface Cls { id: string; name: string }
interface Lesson { id: string; title: string; lessonNo: number }
interface CarouselEntry { studentId: string; who: string; username: string; hasCarousel: boolean; url: string | null }

function Present() {
  const sp = useSearchParams();
  const [classId, setClassId] = useState(sp.get('classId') ?? '');
  const [lessonId, setLessonId] = useState(sp.get('lessonId') ?? '');
  const [classes, setClasses] = useState<Cls[]>([]);
  const [lessons, setLessons] = useState<Lesson[]>([]);
  const [mode, setMode] = useState<'A' | 'B' | 'C' | 'D'>('A');
  const [works, setWorks] = useState<Work[]>([]);
  const [zoom, setZoom] = useState<Work | null>(null);
  const [steps, setSteps] = useState<{ text: string; worksheetQ?: string }[]>([]);
  const [carousels, setCarousels] = useState<CarouselEntry[]>([]);
  const [presentIdx, setPresentIdx] = useState<number | null>(null); // 正在發表邊位（carousels 中有 carousel 者）

  useEffect(() => { api<{ classes: Cls[] }>('/api/admin/classes').then((r) => { setClasses(r.classes); if (!classId && r.classes[0]) setClassId(r.classes[0].id); }); }, []); // eslint-disable-line
  useEffect(() => { api<{ lessons: Lesson[] }>('/api/lessons').then((r) => { setLessons(r.lessons); if (!lessonId && r.lessons[0]) setLessonId(r.lessons[0].id); }).catch(() => {}); }, []); // eslint-disable-line

  const loadWorks = useCallback(async () => {
    if (!classId || !lessonId) return;
    const r = await api<{ artifacts: Work[] }>(`/api/admin/works?classId=${classId}&lessonId=${lessonId}&status=ok`);
    setWorks(r.artifacts);
  }, [classId, lessonId]);

  useEffect(() => { loadWorks(); }, [loadWorks]);

  // 作品發表（模式 D）：載入本班各學生第 6 節輪播
  const loadCarousels = useCallback(async () => {
    if (!classId) return;
    const r = await api<{ students: CarouselEntry[] }>(`/api/admin/carousels?classId=${classId}`);
    setCarousels(r.students);
  }, [classId]);
  useEffect(() => { if (mode === 'D') loadCarousels(); }, [mode, loadCarousels]);

  const withCarousel = carousels.filter((c) => c.hasCarousel);

  // 載入步驟卡（模式 B）
  useEffect(() => {
    if (!lessonId) return;
    import('@/lib/client').then(async () => {
      const r = await fetch(`/api/lessons`).then((x) => x.json()).catch(() => null);
      void r;
    });
  }, [lessonId]);

  // SSE 新作品飛入 + 隱藏（§3.5）
  useEffect(() => {
    if (!classId) return;
    const es = new EventSource(`/api/events?classId=${classId}&lessonId=${lessonId}`);
    es.addEventListener('artifact_new', () => loadWorks());
    es.addEventListener('artifact_hidden', (ev) => {
      const d = JSON.parse((ev as MessageEvent).data);
      setWorks((w) => w.filter((x) => x.id !== d.artifactId));
    });
    es.addEventListener('artifact_heart', (ev) => {
      const d = JSON.parse((ev as MessageEvent).data);
      setWorks((w) => w.map((x) => (x.id === d.artifactId ? { ...x, teacherHeart: d.hearts } : x)));
    });
    return () => es.close();
  }, [classId, lessonId, loadWorks]);

  // 鍵盤快捷：1/2/3 切模式、F 全螢幕、H 隱藏當前（§3.5）
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === '1') setMode('A');
      else if (e.key === '2') setMode('B');
      else if (e.key === '3') setMode('C');
      else if (e.key === '4') setMode('D');
      else if (e.key.toLowerCase() === 'f') { if (!document.fullscreenElement) document.documentElement.requestFullscreen(); else document.exitFullscreen(); }
      else if (e.key.toLowerCase() === 'h' && zoom) {
        api('/api/admin/works', { method: 'PUT', json: { id: zoom.id, status: 'hidden' } });
        setWorks((w) => w.filter((x) => x.id !== zoom.id)); setZoom(null);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [zoom]);

  async function heart(w: Work) {
    await api('/api/admin/works', { method: 'PUT', json: { id: w.id, teacherHeart: w.teacherHeart + 1 } });
  }

  // 發表中：← → 切換上一／下一位、ESC 退出
  useEffect(() => {
    if (presentIdx === null) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === 'ArrowRight') setPresentIdx((i) => (i === null ? i : (i + 1) % withCarousel.length));
      else if (e.key === 'ArrowLeft') setPresentIdx((i) => (i === null ? i : (i - 1 + withCarousel.length) % withCarousel.length));
      else if (e.key === 'Escape') setPresentIdx(null);
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [presentIdx, withCarousel.length]);

  return (
    <div style={{ minHeight: '100vh', background: '#0f0b1a', color: '#fff', padding: 20 }}>
      <div style={{ display: 'flex', gap: 12, alignItems: 'center', marginBottom: 16, flexWrap: 'wrap' }}>
        <select value={classId} onChange={(e) => setClassId(e.target.value)} style={{ padding: 8, borderRadius: 8 }}>
          {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <select value={lessonId} onChange={(e) => setLessonId(e.target.value)} style={{ padding: 8, borderRadius: 8 }}>
          {lessons.map((l) => <option key={l.id} value={l.id}>第 {l.lessonNo} 節 {l.title}</option>)}
        </select>
        <div style={{ display: 'flex', gap: 6 }}>
          {(['A', 'B', 'C', 'D'] as const).map((m, i) => (
            <button key={m} onClick={() => setMode(m)} className="btn" style={{ minHeight: 44, background: mode === m ? 'var(--color-accent)' : '#2a2340' }}>
              {i + 1}. {m === 'A' ? '作品牆' : m === 'B' ? '步驟卡' : m === 'C' ? '示範生成' : '作品發表'}
            </button>
          ))}
        </div>
        <span style={{ marginLeft: 'auto', opacity: 0.6 }}>快捷：1/2/3/4 切模式 · F 全螢幕 · H 隱藏（放大時）</span>
      </div>

      {mode === 'A' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(220px,1fr))', gap: 16 }}>
          {works.map((w) => (
            <div key={w.id} className="flyin" onClick={() => setZoom(w)} style={{ background: '#1b1530', borderRadius: 16, overflow: 'hidden', cursor: 'zoom-in', position: 'relative' }}>
              <img src={w.thumbUrl ?? w.url} alt={w.promptZh} style={{ width: '100%', aspectRatio: '1', objectFit: 'cover' }} />
              <div style={{ padding: 8, fontSize: 14 }}>{w.who} {w.teacherHeart > 0 && '❤'.repeat(w.teacherHeart)}</div>
            </div>
          ))}
          {!works.length && <div style={{ gridColumn: '1/-1', textAlign: 'center', opacity: 0.5, fontSize: 24, padding: 60 }}>等緊同學作品…</div>}
        </div>
      )}

      {mode === 'B' && (
        <div style={{ display: 'grid', placeItems: 'center', minHeight: '70vh', textAlign: 'center' }}>
          <div>
            <div style={{ fontSize: 28, opacity: 0.6 }}>{lessons.find((l) => l.id === lessonId)?.title}</div>
            <div style={{ fontSize: 56, fontWeight: 800, maxWidth: 1000 }}>睇住大螢幕，跟住導師一步步做！</div>
            <div style={{ fontSize: 24, opacity: 0.5, marginTop: 20 }}>（步驟卡內容見學生端「今日做咩？」）</div>
          </div>
        </div>
      )}

      {mode === 'C' && <DemoGenerate lessonId={lessonId} lessons={lessons} />}

      {mode === 'D' && (
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16, flexWrap: 'wrap' }}>
            <div style={{ fontSize: 24, fontWeight: 800 }}>🎠 作品發表（第 6 節輪播）</div>
            <span style={{ opacity: 0.6 }}>撳同學名開佢嘅作品；發表時用 ← → 切換、Esc 退出</span>
            <button className="btn" style={{ minHeight: 40, marginLeft: 'auto', background: '#2a2340' }} onClick={loadCarousels}>↻ 重新整理</button>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(180px,1fr))', gap: 12 }}>
            {carousels.map((c) => {
              const idx = withCarousel.findIndex((x) => x.studentId === c.studentId);
              return (
                <button key={c.studentId} disabled={!c.hasCarousel}
                  onClick={() => c.hasCarousel && setPresentIdx(idx)}
                  style={{
                    minHeight: 72, borderRadius: 14, border: 'none', cursor: c.hasCarousel ? 'pointer' : 'not-allowed',
                    background: c.hasCarousel ? 'var(--color-accent)' : '#241f33', color: c.hasCarousel ? '#fff' : '#6b6480',
                    fontSize: 20, fontWeight: 700, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 4,
                  }}>
                  <span>{c.who}</span>
                  <span style={{ fontSize: 13, opacity: 0.85 }}>{c.hasCarousel ? '▶️ 播放' : '未做'}</span>
                </button>
              );
            })}
            {!carousels.length && <div style={{ gridColumn: '1/-1', textAlign: 'center', opacity: 0.5, fontSize: 22, padding: 50 }}>此班未有學生，或未揀班別</div>}
          </div>
          <div style={{ marginTop: 14, opacity: 0.6 }}>已完成輪播：{withCarousel.length} / {carousels.length} 位</div>
        </div>
      )}

      {presentIdx !== null && withCarousel[presentIdx] && (
        <div style={{ position: 'fixed', inset: 0, background: '#000', zIndex: 200, display: 'flex', flexDirection: 'column' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '8px 16px', background: '#0f0b1a', color: '#fff' }}>
            <span style={{ fontSize: 22, fontWeight: 800 }}>{withCarousel[presentIdx].who}</span>
            <span style={{ opacity: 0.5 }}>{presentIdx + 1} / {withCarousel.length}</span>
            <div style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
              <button className="btn" style={{ minHeight: 40, background: '#2a2340' }} onClick={() => setPresentIdx((i) => (i === null ? i : (i - 1 + withCarousel.length) % withCarousel.length))}>← 上一位</button>
              <button className="btn" style={{ minHeight: 40, background: '#2a2340' }} onClick={() => setPresentIdx((i) => (i === null ? i : (i + 1) % withCarousel.length))}>下一位 →</button>
              <button className="btn" style={{ minHeight: 40 }} onClick={() => setPresentIdx(null)}>✕ 退出</button>
            </div>
          </div>
          <iframe key={withCarousel[presentIdx].studentId} src={withCarousel[presentIdx].url ?? ''} title={withCarousel[presentIdx].who}
            allow="fullscreen" style={{ flex: 1, width: '100%', border: 'none', background: '#000' }} />
        </div>
      )}

      {zoom && (
        <div onClick={() => setZoom(null)} style={{ position: 'fixed', inset: 0, background: '#000d', display: 'grid', placeItems: 'center', zIndex: 100 }}>
          <div onClick={(e) => e.stopPropagation()} style={{ textAlign: 'center' }}>
            <img src={zoom.url} alt={zoom.promptZh} style={{ maxHeight: '75vh', borderRadius: 14 }} />
            <div style={{ marginTop: 14, fontSize: 24 }}>{zoom.who} · {zoom.promptZh}</div>
            <div style={{ marginTop: 10, display: 'flex', gap: 12, justifyContent: 'center' }}>
              <button className="btn" onClick={() => heart(zoom)}>❤ 加星</button>
              <span style={{ alignSelf: 'center', opacity: 0.6 }}>撳 H 即時隱藏</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function DemoGenerate({ lessonId, lessons }: { lessonId: string; lessons: Lesson[] }) {
  void lessons;
  const [img, setImg] = useState('');
  const [prompt, setPrompt] = useState('');
  const [busy, setBusy] = useState(false);
  async function gen() {
    setBusy(true); setImg('');
    try {
      const r = await api<{ dataUrl: string; promptSent: string }>('/api/admin/prompts/test-generate', {
        json: { lessonId, slots: { A: 's_dragon', B: 'e_skycity', C: 'd_rainbow', D: 'style_cartoon' } },
      });
      setImg(r.dataUrl); setPrompt(r.promptSent);
    } catch (e) { alert((e as Error).message); }
    setBusy(false);
  }
  return (
    <div style={{ display: 'grid', placeItems: 'center', minHeight: '70vh' }}>
      <div style={{ textAlign: 'center' }}>
        <button className="btn lg" onClick={gen} disabled={busy}>{busy ? 'AI 畫緊…' : '🎬 示範生成（不計學生配額）'}</button>
        {prompt && <pre style={{ opacity: 0.6, maxWidth: 700, whiteSpace: 'pre-wrap', margin: '14px auto' }}>{prompt}</pre>}
        {img && <img src={img} alt="示範" style={{ maxHeight: '55vh', borderRadius: 14, marginTop: 14 }} />}
      </div>
    </div>
  );
}

export default function Page() { return <Suspense><Present /></Suspense>; }
