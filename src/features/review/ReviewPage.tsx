import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useStudyDayPlans, useSync } from "../../hooks";
import { useFlashcardStore } from "../../stores";
import { FlashcardList } from "./components/FlashcardList";
import { Button } from "../../components/ui/Button";
import { RippleButton } from "../../components/ui/Ripple";
import { cn } from "../../lib/utils";
import { CalendarDays, CheckCircle2, Loader2, LockKeyhole, Play } from "lucide-react";
import type { Flashcard, StudyDayPlan } from "../../types";

function errorText(error: unknown): string {
  if (typeof error === "string") return error;
  if (error instanceof Error) return error.message;
  return "Có lỗi xảy ra, hãy thử lại.";
}

function deviceLabel(device: string | null | undefined): string {
  return device === "phone" ? "Điện thoại" : "Laptop";
}

function formatDayDate(key: string): string {
  const date = new Date(`${key}T00:00:00`);
  if (Number.isNaN(date.getTime())) return key;
  return date.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit" });
}

function dayStatus(plan: StudyDayPlan): string {
  if (!plan.unlocked) return "Hoàn thành ngày trước để mở";
  if (plan.completed) {
    return plan.count === 0 ? "Đã hoàn thành" : "Đã học xong · còn thẻ quên";
  }
  return "Sẵn sàng ôn";
}

interface DayCardProps {
  plan: StudyDayPlan;
  selected: boolean;
  onSelect: () => void;
}

function DayCard({ plan, selected, onSelect }: DayCardProps) {
  const locked = !plan.unlocked;

  return (
    <RippleButton
      type="button"
      disabled={locked}
      aria-pressed={selected}
      onClick={onSelect}
      title={
        locked
          ? "Hoàn thành ngày trước để mở khóa ngày này."
          : `${plan.label}: ${plan.count} thẻ`
      }
      className={cn(
        "custom-focus group relative flex min-h-[158px] flex-col justify-between rounded-2xl border p-5 text-left transition-all duration-200 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/50 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:focus-visible:ring-offset-zinc-900",
        locked
          ? "cursor-not-allowed border-zinc-200/70 bg-zinc-50/70 text-zinc-400 dark:border-zinc-800/60 dark:bg-zinc-900/40 dark:text-zinc-500"
          : "border-zinc-200 bg-white text-zinc-900 shadow-[0_8px_30px_rgb(0,0,0,0.02)] hover:-translate-y-0.5 hover:border-indigo-200 hover:shadow-[0_12px_40px_rgba(99,102,241,0.06)] active:scale-[0.99] dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:border-indigo-900/60",
        selected &&
          !locked &&
          "border-indigo-300 ring-2 ring-indigo-100 dark:border-indigo-700 dark:ring-indigo-950/60",
      )}
    >
      <div className="flex w-full items-start justify-between gap-3">
        <div>
          <span className="text-sm font-semibold tracking-tight">{plan.label}</span>
          <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
            {formatDayDate(plan.key)}
          </p>
        </div>
        <span
          className={cn(
            "flex h-8 w-8 items-center justify-center rounded-xl border",
            locked
              ? "border-zinc-200/70 bg-zinc-100/70 text-zinc-500 dark:border-zinc-800 dark:bg-zinc-800/50 dark:text-zinc-400"
              : plan.completed
                ? "border-emerald-100 bg-emerald-50 text-emerald-600 dark:border-emerald-900/40 dark:bg-emerald-950/30 dark:text-emerald-400"
                : "border-indigo-100 bg-indigo-50 text-indigo-600 dark:border-indigo-900/40 dark:bg-indigo-950/30 dark:text-indigo-400",
          )}
        >
          {locked ? (
            <LockKeyhole className="h-4 w-4" />
          ) : plan.completed ? (
            <CheckCircle2 className="h-4 w-4" />
          ) : (
            <CalendarDays className="h-4 w-4" />
          )}
        </span>
      </div>

      <div className="mt-6 flex items-end gap-2">
        <span
          className={cn(
            "text-4xl font-bold leading-none tracking-tight",
            locked
              ? "text-zinc-500 dark:text-zinc-400"
              : plan.completed
                ? "text-emerald-600 dark:text-emerald-400"
                : "text-indigo-600 dark:text-indigo-400",
          )}
        >
          {plan.count}
        </span>
        <span className="pb-0.5 text-sm text-zinc-500 dark:text-zinc-400">thẻ</span>
      </div>

      <p
        className={cn(
          "mt-2 text-xs",
          !locked && plan.completed
            ? "text-emerald-600/80 dark:text-emerald-400/80"
            : "text-zinc-500 dark:text-zinc-400",
        )}
      >
        {dayStatus(plan)}
      </p>
    </RippleButton>
  );
}

export function ReviewPage() {
  const { studyDayPlans, isLoadingStudyDays, refetchStudyDays } = useStudyDayPlans();
  const {
    startSession,
    sessionActive,
    sessionCards,
    rememberedCount,
    forgottenCount,
    initialTotal,
  } = useFlashcardStore();
  const sync = useSync();
  const [selectedOffset, setSelectedOffset] = useState<number | null>(null);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);

  // Mặc định chọn ngày gần nhất còn thẻ (thường là hôm nay; nếu hôm nay đã
  // xong thì là ngày mai). Người dùng bấm vào thẻ nào thì theo thẻ đó.
  const firstAvailable = studyDayPlans.find((plan) => plan.unlocked && plan.count > 0);
  const defaultPlan = firstAvailable ?? studyDayPlans[0];
  const selectedPlan =
    selectedOffset === null
      ? defaultPlan
      : studyDayPlans.find((plan) => plan.offset === selectedOffset);
  // Dữ liệu cloud có thể khóa lại ngày đang chọn; rơi về ngày mặc định.
  const activePlan = selectedPlan?.unlocked ? selectedPlan : defaultPlan;
  const allDone =
    studyDayPlans.length > 0 &&
    studyDayPlans.every((plan) => plan.completed) &&
    studyDayPlans.every((plan) => plan.count === 0);
  const hasLockedDay = studyDayPlans.some((plan) => !plan.unlocked);

  // Học xong thì bỏ lựa chọn cũ để tự nhảy sang ngày kế tiếp còn thẻ.
  useEffect(() => {
    if (!sessionActive) setSelectedOffset(null);
  }, [sessionActive]);

  const handleStartReview = async () => {
    if (!activePlan || activePlan.count === 0 || starting) return;

    setStarting(true);
    setStartError(null);
    try {
      const cards = await invoke<Flashcard[]>("get_study_day_cards", {
        dayKey: activePlan.key,
      });
      if (cards.length === 0) {
        setStartError("Ngày này không còn thẻ nào cần ôn. Hãy chọn ngày khác.");
        void refetchStudyDays();
        return;
      }

      // Khóa phiên trên cloud để laptop và điện thoại không học cùng lúc.
      const lease = await sync.acquireSession();
      if (!lease.acquired) {
        setStartError(
          `${deviceLabel(lease.held_by)} đang trong phiên ôn tập. Hãy kết thúc phiên đó trước khi bắt đầu.`,
        );
        return;
      }
      startSession(cards, activePlan.key);
    } catch (error) {
      setStartError(errorText(error));
    } finally {
      setStarting(false);
    }
  };

  // Active Session rendering
  if (sessionActive) {
    const total = initialTotal;
    const completed = rememberedCount + forgottenCount;
    const remaining = Math.max(total - completed, 0);

    return (
      <div className="flex-1 flex flex-col min-h-0 overflow-hidden space-y-4">
        {/* Session Header */}
        <div className="flex items-center justify-between shrink-0 h-14">
          <div>
            <h2 className="text-2xl font-bold text-zinc-900 dark:text-zinc-100 font-sans">
              Phiên ôn tập
            </h2>
            <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-0.5">
              Chế độ lặp lại ngắt quãng
            </p>
          </div>
          <div className="flex items-center gap-6">
            <span className="text-sm text-zinc-500 dark:text-zinc-400 font-mono">
              Còn lại: <span className="font-semibold text-zinc-800 dark:text-zinc-200">{remaining}</span>
            </span>
            <div className="flex gap-3">
              <span className="text-sm px-3 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-400 font-semibold border border-emerald-100/80 dark:border-emerald-900/30">
                {rememberedCount} Nhớ
              </span>
              <span className="text-sm px-3 py-1 rounded-full bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-400 font-semibold border border-rose-100/80 dark:border-rose-900/30">
                {forgottenCount} Quên
              </span>
            </div>
          </div>
        </div>

        {/* Segmented progress: one segment per card, unfilled segments = remaining */}
        {total > 0 && (
          <div className={cn("w-full flex shrink-0", total > 60 ? "gap-0" : "gap-1")}>
            {Array.from({ length: total }).map((_, i) => (
              <div
                key={i}
                className={cn(
                  "h-2 flex-1 rounded-full transition-all duration-300",
                  i < completed
                    ? "bg-indigo-600 dark:bg-indigo-400"
                    : "bg-zinc-200 dark:bg-zinc-800"
                )}
              />
            ))}
          </div>
        )}

        {/* Flashcard container */}
        <div className="flex-1 flex items-center justify-center min-h-0 py-4 pr-1 overflow-y-auto">
          <FlashcardList cards={sessionCards} />
        </div>
      </div>
    );
  }

  // Inactive Launcher screen rendering
  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden space-y-6">
      <div className="flex items-center justify-between shrink-0 h-14">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-100 font-sans">
            Ôn tập thẻ từ vựng
          </h2>
          <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-0.5">
            Ba ngày gần nhất, mở khóa dần theo tiến độ
          </p>
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto pr-1">
        <div className="mx-auto flex w-full max-w-4xl flex-col gap-5 py-1">
          <div className="flex items-start gap-4">
            <div lang="zh-CN" className="flex h-14 w-14 shrink-0 select-none items-center justify-center rounded-2xl border border-indigo-100/80 bg-indigo-50/80 font-hanzi text-3xl text-indigo-600 dark:border-indigo-900/40 dark:bg-indigo-950/30 dark:text-indigo-400">
              学
            </div>
            <div className="pt-0.5">
              <h3 className="text-xl font-semibold text-zinc-900 dark:text-zinc-100">
                Chọn ngày ôn tập
              </h3>
              <p className="mt-1 max-w-2xl text-sm leading-relaxed text-zinc-500 dark:text-zinc-400">
                Hôm nay luôn mở. Ngày mai mở sau khi xong hôm nay, ngày kia mở sau
                khi xong cả hai ngày trước. Ngày không còn thẻ nào được tính là đã xong.
              </p>
            </div>
          </div>

          {isLoadingStudyDays ? (
            <div className="flex min-h-[158px] items-center justify-center rounded-2xl border border-zinc-200/80 bg-white/60 text-sm text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900/40 dark:text-zinc-400">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Đang tải lịch ôn…
            </div>
          ) : studyDayPlans.length === 0 ? (
            <div className="flex min-h-[158px] flex-col items-center justify-center gap-1 rounded-2xl border border-rose-200/70 bg-rose-50/60 px-4 text-sm text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/20 dark:text-rose-400">
              <span className="font-semibold">Không tải được lịch ôn.</span>
              <button
                type="button"
                onClick={() => void refetchStudyDays()}
                className="text-xs font-semibold underline underline-offset-2 transition-opacity hover:opacity-70"
              >
                Thử lại
              </button>
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-3">
              {studyDayPlans.map((plan) => (
                <DayCard
                  key={plan.key}
                  plan={plan}
                  selected={activePlan?.offset === plan.offset}
                  onSelect={() => {
                    setSelectedOffset(plan.offset);
                    setStartError(null);
                  }}
                />
              ))}
            </div>
          )}

          {hasLockedDay && (
            <p className="text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
              Ngày bị khóa sẽ tự mở khi ngày trước đó được đánh dấu hoàn thành.
            </p>
          )}

          {allDone && (
            <div className="flex items-start gap-2.5 rounded-2xl border border-emerald-200/70 bg-emerald-50/70 px-4 py-3 text-sm text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-300">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                Bạn đã hoàn thành cả ba ngày gần nhất. Thêm thẻ mới hoặc quay lại
                khi có lịch ôn tiếp theo.
              </span>
            </div>
          )}

          <div className="flex flex-col items-center gap-3 rounded-2xl border border-zinc-200/80 bg-white p-6 shadow-[0_8px_30px_rgb(0,0,0,0.02)] dark:border-zinc-800 dark:bg-zinc-900">
            <Button
              variant="primary"
              size="lg"
              onClick={handleStartReview}
              disabled={!activePlan || activePlan.count === 0 || starting || !activePlan.unlocked}
              className="flex h-12 min-w-[240px] items-center justify-center gap-2.5 rounded-lg bg-zinc-900 px-7 py-3 text-lg whitespace-nowrap text-white transition-all duration-200 hover:scale-[1.02] hover:bg-zinc-800 hover:shadow-md active:scale-[0.98] disabled:hover:scale-100 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
            >
              <Play className="h-5 w-5 fill-current" />
              {starting
                ? "Đang kiểm tra…"
                : activePlan && activePlan.count > 0
                  ? `Bắt đầu ${activePlan.label.toLowerCase()}`
                  : "Không còn thẻ cần ôn"}
            </Button>

            {activePlan && (
              <p className="text-sm text-zinc-500 dark:text-zinc-400">
                <span className="font-semibold text-zinc-700 dark:text-zinc-300">
                  {activePlan.count} thẻ
                </span>
                {" · "}
                {formatDayDate(activePlan.key)}
                {" · "}
                {activePlan.completed
                  ? activePlan.count === 0
                    ? "đã hoàn thành"
                    : "đã học xong, còn thẻ quên"
                  : "sẵn sàng ôn"}
              </p>
            )}

            {startError && (
              <p
                role="alert"
                className="w-full rounded-xl border border-rose-200/70 bg-rose-50/80 px-3 py-2.5 text-center text-sm text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-400"
              >
                {startError}
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
