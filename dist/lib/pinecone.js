"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.embeddings = exports.pineconeIndex = void 0;
exports.documentsToPineconeVectors = documentsToPineconeVectors;
exports.queryPineconeIndex = queryPineconeIndex;
const pinecone_1 = require("@pinecone-database/pinecone");
const openai_1 = require("langchain/embeddings/openai");
// Validate environment variables
if (!process.env.PINECONE_API_KEY) {
    throw new Error('PINECONE_API_KEY is not set');
}
if (!process.env.PINECONE_ENVIRONMENT) {
    throw new Error('PINECONE_ENVIRONMENT is not set');
}
if (!process.env.PINECONE_INDEX_NAME) {
    throw new Error('PINECONE_INDEX_NAME is not set');
}
// Initialize Pinecone client
const pinecone = new pinecone_1.Pinecone({
    apiKey: process.env.PINECONE_API_KEY,
});
// Get the index
exports.pineconeIndex = pinecone.index(process.env.PINECONE_INDEX_NAME);
// Initialize embeddings
exports.embeddings = new openai_1.OpenAIEmbeddings({
    openAIApiKey: process.env.OPENAI_API_KEY
});
// Convert documents to Pinecone vectors
async function documentsToPineconeVectors(documents, namespace) {
    const vectors = await Promise.all(documents.map(async (doc, i) => {
        const embedding = await exports.embeddings.embedQuery(doc.pageContent);
        return {
            id: `${namespace}-${i}`,
            values: embedding,
            metadata: {
                content: doc.pageContent,
                source: doc.metadata.source,
                publicUrl: doc.metadata.publicUrl || null
            }
        };
    }));
    return vectors;
}
// Query Pinecone index
async function queryPineconeIndex(query, namespace, topK = 4) {
    const queryEmbedding = await exports.embeddings.embedQuery(query);
    const results = await exports.pineconeIndex.namespace(namespace).query({
        topK,
        vector: queryEmbedding,
        includeValues: true,
        includeMetadata: true
    });
    return results.matches.map(match => ({
        content: match.metadata?.content || '',
        source: match.metadata?.source || '',
        publicUrl: match.metadata?.publicUrl || null,
        score: match.score
    }));
}
