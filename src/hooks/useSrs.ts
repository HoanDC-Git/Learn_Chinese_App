import { invoke } from "@tauri-apps/api/core";
import { useQuery } from "@tanstack/react-query";
import type { SrsStatistics, StudyDayPlan } from "../types";

interface DailyPlan {
  date: string;
  day_label: string;
  count: number;
}

export function useSrs() {
  const { data: statistics, isLoading } = useQuery({
    queryKey: ["srs", "statistics"],
    queryFn: () => invoke<SrsStatistics>("get_statistics"),
    staleTime: 1000 * 60,
    refetchOnWindowFocus: true,
  });

  const { data: reviewPlan } = useQuery({
    queryKey: ["srs", "reviewPlan"],
    queryFn: () => invoke<DailyPlan[]>("get_review_plan"),
    staleTime: 1000 * 60 * 5,
  });

  return {
    statistics: statistics || {
      total_cards: 0,
      new_cards: 0,
      learning_cards: 0,
      familiar_cards: 0,
      proficient_cards: 0,
      mastered_cards: 0,
      due_today: 0,
      accuracy_rate: 0,
      total_cards_trend: 0,
      mastered_cards_trend: 0,
      accuracy_rate_trend: 0,
    },
    reviewPlan: reviewPlan || [],
    isLoading,
  };
}

/**
 * Ba ngày học gần nhất cho màn Ôn tập. Tách khỏi useSrs để Dashboard không
 * phải tải thêm dữ liệu không dùng tới.
 */
export function useStudyDayPlans() {
  const {
    data: studyDayPlans,
    isLoading: isLoadingStudyDays,
    refetch: refetchStudyDays,
  } = useQuery({
    queryKey: ["srs", "studyDayPlans"],
    queryFn: () => invoke<StudyDayPlan[]>("get_study_day_plans"),
    staleTime: 1000 * 30,
    refetchOnWindowFocus: true,
  });

  return {
    studyDayPlans: studyDayPlans || [],
    isLoadingStudyDays,
    refetchStudyDays,
  };
}
