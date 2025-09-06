import * as fs from "fs";
import * as path from "path";
import { ForecastResult } from "./forecastService";

interface CacheEntry {
  filePath: string;
  parameters: {
    targetColumn: string;
    dateColumn?: string;
    horizon: number;
    frequency: string;
    groupByColumn?: string | null;
    method: string;
  };
  result: ForecastResult;
  createdAt: string;
  fileHash: string;
}

interface CacheData {
  entries: CacheEntry[];
}

export class CacheService {
  private cacheFilePath: string;
  private cacheData: CacheData;

  constructor() {
    this.cacheFilePath = path.join(
      process.cwd(),
      "cache",
      "forecast-cache.json"
    );
    this.cacheData = this.loadCache();
  }

  private loadCache(): CacheData {
    try {
      const cacheDir = path.dirname(this.cacheFilePath);
      if (!fs.existsSync(cacheDir)) {
        fs.mkdirSync(cacheDir, { recursive: true });
      }

      if (fs.existsSync(this.cacheFilePath)) {
        const data = fs.readFileSync(this.cacheFilePath, "utf-8");
        return JSON.parse(data);
      }
    } catch (error) {
      console.warn("Erro ao carregar cache:", error);
    }

    return { entries: [] };
  }

  private saveCache(): void {
    try {
      const cacheDir = path.dirname(this.cacheFilePath);
      if (!fs.existsSync(cacheDir)) {
        fs.mkdirSync(cacheDir, { recursive: true });
      }

      fs.writeFileSync(
        this.cacheFilePath,
        JSON.stringify(this.cacheData, null, 2),
        "utf-8"
      );
    } catch (error) {
      console.error("Erro ao salvar cache:", error);
    }
  }

  private generateFileHash(filePath: string): string {
    try {
      const stats = fs.statSync(filePath);
      const content = fs.readFileSync(filePath, "utf-8");
      return Buffer.from(
        `${stats.size}-${stats.mtime.getTime()}-${content.length}`
      ).toString("base64");
    } catch (error) {
      return "unknown";
    }
  }

  private generateCacheKey(parameters: any): string {
    const keyData = {
      filePath: parameters.filePath,
      targetColumn: parameters.targetColumn,
      dateColumn: parameters.dateColumn || null,
      horizon: parameters.horizon,
      frequency: parameters.frequency,
      groupByColumn: parameters.groupByColumn || null,
      method: parameters.method,
    };
    return Buffer.from(JSON.stringify(keyData)).toString("base64");
  }

  getCachedResult(parameters: any): ForecastResult | null {
    try {
      const fileHash = this.generateFileHash(parameters.filePath);
      const cacheKey = this.generateCacheKey(parameters);

      const entry = this.cacheData.entries.find((entry) => {
        const entryParams = { ...entry.parameters, filePath: entry.filePath };
        const entryKey = this.generateCacheKey(entryParams);
        const matches =
          entryKey === cacheKey && entry.filePath === parameters.filePath;

        return matches;
      });

      if (entry) {
        return entry.result;
      }
      return null;
    } catch (error) {
      console.error("Erro ao verificar cache:", error);
      return null;
    }
  }

  setCachedResult(parameters: any, result: ForecastResult): void {
    try {
      const fileHash = this.generateFileHash(parameters.filePath);
      const cacheKey = this.generateCacheKey(parameters);

      this.cacheData.entries = this.cacheData.entries.filter((entry) => {
        const entryKey = this.generateCacheKey(entry.parameters);
        return !(
          entryKey === cacheKey && entry.filePath === parameters.filePath
        );
      });

      const newEntry: CacheEntry = {
        filePath: parameters.filePath,
        parameters: {
          targetColumn: parameters.targetColumn,
          dateColumn: parameters.dateColumn,
          horizon: parameters.horizon,
          frequency: parameters.frequency,
          groupByColumn: parameters.groupByColumn,
          method: parameters.method,
        },
        result,
        createdAt: new Date().toISOString(),
        fileHash,
      };

      this.cacheData.entries.push(newEntry);

      if (this.cacheData.entries.length > 250) {
        this.cacheData.entries = this.cacheData.entries
          .sort(
            (a, b) =>
              new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
          )
          .slice(0, 100);
      }

      this.saveCache();
    } catch (error) {
      console.error("Erro ao salvar no cache:", error);
    }
  }

  clearCache(): void {
    this.cacheData = { entries: [] };
    this.saveCache();
  }

  getCacheStats(): { totalEntries: number; cacheSize: string } {
    const totalEntries = this.cacheData.entries.length;
    let cacheSize = "0 KB";

    try {
      if (fs.existsSync(this.cacheFilePath)) {
        const stats = fs.statSync(this.cacheFilePath);
        const sizeInKB = Math.round(stats.size / 1024);
        cacheSize = `${sizeInKB} KB`;
      }
    } catch (error) {
      console.warn("Erro ao obter tamanho do cache:", error);
    }

    return { totalEntries, cacheSize };
  }
}

export const cacheService = new CacheService();
