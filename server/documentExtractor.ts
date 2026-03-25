/**
 * Document text extraction module.
 * Extracts text content from PDF, DOCX, and TXT files
 * for use as report templates/models.
 */

import { PDFParse } from "pdf-parse";
import mammoth from "mammoth";

export interface ExtractedDocument {
  text: string;
  metadata: {
    filename: string;
    mimeType: string;
    pageCount?: number;
    wordCount: number;
    extractedAt: string;
  };
  sections: DocumentSection[];
}

export interface DocumentSection {
  title: string;
  content: string;
  level: number;
}

/**
 * Extract text from a buffer based on MIME type
 */
export async function extractTextFromDocument(
  buffer: Buffer,
  filename: string,
  mimeType: string
): Promise<ExtractedDocument> {
  let text = "";
  let pageCount: number | undefined;

  if (mimeType === "application/pdf" || filename.toLowerCase().endsWith(".pdf")) {
    // PDFParse v2: pass data in constructor, use getText() for extraction
    const parser = new PDFParse({ data: new Uint8Array(buffer) });
    const textResult = await parser.getText();
    text = textResult.text;
    pageCount = textResult.total;
    parser.destroy();
  } else if (
    mimeType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ||
    mimeType === "application/msword" ||
    filename.toLowerCase().endsWith(".docx") ||
    filename.toLowerCase().endsWith(".doc")
  ) {
    const result = await mammoth.extractRawText({ buffer });
    text = result.value;
  } else if (
    mimeType === "text/plain" ||
    filename.toLowerCase().endsWith(".txt") ||
    filename.toLowerCase().endsWith(".md")
  ) {
    text = buffer.toString("utf-8");
  } else {
    // Try as text
    text = buffer.toString("utf-8");
  }

  // Clean up text
  text = text
    .replace(/\r\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  // Parse sections
  const sections = parseSections(text);

  // Word count
  const wordCount = text.split(/\s+/).filter(Boolean).length;

  return {
    text,
    metadata: {
      filename,
      mimeType,
      pageCount,
      wordCount,
      extractedAt: new Date().toISOString(),
    },
    sections,
  };
}

/**
 * Parse document text into sections based on common report patterns
 */
function parseSections(text: string): DocumentSection[] {
  const sections: DocumentSection[] = [];
  const lines = text.split("\n");

  let currentSection: DocumentSection | null = null;
  let contentLines: string[] = [];

  const sectionPatterns = [
    /^(LAUDO\s+RADIOLÓGICO|LAUDO|RELATÓRIO|REPORT)/i,
    /^(TÉCNICA|TECHNIQUE)/i,
    /^(DADOS\s+DO\s+PACIENTE|PATIENT\s+DATA|IDENTIFICAÇÃO)/i,
    /^(ACHADOS|FINDINGS|DESCRIÇÃO|DESCRIPTION)/i,
    /^(CONCLUSÃO|CONCLUSION|IMPRESSÃO\s+DIAGNÓSTICA)/i,
    /^(RECOMENDAÇÕES|RECOMMENDATIONS)/i,
    /^(MEDIÇÕES|MEASUREMENTS|MENSURAÇÕES)/i,
    /^(OBSERVAÇÕES|OBSERVATIONS|NOTAS)/i,
    /^(\d+[\.\)]\s+[A-ZÁÉÍÓÚÂÊÎÔÛÃÕÇ][A-ZÁÉÍÓÚÂÊÎÔÛÃÕÇ\s]+)/,
    /^([A-ZÁÉÍÓÚÂÊÎÔÛÃÕÇ][A-ZÁÉÍÓÚÂÊÎÔÛÃÕÇ\s]{3,}):?\s*$/,
    /^(#{1,3})\s+(.+)/,
  ];

  for (const line of lines) {
    const trimmedLine = line.trim();

    let isHeader = false;
    let headerTitle = "";
    let headerLevel = 1;

    for (const pattern of sectionPatterns) {
      const match = trimmedLine.match(pattern);
      if (match) {
        isHeader = true;
        if (match[1]?.startsWith("#")) {
          headerLevel = match[1].length;
          headerTitle = match[2] || trimmedLine;
        } else {
          headerTitle = match[1] || trimmedLine;
        }
        break;
      }
    }

    if (isHeader) {
      if (currentSection) {
        currentSection.content = contentLines.join("\n").trim();
        if (currentSection.content || currentSection.title) {
          sections.push(currentSection);
        }
      }
      currentSection = {
        title: headerTitle.replace(/[:\-_]+$/, "").trim(),
        content: "",
        level: headerLevel,
      };
      contentLines = [];
    } else {
      contentLines.push(line);
    }
  }

  if (currentSection) {
    currentSection.content = contentLines.join("\n").trim();
    if (currentSection.content || currentSection.title) {
      sections.push(currentSection);
    }
  }

  if (sections.length === 0 && text.trim()) {
    sections.push({
      title: "Conteúdo",
      content: text.trim(),
      level: 1,
    });
  }

  return sections;
}

/**
 * Detect MIME type from filename
 */
export function detectMimeType(filename: string): string {
  const ext = filename.toLowerCase().split(".").pop();
  switch (ext) {
    case "pdf":
      return "application/pdf";
    case "docx":
      return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    case "doc":
      return "application/msword";
    case "txt":
      return "text/plain";
    case "md":
      return "text/markdown";
    default:
      return "application/octet-stream";
  }
}
