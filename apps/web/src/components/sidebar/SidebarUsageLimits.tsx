import { useGT } from "gt-react";
import {
  Component,
  memo,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { observeResize } from "../../lib/observeResize";
import { CollapsibleSectionHeader } from "../ui/collapsible-section-header";
import { ScrollArea } from "../ui/scroll-area";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { UsageLimitsSection } from "../usage/UsageLimits";
import { readUsagePagePreferences } from "../usage/usagePagePreferences";

const OPEN_KEY = "t3-mini-usage:v1:left";
const HEIGHT_KEY = "t3-mini-usage:v1:left:height";
const MIN_HEIGHT = 64;
const REFRESH_INTERVAL_MS = 30_000;

function heightCeiling(): number {
  if (typeof window === "undefined") return 320;
  return Math.max(
    MIN_HEIGHT,
    Math.floor(Math.min(window.innerHeight * 0.65, window.innerHeight - 220)),
  );
}

class SidebarUsageBoundary extends Component<
  { readonly fallback: ReactNode; readonly children: ReactNode },
  { readonly failed: boolean }
> {
  override state: { readonly failed: boolean } = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

const LiveSidebarLimits = memo(function LiveSidebarLimits() {
  const [now, setNow] = useState(Date.now);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- polls clock and window focus/storage events to refresh live usage countdowns and hidden providers
  useEffect(() => {
    const refresh = () => setNow(Date.now());
    const timer = window.setInterval(refresh, REFRESH_INTERVAL_MS);
    window.addEventListener("focus", refresh);
    window.addEventListener("storage", refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("storage", refresh);
    };
  }, []);
  const hiddenProviders = new Set(readUsagePagePreferences().hiddenProviders ?? []);
  return (
    <UsageLimitsSection
      selectedEnvironmentIds={null}
      hiddenProviders={hiddenProviders}
      now={now}
      compact
    />
  );
});

interface DragState {
  readonly pointerId: number;
  readonly startY: number;
  readonly startHeight: number;
  readonly previousHeight: number | null;
  nextHeight: number | undefined;
}

function useUsageHeight(open: boolean) {
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const bodyId = useId();
  const [maxHeight, setMaxHeight] = useState(heightCeiling);
  const [height, setHeight] = useState<number | null>(() => {
    try {
      const saved = Number(localStorage.getItem(HEIGHT_KEY));
      if (Number.isFinite(saved) && saved >= MIN_HEIGHT) return saved;
    } catch {}
    return null;
  });
  const [naturalHeight, setNaturalHeight] = useState(0);
  const isAutoHeight = height === null;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- tracks viewport resize ceiling and cancels active drags when closed
  useLayoutEffect(() => {
    if (!open) return;
    const handleWindowResize = () => setMaxHeight(heightCeiling());
    handleWindowResize();
    window.addEventListener("resize", handleWindowResize);
    return () => {
      window.removeEventListener("resize", handleWindowResize);
      dragRef.current = null;
    };
  }, [open]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- measures panel natural height via ResizeObserver when auto-sized
  useLayoutEffect(() => {
    if (!open || !isAutoHeight) return;
    const node = bodyRef.current;
    if (!node) return;
    return observeResize(node, () => setNaturalHeight(node.offsetHeight));
  }, [open, isAutoHeight]);

  const clamp = (value: number) => Math.max(MIN_HEIGHT, Math.min(maxHeight, Math.round(value)));

  const saveHeight = (value: number | null) => {
    setHeight(value);
    try {
      if (value === null) localStorage.removeItem(HEIGHT_KEY);
      else localStorage.setItem(HEIGHT_KEY, String(value));
    } catch {}
  };

  const finishDrag = (event: PointerEvent<HTMLDivElement>) => {
    const start = dragRef.current;
    if (!start || start.pointerId !== event.pointerId) return;
    dragRef.current = null;
    if (event.type === "pointercancel") setHeight(start.previousHeight);
    else if (start.nextHeight !== undefined) saveHeight(start.nextHeight);
  };

  const gripProps = {
    role: "separator" as const,
    tabIndex: 0,
    "aria-orientation": "horizontal" as const,
    "aria-controls": bodyId,
    "aria-valuemin": MIN_HEIGHT,
    "aria-valuemax": maxHeight,
    "aria-valuenow": clamp(height ?? naturalHeight),
    onPointerDown(event: PointerEvent<HTMLDivElement>) {
      if (event.button !== 0 || dragRef.current || !bodyRef.current) return;
      event.stopPropagation();
      event.currentTarget.setPointerCapture(event.pointerId);
      dragRef.current = {
        pointerId: event.pointerId,
        startY: event.clientY,
        startHeight: bodyRef.current.offsetHeight,
        previousHeight: height,
        nextHeight: undefined,
      };
    },
    onPointerMove(event: PointerEvent<HTMLDivElement>) {
      const start = dragRef.current;
      if (!start || start.pointerId !== event.pointerId) return;
      const delta = event.clientY - start.startY;
      if (delta === 0 && start.nextHeight === undefined) return;
      start.nextHeight = clamp(start.startHeight - delta);
      setHeight(start.nextHeight);
    },
    onPointerUp: finishDrag,
    onLostPointerCapture: finishDrag,
    onPointerCancel: finishDrag,
    onDoubleClick: () => saveHeight(null),
    onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
      if (dragRef.current || !bodyRef.current) return;
      const step = event.shiftKey ? 48 : 12;
      const current = bodyRef.current.offsetHeight;
      switch (event.key) {
        case "ArrowUp":
          saveHeight(clamp(current + step));
          break;
        case "ArrowDown":
          saveHeight(clamp(current - step));
          break;
        case "Home":
          saveHeight(MIN_HEIGHT);
          break;
        case "End":
          saveHeight(maxHeight);
          break;
        case "Enter":
          saveHeight(null);
          break;
        default:
          return;
      }
      event.preventDefault();
      event.stopPropagation();
    },
  };

  return {
    gripProps,
    height,
    clampedHeight: clamp(height ?? naturalHeight),
    bodyProps: {
      id: bodyId,
      ref: bodyRef,
      style:
        height === null
          ? { width: "auto", height: "auto", maxHeight: "min(32vh, 320px)" }
          : { width: "auto", height: clamp(height), maxHeight },
    },
  };
}

export const SidebarUsageLimits = memo(function SidebarUsageLimits() {
  const gt = useGT();
  const [open, setOpen] = useState(() => {
    try {
      return localStorage.getItem(OPEN_KEY) !== "closed";
    } catch {
      return true;
    }
  });
  const { gripProps, height, clampedHeight, bodyProps } = useUsageHeight(open);

  const toggleOpen = () => {
    const next = !open;
    try {
      localStorage.setItem(OPEN_KEY, next ? "open" : "closed");
    } catch {}
    setOpen(next);
  };

  return (
    <section
      aria-label={gt`Usage limits`}
      className="min-w-0 max-w-full text-xs [-webkit-app-region:no-drag] group-data-[collapsible=icon]:hidden"
    >
      {open ? (
        <SharedTooltipTrigger
          label={gt`Drag to resize Usage · Double-click to reset`}
          render={
            <div
              {...gripProps}
              aria-label={gt`Resize Usage height`}
              aria-valuetext={
                height === null ? gt`Automatic` : gt`${{ pixels: clampedHeight }} pixels`
              }
              className="group relative -mx-[var(--sidebar-content-inset)] flex h-2 cursor-ns-resize touch-none items-center outline-none select-none"
            />
          }
        >
          <span
            aria-hidden
            className="h-px w-full bg-sidebar-border/55 transition-all group-hover:h-0.5 group-hover:bg-foreground/35 group-focus-visible:h-0.5 group-focus-visible:bg-foreground/35 group-active:h-0.5 group-active:bg-foreground/35"
          />
        </SharedTooltipTrigger>
      ) : null}
      <div className="mx-0.5">
        <CollapsibleSectionHeader expanded={open} showRule={false} onClick={toggleOpen}>
          {gt`Usage`}
        </CollapsibleSectionHeader>
      </div>
      {open ? (
        <div className="-mx-1 border-b border-sidebar-border/45 text-muted-foreground">
          <ScrollArea
            {...bodyProps}
            scrollFade
            scrollFadePadding={false}
            viewportTabIndex={-1}
            className="[&>[data-slot=scroll-area-viewport]]:overflow-x-hidden [&>[data-slot=scroll-area-viewport]]:[--fade-size:0.75rem]"
          >
            <div className="px-1.5 pt-0.5 pb-2">
              <SidebarUsageBoundary
                fallback={
                  <div className="px-1 py-1.5 text-2xs text-sidebar-muted-foreground">
                    {gt`Limits unavailable. Open Usage for details.`}
                  </div>
                }
              >
                <LiveSidebarLimits />
              </SidebarUsageBoundary>
            </div>
          </ScrollArea>
        </div>
      ) : null}
    </section>
  );
});
