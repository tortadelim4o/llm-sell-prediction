import * as fs from "fs";
import * as path from "path";
import { parse } from "csv-parse/sync";
import * as XLSX from "xlsx";

export interface ColumnInfo {
  name: string;
  type: "string" | "number" | "date" | "boolean";
  sampleValues: any[];
  nullCount: number;
  uniqueCount: number;
}

export interface DataStructure {
  columns: ColumnInfo[];
  rowCount: number;
  fileType: string;
  hasHeaders: boolean;
}

export interface DataSummary {
  statistics: Record<string, any>;
  correlations: Record<string, Record<string, number>>;
  timeSeriesInfo?: {
    dateColumn: string;
    frequency: string;
    dateRange: { start: string; end: string };
  };
}

export async function analyzeDataStructure(
  filePath: string
): Promise<DataStructure> {
  const fileExt = path.extname(filePath).toLowerCase();
  let data: any[] = [];

  try {
    if (fileExt === ".csv") {
      const fileContent = fs.readFileSync(filePath, "utf-8");
      data = parse(fileContent, {
        columns: true,
        skip_empty_lines: true,
        trim: true,
      });
    } else if (fileExt === ".xlsx" || fileExt === ".xls") {
      const workbook = XLSX.readFile(filePath);
      const sheetName = workbook.SheetNames[0];
      const worksheet = workbook.Sheets[sheetName];
      data = XLSX.utils.sheet_to_json(worksheet);
    } else {
      throw new Error("Tipo de arquivo não suportado");
    }

    if (data.length === 0) {
      throw new Error("Arquivo vazio ou sem dados válidos");
    }

    const columns: ColumnInfo[] = [];
    const firstRow = data[0];
    const columnNames = Object.keys(firstRow);

    for (const colName of columnNames) {
      const columnData = data
        .map((row) => row[colName])
        .filter((val) => val !== null && val !== undefined);
      const sampleValues = columnData.slice(0, 5);

      const columnInfo: ColumnInfo = {
        name: colName,
        type: detectColumnType(columnData),
        sampleValues,
        nullCount: data.length - columnData.length,
        uniqueCount: new Set(columnData).size,
      };

      columns.push(columnInfo);
    }

    return {
      columns,
      rowCount: data.length,
      fileType: fileExt,
      hasHeaders: true,
    };
  } catch (error) {
    console.error("Erro ao analisar estrutura:", error);
    throw new Error(
      `Erro ao processar arquivo: ${
        error instanceof Error ? error.message : "Erro desconhecido"
      }`
    );
  }
}

export async function getDataSummary(
  filePath: string,
  dataStructure: DataStructure
): Promise<DataSummary> {
  const fileExt = path.extname(filePath).toLowerCase();
  let data: any[] = [];

  try {
    if (fileExt === ".csv") {
      const fileContent = fs.readFileSync(filePath, "utf-8");
      data = parse(fileContent, {
        columns: true,
        skip_empty_lines: true,
        trim: true,
      });
    } else if (fileExt === ".xlsx" || fileExt === ".xls") {
      const workbook = XLSX.readFile(filePath);
      const sheetName = workbook.SheetNames[0];
      const worksheet = workbook.Sheets[sheetName];
      data = XLSX.utils.sheet_to_json(worksheet);
    }

    const statistics: Record<string, any> = {};
    const correlations: Record<string, Record<string, number>> = {};

    const numericColumns = dataStructure.columns.filter(
      (col) => col.type === "number"
    );

    for (const col of numericColumns) {
      const values = data
        .map((row) => parseFloat(row[col.name]))
        .filter((val) => !isNaN(val));

      if (values.length > 0) {
        statistics[col.name] = {
          count: values.length,
          mean: values.reduce((a, b) => a + b, 0) / values.length,
          median: calculateMedian(values),
          min: Math.min(...values),
          max: Math.max(...values),
          std: calculateStandardDeviation(values),
          sum: values.reduce((a, b) => a + b, 0),
        };
      }
    }

    for (let i = 0; i < numericColumns.length; i++) {
      for (let j = i + 1; j < numericColumns.length; j++) {
        const col1 = numericColumns[i].name;
        const col2 = numericColumns[j].name;
        const correlation = calculateCorrelation(
          data.map((row) => parseFloat(row[col1])).filter((val) => !isNaN(val)),
          data.map((row) => parseFloat(row[col2])).filter((val) => !isNaN(val))
        );

        if (!correlations[col1]) correlations[col1] = {};
        if (!correlations[col2]) correlations[col2] = {};

        correlations[col1][col2] = correlation;
        correlations[col2][col1] = correlation;
      }
    }

    const dateColumn = dataStructure.columns.find(
      (col) =>
        col.type === "date" ||
        col.name.toLowerCase().includes("date") ||
        col.name.toLowerCase().includes("data")
    );

    let timeSeriesInfo;
    if (dateColumn) {
      const dateValues = data
        .map((row) => new Date(row[dateColumn.name]))
        .filter((date) => !isNaN(date.getTime()));
      if (dateValues.length > 0) {
        timeSeriesInfo = {
          dateColumn: dateColumn.name,
          frequency: detectFrequency(dateValues),
          dateRange: {
            start: new Date(
              Math.min(...dateValues.map((d) => d.getTime()))
            ).toISOString(),
            end: new Date(
              Math.max(...dateValues.map((d) => d.getTime()))
            ).toISOString(),
          },
        };
      }
    }

    return {
      statistics,
      correlations,
      timeSeriesInfo,
    };
  } catch (error) {
    console.error("Erro ao gerar resumo:", error);
    throw new Error(
      `Erro ao processar dados: ${
        error instanceof Error ? error.message : "Erro desconhecido"
      }`
    );
  }
}

function detectColumnType(
  values: any[]
): "string" | "number" | "date" | "boolean" {
  if (values.length === 0) return "string";

  const booleanValues = values.filter(
    (val) =>
      typeof val === "boolean" ||
      val === "true" ||
      val === "false" ||
      val === "1" ||
      val === "0" ||
      val === "sim" ||
      val === "não" ||
      val === "nao"
  );
  if (booleanValues.length / values.length > 0.8) return "boolean";

  const dateValues = values.filter((val) => {
    if (typeof val === "string") {
      const date = new Date(val);
      return (
        !isNaN(date.getTime()) &&
        val.match(/\d{4}-\d{2}-\d{2}|\d{2}\/\d{2}\/\d{4}|\d{2}-\d{2}-\d{4}/)
      );
    }
    return val instanceof Date;
  });
  if (dateValues.length / values.length > 0.5) return "date";

  const numericValues = values.filter((val) => {
    if (typeof val === "number") return true;
    if (typeof val === "string") {
      const num = parseFloat(val);
      return !isNaN(num) && val.trim() !== "";
    }
    return false;
  });
  if (numericValues.length / values.length > 0.7) return "number";

  return "string";
}

function calculateMedian(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid];
}

function calculateStandardDeviation(values: number[]): number {
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const variance =
    values.reduce((a, b) => a + Math.pow(b - mean, 2), 0) / values.length;
  return Math.sqrt(variance);
}

function calculateCorrelation(x: number[], y: number[]): number {
  if (x.length !== y.length || x.length === 0) return 0;

  const n = x.length;
  const sumX = x.reduce((a, b) => a + b, 0);
  const sumY = y.reduce((a, b) => a + b, 0);
  const sumXY = x.reduce((acc, xi, i) => acc + xi * y[i], 0);
  const sumX2 = x.reduce((acc, xi) => acc + xi * xi, 0);
  const sumY2 = y.reduce((acc, yi) => acc + yi * yi, 0);

  const numerator = n * sumXY - sumX * sumY;
  const denominator = Math.sqrt(
    (n * sumX2 - sumX * sumX) * (n * sumY2 - sumY * sumY)
  );

  return denominator === 0 ? 0 : numerator / denominator;
}

function detectFrequency(dateValues: Date[]): string {
  if (dateValues.length < 2) return "unknown";

  const sortedDates = [...dateValues].sort((a, b) => a.getTime() - b.getTime());
  const intervals: number[] = [];

  for (let i = 1; i < sortedDates.length; i++) {
    const diff = sortedDates[i].getTime() - sortedDates[i - 1].getTime();
    intervals.push(diff);
  }

  const avgInterval = intervals.reduce((a, b) => a + b, 0) / intervals.length;
  const days = avgInterval / (1000 * 60 * 60 * 24);

  if (days <= 1.5) return "D";
  if (days <= 7.5) return "W";
  if (days <= 35) return "M";
  return "Y";
}
