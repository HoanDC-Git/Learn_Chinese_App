import { Fragment } from "react";
import { cn, isCjk } from "../../lib/utils";

interface ScriptTextProps {
  text: string;
  className?: string;
  hanziClassName?: string;
}

/**
 * Render mixed Chinese/Vietnamese text with per-character font mapping:
 * CJK characters use FandolKai, everything else keeps the surrounding
 * Latin/Vietnamese font. This avoids FandolKai leaking into Vietnamese
 * diacritics while keeping the calligraphic look for Hanzi.
 */
export function ScriptText({ text, className, hanziClassName }: ScriptTextProps) {
  const runs: { value: string; cjk: boolean }[] = [];

  for (const char of text) {
    const cjk = isCjk(char);
    const last = runs[runs.length - 1];
    if (last && last.cjk === cjk) {
      last.value += char;
    } else {
      runs.push({ value: char, cjk });
    }
  }

  return (
    <span className={className}>
      {runs.map((run, index) =>
        run.cjk ? (
          <span key={index} lang="zh-CN" className={cn("font-hanzi", hanziClassName)}>
            {run.value}
          </span>
        ) : (
          <Fragment key={index}>{run.value}</Fragment>
        ),
      )}
    </span>
  );
}
