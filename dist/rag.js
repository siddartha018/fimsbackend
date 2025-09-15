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
exports.loadMediaFile = loadMediaFile;
exports.loadPDF = loadPDF;
exports.updateVectorStoreWithNewFiles = updateVectorStoreWithNewFiles;
exports.queryDocuments = queryDocuments;
exports.queryDocumentsFullContext = queryDocumentsFullContext;
exports.initializeVectorStore = initializeVectorStore;
const dotenv_1 = __importDefault(require("dotenv"));
dotenv_1.default.config();
const groq_1 = require("@langchain/groq");
const openai_1 = require("@langchain/openai");
const faiss_1 = require("@langchain/community/vectorstores/faiss");
const text_splitter_1 = require("langchain/text_splitter");
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
const pdf_parse_1 = __importDefault(require("pdf-parse"));
const openai_2 = __importDefault(require("openai"));
const pdf_lib_1 = require("pdf-lib");
const child_process_1 = require("child_process");
const generative_ai_1 = require("@google/generative-ai");
// const model = new ChatGroq({
//   apiKey: process.env.GROQ_API_KEY,
//   temperature: 0.1,
//   stream: true,
//   modelName: "llama3-70b-8192"
// });
const embeddings = new openai_1.OpenAIEmbeddings({
    openAIApiKey: process.env.OPENAI_API_KEY,
});
const openai = new openai_2.default({
    apiKey: process.env.OPENAI_API_KEY
});
let vectorStore = null;
const VECTOR_STORE_PATH = path.join(__dirname, '..', 'vector-store');
const TRANSCRIPTIONS_DIR = path.join(__dirname, '..', 'transcriptions');
// Ensure transcriptions directory exists
if (!fs.existsSync(TRANSCRIPTIONS_DIR)) {
    fs.mkdirSync(TRANSCRIPTIONS_DIR, { recursive: true });
}
// Initialize Gemini API
const genAI = new generative_ai_1.GoogleGenerativeAI(process.env.GEMINI_API_KEY || '');
const geminiModel = genAI.getGenerativeModel({
    model: "gemini-2.0-flash",
    generationConfig: {
        maxOutputTokens: 2048,
    },
});
async function createTranscriptionPDF(text, sourcePath) {
    try {
        // Create a new PDF document
        const pdfDoc = await pdf_lib_1.PDFDocument.create();
        // Use Times-Roman font which has better Unicode support
        const font = await pdfDoc.embedFont(pdf_lib_1.StandardFonts.TimesRoman);
        // Add a new page
        let page = pdfDoc.addPage();
        const { width, height } = page.getSize();
        // Set margins
        const margin = 50;
        const textWidth = width - 2 * margin;
        // Pre-process text to handle special characters
        const sanitizedText = text
            .replace(/[\r\n]+/g, '\n') // Normalize line endings
            .replace(/[^\x20-\x7E\n]/g, '') // Remove non-printable characters except newlines
            .split('\n');
        // Start position
        let y = height - margin;
        const lineHeight = 14;
        let currentPage = page;
        // Process each line
        for (const paragraph of sanitizedText) {
            // Word wrap for long lines
            const words = paragraph.split(' ');
            let currentLine = '';
            for (const word of words) {
                const testLine = currentLine + (currentLine ? ' ' : '') + word;
                const testWidth = font.widthOfTextAtSize(testLine, 12);
                if (testWidth > textWidth) {
                    // Check if we need a new page
                    if (y < margin + lineHeight) {
                        currentPage = pdfDoc.addPage();
                        y = height - margin;
                    }
                    // Draw the current line
                    currentPage.drawText(currentLine, {
                        x: margin,
                        y,
                        size: 12,
                        font,
                        color: (0, pdf_lib_1.rgb)(0, 0, 0),
                    });
                    y -= lineHeight;
                    currentLine = word;
                }
                else {
                    currentLine = testLine;
                }
            }
            // Draw remaining text
            if (currentLine) {
                // Check if we need a new page
                if (y < margin + lineHeight) {
                    currentPage = pdfDoc.addPage();
                    y = height - margin;
                }
                currentPage.drawText(currentLine, {
                    x: margin,
                    y,
                    size: 12,
                    font,
                    color: (0, pdf_lib_1.rgb)(0, 0, 0),
                });
                y -= lineHeight * 1.5; // Add extra space after paragraphs
            }
        }
        // Generate filename based on source file
        const sourceName = path.basename(sourcePath, path.extname(sourcePath));
        const timestamp = new Date().getTime();
        const pdfPath = path.join(TRANSCRIPTIONS_DIR, `${sourceName}_transcript_${timestamp}.pdf`);
        // Save the PDF
        const pdfBytes = await pdfDoc.save();
        fs.writeFileSync(pdfPath, pdfBytes);
        return pdfPath;
    }
    catch (error) {
        console.error('Error creating transcription PDF:', error);
        throw error;
    }
}
async function transcribeAudio(audioPath) {
    try {
        console.log(`Transcribing audio: ${audioPath}`);
        // Transcribe the audio file
        const transcription = await openai.audio.transcriptions.create({
            file: fs.createReadStream(audioPath),
            model: "whisper-1",
        });
        // Create a PDF from the transcription
        const pdfPath = await createTranscriptionPDF(transcription.text, audioPath);
        // Instead of loading the PDF, create a document directly from the transcription
        const doc = {
            pageContent: transcription.text,
            metadata: {
                source: pdfPath,
                originalSource: audioPath,
                sourceType: 'audio',
                transcription: transcription.text
            }
        };
        return [doc];
    }
    catch (error) {
        console.error(`Error transcribing audio ${audioPath}:`, error);
        return [];
    }
}
async function verifyFFmpeg() {
    // Check common ffmpeg paths for Windows
    const possiblePaths = [
        'ffmpeg',
        'C:\\ffmpeg\\bin\\ffmpeg.exe',
        'C:\\Program Files\\ffmpeg\\bin\\ffmpeg.exe',
        'C:\\Program Files (x86)\\ffmpeg\\bin\\ffmpeg.exe',
        process.env.FFMPEG_PATH // Allow custom path from environment variable
    ].filter((path) => !!path); // Type guard to ensure non-null strings
    for (const ffmpegPath of possiblePaths) {
        try {
            await new Promise((resolve, reject) => {
                (0, child_process_1.exec)(`"${ffmpegPath}" -version`, (error) => {
                    if (error)
                        reject(error);
                    else
                        resolve(ffmpegPath);
                });
            });
            return ffmpegPath;
        }
        catch (err) {
            continue; // Try next path if current one fails
        }
    }
    throw new Error('FFmpeg not found. Please install FFmpeg and add it to your PATH, or set FFMPEG_PATH environment variable.\n' +
        'Download FFmpeg from: https://ffmpeg.org/download.html');
}
async function transcribeVideoWithGemini(videoPath) {
    try {
        // Read the video file as bytes
        const videoBytes = fs.readFileSync(videoPath);
        // Convert video bytes to base64
        const videoBase64 = videoBytes.toString('base64');
        // Create Gemini-compatible video part with proper MIME type
        const videoPart = {
            inlineData: {
                data: videoBase64,
                mimeType: `video/${path.extname(videoPath).slice(1).toLowerCase()}` // e.g., "video/mp4"
            }
        };
        // Generate content from video with specific task instruction
        const prompt = "Please provide a detailed transcription of this video. Include any spoken dialogue, important actions, and key events in chronological order.";
        const result = await geminiModel.generateContent([
            prompt,
            videoPart
        ]);
        const response = await result.response;
        const text = response.text();
        if (!text) {
            throw new Error('No transcription generated from the video');
        }
        console.log('Successfully generated transcription');
        return text;
    }
    catch (error) {
        console.error('Error transcribing video with Gemini:', error);
        if (error instanceof Error && error.message.includes('404')) {
            throw new Error('Video transcription failed. Please ensure the video format is supported (MP4, WebM) and file size is within limits.');
        }
        throw error;
    }
}
async function extractVideoText(videoPath) {
    try {
        console.log(`Processing video: ${videoPath}`);
        // Get video transcription using Gemini
        const transcription = await transcribeVideoWithGemini(videoPath);
        console.log('Transcription received from Gemini');
        // Create a PDF from the transcription
        const pdfPath = await createTranscriptionPDF(transcription, videoPath);
        // Create a document with the transcription and metadata
        const doc = {
            pageContent: transcription,
            metadata: {
                source: pdfPath,
                originalSource: videoPath,
                sourceType: 'video',
                videoFormat: path.extname(videoPath).slice(1), // Remove the dot from extension
                transcription: transcription,
                timestamp: new Date().toISOString(),
                transcriptionMethod: 'gemini'
            }
        };
        return [doc];
    }
    catch (error) {
        console.error(`Error processing video ${videoPath}:`, error);
        return [];
    }
}
async function loadMediaFile(filePath) {
    const ext = path.extname(filePath).toLowerCase();
    if (['.mp3', '.wav', '.m4a'].includes(ext)) {
        return transcribeAudio(filePath);
    }
    else if (['.mp4', '.mov', '.avi'].includes(ext)) {
        return extractVideoText(filePath);
    }
    return [];
}
async function loadPDF(filePath) {
    try {
        const dataBuffer = fs.readFileSync(filePath);
        const pdfData = await (0, pdf_parse_1.default)(dataBuffer);
        const splitter = new text_splitter_1.RecursiveCharacterTextSplitter({
            chunkSize: 1000,
            chunkOverlap: 200,
        });
        const docs = await splitter.createDocuments([pdfData.text], [{ source: filePath }]);
        return docs;
    }
    catch (error) {
        console.error(`Error loading PDF ${filePath}:`, error);
        return [];
    }
}
async function copyPDFsToPublic() {
    const sourceDirs = [
        path.join(__dirname, "..", "us_census"),
        path.join(__dirname, "..", "uploads")
    ];
    const targetDir = path.join(__dirname, "..", "public", "pdfs");
    try {
        // Create the target directory if it doesn't exist
        if (!fs.existsSync(targetDir)) {
            fs.mkdirSync(targetDir, { recursive: true });
        }
        // Process each source directory
        for (const sourceDir of sourceDirs) {
            if (!fs.existsSync(sourceDir)) {
                console.log(`Source directory ${sourceDir} does not exist, skipping...`);
                continue;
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
                        console.log(`Copied ${file} to public directory`);
                    }
                }
            }
        }
    }
    catch (error) {
        console.error('Error copying PDFs to public:', error);
    }
}
async function loadPDFsFromDirectory(directory) {
    const documents = [];
    if (!fs.existsSync(directory)) {
        console.log(`Directory ${directory} does not exist, skipping...`);
        return documents;
    }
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
    return documents;
}
async function updateVectorStoreWithNewFiles(caseName) {
    try {
        const caseDir = path.join(__dirname, '..', 'uploads', caseName);
        if (!fs.existsSync(caseDir)) {
            throw new Error(`Case directory ${caseName} does not exist`);
        }
        const documents = [];
        const files = fs.readdirSync(caseDir);
        for (const file of files) {
            const filePath = path.join(caseDir, file);
            const docs = await loadMediaFile(filePath);
            docs.forEach(doc => {
                doc.metadata.caseName = caseName;
                doc.metadata.publicUrl = `${caseName}/${file}`;
            });
            documents.push(...docs);
        }
        if (documents.length === 0) {
            console.log('No new documents to add to vector store');
            return;
        }
        const textSplitter = new text_splitter_1.RecursiveCharacterTextSplitter({
            chunkSize: 10000,
            chunkOverlap: 200,
        });
        const splitDocs = await textSplitter.splitDocuments(documents);
        if (!vectorStore) {
            // Initialize new vector store if it doesn't exist
            vectorStore = await faiss_1.FaissStore.fromDocuments(splitDocs, embeddings);
        }
        else {
            // Add new documents to existing vector store
            await vectorStore.addDocuments(splitDocs);
        }
        // Save the updated vector store
        await vectorStore.save(VECTOR_STORE_PATH);
        console.log(`Vector store updated with ${documents.length} new documents from case ${caseName}`);
    }
    catch (error) {
        console.error('Error updating vector store:', error);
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
        const prompt = `Based on the provided context, generate a comprehensive response in the following format:

1. Document Summary:
   - [Provide a concise summary of the key points]

2. Key Conclusions:
   - [List main conclusions in bullet points]

3. Logical Reasoning:
   - [Present the logical flow of analysis in bullet points]

Context:
${contextText}

Question: ${question}

Please ensure the response is formatted in A4 size with Arial font, and maintain a professional tone throughout.`;
        console.log('Sending prompt to model...');
        // Configure model with DeepSeek
        const configuredModel = new groq_1.ChatGroq({
            apiKey: process.env.GROQ_API_KEY,
            temperature: 0.1,
            stream: false,
            modelName: "llama3-8b-8192"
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
        // Format the response with proper styling
        const formattedResponse = responseText
            .replace(/<style>[\s\S]*?<\/style>/g, '') // Remove style tags
            .replace(/<think>[\s\S]*?<\/think>/g, '') // Remove think tags
            .replace(/\*\*/g, '') // Remove double stars
            .replace(/\*/g, '') // Remove single stars
            .replace(/\n\s*-\s*/g, '\n\n• ') // Convert dashes to bullet points with double newline
            .replace(/\n\s*•\s*/g, '\n\n• ') // Ensure consistent bullet point spacing with double newline
            .replace(/\n\n\n/g, '\n\n') // Remove triple newlines
            .replace(/\n\n•/g, '\n•'); // Fix bullet points that have too many newlines
        console.log('Response text length:', formattedResponse.length);
        // Add sources section to the end of the response
        let sourcesSection = "\n\nSources:\n";
        sources.slice(0, 5).forEach((src, idx) => {
            if (src.publicUrl) {
                sourcesSection += `${idx + 1}. ${src.source} (URL: ${src.publicUrl})\n`;
            }
            else {
                sourcesSection += `${idx + 1}. ${src.source}\n`;
            }
        });
        // Return both the answer and the sources
        return {
            answer: formattedResponse + sourcesSection,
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
async function* queryDocumentsFullContext(question) {
    if (!vectorStore) {
        throw new Error("Vector store not initialized");
    }
    try {
        // Get top 5 relevant documents from the vector store instead of all documents
        const relevantDocs = await vectorStore.similaritySearch(question, 2);
        if (!relevantDocs || relevantDocs.length === 0) {
            yield { type: "done", answer: "No documents found in the knowledge base.", sources: [] };
            return;
        }
        const SUPABASE_URL = process.env.SUPABASE_URL || '';
        const sources = relevantDocs.map(doc => {
            let sourceName = "Unknown";
            let publicUrl = null;
            if (doc.metadata.source) {
                sourceName = path.basename(doc.metadata.source);
                if (doc.metadata.publicUrl) {
                    // Only use as storage path if it looks like caseId/filename
                    if (/^[^/]+\/.+/.test(doc.metadata.publicUrl)) {
                        publicUrl = `${SUPABASE_URL}/storage/v1/object/public/casefiles/${doc.metadata.publicUrl}`;
                    }
                    else if (doc.metadata.publicUrl.startsWith('http')) {
                        publicUrl = doc.metadata.publicUrl;
                    }
                }
            }
            else if (doc.metadata.originalSource) {
                sourceName = path.basename(doc.metadata.originalSource);
            }
            return {
                content: doc.pageContent.substring(0, 200) + "...",
                source: sourceName,
                publicUrl: publicUrl
            };
        });
        const contextText = relevantDocs.map(doc => doc.pageContent).join("\n\n");
        // Use the same prompt and logic as in case-chat for 'create document'
        const exampleOutput = `# RECOMMENDATION FOR IMPROVING RUNWAY SAFETY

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
- Improving runway safety at XYZ Airport requires immediate action on markings, lighting, and training.`;
        const serviceWritingPrompt = `
${exampleOutput}

---
You are an AI staff officer. Draft a formal staff document for the following case, strictly following the structure and requirements below.

Case Name: ${question}
Case Description: ${question}

Relevant Context from Documents:
${contextText}

Instructions:
- You must output every heading and subheading below, even if you have no data for that section. If you have no data, write "No data" under that heading.
- Do not merge or combine sections. Each heading and subheading must appear exactly as shown, in the order given, and must be visually distinct.
- Use markdown formatting for headings and subheadings (e.g., #, ##, ###, - **Subheading:**).
- If you skip any section, your response will be considered incomplete.
- Use a professional, official tone suitable for military/government correspondence.
- Do NOT include a table of contents.
- Be thorough and detailed; provide a comprehensive document.
- All section headings and subheadings (including Aim, Assumptions, Background, etc.) must be bolded in the markdown output.

Document Structure (use these headings exactly):

# [CENTERED TITLE: e.g., 'RECOMMENDATION FOR ...']

## **Introduction**
- **Aim:** [State the aim clearly]
- **Assumptions:** [List any assumptions]
- **Background:** [Provide background information]

## **Main Body**
### **Factors**
- [List and analyze all relevant factors]

### **Analysis**
- **Facts:** [Distinguish facts from assumptions]
- **Assumptions:** [List assumptions]
- **Courses of Action:** [Develop and compare possible courses of action]

### **Recommendation**
- [Recommend a clear line of action]

## **Conclusion**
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
        // --- Use Groq with deepseek-r1-distill-llama-70b and streaming ---
        const model = new groq_1.ChatGroq({
            apiKey: process.env.GROQ_API_KEY,
            temperature: 0.1,
            stream: true,
            // modelName: "deepseek-llm-67b-chat"
            modelName: "deepseek-r1-distill-llama-70b" // Use this if available in Groq
        });
        const prompt = serviceWritingPrompt;
        let answer = "";
        let think = "";
        // Streaming response
        for await (const chunk of await model.stream(prompt)) {
            if (chunk.content) {
                answer += chunk.content;
                yield { type: "answer", content: chunk.content };
            }
            // DeepSeek via Groq may return 'tool_call_chunks' for thinking steps
            if (chunk.tool_call_chunks) {
                for (const t of chunk.tool_call_chunks) {
                    // Safely stringify the tool call chunk for 'thinking' output
                    const thinkStr = JSON.stringify(t);
                    think += thinkStr;
                    yield { type: "think", content: thinkStr };
                }
            }
            // Do not access non-existent properties like 'function_call' or 'system'
        }
        // Add sources section to the end of the response
        let sourcesSection = "\n\nSources:\n";
        sources.slice(0, 5).forEach((src, idx) => {
            if (src.publicUrl) {
                sourcesSection += `${idx + 1}. ${src.source} (URL: ${src.publicUrl})\n`;
            }
            else {
                sourcesSection += `${idx + 1}. ${src.source}\n`;
            }
        });
        yield { type: "done", answer: answer + sourcesSection, think, sources };
    }
    catch (error) {
        console.error("Error in queryDocumentsFullContext:", error);
        if (error instanceof Error) {
            yield { type: "done", answer: error.message, sources: [] };
            return;
        }
        yield { type: "done", answer: "An unexpected error occurred. Please try again.", sources: [] };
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
        // Load PDFs from both directories
        const directories = [
            path.join(__dirname, "..", "us_census"),
            path.join(__dirname, "..", "uploads")
        ];
        for (const directory of directories) {
            const docs = await loadPDFsFromDirectory(directory);
            documents.push(...docs);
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
        console.log('Vector store initialized successfully with', documents.length, 'documents');
    }
    catch (error) {
        console.error('Error initializing vector store:', error);
        throw error;
    }
}
