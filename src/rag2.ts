import fs from "fs";
import path from "path";
import { RecursiveCharacterTextSplitter } from "langchain/text_splitter";
import { PDFLoader } from "langchain/document_loaders/fs/pdf";
import { TextLoader } from "langchain/document_loaders/fs/text";
import { CSVLoader } from "langchain/document_loaders/fs/csv";
import { DocxLoader } from "langchain/document_loaders/fs/docx";
import { PineconeStore } from "@langchain/community/vectorstores/pinecone";
import { Pinecone } from "@pinecone-database/pinecone";
import { OpenAIEmbeddings } from "@langchain/openai";
import { Document } from "langchain/document";

// Constants
const UPLOADS_PATH = path.join(process.cwd(), "uploads");

// Init Pinecone
const pinecone = new Pinecone({
  apiKey: process.env.PINECONE_API_KEY!,
});

const pineconeIndex = pinecone.Index(process.env.PINECONE_INDEX_NAME!);

/**
 * Process uploaded files and update Pinecone vector store with new embeddings.
 */
export async function updateVectorStoreWithNewFiles(
  caseName: string,
  files: Express.Multer.File[]
): Promise<void> {
  const documents: Document[] = [];

  for (const file of files) {
    const filePath = path.join(UPLOADS_PATH, file.filename);
    let loader;

    if (file.mimetype === "application/pdf") {
      loader = new PDFLoader(filePath);
    } else if (
      file.mimetype === "text/plain" ||
      file.mimetype === "application/octet-stream"
    ) {
      loader = new TextLoader(filePath);
    } else if (
      file.mimetype === "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    ) {
      loader = new DocxLoader(filePath);
    } else if (file.mimetype === "text/csv") {
      loader = new CSVLoader(filePath);
    } else {
      console.warn(`Unsupported file type: ${file.mimetype}`);
      continue;
    }

    const newDocs = await loader.load();
    documents.push(...newDocs);
  }

  const splitter = new RecursiveCharacterTextSplitter({
    chunkSize: 1000,
    chunkOverlap: 200,
  });

  const splitDocs = await splitter.splitDocuments(documents);
  const embeddings = new OpenAIEmbeddings();

  // Store in Pinecone
  await PineconeStore.fromDocuments(splitDocs, embeddings, {
    pineconeIndex,
    namespace: caseName, // Optional namespace per case
  });
}

/**
 * Query the documents stored in Pinecone.
 */
export async function queryDocuments(
  caseName: string,
  question: string
): Promise<string> {
  const embeddings = new OpenAIEmbeddings();

  const pineconeStore = await PineconeStore.fromExistingIndex(embeddings, {
    pineconeIndex,
    namespace: caseName,
  });

  const relevantDocs = await pineconeStore.similaritySearch(question, 2);
  return relevantDocs.map((doc) => doc.pageContent).join("\n\n");
}
