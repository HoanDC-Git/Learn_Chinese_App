import { useState } from "react";
import { Flashcard, type CardFlipDirection } from "./Flashcard";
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
    sessionDayKey,
  } = useFlashcardStore();

  const { recordReview } = useFlashcards();
  const { generateAudio, playAudio } = useTts();
  const queryClient = useQueryClient();

  const [flip, setFlip] = useState<{
    token: number;
    direction: CardFlipDirection | null;
  }>({ token: 0, direction: null });
  const [audioCardId, setAudioCardId] = useState<number | null>(null);

  const currentCard = cards[currentIndex];
  if (!currentCard || !sessionActive) return null;

  const isLastCard = currentIndex + 1 >= cards.length;

  // Kết thúc phiên: đánh dấu hôm nay đã học xong và trả khóa để thiết bị
  // kia có thể bắt đầu. Lỗi mạng không chặn UI; khóa sẽ tự hết hạn.
  const finishSessionSync = () => {
    if (!isLastCard) return;
    // Đánh dấu đúng ngày vừa học (có thể là ngày mai/ngày kia), rồi mới mở
    // khóa ngày kế tiếp trên màn chọn ngày.
    void invoke<string | null>("sync_mark_day_completed", { day: sessionDayKey })
      .catch((e) => console.warn("Không lưu được ngày hoàn thành:", e))
      // Kể cả khi cloud lỗi, local đã có dấu ngày nên vẫn phải mở khóa UI.
      .finally(() => queryClient.invalidateQueries({ queryKey: ["srs"] }));
    void invoke("sync_release_session").catch((e) =>
      console.warn("Không trả được khóa phiên học:", e),
    );
  };

  const handleRemember = async () => {
    recordResult(true);
    await recordReview({ cardId: currentCard.id, remembered: true });
    finishSessionSync();
    // Đổi token cùng lúc với currentIndex để thẻ kế tiếp lật vào ngay,
    // không lật nhầm thẻ cũ rồi mới đổi nội dung.
    setFlip((current) => ({ token: current.token + 1, direction: "remember" }));
    advanceAfterReview();
  };

  const handleForget = async () => {
    recordResult(false);
    await recordReview({ cardId: currentCard.id, remembered: false });
    finishSessionSync();
    setFlip((current) => ({ token: current.token + 1, direction: "forget" }));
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
      setFlip((current) => ({ token: current.token + 1, direction: "undo" }));
    } catch (e) {
      console.error("Failed to undo review:", e);
    }
  };

  const handlePlayAudio = async () => {
    if (audioCardId === currentCard.id) return;

    const cardId = currentCard.id;
    setAudioCardId(cardId);
    try {
      const result = await generateAudio(currentCard.hanzi);
      if (result.success) {
        await playAudio(result.audio_path, 300);
      }
    } catch (error) {
      console.error("Lỗi phát âm thanh:", error);
    } finally {
      // Chỉ tắt sóng nếu vẫn đang ở đúng thẻ đã bấm; chuyển thẻ thì icon
      // của thẻ mới không được kế thừa trạng thái đang phát.
      setAudioCardId((current) => (current === cardId ? null : current));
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
      flipToken={flip.token}
      flipDirection={flip.direction}
      isPlayingAudio={audioCardId === currentCard.id}
    />
  );
}
