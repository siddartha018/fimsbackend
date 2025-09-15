"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.upload = void 0;
exports.handleInvestigationUpload = handleInvestigationUpload;
const multer_1 = __importDefault(require("multer"));
const path_1 = __importDefault(require("path"));
const fs_1 = __importDefault(require("fs"));
const case_rag_1 = require("./case-rag");
const rag_1 = require("./rag");
const supabase_1 = require("./lib/supabase");
// Configure multer storage for temporary files
const storage = multer_1.default.diskStorage({
    destination: (req, file, cb) => {
        const tempDir = path_1.default.join(__dirname, '..', 'temp-uploads');
        if (!fs_1.default.existsSync(tempDir)) {
            fs_1.default.mkdirSync(tempDir, { recursive: true, mode: 0o777 });
        }
        cb(null, tempDir);
    },
    filename: (req, file, cb) => {
        const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
        cb(null, file.fieldname + '-' + uniqueSuffix + path_1.default.extname(file.originalname));
    }
});
// Configure file filter
const fileFilter = (req, file, cb) => {
    const allowedTypes = {
        documents: ['.pdf', '.doc', '.docx', '.txt'],
        audioFiles: ['.mp3', '.wav', '.m4a'],
        videoFiles: ['.mp4', '.mov', '.avi']
    };
    const ext = path_1.default.extname(file.originalname).toLowerCase();
    const fieldName = file.fieldname;
    if (allowedTypes[fieldName]?.includes(ext)) {
        cb(null, true);
    }
    else {
        cb(new Error(`Invalid file type for ${fieldName}. Allowed types: ${allowedTypes[fieldName]?.join(', ')}`));
    }
};
exports.upload = (0, multer_1.default)({
    storage,
    fileFilter,
    limits: {
        fileSize: 50 * 1024 * 1024, // 50MB limit
        files: 10 // Maximum number of files
    }
});
async function uploadToSupabase(file, caseId) {
    try {
        // Ensure file exists and is readable
        if (!fs_1.default.existsSync(file.path)) {
            throw new Error(`File not found: ${file.path}`);
        }
        // Read the file into a buffer
        const fileBuffer = await fs_1.default.promises.readFile(file.path);
        const filePath = `${caseId}/${file.filename}`;
        const { data, error } = await supabase_1.supabase.storage
            .from('casefiles')
            .upload(filePath, fileBuffer, {
            contentType: file.mimetype,
            upsert: true
        });
        if (error) {
            throw error;
        }
        // Get public URL
        const { data: { publicUrl } } = supabase_1.supabase.storage
            .from('casefiles')
            .getPublicUrl(filePath);
        // Don't delete the file here - let the caller handle cleanup
        return publicUrl;
    }
    catch (error) {
        console.error('Error uploading to Supabase:', error);
        throw error;
    }
}
async function handleInvestigationUpload(req, res) {
    try {
        const caseId = req.body.caseId;
        if (!caseId) {
            return res.status(400).json({ error: 'Case ID is required' });
        }
        // Get counts of uploaded files
        const fileCounts = {
            documents: req.files?.documents?.length || 0,
            audioFiles: req.files?.audioFiles?.length || 0,
            videoFiles: req.files?.videoFiles?.length || 0
        };
        // Process all uploaded files
        const allDocuments = [];
        const uploadedFiles = [];
        // Process documents
        if (req.files?.documents) {
            for (const file of req.files.documents) {
                try {
                    const docs = await (0, rag_1.loadPDF)(file.path);
                    const publicUrl = await uploadToSupabase(file, caseId);
                    // Add public URL to document metadata
                    docs.forEach(doc => {
                        doc.metadata.publicUrl = publicUrl;
                        doc.metadata.source = file.originalname;
                    });
                    allDocuments.push(...docs);
                    uploadedFiles.push({ name: file.originalname, url: publicUrl });
                }
                finally {
                    // Clean up temp file after processing
                    try {
                        await fs_1.default.promises.unlink(file.path);
                    }
                    catch (cleanupError) {
                        console.warn('Warning: Failed to clean up temp file:', cleanupError);
                    }
                }
            }
        }
        // Process audio files
        if (req.files?.audioFiles) {
            for (const file of req.files.audioFiles) {
                try {
                    const docs = await (0, rag_1.loadMediaFile)(file.path);
                    const publicUrl = await uploadToSupabase(file, caseId);
                    docs.forEach(doc => {
                        doc.metadata.publicUrl = publicUrl;
                        doc.metadata.source = file.originalname;
                    });
                    allDocuments.push(...docs);
                    uploadedFiles.push({ name: file.originalname, url: publicUrl });
                }
                finally {
                    // Clean up temp file after processing
                    try {
                        await fs_1.default.promises.unlink(file.path);
                    }
                    catch (cleanupError) {
                        console.warn('Warning: Failed to clean up temp file:', cleanupError);
                    }
                }
            }
        }
        // Process video files
        if (req.files?.videoFiles) {
            for (const file of req.files.videoFiles) {
                try {
                    const docs = await (0, rag_1.loadMediaFile)(file.path);
                    const publicUrl = await uploadToSupabase(file, caseId);
                    docs.forEach(doc => {
                        doc.metadata.publicUrl = publicUrl;
                        doc.metadata.source = file.originalname;
                    });
                    allDocuments.push(...docs);
                    uploadedFiles.push({ name: file.originalname, url: publicUrl });
                }
                finally {
                    // Clean up temp file after processing
                    try {
                        await fs_1.default.promises.unlink(file.path);
                    }
                    catch (cleanupError) {
                        console.warn('Warning: Failed to clean up temp file:', cleanupError);
                    }
                }
            }
        }
        // Update case-specific vector store
        await (0, case_rag_1.updateCaseVectorStore)(caseId, allDocuments);
        // Update case in Supabase with file information
        const { error: updateError } = await supabase_1.supabase
            .from('cases')
            .update({
            files: uploadedFiles,
            updated_at: new Date().toISOString()
        })
            .eq('id', caseId);
        if (updateError) {
            throw new Error(`Failed to update case with file information: ${updateError.message}`);
        }
        res.status(200).json({
            message: 'Files uploaded successfully',
            caseId,
            fileCounts,
            files: uploadedFiles
        });
    }
    catch (error) {
        console.error('Error handling investigation upload:', error);
        res.status(500).json({ error: 'Failed to process upload' });
    }
}
