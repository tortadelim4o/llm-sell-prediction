import * as fs from "fs";
import { parse } from "csv-parse/sync";
import * as XLSX from "xlsx";
import * as path from "path";
import { cacheService } from "./cacheService";

export interface ForecastOptions {
  filePath: string;
  targetColumn: string;
  dateColumn?: string;
  horizon: number;
  frequency: "D" | "W" | "M" | "Y";
  groupByColumn?: string | null;
  method: "auto" | "arima" | "linear" | "exponential";
}

export interface ForecastPoint {
  period: string;
  value: number;
  confidence: number;
  lowerBound: number;
  upperBound: number;
}

export interface ForecastResult {
  method: string;
  historicalData: { date: string; value: number }[];
  forecast: ForecastPoint[];
  trend: "increasing" | "decreasing" | "stable";
  seasonality: boolean;
  accuracy: {
    mae: number;
    mse: number;
    rmse: number;
  };
  interpretation?: string;
  metadata: {
    dataPoints: number;
    frequency: string;
    horizon: number;
    generatedAt?: string;
    llmUsed?: boolean;
  };
}

export async function generateForecast(
  options: ForecastOptions
): Promise<ForecastResult> {
  try {
    const cachedResult = cacheService.getCachedResult(options);
    if (cachedResult) {
      return cachedResult;
    }

    const data = await loadData(options.filePath);
    const { timeSeriesData, historicalData, dateRange } = prepareTimeSeriesData(
      data,
      options
    );

    if (timeSeriesData.length < 2) {
      throw new Error(
        "Dados insuficientes para forecast. Mínimo de 2 pontos necessários."
      );
    }

    const horizon = calculateHorizonFor2Years(dateRange, options.frequency);
    const forecast = await generateLLMForecast(
      timeSeriesData,
      historicalData,
      dateRange,
      { ...options, horizon }
    );

    const result: ForecastResult = {
      method: "llm",
      historicalData: historicalData,
      forecast,
      trend: "increasing",
      seasonality: false,
      accuracy: { mae: 0, mse: 0, rmse: 0 },
      interpretation: "Previsão gerada por IA baseada nos padrões históricos",
      metadata: {
        dataPoints: timeSeriesData.length,
        frequency: options.frequency,
        horizon: options.horizon,
        generatedAt: new Date().toISOString(),
        llmUsed: true,
      },
    };

    cacheService.setCachedResult(options, result);

    return result;
  } catch (error) {
    console.error("Erro no forecast:", error);
    throw new Error(
      `Erro ao gerar forecast: ${
        error instanceof Error ? error.message : "Erro desconhecido"
      }`
    );
  }
}

async function generateLLMForecast(
  timeSeriesData: number[],
  historicalData: { date: string; value: number }[],
  dateRange: DateRange,
  options: ForecastOptions
): Promise<ForecastPoint[]> {
  try {
    const session = await import("../llm").then((m) => m.getSession());

    const last10Values = timeSeriesData.slice(-10);
    const firstValue = timeSeriesData[0];
    const lastValue = timeSeriesData[timeSeriesData.length - 1];
    const growthRate = ((lastValue - firstValue) / firstValue) * 100;
    const avgValue =
      timeSeriesData.reduce((a, b) => a + b, 0) / timeSeriesData.length;
    const volatility = calculateVolatility(timeSeriesData);

    const prompt = `
Você é um especialista em previsão de vendas. Analise os dados históricos e gere previsões realistas.

DADOS HISTÓRICOS:
- Total de períodos: ${timeSeriesData.length}
- Primeiro valor: ${firstValue}
- Último valor: ${lastValue}
- Taxa de crescimento: ${growthRate.toFixed(2)}%
- Valor médio: ${avgValue.toFixed(2)}
- Volatilidade: ${volatility.toFixed(2)}
- Últimos 10 valores: [${last10Values.join(", ")}]

INSTRUÇÕES:
1. Gere ${options.horizon} previsões futuras baseadas nos padrões históricos
2. Mantenha a tendência de crescimento mas com variações realistas
3. Adicione flutuações naturais (não valores constantes)
4. Considere a volatilidade histórica
5. Evite previsões genéricas ou muito suaves

FORMATO DE RESPOSTA:
Retorne APENAS um JSON array com ${options.horizon} objetos no formato:
[
  {"period": "2025/03", "value": 1234, "confidence": 85, "lowerBound": 1000, "upperBound": 1500},
  {"period": "2025/04", "value": 1280, "confidence": 82, "lowerBound": 1050, "upperBound": 1550},
  ...
]

IMPORTANTE: 
- Use variações realistas baseadas nos dados históricos
- Não faça previsões constantes ou genéricas
- Mantenha a tendência de crescimento mas com flutuações naturais
- Valores devem ser números inteiros
- Confidence entre 60-95
- Bounds devem ser realistas baseadas na volatilidade
`;

    const response = await session.prompt(prompt, {
      maxTokens: 2000,
      temperature: 0.7,
      evaluationPriority: 1,
    });

    const jsonMatch = response.match(/\[[\s\S]*\]/);
    if (!jsonMatch) {
      throw new Error("Resposta do LLM não contém JSON válido");
    }

    const forecastData = JSON.parse(jsonMatch[0]);

    return forecastData.map((item: any, index: number) => {
      const period = generatePeriod(dateRange, index, options.frequency);

      return {
        period: item.period || period,
        value: Math.round(Math.max(0, item.value || 0)),
        confidence: Math.round(
          Math.max(60, Math.min(95, item.confidence || 80))
        ),
        lowerBound: Math.round(
          Math.max(0, item.lowerBound || item.value * 0.8)
        ),
        upperBound: Math.round(item.upperBound || item.value * 1.2),
      };
    });
  } catch (error) {
    console.error("Erro ao gerar previsão com LLM:", error);

    const lastValue = timeSeriesData[timeSeriesData.length - 1];
    const avgGrowth = (lastValue - timeSeriesData[0]) / timeSeriesData.length;

    const forecast: ForecastPoint[] = [];
    for (let i = 1; i <= options.horizon; i++) {
      const baseValue = lastValue + avgGrowth * i;
      const variation = (Math.random() - 0.5) * baseValue * 0.1;
      const value = Math.round(Math.max(0, baseValue + variation));

      forecast.push({
        period: `${dateRange.endYear + Math.floor(i / 12) + 1}/${(i % 12) + 1}`,
        value,
        confidence: Math.max(60, 85 - i * 2),
        lowerBound: Math.round(value * 0.8),
        upperBound: Math.round(value * 1.2),
      });
    }

    return forecast;
  }
}

async function loadData(filePath: string): Promise<any[]> {
  const fileExt = path.extname(filePath).toLowerCase();

  if (fileExt === ".csv") {
    const fileContent = fs.readFileSync(filePath, "utf-8");
    return parse(fileContent, {
      columns: true,
      skip_empty_lines: true,
      trim: true,
    });
  } else if (fileExt === ".xlsx" || fileExt === ".xls") {
    const workbook = XLSX.readFile(filePath);
    const sheetName = workbook.SheetNames[0];
    const worksheet = workbook.Sheets[sheetName];
    return XLSX.utils.sheet_to_json(worksheet);
  } else {
    throw new Error("Tipo de arquivo não suportado");
  }
}

interface DateRange {
  startYear: number;
  endYear: number;
  startMonth: number;
  endMonth: number;
}

function prepareTimeSeriesData(
  data: any[],
  options: ForecastOptions
): {
  timeSeriesData: number[];
  historicalData: { date: string; value: number }[];
  dateRange: DateRange;
} {
  if (!options.dateColumn) {
    const values = data
      .map((row) => parseFloat(row[options.targetColumn]))
      .filter((val) => !isNaN(val));

    const currentYear = new Date().getFullYear();
    const historicalData = values.map((value, index) => ({
      date: new Date(2020, 0, index + 1).toISOString().split("T")[0],
      value: value,
    }));

    return {
      timeSeriesData: values,
      historicalData: historicalData,
      dateRange: {
        startYear: 2020,
        endYear: currentYear,
        startMonth: 1,
        endMonth: 12,
      },
    };
  }

  const sortedData = data
    .map((row) => ({
      date: new Date(row[options.dateColumn!]),
      value: parseFloat(row[options.targetColumn]),
    }))
    .filter((item) => !isNaN(item.date.getTime()) && !isNaN(item.value))
    .sort((a, b) => a.date.getTime() - b.date.getTime());

  if (sortedData.length === 0) {
    throw new Error("Nenhum dado válido encontrado");
  }

  const firstDate = sortedData[0].date;
  const lastDate = sortedData[sortedData.length - 1].date;

  let timeSeriesData: number[];
  let aggregatedDateRange: DateRange;
  let historicalData: { date: string; value: number }[];

  if (options.frequency === "M") {
    const monthlyData = new Map<string, { sum: number; count: number }>();

    sortedData.forEach((item) => {
      const year = item.date.getFullYear();
      const month = item.date.getMonth() + 1;
      const key = `${year}-${month.toString().padStart(2, "0")}`;

      if (!monthlyData.has(key)) {
        monthlyData.set(key, { sum: 0, count: 0 });
      }

      const current = monthlyData.get(key)!;
      current.sum += item.value;
      current.count += 1;
    });

    const monthlyEntries = Array.from(monthlyData.entries()).sort(
      ([a], [b]) => {
        const [yearA, monthA] = a.split("-").map(Number);
        const [yearB, monthB] = b.split("-").map(Number);

        if (yearA !== yearB) {
          return yearA - yearB;
        }
        return monthA - monthB;
      }
    );

    timeSeriesData = monthlyEntries.map(([_, data]) => data.sum);
    historicalData = monthlyEntries.map(([dateKey, data]) => ({
      date: `${dateKey}-01`,
      value: data.sum,
    }));

    const firstMonthKey = monthlyEntries[0][0];
    const lastMonthKey = monthlyEntries[monthlyEntries.length - 1][0];
    const [firstYear, firstMonth] = firstMonthKey.split("-").map(Number);
    const [lastYear, lastMonth] = lastMonthKey.split("-").map(Number);

    aggregatedDateRange = {
      startYear: firstYear,
      endYear: lastYear,
      startMonth: firstMonth,
      endMonth: lastMonth,
    };
  } else {
    timeSeriesData = sortedData.map((item) => item.value);
    historicalData = sortedData.map((item) => ({
      date: item.date.toISOString().split("T")[0],
      value: item.value,
    }));
    aggregatedDateRange = {
      startYear: firstDate.getFullYear(),
      endYear: lastDate.getFullYear(),
      startMonth: firstDate.getMonth() + 1,
      endMonth: lastDate.getMonth() + 1,
    };
  }

  return {
    timeSeriesData,
    historicalData,
    dateRange: aggregatedDateRange,
  };
}

function calculateHorizonFor2Years(
  dateRange: DateRange,
  frequency: string
): number {
  const endYear = dateRange.endYear;
  const endMonth = dateRange.endMonth;
  const targetYear = endYear + 2;

  if (frequency === "M") {
    const monthsInCurrentYear = 12 - endMonth + 1;
    const monthsInNextYear = 12;
    const monthsInTargetYear = 12;
    return monthsInCurrentYear + monthsInNextYear + monthsInTargetYear;
  } else if (frequency === "D") {
    const daysIn2Years = 365 * 2;
    return daysIn2Years;
  } else if (frequency === "W") {
    const weeksIn2Years = 52 * 2;
    return weeksIn2Years;
  } else if (frequency === "Y") {
    return 2;
  }

  return 24;
}

function generatePeriod(
  dateRange: DateRange,
  index: number,
  frequency: string
): string {
  const startDate = new Date(dateRange.endYear, dateRange.endMonth - 1, 1);

  if (frequency === "M") {
    const targetDate = new Date(startDate);
    targetDate.setMonth(targetDate.getMonth() + index + 1);
    return `${targetDate.getFullYear()}/${(targetDate.getMonth() + 1)
      .toString()
      .padStart(2, "0")}`;
  } else if (frequency === "D") {
    const targetDate = new Date(startDate);
    targetDate.setDate(targetDate.getDate() + index + 1);
    return `${targetDate.getFullYear()}/${(targetDate.getMonth() + 1)
      .toString()
      .padStart(2, "0")}/${targetDate.getDate().toString().padStart(2, "0")}`;
  } else if (frequency === "W") {
    const targetDate = new Date(startDate);
    targetDate.setDate(targetDate.getDate() + (index + 1) * 7);
    return `${targetDate.getFullYear()}/${(targetDate.getMonth() + 1)
      .toString()
      .padStart(2, "0")}`;
  } else if (frequency === "Y") {
    return `${dateRange.endYear + index + 1}/01`;
  }

  return `${dateRange.endYear + Math.floor(index / 12) + 1}/${
    (index % 12) + 1
  }`;
}

function calculateVolatility(data: number[]): number {
  if (data.length < 2) return 0;

  const changes: number[] = [];
  for (let i = 1; i < data.length; i++) {
    changes.push((data[i] - data[i - 1]) / data[i - 1]);
  }

  const meanChange = changes.reduce((a, b) => a + b, 0) / changes.length;
  const variance =
    changes.reduce((acc, val) => acc + Math.pow(val - meanChange, 2), 0) /
    changes.length;

  return Math.sqrt(variance);
}
