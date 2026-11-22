import { Flashcard } from "./Flashcard";
import { useFlashcardStore } from "../../../stores";
import type { Flashcard as FlashcardType } from "../../../types";
import { useTts } from "../../../hooks";
import { useFlashcards } from "../../../hooks";
import { invoke } from "@tauri-apps/api/core";
import { useQueryClient } from "@tanstack/react-query";

interface FlashcardListProps {
  cards: FlashcardType[];
}

export function FlashcardList({ cards }: FlashcardListProps) {
  const {
    currentIndex,
    revealStep,
    sessionActive,
    nextStep,
    recordResult,
    advanceAfterReview,
    lastReview,
    undoResult,
  } = useFlashcardStore();

  const { recordReview } = useFlashcards();
  const { generateAudio, playAudio } = useTts();
  const queryClient = useQueryClient();

  const currentCard = cards[currentIndex];
  if (!currentCard || !sessionActive) return null;

  const isLastCard = currentIndex + 1 >= cards.length;

  // Kết thúc phiên: đánh dấu hôm nay đã học xong và trả khóa để thiết bị
  // kia có thể bắt đầu. Lỗi mạng không chặn UI; khóa sẽ tự hết hạn.
  const finishSessionSync = () => {
    if (!isLastCard) return;
    void invoke("sync_mark_day_completed").catch((e) =>
      console.warn("Không lưu được ngày hoàn thành:", e),
    );
    void invoke("sync_release_session").catch((e) =>
      console.warn("Không trả được khóa phiên học:", e),
    );
  };

  const handleRemember = async () => {
    recordResult(true);
    await recordReview({ cardId: currentCard.id, remembered: true });
    finishSessionSync();
    advanceAfterReview();
  };

  const handleForget = async () => {
    recordResult(false);
    await recordReview({ cardId: currentCard.id, remembered: false });
    finishSessionSync();
    advanceAfterReview();
  };

  const handleUndo = async () => {
    if (!lastReview) return;
    try {
      await invoke("undo_review_result", {
        cardId: lastReview.cardId,
        oldLevel: lastReview.oldLevel,
        oldNextReview: lastReview.oldNextReview,
      });
      queryClient.invalidateQueries({ queryKey: ["flashcards"] });
      queryClient.invalidateQueries({ queryKey: ["srs", "statistics"] });
      undoResult();
    } catch (e) {
      console.error("Failed to undo review:", e);
    }
  };

  const handlePlayAudio = async () => {
    const result = await generateAudio(currentCard.hanzi);
    if (result.success) {
      await playAudio(result.audio_path, 300);
    }
  };

  const canUndo = lastReview !== null && revealStep === "meaning";

  return (
    <Flashcard
      card={currentCard}
      revealStep={revealStep}
      onRemember={handleRemember}
      onForget={handleForget}
      onNext={nextStep}
      onPlayAudio={handlePlayAudio}
      canUndo={canUndo}
      onUndo={handleUndo}
    />
  );
}
