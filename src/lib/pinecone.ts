import { Pinecone } from '@pinecone-database/pinecone';
import { Document } from 'langchain/document';
import { OpenAIEmbeddings } from 'langchain/embeddings/openai';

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
const pinecone = new Pinecone({
  apiKey: process.env.PINECONE_API_KEY,

});

// Get the index
export const pineconeIndex = pinecone.index(process.env.PINECONE_INDEX_NAME);

// Initialize embeddings
export const embeddings = new OpenAIEmbeddings({
  openAIApiKey: process.env.OPENAI_API_KEY
});

// Convert documents to Pinecone vectors
export async function documentsToPineconeVectors(documents: Document[], namespace: string) {
  const vectors = await Promise.all(
    documents.map(async (doc, i) => {
      const embedding = await embeddings.embedQuery(doc.pageContent);
      return {
        id: `${namespace}-${i}`,
        values: embedding,
        metadata: {
          content: doc.pageContent,
          source: doc.metadata.source,
          publicUrl: doc.metadata.publicUrl || null
        }
      };
    })
  );

  return vectors;
}

// Query Pinecone index
export async function queryPineconeIndex(query: string, namespace: string, topK: number = 4) {
  const queryEmbedding = await embeddings.embedQuery(query);
  
  const results = await pineconeIndex.namespace(namespace).query({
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