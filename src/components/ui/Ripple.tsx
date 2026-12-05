import {
  forwardRef,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type MouseEvent,
} from "react";
import { cn } from "../../lib/utils";

const RIPPLE_LIFETIME = 620;

interface RippleDot {
  id: number;
  x: number;
  y: number;
  size: number;
}

let nextRippleId = 0;

/** Vòng loang tại vị trí con trỏ, tự xóa sau khi chạy xong. */
function useRipple() {
  const [ripples, setRipples] = useState<RippleDot[]>([]);
  const timers = useRef<number[]>([]);

  useEffect(
    () => () => {
      timers.current.forEach((timer) => window.clearTimeout(timer));
    },
    [],
  );

  const spawn = useCallback((event: MouseEvent<HTMLElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const ripple: RippleDot = {
      id: nextRippleId++,
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
      // Đường kính gấp đôi đường chéo để luôn phủ hết góc nút.
      size: Math.hypot(rect.width, rect.height) * 2,
    };

    setRipples((current) => [...current, ripple]);
    const timer = window.setTimeout(() => {
      setRipples((current) => current.filter((item) => item.id !== ripple.id));
      timers.current = timers.current.filter((item) => item !== timer);
    }, RIPPLE_LIFETIME);
    timers.current.push(timer);
  }, []);

  return { ripples, spawn };
}

function RippleLayer({ dots }: { dots: RippleDot[] }) {
  return (
    <span
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 -z-10 overflow-hidden rounded-[inherit]"
    >
      {dots.map((dot) => (
        <span
          key={dot.id}
          className="ripple-dot"
          style={{
            left: dot.x - dot.size / 2,
            top: dot.y - dot.size / 2,
            width: dot.size,
            height: dot.size,
          }}
        />
      ))}
    </span>
  );
}

interface RippleButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {}

/**
 * Nút có hiệu ứng loang khi bấm. Lớp loang được clip riêng nên không cắt
 * tooltip hay nội dung trang trí tràn ra ngoài nút.
 */
export const RippleButton = forwardRef<HTMLButtonElement, RippleButtonProps>(
  function RippleButton({ className, children, onClick, ...props }, ref) {
    const { ripples, spawn } = useRipple();

    return (
      <button
        ref={ref}
        className={cn(
          "ripple-button relative isolate focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-500 focus-visible:ring-offset-2 focus-visible:ring-offset-transparent dark:focus-visible:ring-zinc-400",
          className,
        )}
        onClick={(event) => {
          spawn(event);
          onClick?.(event);
        }}
        {...props}
      >
        {children}
        <RippleLayer dots={ripples} />
      </button>
    );
  },
);
