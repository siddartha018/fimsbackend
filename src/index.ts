import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import { initializeVectorStore, queryDocuments } from './rag';
import path from 'path';

dotenv.config();

const app = express();
const port = process.env.PORT || 3001;

// Configure CORS
app.use(cors({
  origin: [
    'http://localhost:3000',
    'https://your-frontend-domain.vercel.app', // Add your frontend domain
    'https://*.vercel.app' // Allow all Vercel subdomains
  ],
  methods: ['GET', 'POST'],
  allowedHeaders: ['Content-Type', 'Accept'],
  credentials: true
}));

app.use(express.json());
app.use('/pdfs', express.static(path.join(__dirname, '..', 'public', 'pdfs')));

let isInitialized = false;

// Initialize vector store on startup
initializeVectorStore()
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
    const response = await queryDocuments(question);
    console.log('Sending response of type:', typeof response);
    
    // Send the response directly as JSON
    res.json(response);
  } catch (error) {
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
app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
  console.error('Global error handler:', err);
  res.status(500).json({ error: 'Internal server error' });
});

app.listen(port, () => {
  console.log(`Server running on port ${port}`);
}); 