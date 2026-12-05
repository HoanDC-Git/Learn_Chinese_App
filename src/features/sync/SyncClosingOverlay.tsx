import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { Cloud } from "lucide-react";

/**
 * Hiện khi Rust bắt đầu auto-push lúc đóng cửa sổ. Cửa sổ sẽ tự đóng sau khi
 * sync xong (tối đa 10 giây), nên overlay không có nút tương tác.
 */
export function SyncClosingOverlay() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;

    listen("sync-closing", () => {
      if (!disposed) setVisible(true);
    })
      .then((stop) => {
        if (disposed) stop();
        else unlisten = stop;
      })
      .catch(() => {
        // Không chặn việc đóng app nếu event API lỗi.
      });

    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  if (!visible) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-0 z-[200] flex items-center justify-center bg-zinc-950/60 backdrop-blur-sm"
    >
      <div className="mx-4 flex w-full max-w-sm flex-col items-center gap-3 rounded-2xl border border-zinc-200/80 bg-white px-6 py-7 text-center shadow-[0_24px_80px_rgba(15,23,42,0.3)] dark:border-zinc-800 dark:bg-zinc-900">
        <div className="relative flex h-14 w-14 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600 dark:bg-indigo-950/40 dark:text-indigo-400">
          <span
            aria-hidden="true"
            className="absolute inset-1 rounded-full border-2 border-indigo-200/70 border-t-indigo-500 motion-safe:animate-spin dark:border-indigo-900/70 dark:border-t-indigo-400"
          />
          <Cloud className="h-6 w-6" />
        </div>
        <div className="space-y-1">
          <p className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
            Đang đồng bộ trước khi thoát…
          </p>
          <p className="text-sm leading-relaxed text-zinc-500 dark:text-zinc-400">
            Đang gửi các thẻ đến hạn hôm nay, ngày mai và ngày kia lên GitHub.
            Ứng dụng sẽ tự đóng khi xong (tối đa 10 giây).
          </p>
        </div>
      </div>
    </div>
  );
}
