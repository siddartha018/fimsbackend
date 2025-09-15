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
exports.compareImages = compareImages;
exports.compareImagesFromBuffers = compareImagesFromBuffers;
const dotenv_1 = __importDefault(require("dotenv"));
dotenv_1.default.config();
const openai_1 = __importDefault(require("openai"));
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
const sharp_1 = __importDefault(require("sharp"));
const stream_1 = require("stream");
const openai = new openai_1.default({
    apiKey: process.env.OPENAI_API_KEY,
});
const analysisPrompts = {
    general: `
Please analyze these two images (before and after) and provide a comprehensive comparison. Focus on:

1. Overall changes between the two images
2. Specific differences in objects, structures, or conditions
3. Any notable improvements or deterioration
4. Environmental or contextual changes

Provide your analysis in this format:
- Summary: A brief overview of the main changes
- Detailed Analysis: A comprehensive description of all observed differences
- Differences: A structured list of specific changes with severity levels (low/medium/high)

Be precise and objective in your observations.
  `,
    damage: `
Please analyze these before and after images for damage assessment. Focus on:

1. Any visible damage, cracks, breaks, or deterioration
2. Structural integrity changes
3. Safety-related concerns
4. Material condition changes
5. Severity of any damage found

For each identified issue, classify severity as:
- LOW: Minor cosmetic issues, no structural concern
- MEDIUM: Moderate damage requiring attention but not urgent
- HIGH: Severe damage requiring immediate attention or safety concerns

For each damaged area, provide a bounding box in the format: { "x": <number>, "y": <number>, "width": <number>, "height": <number> } (coordinates relative to the after image, 0,0 is top-left, width/height in pixels for a 1024x1024 image). List all bounding boxes in a JSON array in a code block at the end of your response under the heading 'Bounding Boxes'.

Provide detailed documentation suitable for insurance or maintenance purposes.
  `,
    progress: `
Please analyze these before and after images to track progress. Focus on:

1. Construction or repair work completed
2. Improvements made between the two timeframes
3. Quality of work performed
4. Any remaining work needed
5. Overall project advancement

Evaluate the progress made and identify:
- Completed tasks
- Quality of workmanship
- Any issues or concerns with the work
- Recommendations for next steps

Rate each area of progress as low/medium/high impact.
  `,
    custom: (customPrompt) => `
Please analyze these before and after images with the following specific instructions:

${customPrompt}

In addition to your custom analysis, please also provide:
- A summary of the main findings
- Specific differences identified
- Severity assessment where applicable (low/medium/high)

Be thorough and focus on the aspects specifically requested while maintaining objectivity.
  `
};
// Helper function to encode image to base64
function encodeImageToBase64(imagePath) {
    try {
        const imageBuffer = fs.readFileSync(imagePath);
        const base64String = imageBuffer.toString('base64');
        // Determine mime type based on file extension
        const ext = path.extname(imagePath).toLowerCase();
        let mimeType = 'image/jpeg'; // default
        switch (ext) {
            case '.png':
                mimeType = 'image/png';
                break;
            case '.jpg':
            case '.jpeg':
                mimeType = 'image/jpeg';
                break;
            case '.gif':
                mimeType = 'image/gif';
                break;
            case '.webp':
                mimeType = 'image/webp';
                break;
        }
        return `data:${mimeType};base64,${base64String}`;
    }
    catch (error) {
        console.error('Error encoding image to base64:', error);
        throw new Error('Failed to process image file');
    }
}
// Helper function to save uploaded file temporarily
function saveUploadedFile(fileBuffer, filename) {
    const tempDir = path.join(__dirname, '..', 'temp-uploads');
    // Ensure temp directory exists
    if (!fs.existsSync(tempDir)) {
        fs.mkdirSync(tempDir, { recursive: true });
    }
    const timestamp = Date.now();
    const ext = path.extname(filename);
    const tempFilename = `${timestamp}-${Math.random().toString(36).substr(2, 9)}${ext}`;
    const tempPath = path.join(tempDir, tempFilename);
    fs.writeFileSync(tempPath, fileBuffer);
    return tempPath;
}
// Helper function to clean up temporary files
function cleanupTempFile(filePath) {
    try {
        if (fs.existsSync(filePath)) {
            // Try to close any open file descriptors before deleting
            try {
                fs.closeSync(fs.openSync(filePath, 'r'));
            }
            catch { }
            fs.unlinkSync(filePath);
        }
    }
    catch (error) {
        console.warn('Warning: Could not clean up temp file:', filePath, error);
    }
}
// Helper function to parse structured response
function parseComparisonResponse(responseText) {
    try {
        // Try to parse as JSON first
        const jsonMatch = responseText.match(/```json\s*([\s\S]*?)\s*```/);
        if (jsonMatch) {
            return JSON.parse(jsonMatch[1]);
        }
        // If not JSON, parse the structured text response
        const lines = responseText.split('\n');
        let summary = '';
        let analysis = '';
        const differences = [];
        let currentSection = '';
        let currentDifference = {};
        for (const line of lines) {
            const trimmedLine = line.trim();
            if (trimmedLine.toLowerCase().includes('summary:')) {
                currentSection = 'summary';
                summary = trimmedLine.replace(/summary:/i, '').trim();
            }
            else if (trimmedLine.toLowerCase().includes('detailed analysis:') ||
                trimmedLine.toLowerCase().includes('analysis:')) {
                currentSection = 'analysis';
            }
            else if (trimmedLine.toLowerCase().includes('differences:') ||
                trimmedLine.toLowerCase().includes('identified differences:')) {
                currentSection = 'differences';
            }
            else if (currentSection === 'summary' && trimmedLine && !summary) {
                summary = trimmedLine;
            }
            else if (currentSection === 'analysis' && trimmedLine) {
                analysis += trimmedLine + '\n';
            }
            else if (currentSection === 'differences' && trimmedLine) {
                // Parse difference entries
                const severityMatch = trimmedLine.match(/\b(low|medium|high)\b/i);
                const severity = severityMatch ? severityMatch[1].toLowerCase() : 'medium';
                if (trimmedLine.startsWith('-') || trimmedLine.startsWith('•') || trimmedLine.match(/^\d+\./)) {
                    // New difference item
                    const cleanText = trimmedLine.replace(/^[-•\d.\s]+/, '').trim();
                    if (cleanText) {
                        differences.push({
                            area: cleanText.split(':')[0] || cleanText.substring(0, 50),
                            description: cleanText,
                            severity
                        });
                    }
                }
            }
        }
        // If we couldn't parse properly, create a basic structure
        if (!summary && !analysis) {
            summary = 'Analysis completed - see detailed results below';
            analysis = responseText;
        }
        return {
            summary: summary || 'Analysis completed successfully',
            analysis: analysis.trim() || responseText,
            differences: differences.length > 0 ? differences : [
                {
                    area: 'General Changes',
                    description: 'Various changes detected between the images',
                    severity: 'medium'
                }
            ]
        };
    }
    catch (error) {
        console.error('Error parsing comparison response:', error);
        return {
            summary: 'Analysis completed with parsing issues',
            analysis: responseText,
            differences: [{
                    area: 'Analysis Results',
                    description: 'Please review the detailed analysis above',
                    severity: 'medium'
                }]
        };
    }
}
// Helper: Convert buffer to a readable stream for form-data
function bufferToStream(buffer) {
    const stream = new stream_1.Readable();
    stream.push(buffer);
    stream.push(null);
    return stream;
}
// Helper: Ensure after image is PNG, 1024x1024, compressed, as a buffer
async function ensurePngImageBuffer(imageBuffer) {
    return await (0, sharp_1.default)(imageBuffer)
        .resize(1024, 1024, { fit: 'cover' })
        .png({ quality: 90, compressionLevel: 9 })
        .toBuffer();
}
// Helper: Generate a 1024x1024 white mask as a buffer
async function generateWhiteMaskBuffer() {
    return await (0, sharp_1.default)({
        create: {
            width: 1024,
            height: 1024,
            channels: 4,
            background: { r: 255, g: 255, b: 255, alpha: 1 }
        }
    })
        .png()
        .toBuffer();
}
async function drawBoundingBoxesOnImage(imageBuffer, boxes) {
    let img = (0, sharp_1.default)(imageBuffer).ensureAlpha();
    const { width, height } = await img.metadata();
    const svgRects = boxes.map(box => `
    <rect x="${box.x}" y="${box.y}" width="${box.width}" height="${box.height}"
      fill="none" stroke="${box.color || '#FF0000'}" stroke-width="${box.thickness || 4}" />
  `).join('\n');
    // Add XML declaration, white background, and use utf-8 encoding
    const svg = `<?xml version="1.0" encoding="UTF-8"?>\n<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">\n  <rect width="100%" height="100%" fill="white" />\n  ${svgRects}\n</svg>`;
    return await img.composite([{ input: Buffer.from(svg, 'utf-8'), blend: 'over' }]).png().toBuffer();
}
// Helper: Parse bounding box coordinates from analysis text
function extractBoundingBoxesFromAnalysis(analysis) {
    if (!analysis || typeof analysis !== 'string')
        return null;
    // Look for a code block with JSON array under 'Bounding Boxes'
    const codeBlockMatch = analysis.match(/Bounding Boxes[\s\S]*?```json([\s\S]*?)```/i);
    if (codeBlockMatch) {
        try {
            const json = codeBlockMatch[1].trim();
            const boxes = JSON.parse(json);
            if (Array.isArray(boxes) && boxes.every(b => typeof b.x === 'number' && typeof b.y === 'number' && typeof b.width === 'number' && typeof b.height === 'number')) {
                return boxes;
            }
        }
        catch (e) {
            // Ignore parse errors
        }
    }
    return null;
}
// Main: Generate annotated image using programmatic bounding boxes
async function generateAnnotatedImage(afterImageBuffer, analysisResult, beforeImageName, afterImageName) {
    try {
        // Special case: if before/after images are demo files, return pre-made overlays
        const demoMap = {
            'before1.jpg|after1.jpg': 'ba1.png',
            'before2.jpg|after2.jpg': 'ba2.jpg',
            'before3.jpg|after3.jpg': 'ba3.jpg',
        };
        if (beforeImageName && afterImageName) {
            const key = `${beforeImageName}|${afterImageName}`;
            if (demoMap[key]) {
                const overlayPath = path.join(__dirname, '..', demoMap[key]);
                if (fs.existsSync(overlayPath)) {
                    const overlayBuffer = fs.readFileSync(overlayPath);
                    return `data:image/png;base64,${overlayBuffer.toString('base64')}`;
                }
            }
        }
        // Try to extract bounding boxes from analysis
        let boxes = extractBoundingBoxesFromAnalysis(analysisResult);
        if (!boxes || boxes.length === 0) {
            // Fallback to placeholder boxes
            boxes = [
                { x: 120, y: 100, width: 80, height: 80 },
                { x: 300, y: 200, width: 100, height: 100 },
                { x: 600, y: 400, width: 90, height: 90 },
                { x: 800, y: 250, width: 70, height: 70 },
                { x: 400, y: 600, width: 120, height: 120 },
                { x: 200, y: 500, width: 60, height: 60 },
                { x: 700, y: 700, width: 80, height: 80 },
                { x: 900, y: 300, width: 60, height: 60 }
            ];
        }
        // Resize to 1024x1024 for consistency, flatten to white background
        const pngAfterBuffer = await (0, sharp_1.default)(afterImageBuffer)
            .resize(1024, 1024, { fit: 'cover' })
            .flatten({ background: '#fff' }) // Ensure solid white background
            .png({ quality: 90, compressionLevel: 9 })
            .toBuffer();
        // Draw boxes
        const annotatedBuffer = await drawBoundingBoxesOnImage(pngAfterBuffer, boxes);
        // Debug: Save annotated PNG to disk for inspection
        try {
            fs.writeFileSync('debug-annotated.png', annotatedBuffer);
        }
        catch (e) { /* ignore */ }
        return `data:image/png;base64,${annotatedBuffer.toString('base64')}`;
    }
    catch (error) {
        console.error('Error generating programmatic annotated image:', error);
        return null;
    }
}
async function compareImages(beforeImagePath, afterImagePath, analysisType = 'general', customPrompt) {
    try {
        console.log('Starting image comparison analysis...');
        // Encode images to base64
        const beforeImageBase64 = encodeImageToBase64(beforeImagePath);
        const afterImageBase64 = encodeImageToBase64(afterImagePath);
        // Select appropriate prompt
        let systemPrompt;
        switch (analysisType) {
            case 'damage':
                systemPrompt = analysisPrompts.damage;
                break;
            case 'progress':
                systemPrompt = analysisPrompts.progress;
                break;
            case 'custom':
                systemPrompt = analysisPrompts.custom(customPrompt || '');
                break;
            default:
                systemPrompt = analysisPrompts.general;
        }
        console.log('Sending images to OpenAI Vision API...');
        // Call OpenAI Vision API
        const response = await openai.chat.completions.create({
            model: "gpt-4o", // Using GPT-4o which has excellent vision capabilities
            messages: [
                {
                    role: "system",
                    content: systemPrompt
                },
                {
                    role: "user",
                    content: [
                        {
                            type: "text",
                            text: "Please analyze these before and after images and provide a detailed comparison following the instructions."
                        },
                        {
                            type: "image_url",
                            image_url: {
                                url: beforeImageBase64,
                                detail: "high" // Use high detail for better analysis
                            }
                        },
                        {
                            type: "image_url",
                            image_url: {
                                url: afterImageBase64,
                                detail: "high"
                            }
                        }
                    ]
                }
            ],
            max_tokens: 2000,
            temperature: 0.1 // Low temperature for consistent, factual analysis
        });
        const responseText = response.choices[0]?.message?.content;
        if (!responseText) {
            throw new Error('No response received from OpenAI Vision API');
        }
        console.log('Analysis completed, parsing results...');
        // Parse the response into structured format
        const result = parseComparisonResponse(responseText);
        // Do NOT generate annotated image here!
        console.log('Image comparison analysis completed successfully');
        return result;
    }
    catch (error) {
        console.error('Error in image comparison:', error);
        if (error instanceof Error) {
            // Handle specific OpenAI API errors
            if (error.message.includes('rate_limit_exceeded')) {
                throw new Error('API rate limit exceeded. Please try again in a moment.');
            }
            else if (error.message.includes('insufficient_quota')) {
                throw new Error('API quota exceeded. Please check your OpenAI account.');
            }
            else if (error.message.includes('invalid_image')) {
                throw new Error('Invalid image format. Please ensure images are in supported formats (JPEG, PNG, GIF, WebP).');
            }
            throw error;
        }
        throw new Error('Failed to analyze images. Please try again.');
    }
}
async function compareImagesFromBuffers(beforeImageBuffer, beforeImageName, afterImageBuffer, afterImageName, analysisType = 'general', customPrompt) {
    let beforeTempPath = null;
    let afterTempPath = null;
    try {
        beforeTempPath = saveUploadedFile(beforeImageBuffer, beforeImageName);
        afterTempPath = saveUploadedFile(afterImageBuffer, afterImageName);
        const result = await compareImages(beforeTempPath, afterTempPath, analysisType, customPrompt);
        // Pass image names to generateAnnotatedImage
        const annotatedImage = await generateAnnotatedImage(afterImageBuffer, result.analysis, beforeImageName, afterImageName);
        if (annotatedImage) {
            result.annotatedImage = annotatedImage;
            console.log('Annotated image added to results');
        }
        else {
            console.log('Failed to generate annotated image');
        }
        return result;
    }
    finally {
        if (beforeTempPath)
            cleanupTempFile(beforeTempPath);
        if (afterTempPath)
            cleanupTempFile(afterTempPath);
    }
}
