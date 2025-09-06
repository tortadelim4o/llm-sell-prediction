import { Request, Response } from "express";
import { generateForecast } from "../services/forecastService";
import { cacheService } from "../services/cacheService";

export const forecastController = {
  async generateForecast(req: Request, res: Response) {
    try {
      const {
        filePath,
        targetColumn,
        dateColumn,
        horizon = 12,
        frequency = "M",
        groupByColumn = null,
        method = "auto",
      } = req.body;

      if (!filePath || !targetColumn) {
        return res.status(400).json({
          error: "filePath e targetColumn são obrigatórios",
        });
      }

      const forecastResult = await generateForecast({
        filePath,
        targetColumn,
        dateColumn,
        horizon,
        frequency,
        groupByColumn,
        method,
      });

      res.json({
        success: true,
        forecast: forecastResult,
        metadata: {
          generatedAt: new Date().toISOString(),
          parameters: {
            targetColumn,
            dateColumn,
            horizon,
            frequency,
            groupByColumn,
            method,
          },
        },
      });
    } catch (error) {
      res.status(500).json({
        error: "Erro ao gerar forecast",
        message: error instanceof Error ? error.message : "Erro desconhecido",
      });
    }
  },

  async getCacheStats(req: Request, res: Response) {
    try {
      const stats = cacheService.getCacheStats();
      res.json({
        success: true,
        cache: stats,
      });
    } catch (error) {
      res.status(500).json({
        error: "Erro ao obter estatísticas do cache",
        message: error instanceof Error ? error.message : "Erro desconhecido",
      });
    }
  },

  async clearCache(req: Request, res: Response) {
    try {
      cacheService.clearCache();
      res.json({
        success: true,
        message: "Cache limpo com sucesso",
      });
    } catch (error) {
      res.status(500).json({
        error: "Erro ao limpar cache",
        message: error instanceof Error ? error.message : "Erro desconhecido",
      });
    }
  },
};
