## FIMS Backend API

Base URL: `https://fimsbackend.vercel.app`

All responses are JSON unless otherwise noted. CORS is enabled for common origins.

### Health Check
- Method: GET
- Path: `/health`
- Example:
```bash
curl -s https://fimsbackend.vercel.app/health
```

### General RAG Query
- Method: POST
- Path: `/api/query`
- Body: `{ "question": string }`
- Example:
```bash
curl -s -X POST \
  -H "Content-Type: application/json" \
  -d '{"question":"What is VT-AHB?"}' \
  https://fimsbackend.vercel.app/api/query
```

### Full-Context Document (RAG)
- Method: POST
- Path: `/api/full-context-document`
- Body: `{ "question": string }`
- Example:
```bash
curl -s -X POST \
  -H "Content-Type: application/json" \
  -d '{"question":"Create a safety summary for VT-AHB"}' \
  https://fimsbackend.vercel.app/api/full-context-document
```

### Case-Specific Query
- Method: POST
- Path: `/api/case-query`
- Body: `{ "question": string, "caseId": string }`
- Example:
```bash
curl -s -X POST \
  -H "Content-Type: application/json" \
  -d '{"question":"Summarize evidence", "caseId":"<CASE_ID>"}' \
  https://fimsbackend.vercel.app/api/case-query
```

### Investigation Upload
Uploads documents, audio, and video for a new investigation.
- Method: POST
- Path: `/api/investigation`
- Multipart form fields:
  - `caseId`: string (ID created on the client or DB)
  - `documents`: multiple files (PDF, DOC, DOCX)
  - `audioFiles`: multiple files (MP3, WAV, M4A)
  - `videoFiles`: multiple files (MP4, MOV, AVI)
- Example (replace paths with actual files on your machine):
```bash
curl -s -X POST \
  -F caseId=12345 \
  -F documents=@/path/to/report.pdf \
  -F audioFiles=@/path/to/recording.mp3 \
  -F videoFiles=@/path/to/video.mp4 \
  https://fimsbackend.vercel.app/api/investigation
```

### Streaming Chat with Reasoning (NDJSON)
Streams incremental tokens including optional "think" traces.
- Method: POST
- Path: `/api/stream-chat-think`
- Body: `{ "question": string }`
- Notes: Response is newline-delimited JSON (NDJSON) with chunk objects like `{ type: 'answer' | 'think' | 'done' | 'error', content?: string, sources?: any[] }`.
- Example (show streamed output):
```bash
curl -N -s -X POST \
  -H "Content-Type: application/json" \
  -d '{"question":"Generate an overview of incident VT-AHB"}' \
  https://fimsbackend.vercel.app/api/stream-chat-think
```

### Image Comparison (Vision)
Compares two images and returns differences plus optional annotated insights.
- Method: POST
- Path: `/api/compare-images`
- Multipart form fields:
  - `beforeImage`: file (required)
  - `afterImage`: file (required)
  - `analysisType`: optional enum `general | damage | progress | custom`
  - `customPrompt`: optional string (used when `analysisType=custom`)
- Example:
```bash
curl -s -X POST \
  -F beforeImage=@/path/to/before.png \
  -F afterImage=@/path/to/after.png \
  -F analysisType=general \
  https://fimsbackend.vercel.app/api/compare-images
```

### Static Files
- Public PDFs: `GET /pdfs/<filename>`
- Uploaded files: `GET /uploads/<filename>`

Examples:
```bash
curl -I https://fimsbackend.vercel.app/pdfs/sample.pdf
curl -I https://fimsbackend.vercel.app/uploads/example.pdf
```

### Notes
- If the service is still initializing, requests may return `503 { "error": "Service initializing" }`. Retry after a short delay.
- All POST endpoints require `Content-Type: application/json` except multipart upload endpoints which require `multipart/form-data`.


