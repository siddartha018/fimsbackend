"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const cors_1 = __importDefault(require("cors"));
const dotenv_1 = __importDefault(require("dotenv"));
const rag_1 = require("./rag");
const path_1 = __importDefault(require("path"));
dotenv_1.default.config();
const app = (0, express_1.default)();
const port = process.env.PORT || 3001;
// Configure CORS
app.use((0, cors_1.default)({
    origin: 'http://localhost:3000',
    methods: ['GET', 'POST'],
    allowedHeaders: ['Content-Type', 'Accept'],
    credentials: true
}));
app.use(express_1.default.json());
app.use('/pdfs', express_1.default.static(path_1.default.join(__dirname, '..', 'public', 'pdfs')));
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
app.post('/api/query', async (req, res) => {
    console.log('Received query request:', req.body);
    if (!isInitialized) {
        return res.status(503).json({
            error: 'Service is initializing. Please try again in a few moments.'
        });
    }
    const { question } = req.body;
    if (!question) {
        return res.status(400).json({ error: 'Question is required' });
    }
    console.log('Processing query:', question);
    try {
        const response = await (0, rag_1.queryDocuments)(question);
        console.log('Sending response of type:', typeof response);
        // Send the response directly as JSON
        res.json(response);
    }
    catch (error) {
        console.error('Error processing query:', error);
        res.status(500).json({
            error: error instanceof Error ? error.message : 'Internal server error'
        });
    }
});
// Add a health check endpoint
app.get('/health', (req, res) => {
    res.json({ status: 'ok', initialized: isInitialized });
});
// Error handling middleware
app.use((err, req, res, next) => {
    console.error('Global error handler:', err);
    res.status(500).json({ error: 'Internal server error' });
});
app.listen(port, () => {
    console.log(`Server running on port ${port}`);
});
