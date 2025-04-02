"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.initializeVectorStore = initializeVectorStore;
exports.queryDocuments = queryDocuments;
const dotenv_1 = __importDefault(require("dotenv"));
dotenv_1.default.config();
const groq_1 = require("@langchain/groq");
const openai_1 = require("@langchain/openai");
const faiss_1 = require("@langchain/community/vectorstores/faiss");
const text_splitter_1 = require("langchain/text_splitter");
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
const pdf_parse_1 = __importDefault(require("pdf-parse"));
// const model = new ChatGroq({
//   apiKey: process.env.GROQ_API_KEY,
//   temperature: 0.1,
//   stream: true,
//   modelName: "llama3-70b-8192"
// });
const embeddings = new openai_1.OpenAIEmbeddings({
    openAIApiKey: process.env.OPENAI_API_KEY,
});
let vectorStore = null;
const VECTOR_STORE_PATH = path.join(__dirname, '..', 'vector_store');
async function loadPDF(filePath) {
    try {
        const dataBuffer = fs.readFileSync(filePath);
        const pdfData = await (0, pdf_parse_1.default)(dataBuffer);
        return [{
                pageContent: pdfData.text,
                metadata: {
                    source: filePath,
                    pdf_numpages: pdfData.numpages
                }
            }];
    }
    catch (error) {
        console.error(`Error loading PDF ${filePath}:`, error);
        return [];
    }
}
async function copyPDFsToPublic() {
    const sourceDir = path.join(__dirname, "..", "us_census");
    const targetDir = path.join(__dirname, "..", "public", "pdfs");
    try {
        // Create the target directory if it doesn't exist
        if (!fs.existsSync(targetDir)) {
            fs.mkdirSync(targetDir, { recursive: true });
        }
        // Read all PDF files from the source directory
        const files = fs.readdirSync(sourceDir);
        for (const file of files) {
            if (file.endsWith(".pdf")) {
                const sourcePath = path.join(sourceDir, file);
                const targetPath = path.join(targetDir, file);
                // Copy the file if it doesn't exist in the target directory
                if (!fs.existsSync(targetPath)) {
                    fs.copyFileSync(sourcePath, targetPath);
                }
            }
        }
    }
    catch (error) {
        console.error('Error copying PDFs to public:', error);
    }
}
async function initializeVectorStore() {
    if (vectorStore)
        return;
    try {
        // Try to load existing vector store
        if (fs.existsSync(path.join(VECTOR_STORE_PATH, 'faiss.index'))) {
            console.log('Loading existing vector store...');
            vectorStore = await faiss_1.FaissStore.load(VECTOR_STORE_PATH, embeddings);
            return;
        }
        console.log('Creating new vector store...');
        // Copy PDFs to public folder first
        await copyPDFsToPublic();
        const documents = [];
        const directory = path.join(__dirname, "..", "us_census");
        // Read all PDF files from the directory
        const files = fs.readdirSync(directory);
        for (const file of files) {
            if (file.endsWith(".pdf")) {
                const filePath = path.join(directory, file);
                const docs = await loadPDF(filePath);
                // Add source information to metadata
                docs.forEach((doc) => {
                    doc.metadata.publicUrl = `/pdfs/${path.basename(filePath)}`;
                });
                documents.push(...docs);
            }
        }
        if (documents.length === 0) {
            throw new Error('No documents loaded');
        }
        const textSplitter = new text_splitter_1.RecursiveCharacterTextSplitter({
            chunkSize: 10000,
            chunkOverlap: 200,
        });
        const splitDocs = await textSplitter.splitDocuments(documents);
        // Create vector store directory if it doesn't exist
        if (!fs.existsSync(VECTOR_STORE_PATH)) {
            fs.mkdirSync(VECTOR_STORE_PATH, { recursive: true });
        }
        // Create and save the vector store
        vectorStore = await faiss_1.FaissStore.fromDocuments(splitDocs, embeddings);
        await vectorStore.save(VECTOR_STORE_PATH);
        console.log('Vector store initialized successfully');
    }
    catch (error) {
        console.error('Error initializing vector store:', error);
        throw error;
    }
}
async function queryDocuments(question) {
    if (!vectorStore) {
        throw new Error("Vector store not initialized");
    }
    try {
        console.log('Processing query:', question);
        // Get relevant documents - reduce to just 2 documents to limit tokens
        const relevantDocs = await vectorStore.similaritySearch(question, 2);
        console.log('Found relevant documents:', relevantDocs.length);
        if (relevantDocs.length === 0) {
            return {
                answer: "No relevant documents found for your query.",
                sources: []
            };
        }
        // Format the context but limit the size
        // Trim each document to reduce token usage
        const trimmedDocs = relevantDocs.map(doc => {
            const maxLength = 2000; // Limit each document to ~2000 chars
            let content = doc.pageContent;
            if (content.length > maxLength) {
                content = content.slice(0, maxLength) + "...";
            }
            return {
                ...doc,
                pageContent: content
            };
        });
        // Prepare sources for the response
        const sources = trimmedDocs.map(doc => {
            return {
                content: doc.pageContent.substring(0, 200) + "...", // Short preview of content
                source: doc.metadata.source ? path.basename(doc.metadata.source) : "Unknown",
                publicUrl: doc.metadata.publicUrl || null
            };
        });
        const contextText = trimmedDocs
            .map(doc => doc.pageContent)
            .join("\n\n");
        // Use a shorter prompt to reduce tokens
        const prompt = `Answer based on this US Census data context. Be concise:

Context:
${contextText}

Question: ${question}

Answer:`;
        console.log('Sending prompt to model...');
        // Configure model with streaming disabled and adjusted parameters
        const configuredModel = new groq_1.ChatGroq({
            apiKey: process.env.GROQ_API_KEY,
            temperature: 0.1,
            stream: false, // Disable streaming
            modelName: "llama3-70b-8192"
        });
        // Get the response without streaming
        const response = await configuredModel.invoke(prompt);
        console.log('Model response received');
        // Convert response content to string and ensure it's properly formatted
        let responseText = "";
        if (typeof response.content === 'string') {
            responseText = response.content;
        }
        else if (Array.isArray(response.content)) {
            responseText = response.content.map(c => typeof c === 'string' ? c : JSON.stringify(c)).join('');
        }
        else {
            responseText = JSON.stringify(response.content);
        }
        console.log('Response text length:', responseText.length);
        // Return both the answer and the sources
        return {
            answer: responseText,
            sources: sources
        };
    }
    catch (error) {
        console.error("Error in queryDocuments:", error);
        // Return a more specific error message for the frontend
        if (error instanceof Error) {
            return {
                answer: error.message.includes('rate_limit_exceeded') || error.message.includes('token')
                    ? "Sorry, the query is too complex. Please try a shorter or simpler question."
                    : `Error: ${error.message}`,
                sources: []
            };
        }
        return {
            answer: "An unexpected error occurred. Please try again.",
            sources: []
        };
    }
}
