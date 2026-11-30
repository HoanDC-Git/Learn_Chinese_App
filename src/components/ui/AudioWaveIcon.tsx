import { cn } from "../../lib/utils";

interface AudioWaveIconProps {
  /** Đang tạo/phát âm thanh: các vạch sóng sáng lần lượt. */
  playing?: boolean;
  /** Không có file âm thanh: loa kèm dấu X. */
  muted?: boolean;
  className?: string;
}

const WAVE_PATHS = [
  "M14.9 9.8a3.4 3.4 0 0 1 0 4.4",
  "M17.7 7.4a7 7 0 0 1 0 9.2",
  "M20.5 5a10.6 10.6 0 0 1 0 14",
];

/**
 * Loa tự vẽ để các vạch sóng có thể chạy lần lượt 0 → 1 → 2 → 3 vạch.
 * Icon Lucide dùng path rời nên khó canh nhịp; SVG này giữ cùng độ dày nét.
 */
export function AudioWaveIcon({
  playing = false,
  muted = false,
  className,
}: AudioWaveIconProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={cn(
        "h-[18px] w-[18px]",
        playing && "audio-wave-playing",
        className,
      )}
    >
      <path
        d="M11 5 6.5 8.5H3.5v7h3L11 19V5Z"
        fill="currentColor"
        stroke="none"
      />

      {!muted &&
        WAVE_PATHS.map((path, index) => (
          <path
            key={path}
            d={path}
            className={cn("audio-wave", playing && "audio-wave-active")}
            style={
              playing ? { animationDelay: `${index * 0.17}s` } : undefined
            }
          />
        ))}

      {muted && <path d="m15.8 9.4 5.2 5.2m0-5.2-5.2 5.2" />}
    </svg>
  );
}
