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
exports.updateCaseVectorStore = updateCaseVectorStore;
exports.queryCaseDocuments = queryCaseDocuments;
const supabase_1 = require("./lib/supabase");
const faiss_1 = require("@langchain/community/vectorstores/faiss");
const openai_1 = require("@langchain/openai");
// import { ChatGroq } from "@langchain/groq";
// If you have not installed this, run: npm install @langchain/google-genai
const google_genai_1 = require("@langchain/google-genai");
const path = __importStar(require("path"));
const fs = __importStar(require("fs"));
const dotenv_1 = __importDefault(require("dotenv"));
// import { response } from '@types/express';
dotenv_1.default.config();
// Validate required environment variables
if (!process.env.OPENAI_API_KEY) {
    throw new Error('Missing OPENAI_API_KEY environment variable');
}
if (!process.env.GEMINI_API_KEY) {
    throw new Error('Missing GEMINI_API_KEY environment variable');
}
const embeddings = new openai_1.OpenAIEmbeddings({
    openAIApiKey: process.env.OPENAI_API_KEY,
});
// Configure ChatGroq model
// const model = new ChatGroq({
//   apiKey: process.env.GROQ_API_KEY,
//   temperature: 0.1,
//   stream: false,
//   modelName: "llama3-70b-8192" // or another general-purpose, instruction-following model
// });
const model = new google_genai_1.ChatGoogleGenerativeAI({
    apiKey: process.env.GEMINI_API_KEY,
    model: "gemini-2.5-flash-preview-04-17",
    temperature: 0.1,
    maxOutputTokens: 10000
});
const caseVectorStores = new Map();
const VECTOR_STORE_PATH = path.join(__dirname, '..', 'case-vector-stores');
// Ensure vector store directory exists
if (!fs.existsSync(VECTOR_STORE_PATH)) {
    fs.mkdirSync(VECTOR_STORE_PATH, { recursive: true });
}
async function getCaseData(caseId) {
    try {
        console.log(`Fetching case data for case ID: ${caseId}`);
        const { data: caseData, error } = await supabase_1.supabase
            .from('cases')
            .select('*')
            .eq('id', caseId)
            .single();
        if (error) {
            console.error('Supabase error:', error);
            throw new Error(`Failed to fetch case data: ${error.message}`);
        }
        if (!caseData) {
            console.error(`No case found with ID: ${caseId}`);
            throw new Error(`Case not found with ID: ${caseId}`);
        }
        console.log(`Successfully fetched case data for case ID: ${caseId}`);
        return caseData;
    }
    catch (err) {
        const error = err;
        console.error('Error in getCaseData:', error);
        throw new Error(`Failed to fetch case data: ${error.message}`);
    }
}
async function getCaseVectorStore(caseId) {
    try {
        // Check if we already have the vector store in memory
        const existingStore = caseVectorStores.get(caseId);
        if (existingStore) {
            return existingStore.store;
        }
        // Try to load from disk
        const storePath = path.join(VECTOR_STORE_PATH, caseId);
        if (fs.existsSync(storePath)) {
            const store = await faiss_1.FaissStore.load(storePath, embeddings);
            caseVectorStores.set(caseId, { caseId, store });
            return store;
        }
        // If no store exists, return null to handle initialization in updateCaseVectorStore
        return null;
    }
    catch (err) {
        const error = err;
        console.error('Error in getCaseVectorStore:', error);
        throw new Error(`Failed to get vector store for case ${caseId}: ${error.message}`);
    }
}
async function updateCaseVectorStore(caseId, documents) {
    try {
        if (documents.length === 0) {
            console.log('No documents provided for vector store update');
            return;
        }
        let store = await getCaseVectorStore(caseId);
        if (!store) {
            // Initialize new store with documents
            store = await faiss_1.FaissStore.fromDocuments(documents, embeddings);
            caseVectorStores.set(caseId, { caseId, store });
        }
        else {
            // Add documents to existing store
            await store.addDocuments(documents);
        }
        // Save to disk
        const storePath = path.join(VECTOR_STORE_PATH, caseId);
        await store.save(storePath);
        console.log(`Successfully updated vector store for case ${caseId} with ${documents.length} documents`);
    }
    catch (err) {
        const error = err;
        console.error('Error in updateCaseVectorStore:', error);
        throw new Error(`Failed to update vector store for case ${caseId}: ${error.message}`);
    }
}
async function queryCaseDocuments(question, caseId) {
    try {
        // Get case data from Supabase
        const caseData = await getCaseData(caseId);
        // Get case-specific vector store
        const store = await getCaseVectorStore(caseId);
        if (!store) {
            return {
                answer: "No documents have been processed for this case yet. Please upload some documents first.",
                sources: [],
                caseContext: {
                    id: caseData.id,
                    name: caseData.name,
                    files: caseData.files || []
                }
            };
        }
        // Perform similarity search
        const similarDocs = await store.similaritySearch(question, 4);
        if (similarDocs.length === 0) {
            return {
                answer: "I don't have any relevant information in this case to answer your question. Please try asking about something covered in the case documents.",
                sources: [],
                caseContext: {
                    id: caseData.id,
                    name: caseData.name,
                    files: caseData.files || []
                }
            };
        }
        // Trim documents to reduce token usage
        const trimmedDocs = similarDocs.map(doc => {
            const maxLength = 2000;
            let content = doc.pageContent;
            if (content.length > maxLength) {
                content = content.slice(0, maxLength) + "...";
            }
            return {
                ...doc,
                pageContent: content
            };
        });
        // Format context from similar documents
        const context = trimmedDocs
            .map((doc) => `Content: ${doc.pageContent}\nSource: ${doc.metadata.source}${doc.metadata.publicUrl ? `\nURL: ${doc.metadata.publicUrl}` : ''}`)
            .join('\n\n');
        // SPECIAL HANDLING: If the question is a 'create document' request, use the service writing guidelines
        if (question.toLowerCase().startsWith('create document')) {
            const serviceWritingPrompt = `
      EXAMPLE OUTPUT 1 (all headings, some with [No data]):
      
      # RECOMMENDATION FOR IMPROVING RUNWAY SAFETY
      
      ## Introduction
      - **Aim:** To recommend measures for improving runway safety at XYZ Airport.
      - **Assumptions:** [No data]
      - **Background:** Recent incidents at XYZ Airport have highlighted safety concerns.
      
      ## Main Body
      ### Factors
      - Weather conditions frequently affect visibility.
      - Runway markings are faded.
      
      ### Analysis
      - **Facts:** Three incidents in 2023 were due to poor visibility.
      - **Assumptions:** [No data]
      - **Courses of Action:**
        - Repaint runway markings.
        - Install new lighting.
        - Increase pilot training.
      
      ### Recommendation
      - Implement all three courses of action within the next fiscal year.
      
      ## Conclusion
      - Improving runway safety at XYZ Airport requires immediate action on markings, lighting, and training.
      
      ---
      You are an AI staff officer. Draft a formal staff document for the following case, strictly following the structure and requirements below.
      
      Case Name: ${caseData.name}
      Case Description: ${caseData.description}
      
      Relevant Context from Case Documents:
      ${context}
      
      Instructions:
      - You must output every heading and subheading below, even if you have no data for that section. If you have no data, write "No data" under that heading.
      - Do not merge or combine sections. Each heading and subheading must appear exactly as shown, in the order given, and must be visually distinct.
      - Use markdown formatting for headings and subheadings (e.g., #, ##, ###, - **Subheading:**).
      - If you skip any section, your response will be considered incomplete.
      - Use a professional, official tone suitable for military/government correspondence.
      - Do NOT include a table of contents.
      - Be thorough and detailed; provide a comprehensive document.
      
      Document Structure (use these headings exactly):
      
      # [CENTERED TITLE: e.g., 'RECOMMENDATION FOR ...']
      
      ## Introduction
      - **Aim:** [State the aim clearly]
      - **Assumptions:** [List any assumptions]
      - **Background:** [Provide background information]
      
      ## Main Body
      ### Factors
      - [List and analyze all relevant factors]
      
      ### Analysis
      - **Facts:** [Distinguish facts from assumptions]
      - **Assumptions:** [List assumptions]
      - **Courses of Action:** [Develop and compare possible courses of action]
      
      ### Recommendation
      - [Recommend a clear line of action]
      
      ## Conclusion
      - [Summarize key points and provide final recommendations]
      
      Heading Hierarchy:
      - Center the main title.
      - Use group headings for themes (e.g., 'Factors', 'Analysis').
      - Use paragraph headings for detailed points.
      
      Five Characteristics of Service Writing:
      - Accuracy, Brevity, Clarity, Relevance, Logic.
      
      Completed Staff Work:
      - The document should be ready for approval/disapproval by a senior officer, with all analysis and recommendations complete.
      
      Now, draft the document using the above structure and context. Use the exact headings and subheadings as shown above.
      `;
            // Use Gemini model for response
            const response = await model.invoke(serviceWritingPrompt);
            let responseText = "";
            if (response && typeof response.text === 'string') {
                responseText = response.text;
            }
            else {
                responseText = JSON.stringify(response);
            }
            const formattedResponse = responseText.trim();
            return {
                answer: formattedResponse,
                sources: similarDocs.map((doc) => ({
                    content: doc.pageContent.substring(0, 200) + "...",
                    source: doc.metadata.source,
                    publicUrl: doc.metadata.publicUrl || null,
                })),
                caseContext: {
                    id: caseData.id,
                    name: caseData.name,
                    files: caseData.files || []
                }
            };
        }
        // Create the prompt
        const prompt = `You are an AI assistant helping with a case named "${caseData.name}". 
Your task is to provide accurate, relevant information based solely on the provided context.

Context:
${context}

Question: ${question}

use english(uk) and make sure no spelling mistakes come

Please provide a clear, concise answer that follows these requirements:
1. Use a clearly structured format with main headings and relevant sub-headings
2. Use bullet points for clarity and organization
3. Use simple, clear, and easy-to-understand language
4. Clearly summarize key findings and insights
5. If recommendations are requested, provide practical and actionable suggestions
6. Do not include any "thinking" or "analyzing" statements - provide direct answers
7. Use only information from the provided context
8. Cite specific sources when possible, including their URLs when available
9. Maintain a professional tone

Format your response as follows:

[TOC_START]
Table of Contents:
1. [Main Heading 1]
2. [Main Heading 2]
   - [Sub-heading 2.1]
   - [Sub-heading 2.2]
3. [Main Heading 3]
[TOC_END]

[CONTENT_START]
1. [Main Heading 1]
   - [Key point 1]
   - [Key point 2]
   ...

2. [Main Heading 2]
   - [Sub-heading 2.1]
     - [Key point 1]
     - [Key point 2]
   - [Sub-heading 2.2]
     - [Key point 1]
     - [Key point 2]
   ...

3. [Main Heading 3]
   - [Key point 1]
   - [Key point 2]
   ...

[Additional sections as needed]

Sources:
- [Source 1]
- [Source 2]
...
[CONTENT_END]`;
        // Get response from Gemini
        const response = await model.invoke(prompt);
        let responseText = "";
        if (response && typeof response.text === 'string') {
            responseText = response.text;
        }
        else {
            responseText = JSON.stringify(response);
        }
        // Format the response
        const formattedResponse = responseText
            .replace(/<style>[\s\S]*?<\/style>/g, '') // Remove style tags
            .replace(/<think>[\s\S]*?<\/think>/g, '') // Remove think tags
            .replace(/\*\*/g, '') // Remove double stars
            .replace(/\*/g, '') // Remove single stars
            .replace(/\n\s*-\s*/g, '\n\n• ') // Convert dashes to bullet points with double newline
            .replace(/\n\s*•\s*/g, '\n\n• ') // Ensure consistent bullet point spacing with double newline
            .replace(/\n\n\n/g, '\n\n') // Remove triple newlines
            .replace(/\n\n•/g, '\n•') // Fix bullet points that have too many newlines
            .replace(/(?:I am|I'm) (?:thinking|analyzing|processing).*?\n/g, '') // Remove thinking statements
            .replace(/(?:Let me|I'll) (?:think|analyze|process).*?\n/g, '') // Remove thinking statements
            .replace(/\[thinking\].*?\[\/thinking\]/g, '') // Remove [thinking] tags
            .replace(/\[analyzing\].*?\[\/analyzing\]/g, '') // Remove [analyzing] tags
            .replace(/\[processing\].*?\[\/processing\]/g, '') // Remove [processing] tags
            .replace(/\[thought\].*?\[\/thought\]/g, '') // Remove [thought] tags
            .replace(/\[reasoning\].*?\[\/reasoning\]/g, '') // Remove [reasoning] tags
            .trim();
        // Return the answer and sources
        return {
            answer: formattedResponse,
            sources: similarDocs.map((doc) => ({
                content: doc.pageContent.substring(0, 200) + "...", // Short preview
                source: doc.metadata.source,
                publicUrl: doc.metadata.publicUrl || null,
            })),
            caseContext: {
                id: caseData.id,
                name: caseData.name,
                files: caseData.files || []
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
