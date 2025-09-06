export type InferredPlan = {
  dateColumn: string;
  targetColumn: string;
  groupByColumn?: string | null;
  frequency: "D" | "W" | "M";
  horizon: number;
  transformations?: string[];
};

export type ParsedRow = Record<string, string | number | Date>;

export type ForecastRequest = {
  filePath: string;
  targetColumn: string;
  dateColumn?: string;
  horizon?: number;
  frequency?: "D" | "W" | "M" | "Y";
  groupByColumn?: string | null;
  method?: "auto" | "arima" | "linear" | "exponential";
};

export type ForecastResponse = {
  success: boolean;
  forecast?: any;
  interpretation?: string;
  metadata?: any;
  error?: string;
  message?: string;
};
