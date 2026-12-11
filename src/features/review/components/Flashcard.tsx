import { useEffect, useState, useRef } from "react";
import { cn, getMasteryLabel } from "../../../lib/utils";
import { Badge } from "../../../components/ui/Badge";
import type { Flashcard as FlashcardType } from "../../../types";
import { HanziHover } from "../../dictionary/components/HanziHover";
import { Trash2 } from "lucide-react";
import { AudioWaveIcon } from "../../../components/ui/AudioWaveIcon";
import { RippleButton } from "../../../components/ui/Ripple";
import { useAppStore } from "../../../stores";
import { invoke } from "@tauri-apps/api/core";

export type CardFlipDirection = "remember" | "forget" | "undo";

interface FlashcardProps {
  card: FlashcardType;
  revealStep: "meaning" | "pinyin" | "hanzi";
  onRemember: () => void;
  onForget: () => void;
  onNext: () => void;
  onPlayAudio?: () => void;
  canUndo?: boolean;
  onUndo?: () => void;
  /** Đổi số này để phát lại hoạt ảnh lật thẻ. */
  flipToken?: number;
  flipDirection?: CardFlipDirection | null;
  isPlayingAudio?: boolean;
}

interface CustomIconProps {
  name: "arrow_left" | "arrow_right" | "undo";
  className?: string;
}

const FLIP_CLASS: Record<CardFlipDirection, string> = {
  remember: "card-flip card-flip-remember",
  forget: "card-flip card-flip-forget",
  undo: "card-flip card-flip-undo",
};

const ICON_PATHS = {
  arrow_left:
    "M400-240 160-480l240-240 56 58-142 142h486v80H314l142 142-56 58Z",
  arrow_right:
    "m560-240-56-58 142-142H160v-80h486L504-662l56-58 240 240-240 240Z",
  undo: "M280-200v-80h284q63 0 109.5-40T720-420q0-60-46.5-100T564-560H312l104 104-56 56-200-200 200-200 56 56-104 104h252q97 0 166.5 63T800-420q0 94-69.5 157T564-200H280Z",
};

function CustomIcon({ name, className }: CustomIconProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 -960 960 960"
      className={cn("w-3.5 h-3.5 fill-current inline-block", className)}
    >
      <path d={ICON_PATHS[name]} />
    </svg>
  );
}



export function Flashcard({
  card,
  revealStep,
  onRemember,
  onForget,
  onNext,
  onPlayAudio,
  canUndo = false,
  onUndo,
  flipToken = 0,
  flipDirection = null,
  isPlayingAudio = false,
}: FlashcardProps) {
  const handleDeleteAudio = async () => {
    try {
      await invoke("delete_single_audio", { text: card.hanzi });
    } catch (e) {
      console.error("Failed to delete audio:", e);
    }
  };

  const contentContainerRef = useRef<HTMLDivElement>(null);
  const [isReady, setIsReady] = useState(false);
  const activeTab = useAppStore((state) => state.activeTab);

  const [meaningFontSizeStep1, setMeaningFontSizeStep1] = useState(24);
  const [meaningFontSizeStep2, setMeaningFontSizeStep2] = useState(18);
  const [meaningFontSizeStep3, setMeaningFontSizeStep3] = useState(18);
  const [pinyinFontSizeStep2, setPinyinFontSizeStep2] = useState(20);
  const [pinyinFontSizeStep3, setPinyinFontSizeStep3] = useState(16);
  const [hanziFontSize, setHanziFontSize] = useState(48);

  // Track previous prop values to reset state immediately during render phase
  const [prevCardId, setPrevCardId] = useState(card.id);
  const [prevRevealStep, setPrevRevealStep] = useState(revealStep);

  if (card.id !== prevCardId || revealStep !== prevRevealStep) {
    setPrevCardId(card.id);
    setPrevRevealStep(revealStep);
    setIsReady(false);
    setMeaningFontSizeStep1(24);
    setMeaningFontSizeStep2(18);
    setMeaningFontSizeStep3(18);
    setPinyinFontSizeStep2(20);
    setPinyinFontSizeStep3(16);
    setHanziFontSize(48);
  }

  useEffect(() => {
    if (!contentContainerRef.current) return;

    const containerWidth = Math.min(
      672,
      contentContainerRef.current.offsetWidth || 672,
    );

    if (revealStep === "meaning") {
      const charCount = card.meaning?.length || 1;
      const fontSize = Math.max(
        24,
        Math.min(40, Math.floor(containerWidth / (charCount * 0.35))),
      );
      setMeaningFontSizeStep1(fontSize);
    } else if (revealStep === "pinyin") {
      const meaningCharCount = card.meaning?.length || 1;
      const meaningFontSize = Math.max(
        18,
        Math.min(26, Math.floor(containerWidth / (meaningCharCount * 0.35))),
      );
      setMeaningFontSizeStep2(meaningFontSize);

      const pinyinCharCount = card.pinyin?.length || 1;
      const pinyinFontSize = Math.max(
        20,
        Math.min(34, Math.floor(containerWidth / (pinyinCharCount * 0.52))),
      );
      setPinyinFontSizeStep2(pinyinFontSize);
    } else if (revealStep === "hanzi") {
      const meaningCharCount = card.meaning?.length || 1;
      const meaningFontSize = Math.max(
        18,
        Math.min(24, Math.floor(containerWidth / (meaningCharCount * 0.35))),
      );
      setMeaningFontSizeStep3(meaningFontSize);

      const pinyinCharCount = card.pinyin?.length || 1;
      const pinyinFontSize = Math.max(
        16,
        Math.min(24, Math.floor(containerWidth / (pinyinCharCount * 0.52))),
      );
      setPinyinFontSizeStep3(pinyinFontSize);

      const hanziCharCount = card.hanzi.length;
      const hanziFontSizeCalculated = Math.max(
        40,
        Math.min(108, Math.floor((containerWidth / hanziCharCount) * 0.8)),
      );
      setHanziFontSize(hanziFontSizeCalculated);
    }

    const rafId = requestAnimationFrame(() => {
      setIsReady(true);
    });

    return () => {
      cancelAnimationFrame(rafId);
    };
  }, [card.id, card.meaning, card.pinyin, card.hanzi, revealStep]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Prevent handling keys if the Review tab is not active
      if (activeTab !== "review") return;
      if (e.isComposing) return;

      // Do not intercept if the user is typing in an input field
      const target = e.target as HTMLElement;
      if (
        target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.isContentEditable
      ) {
        return;
      }

      if (e.key === " " || e.key === "ArrowDown") {
        e.preventDefault();
        if (revealStep !== "hanzi") {
          onNext();
        }
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        if (revealStep === "hanzi") {
          onForget();
        }
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        if (revealStep === "hanzi") {
          onRemember();
        }
      } else if ((e.key === "z" && e.ctrlKey) || e.key === "Backspace") {
        if (canUndo && onUndo) {
          e.preventDefault();
          onUndo();
        }
      } else if (e.key.toLowerCase() === "v") {
        e.preventDefault();
        if (onPlayAudio) {
          onPlayAudio();
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [revealStep, onNext, onRemember, onForget, canUndo, onUndo, activeTab]);

  return (
    <div className="flex flex-col items-center gap-6 w-full max-w-4xl mx-auto animate-slide-up">
      {/* Flashcard Sheet */}
      <div className="w-full flip-stage">
        <div
          key={`${card.id}-${flipToken}`}
          className={cn(
            "w-full rounded-2xl border p-8 md:p-12 min-h-[460px] md:min-h-[480px] flex items-center justify-center relative bg-white dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700 transition-all duration-300",
            flipDirection && FLIP_CLASS[flipDirection],
          )}
        >
        {/* Top Header Row of Card */}
        <div className="absolute top-6 left-8 right-8 flex items-center justify-between">
          {onPlayAudio ? (
            <RippleButton
              onClick={(e) => {
                e.stopPropagation();
                onPlayAudio();
              }}
              title="Phát âm thanh"
              aria-label="Phát âm thanh"
              className={cn(
                "flex items-center gap-2 px-3 py-2 -ml-3 rounded-full transition-colors",
                isPlayingAudio
                  ? "text-accent dark:text-accent-light bg-accent/5 dark:bg-accent/10"
                  : "text-zinc-500 dark:text-zinc-400 hover:text-accent dark:hover:text-accent-light hover:bg-zinc-100 dark:hover:bg-zinc-800/60",
              )}
            >
              <AudioWaveIcon
                playing={isPlayingAudio}
                className="w-[18px] h-[18px]"
              />
              <span className="text-sm font-bold tracking-wider">(V)</span>
            </RippleButton>
          ) : (
            <div /> /* Spacer */
          )}
          <Badge
            level={card.level}
            className="px-3.5 py-1.5"
          >
            {getMasteryLabel(card.level)}
          </Badge>
        </div>

        {/* Card Content Prompts */}
        <div
          ref={contentContainerRef}
          className={cn(
            "w-full flex flex-col items-center justify-center transition-opacity duration-75 ease-out",
            isReady ? "opacity-100" : "opacity-0",
          )}
        >
          {revealStep === "meaning" && (
            <div className="text-center space-y-2">
              <p
                style={{ fontSize: `${meaningFontSizeStep1}px` }}
                className="font-sans text-zinc-900 dark:text-zinc-100 tracking-tight leading-relaxed max-w-2xl mx-auto text-wrap-balance"
              >
                {card.meaning || "Chưa có nghĩa"}
              </p>
            </div>
          )}

          {revealStep === "pinyin" && (
            <div className="text-center space-y-6 w-full px-4">
              <p
                style={{ fontSize: `${meaningFontSizeStep2}px` }}
                className="font-sans text-zinc-600 dark:text-zinc-400 max-w-2xl mx-auto text-wrap-balance leading-relaxed"
              >
                {card.meaning || "Chưa có nghĩa"}
              </p>

              <div className="border-t border-zinc-100 dark:border-zinc-800/60 pt-6 max-w-2xl mx-auto w-full">
                <div className="flex items-center justify-center gap-2.5">
                  <p
                    style={{ fontSize: `${pinyinFontSizeStep2}px` }}
                    className="font-semibold text-indigo-600 dark:text-sky-400 tracking-wide font-sans leading-snug max-w-full min-w-0 text-balance [overflow-wrap:anywhere]"
                  >
                    {card.pinyin || "—"}
                  </p>
                </div>
              </div>
            </div>
          )}

          {revealStep === "hanzi" && (
            <div className="text-center w-full flex flex-col items-center space-y-6">
              <div className="text-center max-w-2xl px-4 space-y-2 pb-4 border-b border-zinc-100 dark:border-zinc-800/60">
                <p
                  style={{ fontSize: `${meaningFontSizeStep3}px` }}
                  className="font-sans text-zinc-600 dark:text-zinc-400 leading-relaxed text-wrap-balance"
                >
                  {card.meaning || "Chưa có nghĩa"}
                </p>
                <div className="flex items-center justify-center gap-2 w-full">
                  <p
                    style={{ fontSize: `${pinyinFontSizeStep3}px` }}
                    className="font-semibold text-indigo-600 dark:text-sky-400 font-sans leading-snug max-w-full min-w-0 text-balance [overflow-wrap:anywhere]"
                  >
                    {card.pinyin || "—"}
                  </p>
                </div>
              </div>

              <div className="w-full flex justify-center py-2">
                <HanziHover
                  text={card.hanzi}
                  className="text-center text-zinc-900 dark:text-zinc-100 tracking-wider font-light"
                  style={{ fontSize: `${hanziFontSize}px` }}
                />
              </div>
            </div>
          )}
        </div>

        {/* Quiet Subtle Delete Audio Option */}
        {revealStep === "hanzi" && (
          <div className="absolute bottom-4 right-4 z-20">
            <RippleButton
              onClick={handleDeleteAudio}
              className="p-2 rounded-lg opacity-40 hover:opacity-100 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-900/20 cursor-pointer transition-all duration-200 hover:scale-110 active:scale-95"
              title="Xóa âm thanh"
            >
              <Trash2 className="w-[18px] h-[18px]" />
            </RippleButton>
          </div>
        )}
        </div>
      </div>

      {/* Action Buttons Row */}
      <div className="flex justify-center w-full">
        {revealStep === "hanzi" ? (
          <div className="flex gap-4 animate-fade-in">
            <RippleButton
              onClick={onForget}
              className="relative px-8 py-3.5 rounded-xl font-medium transition-all duration-200 flex items-center justify-center gap-3 text-lg bg-rose-50 dark:bg-rose-950/20 hover:bg-rose-100/80 dark:hover:bg-rose-950/40 hover:scale-[1.02] active:scale-[0.98] text-rose-700 dark:text-rose-400 border border-rose-200 dark:border-rose-900/30 cursor-pointer group"
            >
              Quên
              <kbd className="inline-flex items-center px-1.5 py-0.5 rounded-md bg-rose-300/50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/40 text-rose-800 dark:text-rose-400 select-none transition-transform duration-200 group-hover:-translate-x-0.5">
                <CustomIcon
                  name="arrow_left"
                  className="text-rose-700 dark:text-rose-400"
                />
              </kbd>
            </RippleButton>

            <RippleButton
              onClick={onRemember}
              className="relative px-8 py-3.5 rounded-xl font-medium transition-all duration-200 flex items-center justify-center gap-3 text-lg bg-emerald-50 dark:bg-emerald-950/20 hover:bg-emerald-100/80 dark:hover:bg-emerald-950/40 hover:scale-[1.02] active:scale-[0.98] text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-900/30 cursor-pointer group"
            >
              Nhớ
              <kbd className="inline-flex items-center px-1.5 py-0.5 rounded-md bg-emerald-300/50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900/40 text-emerald-800 dark:text-emerald-400 select-none transition-transform duration-200 group-hover:translate-x-0.5">
                <CustomIcon
                  name="arrow_right"
                  className="text-emerald-700 dark:text-emerald-400"
                />
              </kbd>
            </RippleButton>
          </div>
        ) : (
          <div className="flex gap-4 animate-fade-in">
            {canUndo && onUndo && (
              <RippleButton
                onClick={onUndo}
                className="px-6 py-3.5 rounded-xl font-medium transition-all duration-200 flex items-center gap-2.5 text-lg bg-zinc-50 hover:bg-zinc-100/80 hover:scale-[1.02] active:scale-[0.98] text-zinc-700 border border-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 dark:text-zinc-300 dark:border-zinc-700 cursor-pointer group"
                title="Quay lại thẻ trước"
              >
                <CustomIcon
                  name="undo"
                  className="w-4 h-4 text-zinc-500 dark:text-zinc-400 transition-transform duration-300 group-hover:-rotate-45"
                />
                Hoàn tác
                <kbd className="inline-flex items-center px-1.5 py-0.5 text-[12px] font-mono rounded-md bg-white/60 dark:bg-zinc-900/60 border border-zinc-200 dark:border-zinc-800 text-zinc-500 dark:text-zinc-400 select-none">
                  Ctrl+Z
                </kbd>
              </RippleButton>
            )}

            <RippleButton
              onClick={onNext}
              className="px-8 py-3.5 rounded-xl font-medium transition-all duration-200 flex items-center gap-2.5 text-lg bg-accent hover:bg-accent-dark text-white dark:hover:bg-accent-light hover:scale-[1.02] active:scale-[0.98] shadow-sm cursor-pointer group"
            >
              Bước tiếp
              <kbd className="inline-flex items-center px-1.5 py-0.5 text-[12px] font-mono rounded-md bg-white/20 border border-white/20 text-white/90 select-none transition-all duration-200 group-hover:scale-105">
                Space
              </kbd>
            </RippleButton>
          </div>
        )}
      </div>
    </div>
  );
}
