import { BlockNotePanel } from '@/modules/reader/components/pdf-reader/BlockNotePanel';
import { TooltipProvider } from '@/components/ui/tooltip';
import { ToastContext } from '@/shared/hooks/useToast';
import { blockNoteConnector } from '@/modules/reader/components/pdf-reader/blockNoteConnector';
// Throwaway UI prototype. Block notes and positional annotations stay in memory; no workspace IPC.
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { createRoot } from 'react-dom/client';
import { ArrowLeft, ArrowRight, BookOpen, ChevronDown, ChevronUp, GripHorizontal, MessageSquare, MoveUpRight, Pin, RotateCcw, StickyNote, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import '../styles/globals.css';
import './floating-notes-prototype.css';

type Variant = 'A' | 'B' | 'C';
type Position = { x: number; y: number };
type BlockNote = { id: number; title: string; text: string; block: number; open: boolean; folded: boolean; locked: boolean; position: Position | null };
type PositionAnnotation = { id: number; block: number; quote: string; text: string };
const variants = {
  A: { name: '双侧页边', description: '宽屏预留左右笔记区；窄屏集中到右侧。拖动笔记，所属块保持不变。' },
  B: { name: '自由布局', description: '拖动笔记标题栏调整位置；移动浮窗不会改变笔记绑定的块。' },
  C: { name: '专注布局', description: '一次展开一条块笔记，保留位置批注；笔记仍可自由移动。' },
};
const initialNotes: BlockNote[] = [
  { id: 1, title: '关键观点', text: '不要只比较预测精度。\n这篇论文更值得关注的是：拥堵如何沿路网传播，以及模型能否解释这种传播。', block: 0, open: true, folded: false, locked: false, position: null },
  { id: 2, title: '待核实的问题', text: '训练数据和测试数据是否来自同一座城市？\n如果换一个路网，图结构需要重新训练吗？', block: 1, open: true, folded: false, locked: false, position: null },
  { id: 3, title: '我的研究思路', text: '把局部拥堵作为事件，结合时序记忆建立长期预测。\n下一步：对照自己的实验，整理跨区域迁移的结果。', block: 2, open: false, folded: false, locked: false, position: null },
];
const initialAnnotations: PositionAnnotation[] = [
  { id: 1, block: 0, quote: 'Spatial relationships and temporal patterns', text: '这两个因素分别如何建模？关注后面的消融实验。' },
  { id: 2, block: 2, quote: 'earlier traffic events', text: '这里的“事件”需要一个明确的时间窗口。' },
];
const paragraphs = [
  'Traffic forecasting is essential for the operation of intelligent transportation systems. Beyond estimating future conditions, a useful model should help researchers understand how congestion emerges and propagates through a road network. Spatial relationships and temporal patterns provide complementary evidence for this task.',
  'Graph-based models represent intersections as nodes and road connections as edges. This representation captures local dependencies, but the transfer of learned patterns to an unfamiliar network remains an open question. Evaluation across cities can reveal whether a model learns general mechanisms or memorizes a particular topology.',
  'A promising direction is to combine short-term observations with persistent memory. Rather than treating each observation independently, a model can retrieve earlier traffic events and compare their development. Such comparisons may support both prediction and interpretation in complex transportation networks.',
];

function Prototype() {
  const [variant, setVariant] = useState<Variant>(() => { const v = new URLSearchParams(location.search).get('variant'); return v === 'B' || v === 'C' ? v : 'A'; });
  const [notes, setNotes] = useState(initialNotes);
  const [saved, setSaved] = useState(() => new Map(initialNotes.map(n => [n.id, n.text])));
  const [annotations, setAnnotations] = useState(initialAnnotations);
  const [active, setActive] = useState(1);
  const [annotationId, setAnnotationId] = useState<number | null>(null);
  const [hidden, setHidden] = useState(false);
  const [annotationUnderlines, setAnnotationUnderlines] = useState(true);
  const [message, setMessage] = useState('示例内容 · 刷新后重置');
  const [lines, setLines] = useState<{ id: number; path: string }[]>([]);
  const stage = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; x: number; y: number; left: number; top: number } | null>(null);
  const update = (id: number, patch: Partial<BlockNote>) => setNotes(current => current.map(n => n.id === id ? { ...n, ...patch } : n));
  const choose = (v: Variant) => { setVariant(v); drag.current = null; const url = new URL(location.href); url.searchParams.set('variant', v); history.replaceState(null, '', url); };
  const cycle = (delta: number) => choose((['A', 'B', 'C'] as Variant[])[(['A', 'B', 'C'].indexOf(variant) + delta + 3) % 3]);
  const visible = hidden ? [] : notes.filter(n => n.open && (variant !== 'C' || n.id === active));
  const position = (n: BlockNote) => n.position ?? (variant === 'B' ? { x: 460 + (n.id - 1) * 130, y: 230 + (n.id - 1) * 230 } : null);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { drag.current = null; setAnnotationId(null); return; }
      if ((e.target as HTMLElement).closest('input,textarea,[contenteditable],button,[data-note-drag]')) return;
      if (e.key === 'ArrowRight') cycle(1);
      if (e.key === 'ArrowLeft') cycle(-1);
    };
    const cancel = () => { drag.current = null; };
    window.addEventListener('keydown', key); window.addEventListener('blur', cancel);
    return () => { window.removeEventListener('keydown', key); window.removeEventListener('blur', cancel); };
  }, [variant]);
  useLayoutEffect(() => {
    const host = stage.current;
    if (!host) return;
    const measure = () => {
      const origin = host.getBoundingClientRect();
      const next = visible.flatMap(n => {
        const source = host.querySelector<HTMLElement>(`#source-${n.block}`);
        const card = host.querySelector<HTMLElement>(`[data-note-id="${n.id}"]`);
        if (!source || !card) return [];
        const a = source.getBoundingClientRect(), b = card.getBoundingClientRect();
        const local = (r: DOMRect) => ({ left: r.left - origin.left, right: r.right - origin.left, top: r.top - origin.top, bottom: r.bottom - origin.top });
        const connector = blockNoteConnector(local(b), local(a));
        return connector ? [{ id: n.id, path: connector.path }] : [];
      });
      setLines(current => JSON.stringify(current) === JSON.stringify(next) ? current : next);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(host);
    host.querySelectorAll('.fn-paper, .fn-note').forEach(el => observer.observe(el));
    window.addEventListener('resize', measure);
    return () => { observer.disconnect(); window.removeEventListener('resize', measure); };
  }, [notes, variant, hidden, active, annotationId]);
  const open = (id: number) => { update(id, { open: true, folded: false }); setActive(id); setHidden(false); };
  const locate = (n: BlockNote) => { setActive(n.id); document.getElementById(`source-${n.block}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }); setMessage(`已定位块 B${n.block + 1} · 笔记绑定未改变`); };
  const reset = () => { setSaved(new Map(initialNotes.map(n => [n.id, n.text]))); setNotes(initialNotes.map(n => ({ ...n }))); setAnnotations(initialAnnotations.map(n => ({ ...n }))); setHidden(false); setActive(1); setAnnotationId(null); setAnnotationUnderlines(true); setMessage('示例已重置'); };
  const move = (n: BlockNote, x: number, y: number) => update(n.id, { position: { x: Math.max(8, Math.min((stage.current?.clientWidth ?? 1100) - 300, x)), y: Math.max(8, Math.min((stage.current?.clientHeight ?? 1200) - 80, y)) } });
  return <div className="fn-demo">
    <header className="fn-top"><img src="/neuink-logo.svg" alt="" width="23" height="23"/><strong>NeuInk</strong><span className="fn-divider"/><span>阅读工作台</span><span className="fn-prototype">交互原型 · 第三版</span><span className="fn-top-right">默认风格 · 示例数据</span></header>
    <div className="fn-shell">
      <aside className="fn-library"><div className="fn-library-title"><BookOpen size={16}/> 我的资料库</div><div className="fn-muted">最近阅读</div><div className="fn-library-selected">Traffic prediction with<br/>graph-based memory<small>论文 · 3 条块笔记 · 2 处批注</small></div><div className="fn-library-other">From RAG to Memory</div><div className="fn-library-other">Urban mobility patterns</div><div className="fn-library-bottom"><b><StickyNote size={14}/> 块笔记</b>针对整段、图表等内容块<br/><b><MessageSquare size={14}/> 位置批注</b>针对具体文字或页面位置</div></aside>
      <main className="fn-main">
        <div className="fn-tabs"><span>Traffic prediction with graph-based memory</span><span className="fn-muted">PDF 阅读</span></div>
        <div className="fn-toolbar"><span>第 1 / 8 页</span><span className="fn-divider"/><span>100%</span><div className="fn-toolbar-actions"><Button variant="ghost" size="sm" aria-pressed={annotationUnderlines} onClick={() => setAnnotationUnderlines(!annotationUnderlines)}>批注下划线：{annotationUnderlines ? '开' : '关'}</Button><Button variant="ghost" size="sm" onClick={() => setHidden(!hidden)}><StickyNote/>{hidden ? '显示块笔记' : '暂隐块笔记'}</Button><Button variant="outline" size="sm" onClick={() => { setNotes(current => current.map(n => ({ ...n, position: null }))); setMessage('已恢复布局 · 所有块绑定保持不变'); }}><RotateCcw/>笔记归位</Button></div></div>
        <div className="fn-design-caption"><b>{variants[variant].name}</b><span>{variants[variant].description}</span></div>
        <div className="fn-scroll"><div className={`fn-stage fn-variant-${variant} ${annotationUnderlines ? '' : 'fn-hide-annotation-underlines'}`} ref={stage}>
          <article className="fn-paper"><div className="fn-paper-meta">RESEARCH ARTICLE <span>READING SAMPLE / 2026</span></div><h1>Traffic prediction with<br/>graph-based memory</h1><p className="fn-authors">NeuInk Reading Lab · Interactive reading sample</p><div className="fn-abstract"><b>Abstract</b><p>Understanding traffic requires a joint view of network structure, changing conditions, and past events. This sample paper provides a reading surface for exploring contextual notes.</p></div><h2>1. Introduction</h2>
          {paragraphs.map((p, i) => {
            const annotation = annotations.find(a => a.block === i);
            const parts = annotation ? p.split(annotation.quote) : [p];
            return <section id={`source-${i}`} key={p} className={`fn-paragraph ${i === 1 ? 'fn-left-block' : ''} ${!hidden && notes.find(n => n.id === active)?.block === i ? 'fn-source-active' : ''}`}>
              <p>{parts[0]}{annotation && <><span className="fn-position-anchor"><button className={`fn-position-mark ${annotationId === annotation.id ? 'is-active' : ''}`} aria-label={`打开位置批注 A${annotation.id}：${annotation.quote}`} aria-expanded={annotationId === annotation.id} onClick={() => setAnnotationId(annotationId === annotation.id ? null : annotation.id)}>{annotation.quote}<sup><MessageSquare size={10}/>A{annotation.id}</sup></button>{annotationId === annotation.id && <span className="fn-annotation-popover" role="dialog" aria-label={`位置批注 A${annotation.id}`}><span className="fn-annotation-head"><MessageSquare size={14}/><b>位置批注 A{annotation.id}</b><Button size="icon-xs" variant="ghost" aria-label="关闭位置批注" onClick={() => setAnnotationId(null)}><X/></Button></span><span className="fn-annotation-quote">“{annotation.quote}”</span><textarea aria-label={`位置批注 A${annotation.id} 内容`} value={annotation.text} onChange={e => setAnnotations(current => current.map(a => a.id === annotation.id ? { ...a, text: e.target.value } : a))}/><span className="fn-annotation-footer">第 1 页 · 标记位置固定</span></span>}</span>{parts[1]}</>}</p>
              <div className="fn-markers">{notes.filter(n => n.block === i).map(n => <button key={n.id} aria-label={`打开块笔记 B${i + 1}：${n.title}`} aria-pressed={!hidden && n.open && n.id === active} onClick={() => open(n.id)}><StickyNote size={12}/>B{i + 1}<ArrowRight size={11}/></button>)}</div>
            </section>;
          })}
          <h2>2. Research questions</h2><p>Which signals are stable across different networks? How can previous events guide future predictions? The notes beside this document capture questions, observations, and next steps without interrupting the reading flow.</p><div className="fn-paper-footer">NeuInk · 示例论文，不代表实际研究结果<span>1</span></div></article>
          <svg className="fn-connections" aria-label="笔记与内容块的连接箭头"><defs><marker id="block-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 1 1 L 9 5 L 1 9" fill="none" stroke="var(--primary)" strokeWidth="1.5"/></marker></defs>{lines.map(line => <g key={line.id} className={line.id === active ? 'is-active' : ''} data-block-link={line.id}><path d={line.path} markerEnd="url(#block-arrow)"/></g>)}</svg>
          {!hidden && <aside className="fn-notes" aria-label="块笔记浮窗">{visible.map(n => { const pos = position(n); return <div key={n.id} className="fn-note-slot" style={pos && variant !== 'B' ? { minHeight: n.folded ? 40 : 260 } : undefined}><section data-note-id={n.id} className={`fn-note ${pos ? 'fn-note-detached' : `fn-note-default ${n.block === 1 ? 'fn-note-left' : 'fn-note-right'}`} ${n.id === active ? 'fn-note-active' : ''}`} style={pos ? { left: pos.x, top: pos.y, zIndex: n.id === active ? 6 : 4 } as CSSProperties : { top: n.block === 1 ? 620 : 360 + n.block * 260 }} onPointerDown={() => setActive(n.id)}>
            <div className="fn-note-head" data-note-drag tabIndex={0} aria-label={`移动块笔记 B${n.block + 1}`} onKeyDown={e => { if (n.locked || !e.key.startsWith('Arrow') || e.target !== e.currentTarget) return; e.preventDefault(); e.stopPropagation(); const rect = e.currentTarget.parentElement!.getBoundingClientRect(), host = stage.current!.getBoundingClientRect(); move(n, rect.left - host.left + (e.key === 'ArrowRight' ? 10 : e.key === 'ArrowLeft' ? -10 : 0), rect.top - host.top + (e.key === 'ArrowDown' ? 10 : e.key === 'ArrowUp' ? -10 : 0)); }}
              onPointerDown={e => { if (n.locked || e.button !== 0 || (e.target as HTMLElement).closest('button')) return; e.preventDefault(); const rect = e.currentTarget.parentElement!.getBoundingClientRect(), host = stage.current!.getBoundingClientRect(); e.currentTarget.setPointerCapture(e.pointerId); drag.current = { id: n.id, x: e.clientX, y: e.clientY, left: rect.left - host.left, top: rect.top - host.top }; }}
              onPointerMove={e => { const d = drag.current; if (d?.id === n.id) move(n, d.left + e.clientX - d.x, d.top + e.clientY - d.y); }} onPointerUp={() => { if (drag.current) setMessage(`已移动笔记 · 仍绑定块 B${n.block + 1}`); drag.current = null; }} onPointerCancel={() => { drag.current = null; }}>
              <StickyNote size={14}/><b>块笔记 <span>B{n.block + 1}</span></b><GripHorizontal size={14} className="fn-drag-grip"/>
              <div className="fn-note-actions"><Button size="icon-xs" variant="ghost" aria-label={n.locked ? `解锁笔记 B${n.block + 1}` : `锁定笔记 B${n.block + 1}`} aria-pressed={n.locked} onClick={() => update(n.id, { locked: !n.locked })}><Pin fill={n.locked ? 'currentColor' : 'none'}/></Button><Button size="icon-xs" variant="ghost" aria-label={n.folded ? `展开笔记 B${n.block + 1}` : `折叠笔记 B${n.block + 1}`} onClick={() => update(n.id, { folded: !n.folded })}>{n.folded ? <ChevronDown/> : <ChevronUp/>}</Button><Button size="icon-xs" variant="ghost" aria-label={`收起笔记 B${n.block + 1}`} onClick={() => update(n.id, { open: false })}><X/></Button></div>
            </div>
            {!n.folded && <><div className="fn-note-title">{n.title}</div><button className="fn-note-source" onClick={() => locate(n)}>第 1 页 · 段落块 B{n.block + 1}<span><MoveUpRight size={12}/>定位整个块</span></button><div className="fn-real-note-editor"><BlockNotePanel
                annotationCount={0} busy={false} dirty={saved.get(n.id) !== n.text} noteText={n.text}
                segment={{ bbox: null, continuation_group_id: null, uid: `demo-block-${n.block}`, text: paragraphs[n.block], markdown: paragraphs[n.block], page_idx: 0, segment_type: 'paragraph' }}
                sourceEntryId="floating-notes-prototype" workspaceRoot={null} showCloseButton={false} showModeSwitch={false}
                onClose={() => update(n.id, { open: false })} onModeChange={() => {}}
                onNoteTextChange={text => update(n.id, { text })}
                onSave={() => { setSaved(current => new Map(current).set(n.id, n.text)); setMessage('已保存到本次演示 · 不写入真实笔记'); return true; }}
              /></div><footer><Button size="xs" variant="ghost" onClick={() => update(n.id, { position: null })}><RotateCcw/>归位</Button><span>{n.locked ? '位置已锁定' : '标题栏可拖动'} · {n.text.length} 字</span></footer></>}
          </section></div>; })}{visible.length === 0 && <div className="fn-empty"><StickyNote size={24}/><b>块笔记已收起</b><span>点击 B 标记重新打开，批注仍可查看。</span></div>}</aside>}
        </div></div>
        <div className="fn-tray"><span><StickyNote size={14}/> 块笔记 {notes.length}</span>{notes.map(n => <Button key={n.id} variant={n.open && !hidden ? 'secondary' : 'ghost'} size="xs" onClick={() => open(n.id)}>B{n.block + 1} · {n.title}</Button>)}<span className="fn-divider"/><span className="fn-annotation-summary"><MessageSquare size={13}/> 位置批注 {annotations.length} · 点击文中 A 标记</span><span className="fn-tray-state" role="status">{message}</span></div>
      </main>
    </div>
    <nav className="fn-switch" aria-label="原型方案切换"><Button variant="ghost" size="icon-sm" aria-label="上一方案" onClick={() => cycle(-1)}><ArrowLeft/></Button>{(['A', 'B', 'C'] as Variant[]).map(v => <Button key={v} variant={v === variant ? 'default' : 'ghost'} size="sm" aria-pressed={v === variant} onClick={() => choose(v)}>{v} · {variants[v].name}</Button>)}<Button variant="ghost" size="icon-sm" aria-label="下一方案" onClick={() => cycle(1)}><ArrowRight/></Button><span className="fn-divider"/><Button variant="ghost" size="sm" onClick={reset}><RotateCcw/>重置</Button><small>{visible.length} 条块笔记展开</small></nav>
  </div>;
}
if (import.meta.env.DEV) createRoot(document.getElementById('root')!).render(<TooltipProvider><ToastContext.Provider value={{ notify: () => 'prototype', dismiss: () => {} }}><Prototype/></ToastContext.Provider></TooltipProvider>);
