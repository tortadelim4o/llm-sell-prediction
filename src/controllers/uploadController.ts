import { Request, Response } from "express";
import { analyzeDataStructure } from "../services/dataAnalysisService";

export const uploadController = {
  async uploadFile(req: Request, res: Response) {
    try {
      if (!req.file) {
        return res.status(400).json({
          error: "Nenhum arquivo foi enviado",
        });
      }

      const filePath = req.file.path;
      const fileName = req.file.originalname;
      const fileSize = req.file.size;

      const dataStructure = await analyzeDataStructure(filePath);

      res.json({
        success: true,
        message: "Arquivo enviado com sucesso",
        file: {
          name: fileName,
          path: filePath,
          size: fileSize,
          type: req.file.mimetype,
        },
        dataStructure,
      });
    } catch (error) {
      console.error("Erro no upload:", error);
      res.status(500).json({
        error: "Erro ao processar arquivo",
        message: error instanceof Error ? error.message : "Erro desconhecido",
      });
    }
  },
};
