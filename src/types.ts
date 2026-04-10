export type CategoryType = 'workout' | 'metric' | 'nutrition' | 'note';

export interface Category {
  id: string;
  name: string;
  type: CategoryType;
  /** Optional: number of days without a log before a logging_gap signal fires */
  gapThresholdDays?: number;
}

export interface ScoreMetric {
  field: string;
  sourceCategory: string; // categoryId
  floor: number;
  ceiling: number;
  direction: 'higher_better' | 'lower_better';
}

export interface ScoreCategory {
  name: string;
  weight: number; // 0–1, all weights should sum to 1
  metrics: ScoreMetric[];
}

export interface ScoreConfig {
  categories: ScoreCategory[];
}

export interface Goal {
  id: string;
  categoryId: string;
  field: string;
  target: number;
  deadline: string; // YYYY-MM-DD
  createdAt: string;
}

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  createdAt: string;
  categories: Category[];
  goals: Goal[];
  scoreConfig: ScoreConfig | null;
}

export interface LogEntry {
  id: string;
  categoryId: string;
  date: string; // YYYY-MM-DD
  data: Record<string, unknown>;
  createdAt: string;
}

// Coaching signals returned by get_summary
export type SignalType =
  | 'logging_gap'
  | 'frequency_drop'
  | 'plateau'
  | 'potential_pr'
  | 'goal_at_risk';

export interface LoggingGapSignal {
  type: 'logging_gap';
  categoryId: string;
  categoryName: string;
  daysSinceLast: number;
}

export interface FrequencyDropSignal {
  type: 'frequency_drop';
  categoryId: string;
  categoryName: string;
  currentCount: number;
  previousCount: number;
  dropPercent: number;
}

export interface PlateauSignal {
  type: 'plateau';
  categoryId: string;
  categoryName: string;
  field: string;
  entriesChecked: number;
}

export interface PotentialPrSignal {
  type: 'potential_pr';
  categoryId: string;
  categoryName: string;
  field: string;
  newValue: number;
  previousBest: number;
  date: string;
}

export interface GoalAtRiskSignal {
  type: 'goal_at_risk';
  goalId: string;
  categoryId: string;
  field: string;
  target: number;
  currentBest: number | null;
  daysRemaining: number;
}

export type Signal =
  | LoggingGapSignal
  | FrequencyDropSignal
  | PlateauSignal
  | PotentialPrSignal
  | GoalAtRiskSignal;

// JWT payload
export interface TokenPayload {
  userId: string;
  email: string;
}
