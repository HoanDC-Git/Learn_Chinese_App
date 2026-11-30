import { useState, memo } from "react";
import { Input } from "../../../components/ui/Input";
import { Badge } from "../../../components/ui/Badge";
import { Button } from "../../../components/ui/Button";
import {
  Wand2,
  Check,
  X,
  Pencil,
  Trash2,
  FileAudio,
} from "lucide-react";
import { AudioWaveIcon } from "../../../components/ui/AudioWaveIcon";
import { RippleButton } from "../../../components/ui/Ripple";
import { cn, getMasteryLabel, filterHanziInput } from "../../../lib/utils";
import { convertPinyin } from "../../../lib/pinyin";
import { ScriptText } from "../../../components/ui/ScriptText";
import type { Flashcard } from "../../../types";


interface FlashcardRowProps {
  card: Flashcard;
  hasAudio: boolean;
  isGenerating: boolean;
  highlight?: boolean;
  onPlayAudio: (cardId: number, text: string) => Promise<void>;
  onDeleteAudio: (cardId: number, text: string) => Promise<void>;
  onDelete: (cardId: number) => Promise<void>;
  onSave: (
    cardId: number,
    data: { hanzi: string; pinyin?: string; meaning?: string },
  ) => Promise<void>;
}

export const FlashcardRow = memo(function FlashcardRow({
  card,
  hasAudio,
  isGenerating,
  highlight = false,
  onPlayAudio,
  onDeleteAudio,
  onDelete,
  onSave,
}: FlashcardRowProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [editHanzi, setEditHanzi] = useState("");
  const [editPinyin, setEditPinyin] = useState("");
  const [editMeaning, setEditMeaning] = useState("");

  const startEdit = () => {
    setEditHanzi(card.hanzi);
    setEditPinyin(card.pinyin || "");
    setEditMeaning(card.meaning || "");
    setIsEditing(true);
  };

  const cancelEdit = () => {
    setIsEditing(false);
  };

  const handleSave = async () => {
    if (!editHanzi) return;
    await onSave(card.id, {
      hanzi: editHanzi,
      pinyin: editPinyin || undefined,
      meaning: editMeaning || undefined,
    });
    setIsEditing(false);
  };

  const handleEditAutoPinyin = () => {
    if (!editHanzi) return;
    setEditPinyin(convertPinyin(editHanzi));
  };

  return (
    <>
      {isEditing ? (
        <>
          <td className="py-3.5 px-1" />
          <td className="py-3.5 px-4">
            <div className="flex flex-col gap-1.5">
              <Input
                value={editHanzi}
                onChange={(e) => setEditHanzi(filterHanziInput(e.target.value))}
                className="font-mixed text-base w-full text-zinc-900 dark:text-zinc-100"
                placeholder="Chữ Hán"
              />
              <div className="flex gap-1">
                <Input
                  value={editPinyin}
                  onChange={(e) => setEditPinyin(e.target.value)}
                  className="text-base w-full text-accent dark:text-accent-light font-semibold"
                  placeholder="Pinyin"
                />
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={handleEditAutoPinyin}
                  title="Tự động tạo pinyin"
                  className="shrink-0"
                >
                  <Wand2 className="w-3.5 h-3.5" />
                </Button>
              </div>
            </div>
          </td>
          <td className="py-3.5 px-4">
            <Input
              value={editMeaning}
              onChange={(e) => setEditMeaning(e.target.value)}
              className="text-base w-full text-zinc-900 dark:text-zinc-100"
              placeholder="Nghĩa tiếng Việt"
            />
          </td>
          <td className="py-3.5 px-2 text-center">
            <Badge
              level={card.level}
              className="w-28 justify-center"
            >
              {getMasteryLabel(card.level)}
            </Badge>
          </td>
          <td className="py-3.5 px-2 text-center text-sm text-zinc-400 dark:text-zinc-500 hidden xl:table-cell">
            {card.date_added
              ? new Date(card.date_added).toLocaleDateString("vi-VN")
              : "—"}
          </td>
          <td className="py-3.5 px-2">
            <div className="flex items-center justify-center gap-1.5">
              <button
                onClick={handleSave}
                className="p-2 rounded-lg transition-all duration-200 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 hover:scale-110 active:scale-95 cursor-pointer"
                title="Lưu"
              >
                <Check className="w-[18px] h-[18px] text-emerald-600 dark:text-emerald-400" />
              </button>
              <button
                onClick={cancelEdit}
                className="p-2 rounded-lg transition-all duration-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-400 dark:text-zinc-500 hover:scale-110 active:scale-95 cursor-pointer"
                title="Hủy"
              >
                <X className="w-[18px] h-[18px] text-zinc-400 dark:text-zinc-500" />
              </button>
            </div>
          </td>
        </>
      ) : (
        <>
          <td className="py-3.5 px-1 text-center">
            {isGenerating ? (
              <span className="mx-auto flex items-center justify-center p-2 text-accent">
                <AudioWaveIcon
                  playing
                  className="w-[22px] h-[22px]"
                />
              </span>
            ) : hasAudio ? (
              <RippleButton
                onClick={() => onPlayAudio(card.id, card.hanzi)}
                className="p-2 rounded-lg transition-all duration-200 mx-auto flex items-center justify-center hover:bg-zinc-100 dark:hover:bg-zinc-800 text-accent hover:scale-110 active:scale-95 cursor-pointer"
                title="Phát âm thanh"
              >
                <AudioWaveIcon className="w-[22px] h-[22px]" />
              </RippleButton>
            ) : (
              <RippleButton
                onClick={() => onPlayAudio(card.id, card.hanzi)}
                className="p-2 rounded-lg transition-all duration-200 mx-auto flex items-center justify-center hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-400 hover:text-accent hover:scale-110 active:scale-95 cursor-pointer"
                title="Tạo và phát âm thanh"
              >
                <AudioWaveIcon muted className="w-[22px] h-[22px]" />
              </RippleButton>
            )}
          </td>
          <td className="py-3.5 px-4">
            <div
              className={cn(
                "flex flex-col gap-0.5",
                highlight && "card-added-highlight",
              )}
            >
              <ScriptText
                text={card.hanzi}
                className="text-2xl text-zinc-900 dark:text-zinc-100 select-none"
              />
              <span className="text-[17px] leading-snug text-accent dark:text-accent-light font-semibold">
                {card.pinyin || (
                  <span className="text-zinc-400 dark:text-zinc-500">—</span>
                )}
              </span>
            </div>
          </td>
          <td className="py-3.5 px-4 text-base text-zinc-500 dark:text-zinc-300">
            {card.meaning || (
              <span className="text-zinc-400 dark:text-zinc-500">—</span>
            )}
          </td>
          <td className="py-3.5 px-2 text-center">
            <Badge
              level={card.level}
              className="w-28 justify-center"
            >
              {getMasteryLabel(card.level)}
            </Badge>
          </td>
          <td className="py-3.5 px-2 text-center text-sm text-zinc-400 dark:text-zinc-500 hidden xl:table-cell">
            {card.date_added
              ? new Date(card.date_added).toLocaleDateString("vi-VN")
              : "—"}
          </td>
          <td className="py-3.5 px-2">
            <div className="flex items-center justify-center gap-1.5">
              {hasAudio && (
                <button
                  onClick={() => onDeleteAudio(card.id, card.hanzi)}
                  className="p-2 rounded-lg transition-all duration-200 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-rose-600 dark:text-rose-400 hover:scale-110 active:scale-95 cursor-pointer"
                  title="Xóa file audio"
                >
                  <FileAudio className="w-[18px] h-[18px] text-rose-600 dark:text-rose-400" />
                </button>
              )}
              <button
                onClick={startEdit}
                className="p-2 rounded-lg transition-all duration-200 hover:bg-accent/10 dark:hover:bg-accent/20 text-accent hover:scale-110 active:scale-95 cursor-pointer"
                title="Sửa"
              >
                <Pencil className="w-[18px] h-[18px] text-accent" />
              </button>
              <button
                onClick={() => onDelete(card.id)}
                className="p-2 rounded-lg transition-all duration-200 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-rose-600 dark:text-rose-400 hover:scale-110 active:scale-95 cursor-pointer"
                title="Xóa thẻ"
              >
                <Trash2 className="w-[18px] h-[18px] text-rose-600 dark:text-rose-400" />
              </button>
            </div>
          </td>
        </>
      )}
    </>
  );
});
