import express from "express";
import multer from "multer";
import cors from "cors";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import dotenv from "dotenv";
import { forecastController } from "./controllers/forecastController";
import { uploadController } from "./controllers/uploadController";
import { dataController } from "./controllers/dataController";

dotenv.config();

process.setMaxListeners(0);
process.env.UV_THREADPOOL_SIZE = "128";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3000;

app.use((req, res, next) => {
  req.setTimeout(0);
  res.setTimeout(0);
  next();
});

app.use(cors());
app.use(express.json({ limit: "50mb" }));
app.use(express.static("public"));

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, "uploads/");
  },
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + "-" + Math.round(Math.random() * 1e9);
    cb(
      null,
      file.fieldname +
        "-" +
        uniqueSuffix +
        "." +
        file.originalname.split(".").pop()
    );
  },
});

const upload = multer({
  storage,
  fileFilter: (req, file, cb) => {
    const allowedTypes = [".csv", ".xlsx", ".xls"];
    const ext = "." + file.originalname.split(".").pop()?.toLowerCase();
    if (allowedTypes.includes(ext)) {
      cb(null, true);
    } else {
      cb(new Error("Tipo de arquivo não suportado. Use CSV ou Excel."));
    }
  },
  limits: {
    fileSize: 10 * 1024 * 1024,
  },
});

import fs from "fs";
if (!fs.existsSync("uploads")) {
  fs.mkdirSync("uploads");
}

app.get("/", (req, res) => {
  res.json({
    message: "API de Forecast Empresarial",
    version: "1.0.0",
    endpoints: {
      upload: "POST /api/upload",
      forecast: "POST /api/forecast",
      analyze: "POST /api/analyze",
      cacheStats: "GET /api/cache/stats",
      clearCache: "DELETE /api/cache",
    },
  });
});

app.post("/api/upload", upload.single("file"), uploadController.uploadFile);

app.post("/api/analyze", dataController.analyzeData);

app.post("/api/forecast", forecastController.generateForecast);

app.get("/api/cache/stats", forecastController.getCacheStats);
app.delete("/api/cache", forecastController.clearCache);

app.get("/health", (req, res) => {
  res.json({ status: "OK", timestamp: new Date().toISOString() });
});

app.use(
  (
    error: any,
    req: express.Request,
    res: express.Response,
    next: express.NextFunction
  ) => {
    console.error("Erro:", error);
    res.status(500).json({
      error: "Erro interno do servidor",
      message: error.message,
    });
  }
);

const server = app.listen(PORT, () => {
  console.log(`🚀 Servidor rodando na porta ${PORT}`);
  console.log(`📊 API de Forecast disponível em http://localhost:${PORT}`);
});

server.timeout = 0;
server.keepAliveTimeout = 0;
server.headersTimeout = 0;

server.maxConnections = 0;

process.env.NODE_OPTIONS =
  "--max-old-space-size=4096 --max-semi-space-size=128";
