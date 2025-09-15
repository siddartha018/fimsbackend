"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const cors_1 = __importDefault(require("cors"));
const dotenv_1 = __importDefault(require("dotenv"));
const rag_1 = require("./rag");
const investigation_1 = require("./investigation");
const path_1 = __importDefault(require("path"));
const fs_1 = __importDefault(require("fs"));
const case_rag_1 = require("./case-rag");
const image_comparison_1 = require("./image-comparison");
const multer_1 = __importDefault(require("multer"));
// import pineconeUploadRouter from './routes/pinecone-upload';
const env_1 = require("./lib/env");
dotenv_1.default.config();
// Validate environment variables
(0, env_1.validateEnv)();
const app = (0, express_1.default)();
const port = process.env.PORT || 3001;
// Configure CORS
app.use((0, cors_1.default)({
    origin: [
        'http://localhost:3000',
        'https://fimsbackend.vercel.app',
        'https://fimsbackend-y9tl.vercel.app',
        'https://*.vercel.app'
    ],
    methods: ['GET', 'POST'],
    allowedHeaders: ['Content-Type', 'Accept'],
    credentials: true
}));
app.use(express_1.default.json());
app.use('/pdfs', express_1.default.static(path_1.default.join(__dirname, '..', 'public', 'pdfs')));
app.use('/uploads', express_1.default.static(path_1.default.join(__dirname, '..', 'uploads')));
// Configure multer for image uploads
const imageUpload = (0, multer_1.default)({
    storage: multer_1.default.memoryStorage(),
    fileFilter: (req, file, cb) => {
        if (file.mimetype.startsWith('image/')) {
            cb(null, true);
        }
        else {
            cb(new Error('Only image files are allowed'));
        }
    }
});
// Create necessary directories
const directories = [
    path_1.default.join(__dirname, '..', 'uploads'),
    path_1.default.join(__dirname, '..', 'public', 'pdfs'),
    path_1.default.join(__dirname, '..', 'vector-store')
];
directories.forEach(dir => {
    if (!fs_1.default.existsSync(dir)) {
        fs_1.default.mkdirSync(dir, { recursive: true });
        console.log(`Created directory: ${dir}`);
    }
});
let isInitialized = false;
// Initialize vector store on startup
(0, rag_1.initializeVectorStore)()
    .then(() => {
    isInitialized = true;
    console.log('Vector store initialized successfully');
})
    .catch((error) => {
    console.error('Failed to initialize vector store:', error);
    process.exit(1);
});
// General query endpoint (for home page)
app.post('/api/query', async (req, res) => {
    if (!isInitialized) {
        return res.status(503).json({ error: 'Service initializing' });
    }
    try {
        const { question } = req.body;
        if (!question) {
            return res.status(400).json({ error: 'Question is required' });
        }
        const response = await (0, rag_1.queryDocuments)(question);
        res.json(response);
    }
    catch (error) {
        console.error('Error processing query:', error);
        res.status(500).json({
            message: error instanceof Error ? error.message : 'Failed to process query'
        });
    }
});
// Case-specific query endpoint
app.post('/api/case-query', async (req, res) => {
    if (!isInitialized) {
        return res.status(503).json({ error: 'Service initializing' });
    }
    try {
        const { question, caseId } = req.body;
        if (!question || !caseId) {
            return res.status(400).json({ error: 'Question and case ID are required' });
        }
        const response = await (0, case_rag_1.queryCaseDocuments)(question, caseId);
        res.json(response);
    }
    catch (error) {
        console.error('Error processing case query:', error);
        res.status(500).json({
            message: error instanceof Error ? error.message : 'Failed to process query'
        });
    }
});
// Investigation endpoint
app.post('/api/investigation', investigation_1.upload.fields([
    { name: 'documents', maxCount: 10 },
    { name: 'audioFiles', maxCount: 10 },
    { name: 'videoFiles', maxCount: 10 }
]), investigation_1.handleInvestigationUpload);
// Pinecone upload endpoint
// app.use('/api/pinecone-upload', pineconeUploadRouter);
// Add a health check endpoint
app.get('/health', (req, res) => {
    res.json({ status: 'ok', initialized: isInitialized });
});
// Add after the /api/query endpoint
app.post('/api/full-context-document', async (req, res) => {
    if (!isInitialized) {
        return res.status(503).json({ error: 'Service initializing' });
    }
    try {
        const { question } = req.body;
        if (!question) {
            return res.status(400).json({ error: 'Question is required' });
        }
        const response = await (0, rag_1.queryDocumentsFullContext)(question);
        res.json(response);
    }
    catch (error) {
        console.error('Error processing full context document query:', error);
        res.status(500).json({
            message: error instanceof Error ? error.message : 'Failed to process query'
        });
    }
});
/**
 * Streaming chat endpoint with 'thinking' support for DeepSeek/Groq.
 * POST /api/stream-chat-think
 * Body: { question: string }
 * Streams: { type: 'answer' | 'think' | 'done', content: string, sources?: any[] }
 */
app.post('/api/stream-chat-think', async (req, res) => {
    if (!isInitialized) {
        res.status(503).json({ error: 'Service initializing' });
        return;
    }
    try {
        const { question } = req.body;
        if (!question) {
            res.status(400).json({ error: 'Question is required' });
            return;
        }
        // Set headers for streaming (NDJSON)
        res.setHeader('Content-Type', 'application/x-ndjson');
        res.setHeader('Transfer-Encoding', 'chunked');
        res.setHeader('Cache-Control', 'no-cache');
        res.flushHeaders && res.flushHeaders();
        const stream = (0, rag_1.queryDocumentsFullContext)(question);
        for await (const chunk of stream) {
            res.write(JSON.stringify(chunk) + '\n');
        }
        res.end();
    }
    catch (error) {
        console.error('Error in /api/stream-chat-think:', error);
        res.write(JSON.stringify({ type: 'error', content: error instanceof Error ? error.message : 'Unknown error' }) + '\n');
        res.end();
    }
});
// Image comparison endpoint
app.post('/api/compare-images', imageUpload.fields([
    { name: 'beforeImage', maxCount: 1 },
    { name: 'afterImage', maxCount: 1 }
]), async (req, res) => {
    try {
        const files = req.files;
        const { analysisType, customPrompt } = req.body;
        // Validate required files
        if (!files?.beforeImage?.[0] || !files?.afterImage?.[0]) {
            return res.status(400).json({
                error: 'Both before and after images are required'
            });
        }
        const beforeImage = files.beforeImage[0];
        const afterImage = files.afterImage[0];
        // Validate analysis type
        const validAnalysisTypes = ['general', 'damage', 'progress', 'custom'];
        if (analysisType && !validAnalysisTypes.includes(analysisType)) {
            return res.status(400).json({
                error: 'Invalid analysis type. Must be one of: ' + validAnalysisTypes.join(', ')
            });
        }
        console.log(`Starting image comparison analysis: ${analysisType || 'general'}`);
        console.log(`Before image: ${beforeImage.originalname} (${beforeImage.size} bytes)`);
        console.log(`After image: ${afterImage.originalname} (${afterImage.size} bytes)`);
        // Perform image comparison
        const result = await (0, image_comparison_1.compareImagesFromBuffers)(beforeImage.buffer, beforeImage.originalname, afterImage.buffer, afterImage.originalname, analysisType || 'general', customPrompt);
        console.log('Image comparison completed successfully');
        res.json(result);
    }
    catch (error) {
        console.error('Error in image comparison endpoint:', error);
        if (error instanceof Error) {
            // Handle specific errors
            if (error.message.includes('Only image files are allowed')) {
                return res.status(400).json({ error: 'Only image files are allowed' });
            }
            else if (error.message.includes('API rate limit exceeded')) {
                return res.status(429).json({ error: error.message });
            }
            else if (error.message.includes('API quota exceeded')) {
                return res.status(402).json({ error: error.message });
            }
        }
        res.status(500).json({
            error: error instanceof Error ? error.message : 'Failed to compare images'
        });
    }
});
// Error handling middleware
app.use((err, req, res, next) => {
    console.error('Global error handler:', err);
    res.status(500).json({ error: 'Internal server error' });
});
app.listen(port, () => {
    console.log(`Server running on port ${port}`);
});
