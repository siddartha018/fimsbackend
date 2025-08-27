import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { updateCaseVectorStore } from './case-rag';
import { loadPDF, loadMediaFile } from './rag';
import { supabase } from './lib/supabase';

// Configure multer storage for temporary files
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const tempDir = path.join(__dirname, '..', 'temp-uploads');
    if (!fs.existsSync(tempDir)) {
      fs.mkdirSync(tempDir, { recursive: true, mode: 0o777 });
    }
    cb(null, tempDir);
  },
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    cb(null, file.fieldname + '-' + uniqueSuffix + path.extname(file.originalname));
  }
});

// Configure file filter
const fileFilter = (req: any, file: Express.Multer.File, cb: multer.FileFilterCallback) => {
  const allowedTypes = {
    documents: ['.pdf', '.doc', '.docx', '.txt'],
    audioFiles: ['.mp3', '.wav', '.m4a'],
    videoFiles: ['.mp4', '.mov', '.avi']
  };

  const ext = path.extname(file.originalname).toLowerCase();
  const fieldName = file.fieldname as keyof typeof allowedTypes;

  if (allowedTypes[fieldName]?.includes(ext)) {
    cb(null, true);
  } else {
    cb(new Error(`Invalid file type for ${fieldName}. Allowed types: ${allowedTypes[fieldName]?.join(', ')}`));
  }
};

export const upload = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: 50 * 1024 * 1024, // 50MB limit
    files: 10 // Maximum number of files
  }
});

async function uploadToSupabase(file: Express.Multer.File, caseId: string): Promise<string> {
  try {
    // Ensure file exists and is readable
    if (!fs.existsSync(file.path)) {
      throw new Error(`File not found: ${file.path}`);
    }

    // Read the file into a buffer
    const fileBuffer = await fs.promises.readFile(file.path);
    
    const filePath = `${caseId}/${file.filename}`;
    
    const { data, error } = await supabase.storage
      .from('casefiles')
      .upload(filePath, fileBuffer, {
        contentType: file.mimetype,
        upsert: true
      });

    if (error) {
      throw error;
    }

    // Get public URL
    const { data: { publicUrl } } = supabase.storage
      .from('casefiles')
      .getPublicUrl(filePath);

    // Don't delete the file here - let the caller handle cleanup
    return publicUrl;
  } catch (error) {
    console.error('Error uploading to Supabase:', error);
    throw error;
  }
}

export async function handleInvestigationUpload(req: any, res: any) {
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
          const docs = await loadPDF(file.path);
          const publicUrl = await uploadToSupabase(file, caseId);
          
          // Add public URL to document metadata
          docs.forEach(doc => {
            doc.metadata.publicUrl = publicUrl;
            doc.metadata.source = file.originalname;
          });
          allDocuments.push(...docs);
          uploadedFiles.push({ name: file.originalname, url: publicUrl });
        } finally {
          // Clean up temp file after processing
          try {
            await fs.promises.unlink(file.path);
          } catch (cleanupError) {
            console.warn('Warning: Failed to clean up temp file:', cleanupError);
          }
        }
      }
    }

    // Process audio files
    if (req.files?.audioFiles) {
      for (const file of req.files.audioFiles) {
        try {
          const docs = await loadMediaFile(file.path);
          const publicUrl = await uploadToSupabase(file, caseId);
          
          docs.forEach(doc => {
            doc.metadata.publicUrl = publicUrl;
            doc.metadata.source = file.originalname;
          });
          allDocuments.push(...docs);
          uploadedFiles.push({ name: file.originalname, url: publicUrl });
        } finally {
          // Clean up temp file after processing
          try {
            await fs.promises.unlink(file.path);
          } catch (cleanupError) {
            console.warn('Warning: Failed to clean up temp file:', cleanupError);
          }
        }
      }
    }

    // Process video files
    if (req.files?.videoFiles) {
      for (const file of req.files.videoFiles) {
        try {
          const docs = await loadMediaFile(file.path);
          const publicUrl = await uploadToSupabase(file, caseId);
          
          docs.forEach(doc => {
            doc.metadata.publicUrl = publicUrl;
            doc.metadata.source = file.originalname;
          });
          allDocuments.push(...docs);
          uploadedFiles.push({ name: file.originalname, url: publicUrl });
        } finally {
          // Clean up temp file after processing
          try {
            await fs.promises.unlink(file.path);
          } catch (cleanupError) {
            console.warn('Warning: Failed to clean up temp file:', cleanupError);
          }
        }
      }
    }

    // Update case-specific vector store
    await updateCaseVectorStore(caseId, allDocuments);

    // Update case in Supabase with file information
    const { error: updateError } = await supabase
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
  } catch (error) {
    console.error('Error handling investigation upload:', error);
    res.status(500).json({ error: 'Failed to process upload' });
  }
} 