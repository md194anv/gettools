import 'dotenv/config';

export const config = {
  aaDb: {
    server: process.env.AA_DB_SERVER || 'localhost',
    database: process.env.AA_DB_NAME || 'GROWMINT_MOBILE_V2',
    user: process.env.AA_DB_USER || 'sa',
    password: process.env.AA_DB_PASSWORD || '',
    options: { encrypt: false, trustServerCertificate: true, requestTimeout: 60000 },
    pool: { max: 10, min: 0, idleTimeoutMillis: 30000 },
  },
  llm: {
    provider: process.env.LLM_PROVIDER || 'openai',
    model: process.env.LLM_MODEL || 'mlx-community/gemma-4-12B-it-8bit',
    anthropicKey: process.env.ANTHROPIC_API_KEY || '',
    openaiBase: process.env.OPENAI_BASE_URL || 'http://localhost:8080/v1',
    openaiKey: process.env.OPENAI_API_KEY || 'not-needed',
  },
  backends: {
    mfAiml: process.env.MF_AIML_BASE || 'http://localhost:8002',
    bankAnalyzer: process.env.BANK_ANALYZER_BASE || 'http://localhost:8003',
    stockDoctor: process.env.STOCK_DOCTOR_BASE || 'http://localhost:8004',
  },
  port: Number(process.env.PORT || 8010),
};
