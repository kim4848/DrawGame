import { useRef, useState, useEffect, useCallback } from 'react';
import { loadDrawing, saveDrawing } from '../utils/savedDrawing';

interface DrawCanvasProps {
  prompt: string;
  /** The drawing is kept on the device under this key, in case the page is closed or reloaded. */
  saveKey: string;
  onSubmit: (blob: Blob) => void;
  disabled: boolean;
}

const COLORS = ['#000000', '#FF0000', '#0000FF', '#00AA00', '#FF8800', '#8800FF', '#FF00FF', '#888888'];
const MAX_UNDO = 30;

export default function DrawCanvas({ prompt, saveKey, onSubmit, disabled }: DrawCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [color, setColor] = useState('#000000');
  const [brushSize, setBrushSize] = useState(4);
  const [tool, setTool] = useState<'pen' | 'eraser'>('pen');
  const [showColorPicker, setShowColorPicker] = useState(false);
  const [showOverflowMenu, setShowOverflowMenu] = useState(false);
  const colorPickerRef = useRef<HTMLDivElement>(null);
  const overflowMenuRef = useRef<HTMLDivElement>(null);
  const logicalSize = useRef({ width: 1, height: 1 });
  /** Only set while drawing. */
  const lastPos = useRef<{ x: number; y: number } | null>(null);
  const hasDrawn = useRef(false);
  const isRestoring = useRef(false);
  const latestSave = useRef(0);
  const isSaving = useRef(false);
  const undoStack = useRef<ImageData[]>([]);
  const redoStack = useRef<ImageData[]>([]);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const syncUndoRedo = () => { setCanUndo(undoStack.current.length > 1); setCanRedo(redoStack.current.length > 0); };

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (colorPickerRef.current && !colorPickerRef.current.contains(e.target as Node)) {
        setShowColorPicker(false);
      }
      if (overflowMenuRef.current && !overflowMenuRef.current.contains(e.target as Node)) {
        setShowOverflowMenu(false);
      }
    };
    if (showColorPicker || showOverflowMenu) {
      document.addEventListener('mousedown', handleClickOutside);
      return () => document.removeEventListener('mousedown', handleClickOutside);
    }
  }, [showColorPicker, showOverflowMenu]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    // High-DPI/Retina display scaling
    const dpr = window.devicePixelRatio || 1;
    const displayWidth = canvas.offsetWidth;

    // Responsive canvas height (mobile-first)
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    let maxHeight: number;

    if (viewportWidth < 768) {
      // Mobile: fill the space left below the toolbar, keeping the submit button on screen.
      // The canvas blocks touch scrolling, so it must not push the button out of view.
      const canvasTop = canvas.getBoundingClientRect().top + window.scrollY;
      const submitButtonSpace = 80;
      maxHeight = Math.max(180, viewportHeight - canvasTop - submitButtonSpace);
    } else if (viewportWidth < 1024) {
      // Tablet: 60% of viewport, max 500px
      maxHeight = Math.min(500, viewportHeight * 0.6);
    } else {
      // Desktop: Keep current 450px max
      maxHeight = Math.min(450, viewportHeight * 0.5);
    }

    // Set internal canvas resolution (scaled for high-DPI)
    canvas.width = displayWidth * dpr;
    canvas.height = maxHeight * dpr;

    // Set display size (CSS pixels)
    canvas.style.width = `${displayWidth}px`;
    canvas.style.height = 'auto';
    // Shrink proportionally if the screen gets narrower (e.g. device rotation)
    canvas.style.maxWidth = '100%';
    canvas.style.aspectRatio = `${displayWidth} / ${maxHeight}`;
    logicalSize.current = { width: displayWidth, height: maxHeight };

    const ctx = canvas.getContext('2d')!;
    // Scale all drawing operations by devicePixelRatio
    ctx.scale(dpr, dpr);

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, displayWidth, maxHeight);
    undoStack.current = [ctx.getImageData(0, 0, canvas.width, canvas.height)];
    redoStack.current = [];

    const saved = loadDrawing(saveKey);
    if (!saved) return;
    let active = true;
    isRestoring.current = true;
    const image = new Image();
    image.onload = () => {
      if (!active) return;
      // The screen may have been turned, so fit the whole drawing in without stretching it
      const scale = Math.min(canvas.width / image.width, canvas.height / image.height);
      const [width, height] = [image.width * scale, image.height * scale];
      ctx.save();
      ctx.resetTransform();
      ctx.drawImage(image, (canvas.width - width) / 2, (canvas.height - height) / 2, width, height);
      ctx.restore();
      undoStack.current = [ctx.getImageData(0, 0, canvas.width, canvas.height)];
      isRestoring.current = false;
    };
    image.onerror = () => { isRestoring.current = false; };
    image.src = saved;
    return () => { active = false; };
  }, [saveKey]);

  /** Encoding takes a moment, so it is done in the background to keep drawing smooth. */
  const save = useCallback(() => {
    const id = ++latestSave.current;
    isSaving.current = true;
    canvasRef.current?.toBlob((blob) => {
      if (!blob || id !== latestSave.current) return;
      const reader = new FileReader();
      reader.onload = () => {
        if (id !== latestSave.current) return;
        saveDrawing(saveKey, reader.result as string);
        isSaving.current = false;
      };
      reader.readAsDataURL(blob);
    }, 'image/png');
  }, [saveKey]);

  useEffect(() => {
    const cancelSaving = () => {
      latestSave.current++;
      isSaving.current = false;
    };
    // The page may be closed right after a stroke, before it has been saved
    const finishSaving = () => {
      if (!isSaving.current || !canvasRef.current) return;
      cancelSaving();
      saveDrawing(saveKey, canvasRef.current.toDataURL('image/png'));
    };
    window.addEventListener('pagehide', finishSaving);
    document.addEventListener('visibilitychange', finishSaving);
    return () => {
      window.removeEventListener('pagehide', finishSaving);
      document.removeEventListener('visibilitychange', finishSaving);
      // The drawing has been submitted or the round is over, so it must not be saved after it was deleted
      cancelSaving();
    };
  }, [saveKey]);

  const getPos = (e: React.PointerEvent) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    // Map to logical drawing units (ctx is already scaled by dpr), excluding the CSS border
    return {
      x: (e.clientX - rect.left - canvas.clientLeft) * (logicalSize.current.width / canvas.clientWidth),
      y: (e.clientY - rect.top - canvas.clientTop) * (logicalSize.current.height / canvas.clientHeight),
    };
  };

  const drawTo = (pos: { x: number; y: number }) => {
    const ctx = canvasRef.current!.getContext('2d')!;
    const prev = lastPos.current!;
    const inkColor = tool === 'eraser' ? '#FFFFFF' : color;
    const width = tool === 'eraser' ? brushSize * 4 : brushSize;

    ctx.beginPath();
    if (prev.x === pos.x && prev.y === pos.y) {
      // A line without length is not drawn in every browser
      ctx.arc(pos.x, pos.y, width / 2, 0, Math.PI * 2);
      ctx.fillStyle = inkColor;
      ctx.fill();
    } else {
      ctx.moveTo(prev.x, prev.y);
      ctx.lineTo(pos.x, pos.y);
      ctx.strokeStyle = inkColor;
      ctx.lineWidth = width;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.stroke();
    }

    lastPos.current = pos;
    hasDrawn.current = true;
  };

  // Pointer events, since a tap on a phone is sent as both touch and mouse events but only one pointer.
  // The primary pointer is the mouse or the first finger.
  const startDraw = (e: React.PointerEvent) => {
    if (disabled || isRestoring.current || !e.isPrimary || e.button !== 0) return;
    lastPos.current = getPos(e);
    hasDrawn.current = false;
    // A tap that closes a menu must not leave a dot, but a stroke can begin right away
    if (!showColorPicker && !showOverflowMenu) drawTo(lastPos.current);
  };

  const draw = (e: React.PointerEvent) => {
    if (!lastPos.current || disabled || !e.isPrimary) return;
    drawTo(getPos(e));
  };

  const endDraw = (e: React.PointerEvent) => {
    if (!lastPos.current || !e.isPrimary) return;
    lastPos.current = null;
    const canvas = canvasRef.current;
    if (!canvas || !hasDrawn.current) return;
    const ctx = canvas.getContext('2d')!;
    const snapshot = ctx.getImageData(0, 0, canvas.width, canvas.height);
    if (undoStack.current.length >= MAX_UNDO) undoStack.current.shift();
    undoStack.current.push(snapshot);
    redoStack.current = [];
    syncUndoRedo();
    save();
  };

  const clearCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const snapshot = ctx.getImageData(0, 0, canvas.width, canvas.height);
    if (undoStack.current.length >= MAX_UNDO) undoStack.current.shift();
    undoStack.current.push(snapshot);
    redoStack.current = [];
    syncUndoRedo();
    save();
  };

  const undo = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || undoStack.current.length <= 1) return;
    const ctx = canvas.getContext('2d')!;
    const current = undoStack.current.pop()!;
    redoStack.current.push(current);
    ctx.putImageData(undoStack.current[undoStack.current.length - 1], 0, 0);
    syncUndoRedo();
    save();
  }, [save]);

  const redo = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || redoStack.current.length === 0) return;
    const ctx = canvas.getContext('2d')!;
    const next = redoStack.current.pop()!;
    undoStack.current.push(next);
    ctx.putImageData(next, 0, 0);
    syncUndoRedo();
    save();
  }, [save]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (disabled) return;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
      if (mod && (e.key === 'y' || (e.key === 'z' && e.shiftKey))) { e.preventDefault(); redo(); }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [disabled, undo, redo]);

  const handleSubmit = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.toBlob((blob) => {
      if (blob) onSubmit(blob);
    }, 'image/png');
  }, [onSubmit]);

  return (
    <div className="flex flex-col items-center gap-3">
      <h2 className="font-heading text-xl font-semibold text-warm-dark">
        Tegn: <span className="text-coral">{prompt}</span>
      </h2>

      {/* Toolbar - Mobile-first 2-row layout */}
      <div className="clay-card p-2 w-full max-w-2xl">
        {/* Top row: Tools, brush size, overflow menu */}
        <div className="flex items-center justify-between gap-2 mb-2">
          <div className="flex items-center gap-2">
            <button
              onClick={() => setTool('pen')}
              className={`clay-btn px-3 py-2 text-sm min-h-[44px] min-w-[44px] ${tool === 'pen' ? 'clay-btn-primary' : 'clay-btn-soft'}`}
              aria-label="Pen"
            >
              Pen
            </button>
            <button
              onClick={() => setTool('eraser')}
              className={`clay-btn px-3 py-2 text-sm min-h-[44px] min-w-[44px] ${tool === 'eraser' ? 'clay-btn-primary' : 'clay-btn-soft'}`}
              aria-label="Viskelæder"
            >
              Viskelæder
            </button>
          </div>

          <input
            type="range"
            min="1"
            max="20"
            value={brushSize}
            onChange={(e) => setBrushSize(Number(e.target.value))}
            className="flex-1 min-w-0 max-w-[120px] accent-coral min-h-[44px]"
            aria-label="Penselstørrelse"
          />

          {/* Overflow menu (mobile) / Inline buttons (desktop) */}
          <div className="flex items-center gap-2">
            {/* Desktop: show inline */}
            <button
              onClick={undo}
              disabled={!canUndo}
              className="hidden md:flex clay-btn px-3 py-2 text-sm clay-btn-soft min-h-[44px]"
              title="Fortryd (Ctrl+Z)"
              aria-label="Fortryd"
            >
              Fortryd
            </button>
            <button
              onClick={redo}
              disabled={!canRedo}
              className="hidden md:flex clay-btn px-3 py-2 text-sm clay-btn-soft min-h-[44px]"
              title="Gendan (Ctrl+Y)"
              aria-label="Gendan"
            >
              Gendan
            </button>
            <button
              onClick={clearCanvas}
              className="hidden md:flex clay-btn px-3 py-2 text-sm bg-red-100 border-red-200 text-red-700 hover:bg-red-200 min-h-[44px]"
              aria-label="Ryd canvas"
            >
              Ryd
            </button>

            {/* Mobile: overflow menu */}
            <div className="relative md:hidden" ref={overflowMenuRef}>
              <button
                onClick={() => setShowOverflowMenu(!showOverflowMenu)}
                className="clay-btn clay-btn-soft min-h-[44px] min-w-[44px] flex items-center justify-center text-xl leading-none"
                aria-label="Flere værktøjer"
                aria-expanded={showOverflowMenu}
              >
                ⋮
              </button>
              {showOverflowMenu && (
                <div className="absolute right-0 top-12 z-50 clay-card p-2 flex flex-col gap-1 min-w-[160px]">
                  <button
                    onClick={() => { undo(); setShowOverflowMenu(false); }}
                    disabled={!canUndo}
                    className="clay-btn clay-btn-soft px-4 py-2 text-sm min-h-[44px] text-left disabled:opacity-50"
                  >
                    Fortryd (Ctrl+Z)
                  </button>
                  <button
                    onClick={() => { redo(); setShowOverflowMenu(false); }}
                    disabled={!canRedo}
                    className="clay-btn clay-btn-soft px-4 py-2 text-sm min-h-[44px] text-left disabled:opacity-50"
                  >
                    Gendan (Ctrl+Y)
                  </button>
                  <button
                    onClick={() => { clearCanvas(); setShowOverflowMenu(false); }}
                    className="clay-btn px-4 py-2 text-sm bg-red-100 border-red-200 text-red-700 hover:bg-red-200 min-h-[44px] text-left"
                  >
                    Ryd alt
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Bottom row: Color palette */}
        <div className="grid grid-cols-5 justify-items-center sm:flex sm:items-center sm:justify-center gap-1">
          {COLORS.map((c) => (
            <button
              key={c}
              onClick={() => { setColor(c); setTool('pen'); setShowColorPicker(false); }}
              className={`w-8 h-8 p-2 rounded-full border-3 transition-transform ${
                color === c && tool === 'pen' && !showColorPicker
                  ? 'border-warm-dark scale-110'
                  : 'border-warm-border'
              }`}
              style={{ backgroundColor: c, minWidth: '44px', minHeight: '44px' }}
              aria-label={`Vælg farve ${c}`}
            />
          ))}
          <div className="relative" ref={colorPickerRef}>
            <button
              onClick={() => setShowColorPicker(!showColorPicker)}
              className={`w-8 h-8 p-2 rounded-full border-3 ${
                !COLORS.includes(color) && tool === 'pen'
                  ? 'border-warm-dark scale-110'
                  : 'border-warm-border'
              }`}
              style={{
                background: 'conic-gradient(red, yellow, lime, aqua, blue, magenta, red)',
                minWidth: '44px',
                minHeight: '44px'
              }}
              title="Vælg farve"
              aria-label="Vælg tilpasset farve"
            />
            {showColorPicker && (
              <div className="fixed md:absolute top-1/2 md:top-12 left-1/2 -translate-x-1/2 md:-translate-x-0 -translate-y-1/2 md:-translate-y-0 z-50 clay-card p-4 flex flex-col gap-2 items-center"
                   data-testid="color-picker-dropdown">
                <button
                  onClick={() => setShowColorPicker(false)}
                  className="absolute top-2 right-2 text-warm-mid hover:text-warm-dark text-xl leading-none w-8 h-8 flex items-center justify-center md:hidden"
                  aria-label="Luk farvevælger"
                >
                  &times;
                </button>
                <canvas
                  data-testid="color-picker-canvas"
                  width={200}
                  height={200}
                  className="cursor-crosshair rounded-[var(--radius-clay-sm)] w-[200px] h-[200px] md:w-[160px] md:h-[160px]"
                  ref={(el) => {
                    if (!el) return;
                    const ctx = el.getContext('2d')!;
                    const size = 200;
                    for (let x = 0; x < size; x++) {
                      for (let y = 0; y < size; y++) {
                        const hue = (x / size) * 360;
                        const lightness = 100 - (y / size) * 100;
                        ctx.fillStyle = `hsl(${hue}, 100%, ${lightness}%)`;
                        ctx.fillRect(x, y, 1, 1);
                      }
                    }
                  }}
                  onClick={(e) => {
                    const canvas = e.currentTarget;
                    const rect = canvas.getBoundingClientRect();
                    const x = e.clientX - rect.left;
                    const y = e.clientY - rect.top;
                    const ctx = canvas.getContext('2d')!;
                    const pixel = ctx.getImageData(x, y, 1, 1).data;
                    const hex = '#' + [pixel[0], pixel[1], pixel[2]].map(v => v.toString(16).padStart(2, '0')).join('');
                    setColor(hex);
                    setTool('pen');
                  }}
                />
                <div className="flex items-center gap-2 w-full">
                  <div className="w-6 h-6 rounded-full border-2 border-warm-border shrink-0" style={{ backgroundColor: color }} />
                  <input
                    type="color"
                    value={color}
                    onChange={(e) => { setColor(e.target.value); setTool('pen'); }}
                    className="w-6 h-6 cursor-pointer border-0 p-0 bg-transparent shrink-0"
                    title="Systemfarvevælger"
                  />
                  <span className="text-xs text-warm-mid font-mono">{color}</span>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Canvas */}
      <canvas
        ref={canvasRef}
        className="w-full max-w-2xl border-3 border-warm-border rounded-[var(--radius-clay)] cursor-crosshair touch-none select-none bg-white"
        style={{ boxShadow: '6px 6px 0px var(--color-card-shadow)' }}
        onPointerDown={startDraw}
        onPointerMove={draw}
        onPointerUp={endDraw}
        onPointerLeave={endDraw}
        onPointerCancel={endDraw}
        aria-label={`Tegneområde for: ${prompt}`}
        role="img"
        aria-live="polite"
      />

      <button
        onClick={handleSubmit}
        disabled={disabled}
        className="clay-btn clay-btn-primary px-8 py-3 text-lg min-h-[48px] w-full sm:w-auto max-w-xs relative"
      >
        {disabled ? (
          <>
            <span className="opacity-50">Indsender</span>
            <span className="absolute right-4 top-1/2 -translate-y-1/2 text-xl animate-spin">⏳</span>
          </>
        ) : (
          'Indsend'
        )}
      </button>
    </div>
  );
}
