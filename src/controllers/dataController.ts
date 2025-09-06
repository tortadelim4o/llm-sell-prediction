import { Request, Response } from "express";
import {
  analyzeDataStructure,
  getDataSummary,
} from "../services/dataAnalysisService";

export const dataController = {
  async analyzeData(req: Request, res: Response) {
    try {
      const { filePath } = req.body;

      if (!filePath) {
        return res.status(400).json({
          error: "Caminho do arquivo é obrigatório",
        });
      }

      const dataStructure = await analyzeDataStructure(filePath);

      const dataSummary = await getDataSummary(filePath, dataStructure);

      res.json({
        success: true,
        dataStructure,
        dataSummary,
        recommendations: generateRecommendations(dataStructure, dataSummary),
      });
    } catch (error) {
      console.error("Erro na análise:", error);
      res.status(500).json({
        error: "Erro ao analisar dados",
        message: error instanceof Error ? error.message : "Erro desconhecido",
      });
    }
  },
};

function generateRecommendations(dataStructure: any, dataSummary: any) {
  const recommendations: Array<{ type: string; message: string }> = [];

  const hasDateColumn = dataStructure.columns.some(
    (col: any) =>
      col.type === "date" ||
      col.name.toLowerCase().includes("date") ||
      col.name.toLowerCase().includes("data")
  );

  if (!hasDateColumn) {
    recommendations.push({
      type: "warning",
      message:
        "Nenhuma coluna de data identificada. Será necessário especificar manualmente.",
    });
  }

  const numericColumns = dataStructure.columns.filter(
    (col: any) => col.type === "number"
  );
  if (numericColumns.length === 0) {
    recommendations.push({
      type: "error",
      message: "Nenhuma coluna numérica encontrada para forecast.",
    });
  }

  if (dataStructure.rowCount < 30) {
    recommendations.push({
      type: "warning",
      message:
        "Poucos dados disponíveis. Recomenda-se pelo menos 30 registros para forecast confiável.",
    });
  }

  if (numericColumns.length > 0) {
    recommendations.push({
      type: "info",
      message: `Colunas numéricas disponíveis para forecast: ${numericColumns
        .map((col: any) => col.name)
        .join(", ")}`,
    });
  }

  return recommendations;
}
