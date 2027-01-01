import { useEffect, useRef, useState } from 'react';
import { Crosshair } from 'lucide-react';

interface StickVisual {
  active: boolean;
  originX: number;
  originY: number;
  knobX: number;
  knobY: number;
}

interface FloatingMoveZoneProps {
  enabled: boolean;
  resetKey?: number;
  occluded?: boolean;
  onMoveChange: (active: boolean, dx: number, dy: number) => void;
  onInteract: () => void;
  moveLabel: string;
}

const MOVE_MAX_DIST = 46;
const MOVE_DEAD_ZONE = 0.04;

export function FloatingMoveZone({
  enabled,
  resetKey = 0,
  occluded = false,
  onMoveChange,
  onInteract,
  moveLabel,
}: FloatingMoveZoneProps) {
  const moveIdRef = useRef<number | null>(null);
  const moveOriginRef = useRef({ x: 0, y: 0 });
  const onMoveChangeRef = useRef(onMoveChange);
  onMoveChangeRef.current = onMoveChange;

  const [moveVis, setMoveVis] = useState<StickVisual>({
    active: false,
    originX: 0,
    originY: 0,
    knobX: 0,
    knobY: 0,
  });

  useEffect(() => {
    moveIdRef.current = null;
    setMoveVis({ active: false, originX: 0, originY: 0, knobX: 0, knobY: 0 });
    onMoveChangeRef.current(false, 0, 0);
    return () => {
      moveIdRef.current = null;
      onMoveChangeRef.current(false, 0, 0);
    };
  }, [enabled, resetKey]);

  if (!enabled) return null;

  const updateStick = (clientX: number, clientY: number) => {
    const origin = moveOriginRef.current;
    let dx = clientX - origin.x;
    let dy = clientY - origin.y;
    const dist = Math.hypot(dx, dy);

    if (dist > MOVE_MAX_DIST * 1.35) {
      const pull = dist - MOVE_MAX_DIST;
      const nx = dx / dist;
      const ny = dy / dist;
      origin.x += nx * pull * 0.72;
      origin.y += ny * pull * 0.72;
      dx = clientX - origin.x;
      dy = clientY - origin.y;
    }

    const clampedDist = Math.hypot(dx, dy);
    let kx = dx;
    let ky = dy;
    if (clampedDist > MOVE_MAX_DIST) {
      kx = (dx / clampedDist) * MOVE_MAX_DIST;
      ky = (dy / clampedDist) * MOVE_MAX_DIST;
    }

    const normX = Math.max(-1, Math.min(1, (kx / MOVE_MAX_DIST) * 1.15));
    const normY = Math.max(-1, Math.min(1, (ky / MOVE_MAX_DIST) * 1.15));
    const len = Math.hypot(normX, normY);
    const outX = len > 1 ? normX / len : normX;
    const outY = len > 1 ? normY / len : normY;

    setMoveVis({
      active: true,
      originX: origin.x,
      originY: origin.y,
      knobX: kx,
      knobY: ky,
    });

    if (len < MOVE_DEAD_ZONE) {
      onMoveChange(true, 0, 0);
    } else {
      onMoveChange(true, outX, outY);
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (moveIdRef.current !== null) return;
    onInteract();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore capture failures on older WebViews
    }
    moveIdRef.current = e.pointerId;
    moveOriginRef.current = { x: e.clientX, y: e.clientY };
    setMoveVis({
      active: true,
      originX: e.clientX,
      originY: e.clientY,
      knobX: 0,
      knobY: 0,
    });
    onMoveChange(true, 0, 0);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerId !== moveIdRef.current) return;
    e.stopPropagation();
    updateStick(e.clientX, e.clientY);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerId !== moveIdRef.current) return;
    e.stopPropagation();
    moveIdRef.current = null;
    setMoveVis((prev) => ({ ...prev, active: false, knobX: 0, knobY: 0 }));
    onMoveChange(false, 0, 0);
  };

  return (
    <div
      className="pointer-events-auto fixed left-0 top-14 bottom-0 w-[44vw] z-[5] touch-none select-none"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onLostPointerCapture={handlePointerUp}
    >
      {!moveVis.active && (
        <div
          className={`pointer-events-none fixed flex h-24 w-24 items-center justify-center rounded-full border-2 border-dashed border-white/28 bg-black/10 hud-control-fade ${
            occluded ? 'opacity-20' : 'opacity-80'
          }`}
          style={{
            left: 'max(1.25rem, env(safe-area-inset-left))',
            bottom: 'max(3.5rem, calc(env(safe-area-inset-bottom) + 2.5rem))',
          }}
        >
          <span className="text-[11px] font-bold tracking-widest text-white/75 uppercase hud-text-shadow">
            {moveLabel}
          </span>
        </div>
      )}

      {moveVis.active && (
        <div
          className={`pointer-events-none fixed flex h-28 w-28 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-white/55 bg-black/20 hud-control-fade ${
            occluded ? 'opacity-70' : 'opacity-100'
          }`}
          style={{ left: moveVis.originX, top: moveVis.originY }}
        >
          <div
            className="h-12 w-12 rounded-full border-2 border-[#09090b] bg-[#f4f1ea]/90 shadow-lg"
            style={{
              transform: `translate(${moveVis.knobX}px, ${moveVis.knobY}px)`,
            }}
          />
        </div>
      )}
    </div>
  );
}

interface FixedFireStickProps {
  label: string;
  resetKey?: number;
  occluded?: boolean;
  onAimChange: (active: boolean, dx: number, dy: number) => void;
  onInteract: () => void;
}

const FIRE_MAX_DIST = 42;

export function FixedFireStick({
  label,
  resetKey = 0,
  occluded = false,
  onAimChange,
  onInteract,
}: FixedFireStickProps) {
  const baseRef = useRef<HTMLDivElement>(null);
  const pointerIdRef = useRef<number | null>(null);
  const onAimChangeRef = useRef(onAimChange);
  onAimChangeRef.current = onAimChange;
  const [knob, setKnob] = useState({ x: 0, y: 0, active: false });

  useEffect(() => {
    pointerIdRef.current = null;
    setKnob({ x: 0, y: 0, active: false });
    onAimChangeRef.current(false, 0, 0);
    return () => {
      pointerIdRef.current = null;
      onAimChangeRef.current(false, 0, 0);
    };
  }, [resetKey]);

  const updateFromClient = (clientX: number, clientY: number) => {
    const el = baseRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > FIRE_MAX_DIST) {
      dx = (dx / dist) * FIRE_MAX_DIST;
      dy = (dy / dist) * FIRE_MAX_DIST;
    }
    setKnob({ x: dx, y: dy, active: true });
    onAimChange(true, dx / FIRE_MAX_DIST, dy / FIRE_MAX_DIST);
  };

  const handleDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (pointerIdRef.current !== null) return;
    onInteract();
    pointerIdRef.current = e.pointerId;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore capture failures on older WebViews
    }
    updateFromClient(e.clientX, e.clientY);
  };

  const handleMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (pointerIdRef.current !== e.pointerId) return;
    e.stopPropagation();
    updateFromClient(e.clientX, e.clientY);
  };

  const handleUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (pointerIdRef.current !== e.pointerId) return;
    e.stopPropagation();
    pointerIdRef.current = null;
    setKnob({ x: 0, y: 0, active: false });
    onAimChange(false, 0, 0);
  };

  return (
    <div
      ref={baseRef}
      onPointerDown={handleDown}
      onPointerMove={handleMove}
      onPointerUp={handleUp}
      onPointerCancel={handleUp}
      onLostPointerCapture={handleUp}
      className={`pointer-events-auto relative flex h-24 w-24 sm:h-28 sm:w-28 shrink-0 items-center justify-center rounded-full border-2 touch-none select-none hud-control-fade ${
        knob.active
          ? 'border-amber-300 bg-red-600/25 opacity-100'
          : occluded
            ? 'border-red-400/50 bg-black/15 opacity-25'
            : 'border-red-500/65 bg-black/25 opacity-90'
      }`}
      aria-label={label}
    >
      {/* Subtle outer aim guide ticks */}
      <span className="pointer-events-none absolute top-1.5 h-2 w-0.5 rounded bg-white/40" />
      <span className="pointer-events-none absolute bottom-1.5 h-2 w-0.5 rounded bg-white/40" />
      <span className="pointer-events-none absolute left-1.5 h-0.5 w-2 rounded bg-white/40" />
      <span className="pointer-events-none absolute right-1.5 h-0.5 w-2 rounded bg-white/40" />

      {/* Inner movable fire/aim knob */}
      <div
        className={`pointer-events-none flex h-12 w-12 sm:h-14 sm:w-14 items-center justify-center rounded-full border-2 border-[#09090b] shadow-lg transition-transform duration-75 ${
          knob.active ? 'bg-amber-400 text-zinc-950 scale-105' : 'bg-red-600/85 text-white'
        }`}
        style={{
          transform: `translate(${knob.x}px, ${knob.y}px)`,
        }}
      >
        <Crosshair className="h-5 w-5 sm:h-6 sm:w-6 stroke-[2.5]" />
      </div>

      {!knob.active && (
        <span className="pointer-events-none absolute -top-5 text-[10px] font-bold tracking-widest text-amber-300/90 uppercase hud-text-shadow">
          {label}
        </span>
      )}
    </div>
  );
}
