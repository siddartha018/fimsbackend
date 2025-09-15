"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.updateVectorStoreWithNewFiles = updateVectorStoreWithNewFiles;
exports.queryDocuments = queryDocuments;
const path_1 = __importDefault(require("path"));
const text_splitter_1 = require("langchain/text_splitter");
const pdf_1 = require("langchain/document_loaders/fs/pdf");
const text_1 = require("langchain/document_loaders/fs/text");
const csv_1 = require("langchain/document_loaders/fs/csv");
const docx_1 = require("langchain/document_loaders/fs/docx");
const pinecone_1 = require("@langchain/community/vectorstores/pinecone");
const pinecone_2 = require("@pinecone-database/pinecone");
const openai_1 = require("@langchain/openai");
// Constants
const UPLOADS_PATH = path_1.default.join(process.cwd(), "uploads");
// Init Pinecone
const pinecone = new pinecone_2.Pinecone({
    apiKey: process.env.PINECONE_API_KEY,
});
const pineconeIndex = pinecone.Index(process.env.PINECONE_INDEX_NAME);
/**
 * Process uploaded files and update Pinecone vector store with new embeddings.
 */
async function updateVectorStoreWithNewFiles(caseName, files) {
    const documents = [];
    for (const file of files) {
        const filePath = path_1.default.join(UPLOADS_PATH, file.filename);
        let loader;
        if (file.mimetype === "application/pdf") {
            loader = new pdf_1.PDFLoader(filePath);
        }
        else if (file.mimetype === "text/plain" ||
            file.mimetype === "application/octet-stream") {
            loader = new text_1.TextLoader(filePath);
        }
        else if (file.mimetype === "application/vnd.openxmlformats-officedocument.wordprocessingml.document") {
            loader = new docx_1.DocxLoader(filePath);
        }
        else if (file.mimetype === "text/csv") {
            loader = new csv_1.CSVLoader(filePath);
        }
        else {
            console.warn(`Unsupported file type: ${file.mimetype}`);
            continue;
        }
        const newDocs = await loader.load();
        documents.push(...newDocs);
    }
    const splitter = new text_splitter_1.RecursiveCharacterTextSplitter({
        chunkSize: 1000,
        chunkOverlap: 200,
    });
    const splitDocs = await splitter.splitDocuments(documents);
    const embeddings = new openai_1.OpenAIEmbeddings();
    // Store in Pinecone
    await pinecone_1.PineconeStore.fromDocuments(splitDocs, embeddings, {
        pineconeIndex,
        namespace: caseName, // Optional namespace per case
    });
}
/**
 * Query the documents stored in Pinecone.
 */
async function queryDocuments(caseName, question) {
    const embeddings = new openai_1.OpenAIEmbeddings();
    const pineconeStore = await pinecone_1.PineconeStore.fromExistingIndex(embeddings, {
        pineconeIndex,
        namespace: caseName,
    });
    const relevantDocs = await pineconeStore.similaritySearch(question, 2);
    return relevantDocs.map((doc) => doc.pageContent).join("\n\n");
}
