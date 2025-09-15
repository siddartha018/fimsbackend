"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getCaseNamespace = getCaseNamespace;
exports.updateCaseVectorStore = updateCaseVectorStore;
exports.queryCaseDocuments = queryCaseDocuments;
const groq_1 = require("@langchain/groq");
const pinecone_1 = require("./lib/pinecone");
// Validate environment variables
if (!process.env.GROQ_API_KEY) {
    throw new Error('GROQ_API_KEY is not set');
}
// Configure ChatGroq model
const model = new groq_1.ChatGroq({
    apiKey: process.env.GROQ_API_KEY,
    modelName: "deepseek-r1-distill-qwen-32b",
    temperature: 0.1,
    stream: false
});
// Map to store case-specific namespaces
const caseNamespaces = new Map();
async function getCaseNamespace(caseId) {
    if (!caseNamespaces.has(caseId)) {
        caseNamespaces.set(caseId, `case-${caseId}`);
    }
    return caseNamespaces.get(caseId);
}
async function updateCaseVectorStore(caseId, documents) {
    try {
        const namespace = await getCaseNamespace(caseId);
        // Convert documents to Pinecone vectors
        const vectors = await (0, pinecone_1.documentsToPineconeVectors)(documents, namespace);
        // Upsert vectors to Pinecone
        await pinecone_1.pineconeIndex.namespace(namespace).upsert(vectors);
        return true;
    }
    catch (error) {
        console.error('Error updating Pinecone vector store:', error);
        throw error;
    }
}
async function queryCaseDocuments(question, caseId) {
    try {
        const namespace = await getCaseNamespace(caseId);
        // Query Pinecone index
        const similarDocs = await (0, pinecone_1.queryPineconeIndex)(question, namespace);
        if (similarDocs.length === 0) {
            return {
                answer: "I don't have any relevant information in this case to answer your question. Please try asking about something covered in the case documents.",
                sources: [],
                caseContext: {
                    id: caseId,
                    name: "Case",
                    files: []
                }
            };
        }
        // Format context from similar documents
        const context = similarDocs
            .map((doc) => `Content: ${doc.content}\nSource: ${doc.source}${doc.publicUrl ? `\nURL: ${doc.publicUrl}` : ''}`)
            .join('\n\n');
        // Create the prompt
        const prompt = `You are an AI assistant helping with a case. 
Your task is to provide accurate, relevant information based solely on the provided context.

Context:
${context}

Question: ${question}

Please provide a clear, concise answer that:
1. Directly addresses the question
2. Uses only information from the provided context
3. Cites specific sources when possible, including their URLs when available
4. Maintains a professional tone

If you cannot answer the question based on the provided context, please say so clearly.`;
        // Get response from ChatGroq
        const response = await model.invoke(prompt);
        // Convert response content to string and format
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
        // Format the response
        const formattedResponse = responseText
            .replace(/<[^>]*>/g, '') // Remove any HTML tags
            .replace(/\*\*/g, '') // Remove bold markdown
            .replace(/\n{3,}/g, '\n\n') // Normalize multiple newlines
            .trim();
        // Return the answer and sources
        return {
            answer: formattedResponse,
            sources: similarDocs.map((doc) => ({
                content: doc.content.substring(0, 200) + "...", // Short preview
                source: doc.source,
                publicUrl: doc.publicUrl || null,
            })),
            caseContext: {
                id: caseId,
                name: "Case",
                files: []
            }
        };
    }
    catch (error) {
        console.error('Error in queryCaseDocuments:', error);
        // Handle specific error types
        if (error instanceof Error) {
            if (error.message.includes('rate_limit_exceeded')) {
                throw new Error('The service is currently busy. Please try again in a few moments.');
            }
            if (error.message.includes('token')) {
                throw new Error('The query is too complex. Please try a shorter or simpler question.');
            }
            throw new Error(`Failed to process query: ${error.message}`);
        }
        throw new Error('An unexpected error occurred while processing your query.');
    }
}
