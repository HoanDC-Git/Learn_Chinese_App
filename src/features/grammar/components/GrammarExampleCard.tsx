import { useState } from "react";
import { Badge } from "../../../components/ui/Badge";
import { AudioWaveIcon } from "../../../components/ui/AudioWaveIcon";
import { RippleButton } from "../../../components/ui/Ripple";
import { cn } from "../../../lib/utils";
import type { GrammarExample } from "../../../types";

interface GrammarExampleCardProps {
  example: GrammarExample;
  index: number;
  showPinyin: boolean;
  showEnglish: boolean;
  speakText: (text: string, rate?: number) => Promise<void>;
}

export function GrammarExampleCard({
  example,
  index,
  showPinyin,
  showEnglish,
  speakText,
}: GrammarExampleCardProps) {
  const [playing, setPlaying] = useState(false);

  const handleSpeak = async () => {
    if (playing) return;
    setPlaying(true);
    try {
      await speakText(example.sentence_zh, 300);
    } finally {
      setPlaying(false);
    }
  };

  return (
    <div className="p-5 rounded-xl border border-zinc-100 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/30 hover:bg-zinc-100/40 dark:hover:bg-zinc-800/30 transition-colors flex flex-col gap-2 relative group">
      {/* Speaker Button on the top right */}
      <RippleButton
        onClick={handleSpeak}
        title="Nghe phát âm ví dụ"
        aria-label="Nghe phát âm ví dụ"
        className={cn(
          "absolute right-3 top-3 p-2 rounded-full shadow-sm border border-zinc-100 dark:border-zinc-700/50 transition-all cursor-pointer",
          playing
            ? "text-indigo-600 dark:text-sky-400 bg-white dark:bg-zinc-800 opacity-100"
            : "text-zinc-400 hover:text-indigo-600 dark:hover:text-sky-400 hover:bg-white dark:hover:bg-zinc-800 opacity-80 group-hover:opacity-100",
        )}
      >
        <AudioWaveIcon playing={playing} className="w-[18px] h-[18px]" />
      </RippleButton>

      <div className="pr-12">
        <span className="text-sm font-mono text-zinc-500 dark:text-zinc-400">VÍ DỤ #{index + 1}</span>
        {example.subgroup_zh && (
          <Badge variant="default" className="ml-2 font-mono text-sm uppercase">
            {example.subgroup_zh}
          </Badge>
        )}

        {/* Chinese Text */}
        <p lang="zh-CN" className="text-2xl font-hanzi font-light text-zinc-900 dark:text-zinc-100 mt-1 leading-snug">
          {example.sentence_zh}
        </p>

        {/* Pinyin */}
        {showPinyin && (
          <p className="text-base text-indigo-600 dark:text-sky-400 font-semibold font-sans mt-0.5">
            {example.sentence_pinyin}
          </p>
        )}

        {/* Translations */}
        <p className="text-base text-zinc-700 dark:text-zinc-300 mt-1.5 font-sans">
          {example.sentence_vi}
        </p>
        {showEnglish && example.sentence_en && example.sentence_en !== example.sentence_vi && (
          <p className="text-base text-zinc-500 dark:text-zinc-400 font-sans">
            {example.sentence_en}
          </p>
        )}
      </div>
    </div>
  );
}
