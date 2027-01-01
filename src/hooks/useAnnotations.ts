import { useState, useCallback, useRef, useEffect } from 'react';
import type { DrawingData, TextInputPosition, AnnotationMode } from '../types/index';

interface UseAnnotationsProps {
  currentLabelId: string | undefined;
  viewMode: 'question' | 'paper' | 'markscheme';
  showMarkscheme: boolean;
}

type Target = 'question' | 'markscheme';
type Point = { x: number; y: number };
type RedoEntry =
  | { kind: 'path'; key: string; item: DrawingData['paths'][number] }
  | { kind: 'text'; key: string; item: DrawingData['texts'][number] };

const TARGETS: Target[] = ['question', 'markscheme'];
const INK = '#ef4444';
// Whoever writes with a pen rests the hand on the screen. For this long after the pen, touches are taken for that hand.
const PALM_MS = 5_000;

function drawPath(ctx: CanvasRenderingContext2D, points: Point[], color: string) {
  const width = ctx.canvas.width;
  ctx.beginPath();
  ctx.strokeStyle = color;
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.moveTo(points[0].x * width, points[0].y * width);
  // Canvas skips lines without length, so a dot needs a hair's breadth.
  if (points.length === 1) ctx.lineTo(points[0].x * width + 0.01, points[0].y * width);
  points.forEach((point) => ctx.lineTo(point.x * width, point.y * width));
  ctx.stroke();
}

export function useAnnotations({ currentLabelId, viewMode, showMarkscheme }: UseAnnotationsProps) {
  const [annotationMode, setAnnotationMode] = useState<AnnotationMode>('none');
  const [textInputPos, setTextInputPos] = useState<TextInputPosition | null>(null);
  const [textInputValue, setTextInputValue] = useState('');

  // The ink of every question, in a ref because only the canvas shows it. Positions are measured in
  // canvas widths, so ink keeps its place on the picture when the page gets wider or narrower.
  const drawingsRef = useRef<Map<string, DrawingData>>(new Map());
  const redoStackRef = useRef<RedoEntry[]>([]);
  // The stroke being written. Only the pointer that began it can continue or end it.
  const strokeRef = useRef<{ pointerId: number; target: Target; points: Point[] } | null>(null);
  const lastPenRef = useRef(-Infinity);

  const questionCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const markschemeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const questionContainerRef = useRef<HTMLDivElement | null>(null);
  const markschemeContainerRef = useRef<HTMLDivElement | null>(null);

  const redraw = useCallback((target: Target) => {
    const canvas = (target === 'question' ? questionCanvasRef : markschemeCanvasRef).current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const data = drawingsRef.current.get(`${currentLabelId}-${target}`);
    data?.paths.forEach((path) => drawPath(ctx, path.points, path.color));
    data?.texts.forEach((t) => {
      ctx.font = 'bold 24px Arial';
      ctx.fillStyle = t.color;
      ctx.fillText(t.text, t.x * canvas.width, t.y * canvas.width);
    });
    if (strokeRef.current?.target === target) drawPath(ctx, strokeRef.current.points, INK);
  }, [currentLabelId]);

  const fitCanvas = useCallback((target: Target) => {
    const canvas = (target === 'question' ? questionCanvasRef : markschemeCanvasRef).current;
    const container = (target === 'question' ? questionContainerRef : markschemeContainerRef).current;
    if (!canvas || !container) return;

    // The full scrollable area of the container (image + padding).
    const width = container.clientWidth;
    const height = container.scrollHeight;
    // Setting the size wipes the canvas and makes a new one, so only when it really changed.
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
    }
    redraw(target);
  }, [redraw]);

  // Function to resize canvases - call this when images load
  const resizeCanvases = useCallback(() => {
    if (!currentLabelId || viewMode !== 'question') return;
    fitCanvas('question');
    if (showMarkscheme) fitCanvas('markscheme');
  }, [currentLabelId, viewMode, showMarkscheme, fitCanvas]);

  useEffect(() => {
    resizeCanvases();
    // Notices more than the window does: the tutor opening beside the question, for example.
    const observer = new ResizeObserver(resizeCanvases);
    [questionContainerRef, markschemeContainerRef].forEach(({ current }) => current && observer.observe(current));
    return () => observer.disconnect();
  }, [resizeCanvases]);

  // Reset annotation mode when match changes
  useEffect(() => {
    setAnnotationMode('none');
    setTextInputPos(null);
    strokeRef.current = null;
  }, [currentLabelId]);

  // React's own touch listeners can't keep the browser from using a touch itself. An iPad would take quick
  // pencil strokes for handwriting input (Scribble), and they would never arrive here.
  useEffect(() => {
    if (annotationMode === 'none') return;
    const canvases = [questionCanvasRef.current, markschemeCanvasRef.current];
    const keep = (e: TouchEvent) => { if (e.cancelable) e.preventDefault(); };
    canvases.forEach((canvas) => {
      canvas?.addEventListener('touchstart', keep, { passive: false });
      canvas?.addEventListener('touchmove', keep, { passive: false });
    });
    return () => canvases.forEach((canvas) => {
      canvas?.removeEventListener('touchstart', keep);
      canvas?.removeEventListener('touchmove', keep);
    });
  }, [annotationMode, currentLabelId, viewMode, showMarkscheme]);

  const getPoint = (e: React.PointerEvent<HTMLCanvasElement>): Point => {
    const rect = e.currentTarget.getBoundingClientRect();
    return { x: (e.clientX - rect.left) / rect.width, y: (e.clientY - rect.top) / rect.width };
  };

  // Eraser - remove the text or stroke at the given position
  const eraseAt = useCallback((point: Point, target: Target) => {
    const key = `${currentLabelId}-${target}`;
    const data = drawingsRef.current.get(key);
    const canvas = (target === 'question' ? questionCanvasRef : markschemeCanvasRef).current;
    if (!data || !canvas) return;
    const px = 1 / canvas.width;
    const hitRadius = 15 * px;

    const textIndex = data.texts.findIndex((t) =>
      Math.abs(t.x - point.x) < 50 * px && Math.abs(t.y - point.y) < 20 * px
    );
    const pathIndex = textIndex !== -1 ? -1 : data.paths.findIndex((path) =>
      path.points.some((p) => Math.hypot(p.x - point.x, p.y - point.y) < hitRadius)
    );
    if (textIndex === -1 && pathIndex === -1) return;
    drawingsRef.current.set(key, {
      texts: data.texts.filter((_, i) => i !== textIndex),
      paths: data.paths.filter((_, i) => i !== pathIndex),
    });
    redraw(target);
  }, [currentLabelId, redraw]);

  const handlePointerDown = useCallback((e: React.PointerEvent<HTMLCanvasElement>, target: Target) => {
    if (!currentLabelId || annotationMode === 'none' || e.button !== 0) return;
    const isPen = e.pointerType === 'pen';
    if (isPen) lastPenRef.current = e.timeStamp;
    if (e.pointerType === 'touch' && e.timeStamp - lastPenRef.current < PALM_MS) return;
    // Touching the canvas doesn't take the focus from the search box any more (see `keep`), so its keyboard would stay.
    (document.activeElement as HTMLElement | null)?.blur();
    const point = getPoint(e);

    if (annotationMode === 'eraser') {
      eraseAt(point, target);
      return;
    }
    if (annotationMode === 'text') {
      const rect = e.currentTarget.getBoundingClientRect();
      setTextInputPos({ x: e.clientX - rect.left, y: e.clientY - rect.top, canvasX: point.x, canvasY: point.y, target });
      setTextInputValue('');
      return;
    }

    // A second finger or the resting hand doesn't disturb a stroke. The pen replaces what the hand began.
    const stroke = strokeRef.current;
    const strokeCanvas = (stroke?.target === 'markscheme' ? markschemeCanvasRef : questionCanvasRef).current;
    if (stroke && !isPen && strokeCanvas?.hasPointerCapture(stroke.pointerId)) return;

    // Keeps the stroke when it leaves the canvas.
    e.currentTarget.setPointerCapture(e.pointerId);
    strokeRef.current = { pointerId: e.pointerId, target, points: [point] };
    TARGETS.forEach(redraw);
  }, [currentLabelId, annotationMode, eraseAt, redraw]);

  const handlePointerMove = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    const stroke = strokeRef.current;
    if (!stroke || stroke.pointerId !== e.pointerId) return;
    if (e.pointerType === 'pen') lastPenRef.current = e.timeStamp;

    const point = getPoint(e);
    const ctx = e.currentTarget.getContext('2d');
    if (ctx) drawPath(ctx, [stroke.points[stroke.points.length - 1], point], INK);
    stroke.points.push(point);
  }, []);

  const handlePointerUp = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    const stroke = strokeRef.current;
    if (!stroke || stroke.pointerId !== e.pointerId) return;
    strokeRef.current = null;
    redoStackRef.current = [];

    const key = `${currentLabelId}-${stroke.target}`;
    const existing = drawingsRef.current.get(key) || { paths: [], texts: [] };
    drawingsRef.current.set(key, { ...existing, paths: [...existing.paths, { points: stroke.points, color: INK }] });
  }, [currentLabelId]);

  const handlePointerCancel = useCallback((e: React.PointerEvent<HTMLCanvasElement>) => {
    const stroke = strokeRef.current;
    if (!stroke || stroke.pointerId !== e.pointerId) return;
    // The system takes a touch back when it was the hand or a gesture. What a pen wrote stays.
    if (e.pointerType === 'touch') {
      strokeRef.current = null;
      redraw(stroke.target);
    } else {
      handlePointerUp(e);
    }
  }, [handlePointerUp, redraw]);

  const handleTextSubmit = useCallback(() => {
    if (!textInputPos || !textInputValue.trim() || !currentLabelId) return;

    const key = `${currentLabelId}-${textInputPos.target}`;
    const existing = drawingsRef.current.get(key) || { paths: [], texts: [] };
    redoStackRef.current = [];
    drawingsRef.current.set(key, {
      ...existing,
      texts: [...existing.texts, { x: textInputPos.canvasX, y: textInputPos.canvasY, text: textInputValue, color: INK }]
    });
    redraw(textInputPos.target);

    setTextInputPos(null);
    setTextInputValue('');
  }, [textInputPos, textInputValue, currentLabelId, redraw]);

  const clearAnnotations = useCallback(() => {
    if (!currentLabelId) return;
    redoStackRef.current = [];
    TARGETS.forEach((target) => {
      drawingsRef.current.delete(`${currentLabelId}-${target}`);
      redraw(target);
    });
  }, [currentLabelId, redraw]);

  // Undo last annotation (path or text)
  const undoLastAnnotation = useCallback(() => {
    if (!currentLabelId) return;

    // Try question first, then markscheme
    for (const target of TARGETS) {
      const key = `${currentLabelId}-${target}`;
      const data = drawingsRef.current.get(key);
      if (!data || data.texts.length + data.paths.length === 0) continue;
      if (data.texts.length > 0) {
        redoStackRef.current.push({ kind: 'text', key, item: data.texts[data.texts.length - 1] });
        drawingsRef.current.set(key, { ...data, texts: data.texts.slice(0, -1) });
      } else {
        redoStackRef.current.push({ kind: 'path', key, item: data.paths[data.paths.length - 1] });
        drawingsRef.current.set(key, { ...data, paths: data.paths.slice(0, -1) });
      }
      redraw(target);
      return;
    }
  }, [currentLabelId, redraw]);

  // Redo last undone annotation
  const redoLastAnnotation = useCallback(() => {
    if (!currentLabelId) return;
    const entry = redoStackRef.current.pop();
    if (!entry) return;

    const existing = drawingsRef.current.get(entry.key) || { paths: [], texts: [] };
    drawingsRef.current.set(entry.key, entry.kind === 'path'
      ? { ...existing, paths: [...existing.paths, entry.item] }
      : { ...existing, texts: [...existing.texts, entry.item] });
    TARGETS.forEach(redraw);
  }, [currentLabelId, redraw]);

  // Keyboard shortcuts: Ctrl/Cmd+Z = undo, Ctrl/Cmd+Y or Ctrl/Cmd+Shift+Z = redo
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (!currentLabelId) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
      const mod = e.ctrlKey || e.metaKey;
      if (!mod) return;
      const key = e.key.toLowerCase();
      if (key === 'z' && !e.shiftKey) {
        e.preventDefault();
        undoLastAnnotation();
      } else if (key === 'y' || (key === 'z' && e.shiftKey)) {
        e.preventDefault();
        redoLastAnnotation();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [currentLabelId, undoLastAnnotation, redoLastAnnotation]);

  return {
    annotationMode,
    setAnnotationMode,
    textInputPos,
    setTextInputPos,
    textInputValue,
    setTextInputValue,
    questionCanvasRef,
    markschemeCanvasRef,
    questionContainerRef,
    markschemeContainerRef,
    handlePointerDown,
    handlePointerMove,
    handlePointerUp,
    handlePointerCancel,
    handleTextSubmit,
    clearAnnotations,
    resizeCanvases,
    undoLastAnnotation,
    redoLastAnnotation
  };
}
