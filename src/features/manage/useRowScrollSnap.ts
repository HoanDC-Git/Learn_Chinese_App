import { useEffect } from "react";

const SNAP_DELAY_MS = 120;
const SNAP_MIN_DURATION_MS = 600;
const SNAP_MAX_DURATION_MS = 900;

interface SnapTarget {
  top: number;
  distance: number;
}

/**
 * Sau khi người dùng ngừng cuộn bảng, căn hàng gần mép trên nhất vào ngay
 * dưới header dính. Không can thiệp khi đang cuộn để giữ cảm giác cuộn mượt.
 *
 * resetKey đổi (sang trang, tìm kiếm, lọc, sắp xếp) sẽ hủy animation cũ và
 * đưa bảng về đầu trang mới.
 */
export function useRowScrollSnap(
  scroller: HTMLElement | null,
  resetKey: string,
) {
  useEffect(() => {
    if (!scroller) return;

    scroller.scrollTop = 0;

    let settleTimer: number | null = null;
    let releaseTimer: number | null = null;
    let rafId: number | null = null;
    let snapping = false;
    let pointerHeld = false;
    let pendingAfterPointerUp = false;

    const getHeaderHeight = () => {
      const header = scroller.querySelector("thead");
      return header instanceof HTMLElement
        ? header.getBoundingClientRect().height
        : 0;
    };

    const findSnapTarget = (): SnapTarget | null => {
      const maxScroll = scroller.scrollHeight - scroller.clientHeight;
      if (maxScroll <= 0 || scroller.scrollTop >= maxScroll - 1) return null;

      const viewport = scroller.getBoundingClientRect();
      const topEdge = viewport.top + getHeaderHeight();
      const viewportBottom = viewport.top + scroller.clientHeight;

      let best: SnapTarget | null = null;
      scroller
        .querySelectorAll<HTMLElement>("tbody tr[data-index]")
        .forEach((row) => {
          const rect = row.getBoundingClientRect();
          // Bỏ hàng đã khuất hoàn toàn dưới header hoặc nằm ngoài đáy khung.
          if (rect.bottom <= topEdge + 1 || rect.top >= viewportBottom) return;

          const top = scroller.scrollTop + rect.top - topEdge;
          if (top < 0 || top > maxScroll) return;

          const distance = Math.abs(top - scroller.scrollTop);
          if (best === null || distance < best.distance) {
            best = { top, distance };
          }
        });

      return best;
    };

    const stopSnapping = () => {
      snapping = false;
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      if (releaseTimer !== null) {
        window.clearTimeout(releaseTimer);
        releaseTimer = null;
      }
      scroller.removeEventListener("wheel", stopSnapping);
      scroller.removeEventListener("pointerdown", stopSnapping);
      scroller.removeEventListener("touchstart", stopSnapping);
    };

    const snap = () => {
      settleTimer = null;
      if (snapping || pointerHeld) return;

      const target = findSnapTarget();
      if (target === null || target.distance < 1) return;

      const reduceMotion = window.matchMedia(
        "(prefers-reduced-motion: reduce)",
      ).matches;

      snapping = true;
      scroller.addEventListener("wheel", stopSnapping, { passive: true });
      scroller.addEventListener("pointerdown", stopSnapping);
      scroller.addEventListener("touchstart", stopSnapping, { passive: true });

      if (reduceMotion) {
        scroller.scrollTo({ top: target.top, behavior: "auto" });
        stopSnapping();
        return;
      }

      // Tự chạy animation thay vì scrollTo({ behavior: "smooth" }) vì trình
      // duyệt hoàn tất quãng ngắn quá nhanh, trông như giật về.
      const start = scroller.scrollTop;
      const delta = target.top - start;
      const duration = Math.min(
        SNAP_MAX_DURATION_MS,
        Math.max(SNAP_MIN_DURATION_MS, 400 + Math.abs(delta) * 4.2),
      );
      const startedAt = performance.now();
      const easeInOutSine = (t: number) =>
        -(Math.cos(Math.PI * t) - 1) / 2;

      const step = (now: number) => {
        const progress = Math.min(1, (now - startedAt) / duration);
        scroller.scrollTop = start + delta * easeInOutSine(progress);

        if (progress < 1) {
          rafId = requestAnimationFrame(step);
          return;
        }

        scroller.scrollTop = target.top;
        stopSnapping();
      };

      rafId = requestAnimationFrame(step);
      releaseTimer = window.setTimeout(stopSnapping, duration + 350);
    };

    const handlePointerDown = () => {
      pointerHeld = true;
      pendingAfterPointerUp = false;
      if (settleTimer !== null) {
        window.clearTimeout(settleTimer);
        settleTimer = null;
      }
      stopSnapping();
    };

    const handlePointerUp = () => {
      pointerHeld = false;
      if (!pendingAfterPointerUp) return;
      pendingAfterPointerUp = false;
      if (settleTimer !== null) window.clearTimeout(settleTimer);
      settleTimer = window.setTimeout(snap, SNAP_DELAY_MS);
    };

    const handlePointerCancel = () => {
      pointerHeld = false;
      pendingAfterPointerUp = false;
      if (settleTimer !== null) {
        window.clearTimeout(settleTimer);
        settleTimer = null;
      }
    };

    const handleScroll = () => {
      if (snapping) return;

      // Đang giữ chuột kéo thanh cuộn: chờ thả tay rồi mới căn hàng,
      // tránh việc nội dung tự nhảy khi người dùng dừng tay giữa chừng.
      if (pointerHeld) {
        pendingAfterPointerUp = true;
        if (settleTimer !== null) {
          window.clearTimeout(settleTimer);
          settleTimer = null;
        }
        return;
      }

      if (settleTimer !== null) window.clearTimeout(settleTimer);
      settleTimer = window.setTimeout(snap, SNAP_DELAY_MS);
    };

    scroller.addEventListener("scroll", handleScroll, { passive: true });
    scroller.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("pointerup", handlePointerUp);
    window.addEventListener("pointercancel", handlePointerCancel);
    window.addEventListener("blur", handlePointerCancel);

    return () => {
      scroller.removeEventListener("scroll", handleScroll);
      scroller.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("pointerup", handlePointerUp);
      window.removeEventListener("pointercancel", handlePointerCancel);
      window.removeEventListener("blur", handlePointerCancel);
      if (settleTimer !== null) window.clearTimeout(settleTimer);
      stopSnapping();
    };
  }, [scroller, resetKey]);
}
