import { useState, useCallback, useRef } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import {
  Upload, FileText, File, X, Loader2, CheckCircle, AlertCircle
} from "lucide-react";

interface DocumentUploadDropzoneProps {
  onFileSelected: (file: File) => void;
  onExtracted?: (data: ExtractedData) => void;
  isProcessing?: boolean;
  processingProgress?: number;
  extractedData?: ExtractedData | null;
  accept?: string;
  maxSizeMB?: number;
  title?: string;
  description?: string;
  compact?: boolean;
}

export interface ExtractedData {
  fileUrl?: string;
  text: string;
  sections: { title: string; content: string; level: number }[];
  metadata: {
    filename: string;
    mimeType: string;
    pageCount?: number;
    wordCount: number;
    extractedAt: string;
  };
  suggestions?: {
    suggestedName?: string;
    suggestedDescription?: string;
    suggestedExamType?: string;
    suggestedSpecialties?: string[];
    suggestedChecklist?: string[];
    suggestedReportStructure?: { section: string; description: string }[];
    sampleReport?: string;
    suggestedAiInstructions?: string;
  };
}

const FILE_ICONS: Record<string, React.ReactNode> = {
  "application/pdf": <FileText className="w-8 h-8 text-red-400" />,
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": <FileText className="w-8 h-8 text-blue-400" />,
  "application/msword": <FileText className="w-8 h-8 text-blue-400" />,
  "text/plain": <File className="w-8 h-8 text-gray-400" />,
};

function getFileIcon(mimeType: string, filename: string) {
  if (FILE_ICONS[mimeType]) return FILE_ICONS[mimeType];
  const ext = filename.toLowerCase().split(".").pop();
  if (ext === "pdf") return FILE_ICONS["application/pdf"];
  if (ext === "docx" || ext === "doc") return FILE_ICONS["application/vnd.openxmlformats-officedocument.wordprocessingml.document"];
  return FILE_ICONS["text/plain"];
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function DocumentUploadDropzone({
  onFileSelected,
  onExtracted,
  isProcessing = false,
  processingProgress = 0,
  extractedData = null,
  accept = ".pdf,.docx,.doc,.txt,.md",
  maxSizeMB = 20,
  title = "Importar Modelo de Laudo",
  description = "Arraste um arquivo PDF, DOCX ou TXT com um laudo existente",
  compact = false,
}: DocumentUploadDropzoneProps) {
  const [isDragOver, setIsDragOver] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const validateFile = (file: File): boolean => {
    const maxBytes = maxSizeMB * 1024 * 1024;
    if (file.size > maxBytes) {
      setError(`Arquivo muito grande. Máximo: ${maxSizeMB}MB`);
      return false;
    }

    const allowedExtensions = accept.split(",").map(e => e.trim().toLowerCase());
    const fileExt = `.${file.name.toLowerCase().split(".").pop()}`;
    if (!allowedExtensions.includes(fileExt)) {
      setError(`Formato não suportado. Use: ${accept}`);
      return false;
    }

    setError(null);
    return true;
  };

  const handleFile = useCallback((file: File) => {
    if (!validateFile(file)) return;
    setSelectedFile(file);
    onFileSelected(file);
  }, [onFileSelected, maxSizeMB, accept]);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    const file = e.dataTransfer.files[0];
    if (file) handleFile(file);
  }, [handleFile]);

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(true);
  }, []);

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
  }, []);

  const handleFileInput = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) handleFile(file);
  }, [handleFile]);

  const handleClear = () => {
    setSelectedFile(null);
    setError(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  // Compact mode for inline use
  if (compact) {
    return (
      <div className="space-y-3">
        <div
          className={`border-2 border-dashed rounded-lg p-4 text-center cursor-pointer transition-all ${
            isDragOver
              ? "border-primary bg-primary/10"
              : error
                ? "border-destructive/50 bg-destructive/5"
                : selectedFile
                  ? "border-green-500/50 bg-green-500/5"
                  : "border-border hover:border-primary/50"
          }`}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          onClick={() => !isProcessing && fileInputRef.current?.click()}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept={accept}
            className="hidden"
            onChange={handleFileInput}
            disabled={isProcessing}
          />

          {isProcessing ? (
            <div className="flex items-center gap-3">
              <Loader2 className="w-5 h-5 animate-spin text-primary" />
              <div className="flex-1 text-left">
                <p className="text-sm font-medium">Processando documento...</p>
                <Progress value={processingProgress} className="h-1.5 mt-1" />
              </div>
            </div>
          ) : selectedFile ? (
            <div className="flex items-center gap-3">
              {getFileIcon(selectedFile.type, selectedFile.name)}
              <div className="flex-1 text-left min-w-0">
                <p className="text-sm font-medium truncate">{selectedFile.name}</p>
                <p className="text-xs text-muted-foreground">{formatFileSize(selectedFile.size)}</p>
              </div>
              {extractedData ? (
                <CheckCircle className="w-5 h-5 text-green-500 shrink-0" />
              ) : (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={(e) => { e.stopPropagation(); handleClear(); }}
                  className="shrink-0"
                >
                  <X className="w-4 h-4" />
                </Button>
              )}
            </div>
          ) : (
            <div className="flex items-center gap-3">
              <Upload className="w-5 h-5 text-muted-foreground" />
              <div className="text-left">
                <p className="text-sm font-medium">{title}</p>
                <p className="text-xs text-muted-foreground">{description}</p>
              </div>
            </div>
          )}
        </div>

        {error && (
          <div className="flex items-center gap-2 text-destructive text-sm">
            <AlertCircle className="w-4 h-4" />
            <span>{error}</span>
          </div>
        )}

        {extractedData && (
          <div className="rounded-lg bg-muted/50 p-3 space-y-2">
            <div className="flex items-center gap-2 text-sm">
              <CheckCircle className="w-4 h-4 text-green-500" />
              <span className="font-medium">Documento processado</span>
            </div>
            <div className="flex flex-wrap gap-2">
              <Badge variant="secondary" className="text-xs">
                {extractedData.metadata.wordCount} palavras
              </Badge>
              {extractedData.metadata.pageCount && (
                <Badge variant="secondary" className="text-xs">
                  {extractedData.metadata.pageCount} página{extractedData.metadata.pageCount > 1 ? "s" : ""}
                </Badge>
              )}
              <Badge variant="secondary" className="text-xs">
                {extractedData.sections.length} seção{extractedData.sections.length > 1 ? "ões" : ""}
              </Badge>
            </div>
          </div>
        )}
      </div>
    );
  }

  // Full mode for standalone use
  return (
    <Card className={`overflow-hidden transition-all ${
      isDragOver ? "ring-2 ring-primary border-primary" : ""
    }`}>
      <CardContent className="p-0">
        <div
          className={`p-8 text-center cursor-pointer transition-all ${
            isDragOver
              ? "bg-primary/10"
              : error
                ? "bg-destructive/5"
                : "hover:bg-muted/30"
          }`}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          onClick={() => !isProcessing && fileInputRef.current?.click()}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept={accept}
            className="hidden"
            onChange={handleFileInput}
            disabled={isProcessing}
          />

          {isProcessing ? (
            <div className="space-y-4">
              <Loader2 className="w-12 h-12 animate-spin text-primary mx-auto" />
              <div>
                <h3 className="text-lg font-semibold">Processando Documento...</h3>
                <p className="text-sm text-muted-foreground mt-1">
                  Extraindo texto e analisando estrutura com IA
                </p>
              </div>
              <Progress value={processingProgress} className="h-2 max-w-xs mx-auto" />
              <p className="text-xs text-muted-foreground">{processingProgress}%</p>
            </div>
          ) : selectedFile && extractedData ? (
            <div className="space-y-4">
              <div className="w-16 h-16 bg-green-500/20 rounded-full flex items-center justify-center mx-auto">
                <CheckCircle className="w-8 h-8 text-green-500" />
              </div>
              <div>
                <h3 className="text-lg font-semibold">Documento Importado</h3>
                <p className="text-sm text-muted-foreground mt-1">{selectedFile.name}</p>
              </div>
              <div className="flex flex-wrap gap-2 justify-center">
                <Badge variant="secondary">{extractedData.metadata.wordCount} palavras</Badge>
                {extractedData.metadata.pageCount && (
                  <Badge variant="secondary">{extractedData.metadata.pageCount} páginas</Badge>
                )}
                <Badge variant="secondary">{extractedData.sections.length} seções</Badge>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={(e) => { e.stopPropagation(); handleClear(); }}
              >
                <X className="w-4 h-4 mr-1" /> Remover e escolher outro
              </Button>
            </div>
          ) : selectedFile ? (
            <div className="space-y-4">
              <div className="flex items-center justify-center gap-3">
                {getFileIcon(selectedFile.type, selectedFile.name)}
                <div className="text-left">
                  <p className="font-medium">{selectedFile.name}</p>
                  <p className="text-sm text-muted-foreground">{formatFileSize(selectedFile.size)}</p>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={(e) => { e.stopPropagation(); handleClear(); }}
                >
                  <X className="w-4 h-4" />
                </Button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="w-16 h-16 bg-primary/10 rounded-full flex items-center justify-center mx-auto">
                <Upload className="w-8 h-8 text-primary" />
              </div>
              <div>
                <h3 className="text-lg font-semibold">{title}</h3>
                <p className="text-sm text-muted-foreground mt-1">{description}</p>
              </div>
              <div className="flex flex-wrap gap-2 justify-center">
                <Badge variant="outline" className="text-xs">PDF</Badge>
                <Badge variant="outline" className="text-xs">DOCX</Badge>
                <Badge variant="outline" className="text-xs">DOC</Badge>
                <Badge variant="outline" className="text-xs">TXT</Badge>
              </div>
              <p className="text-xs text-muted-foreground">
                Máximo {maxSizeMB}MB
              </p>
            </div>
          )}
        </div>

        {error && (
          <div className="px-6 py-3 bg-destructive/10 border-t border-destructive/20 flex items-center gap-2 text-destructive text-sm">
            <AlertCircle className="w-4 h-4" />
            <span>{error}</span>
          </div>
        )}

        {/* Extracted sections preview */}
        {extractedData && extractedData.sections.length > 0 && (
          <div className="px-6 py-4 border-t border-border bg-muted/20">
            <h4 className="text-sm font-semibold mb-3">Seções Identificadas</h4>
            <div className="space-y-2 max-h-48 overflow-y-auto">
              {extractedData.sections.map((section, i) => (
                <div key={i} className="flex items-start gap-2 p-2 rounded-lg hover:bg-muted/50">
                  <Badge variant="outline" className="text-xs shrink-0 mt-0.5">{i + 1}</Badge>
                  <div className="min-w-0">
                    <p className="text-sm font-medium">{section.title}</p>
                    <p className="text-xs text-muted-foreground line-clamp-2">{section.content}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* AI Suggestions preview */}
        {extractedData?.suggestions && (
          <div className="px-6 py-4 border-t border-border bg-primary/5">
            <h4 className="text-sm font-semibold mb-3 flex items-center gap-2">
              <span className="w-2 h-2 bg-primary rounded-full animate-pulse" />
              Sugestões da IA
            </h4>
            <div className="grid grid-cols-2 gap-3 text-sm">
              {extractedData.suggestions.suggestedName && (
                <div>
                  <span className="text-muted-foreground text-xs">Nome sugerido:</span>
                  <p className="font-medium">{extractedData.suggestions.suggestedName}</p>
                </div>
              )}
              {extractedData.suggestions.suggestedExamType && (
                <div>
                  <span className="text-muted-foreground text-xs">Tipo de exame:</span>
                  <p className="font-medium">{extractedData.suggestions.suggestedExamType}</p>
                </div>
              )}
              {extractedData.suggestions.suggestedSpecialties && (
                <div className="col-span-2">
                  <span className="text-muted-foreground text-xs">Especialidades:</span>
                  <div className="flex flex-wrap gap-1 mt-1">
                    {extractedData.suggestions.suggestedSpecialties.map((s, i) => (
                      <Badge key={i} variant="secondary" className="text-xs">{s}</Badge>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
