import { useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { Button } from "../../../components/ui/Button";
import { Input } from "../../../components/ui/Input";
import { Card } from "../../../components/ui/Card";
import { Check, Plus, Wand2 } from "lucide-react";
import { cn, filterHanziInput } from "../../../lib/utils";
import { convertPinyin } from "../../../lib/pinyin";

interface AddCardFormProps {
  onAdd: (card: { hanzi: string; pinyin?: string; meaning?: string }) => Promise<void>;
}

/** Thời gian chuyển màu/icon, giữ trạng thái xanh, rồi quay về. */
const SUCCESS_TRANSITION_MS = 900;
const SUCCESS_HOLD_MS = 1500;

export function AddCardForm({ onAdd }: AddCardFormProps) {
  const [hanzi, setHanzi] = useState("");
  const [pinyin, setPinyin] = useState("");
  const [meaning, setMeaning] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [justAdded, setJustAdded] = useState(false);
  const [isReturning, setIsReturning] = useState(false);
  const hanziInputRef = useRef<HTMLInputElement>(null);
  const isComposingRef = useRef(false);
  const successTimer = useRef<number | null>(null);
  const returnTimer = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (successTimer.current !== null) {
        window.clearTimeout(successTimer.current);
      }
      if (returnTimer.current !== null) {
        window.clearTimeout(returnTimer.current);
      }
    },
    [],
  );

  const handleAdd = async () => {
    if (!hanzi) return;
    setIsSubmitting(true);
    try {
      await onAdd({
        hanzi,
        pinyin: pinyin || undefined,
        meaning: meaning || undefined,
      });
      setHanzi("");
      setPinyin("");
      setMeaning("");
      hanziInputRef.current?.focus();

      setJustAdded(true);
      setIsReturning(false);
      if (successTimer.current !== null) {
        window.clearTimeout(successTimer.current);
      }
      if (returnTimer.current !== null) {
        window.clearTimeout(returnTimer.current);
      }
      successTimer.current = window.setTimeout(() => {
        setJustAdded(false);
        setIsReturning(true);
        returnTimer.current = window.setTimeout(
          () => setIsReturning(false),
          SUCCESS_TRANSITION_MS,
        );
      }, SUCCESS_TRANSITION_MS + SUCCESS_HOLD_MS);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    // Enter dùng để chốt ứng viên IME, không phải để thêm thẻ.
    if (isComposingRef.current || e.nativeEvent.isComposing) return;
    if (e.key === "Enter" && hanzi) {
      handleAdd();
    }
  };

  const handleAutoPinyin = () => {
    if (!hanzi) return;
    setPinyin(convertPinyin(hanzi));
  };

  return (
    <Card
      variant="flat"
      className={cn("p-4", justAdded && "add-card-success")}
    >
      <div className="flex flex-col lg:flex-row gap-3">
        <div className="flex-1 grid grid-cols-1 sm:grid-cols-12 gap-3">
          <div className="sm:col-span-5">
            <Input
              ref={hanziInputRef}
              placeholder="汉字 - Nhập chữ Hán"
              value={hanzi}
              onChange={(e) =>
                setHanzi(
                  isComposingRef.current
                    ? e.target.value
                    : filterHanziInput(e.target.value),
                )
              }
              onCompositionStart={() => {
                isComposingRef.current = true;
              }}
              onCompositionEnd={(e) => {
                isComposingRef.current = false;
                setHanzi(filterHanziInput(e.currentTarget.value));
              }}
              onKeyDown={handleKeyDown}
              className="font-mixed text-[22px] h-12 w-full"
            />
          </div>
          <div className="sm:col-span-3">
            <div className="flex gap-2">
              <Input
                placeholder="Pinyin"
                value={pinyin}
                onChange={(e) => setPinyin(e.target.value)}
                onKeyDown={handleKeyDown}
                className="text-base h-12 text-indigo-600 dark:text-sky-400 font-semibold flex-1 min-w-0"
              />
              <Button
                variant="secondary"
                onClick={handleAutoPinyin}
                title="Tự động tạo pinyin"
                className="h-12 w-12 p-0 shrink-0"
              >
                <Wand2 className="w-4 h-4" />
              </Button>
            </div>
          </div>
          <div className="sm:col-span-4">
            <Input
              placeholder="Nghĩa tiếng Việt"
              value={meaning}
              onChange={(e) => setMeaning(e.target.value)}
              onKeyDown={handleKeyDown}
              className="text-base h-12 w-full"
            />
          </div>
        </div>
        <Button
          onClick={handleAdd}
          disabled={!hanzi || isSubmitting}
          style={
            {
              "--success-duration": `${SUCCESS_TRANSITION_MS}ms`,
            } as CSSProperties
          }
          className={cn(
            "group h-12 w-full lg:w-auto lg:min-w-[10.5rem] lg:px-6 text-base shrink-0 transition-[background-color,color,opacity,box-shadow] duration-[var(--success-duration)] ease-[cubic-bezier(0.65,0,0.35,1)]",
            justAdded &&
              "bg-emerald-700 text-white hover:bg-emerald-800 disabled:opacity-100 dark:bg-emerald-500 dark:text-zinc-950 dark:hover:bg-emerald-400",
            isReturning && "success-return",
          )}
        >
          <span className="relative flex h-4 w-4 shrink-0 items-center justify-center lg:mr-2">
            <Check
              aria-hidden={!justAdded}
              strokeWidth={2.5}
              className={cn(
                "absolute h-4 w-4 transition-all duration-[var(--success-duration)] ease-[cubic-bezier(0.65,0,0.35,1)] motion-reduce:transition-none",
                justAdded
                  ? "success-pop scale-100 rotate-0 opacity-100"
                  : "scale-50 -rotate-90 opacity-0",
              )}
            />
            <Plus
              aria-hidden={justAdded}
              className={cn(
                "absolute h-4 w-4 transition-all duration-[var(--success-duration)] ease-[cubic-bezier(0.65,0,0.35,1)] motion-reduce:transition-none",
                justAdded
                  ? "scale-50 rotate-90 opacity-0"
                  : "scale-100 rotate-0 opacity-100 group-hover:rotate-90",
              )}
            />
          </span>
          <span
            key={justAdded ? "added" : "add"}
            className="success-label hidden lg:inline"
          >
            {justAdded ? "Đã thêm" : isSubmitting ? "Đang thêm…" : "Thêm thẻ"}
          </span>
        </Button>
      </div>
    </Card>
  );
}
