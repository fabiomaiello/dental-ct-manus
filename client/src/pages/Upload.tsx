import AppLayout from "@/components/AppLayout";
import { useAuth } from "@/_core/hooks/useAuth";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { getLoginUrl } from "@/const";
import { useLocation } from "wouter";
import { useState, useCallback, useRef } from "react";
import { toast } from "sonner";
import {
  Upload as UploadIcon,
  FileUp,
  X,
  Loader2,
  FolderOpen,
  Info,
  Eye,
} from "lucide-react";
import {
  initCornerstone,
  dicomToBase64,
  type DicomMetadata,
} from "@/lib/cornerstoneSetup";
import { extractDicomMetadata, sortDicomFiles } from "@/lib/dicomProcessor";

interface DicomFile {
  file: File;
  name: string;
  size: number;
  parsed: boolean;
  metadata?: DicomMetadata;
  error?: string;
}

export default function Upload() {
  const { user } = useAuth();
  const [, setLocation] = useLocation();
  const [files, setFiles] = useState<DicomFile[]>([]);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [progressLabel, setProgressLabel] = useState("");
  const [studyMeta, setStudyMeta] = useState<any>({});
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [initStatus, setInitStatus] = useState<string>("");
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);

  const createStudy = trpc.study.create.useMutation();
  const uploadSlice = trpc.study.uploadSlice.useMutation();
  const updateSlices = trpc.study.updateSlices.useMutation();

  const handleFiles = useCallback(async (fileList: FileList | File[]) => {
    const fileArray = Array.from(fileList);

    // Filter DICOM files (no extension or .dcm/.dicom)
    const validFiles = fileArray.filter((f) => {
      const name = f.name.toLowerCase();
      return (
        name.endsWith(".dcm") ||
        name.endsWith(".dicom") ||
        (!name.includes(".") && f.size > 1000)
      );
    });

    if (validFiles.length === 0) {
      toast.error("Nenhum arquivo DICOM válido encontrado");
      return;
    }

    toast.info(`Analisando ${validFiles.length} arquivos DICOM...`);
    setInitStatus("Inicializando decodificadores DICOM...");

    try {
      // Initialize Cornerstone.js (loads WASM codecs for JPEG2000, JPEG-LS, etc.)
      await initCornerstone();
      setInitStatus("");
    } catch (err) {
      console.error("Cornerstone init error:", err);
      setInitStatus("");
      // Continue anyway - metadata extraction still works
    }

    // Parse metadata from all files using dicom-parser (fast, no pixel decode)
    const parsedFiles: { file: File; metadata: any }[] = [];

    for (const file of validFiles) {
      try {
        const buffer = await file.arrayBuffer();
        const meta = extractDicomMetadata(buffer);
        parsedFiles.push({ file, metadata: meta });
      } catch (e) {
        console.warn(`Error parsing ${file.name}:`, e);
        parsedFiles.push({ file, metadata: {} });
      }
    }

    // Sort by instance number / slice location
    const sorted = sortDicomFiles(parsedFiles);

    // Use first file's metadata as study-level metadata
    const firstMeta = sorted[0]?.metadata || {};
    setStudyMeta(firstMeta);

    // Generate preview from middle slice using Cornerstone.js (handles compressed)
    const middleIdx = Math.floor(sorted.length / 2);
    try {
      setInitStatus("Gerando preview...");
      const midBuffer = await sorted[middleIdx].file.arrayBuffer();
      const { base64 } = await dicomToBase64(midBuffer);
      setPreviewUrl(base64); // Already includes data:image/png;base64, prefix
      setInitStatus("");
    } catch (e) {
      console.warn("Preview generation failed:", e);
      setInitStatus("");
    }

    const dicomFiles: DicomFile[] = sorted.map((s) => ({
      file: s.file,
      name: s.file.name,
      size: s.file.size,
      parsed: true,
      metadata: s.metadata as any,
    }));

    setFiles(dicomFiles);
    toast.success(`${dicomFiles.length} arquivos DICOM carregados e ordenados`);
  }, []);

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.dataTransfer.files) {
        handleFiles(e.dataTransfer.files);
      }
    },
    [handleFiles]
  );

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
  }, []);

  const startUpload = async () => {
    if (!user) {
      window.location.href = getLoginUrl();
      return;
    }
    if (files.length === 0) return;

    setUploading(true);
    setProgress(0);
    setProgressLabel("Criando estudo...");

    try {
      // Create study
      const { id: studyId } = await createStudy.mutateAsync({
        patientName: studyMeta.patientName,
        patientId: studyMeta.patientId,
        patientBirthDate: studyMeta.patientBirthDate,
        patientSex: studyMeta.patientSex,
        studyDate: studyMeta.studyDate,
        studyDescription: studyMeta.studyDescription,
        institutionName: studyMeta.institutionName,
        referringPhysician: studyMeta.referringPhysician,
        studyInstanceUid: studyMeta.studyInstanceUid,
        modality: studyMeta.modality || "CT",
      });

      // Upload slices using Cornerstone.js for proper decoding
      const sliceUrls: string[] = [];
      let thumbnailUrl = "";
      let firstRows = 512;
      let firstCols = 512;

      for (let i = 0; i < files.length; i++) {
        setProgressLabel(`Decodificando e enviando fatia ${i + 1}/${files.length}...`);

        try {
          const buffer = await files[i].file.arrayBuffer();

          // Use Cornerstone.js to decode (handles JPEG2000, JPEG-LS, JPEG Lossless, etc.)
          const { base64, metadata: sliceMeta } = await dicomToBase64(buffer);

          // Capture dimensions from first slice
          if (i === 0) {
            firstRows = sliceMeta.rows || 512;
            firstCols = sliceMeta.columns || 512;
          }

          // Strip data URL prefix for upload
          const base64Data = base64.replace(/^data:image\/png;base64,/, "");

          const result = await uploadSlice.mutateAsync({
            studyId,
            sliceIndex: i,
            imageData: base64Data,
          });

          sliceUrls.push(result.url);

          // Use middle slice as thumbnail
          if (i === Math.floor(files.length / 2)) {
            thumbnailUrl = result.url;
          }
        } catch (sliceErr) {
          console.warn(`Failed to process slice ${i}:`, sliceErr);
          // Push empty URL for failed slices
          sliceUrls.push("");
        }

        setProgress(Math.round(((i + 1) / files.length) * 100));
      }

      setProgressLabel("Finalizando...");

      // Update study with all slice URLs and volume metadata
      await updateSlices.mutateAsync({
        studyId,
        sliceUrls: sliceUrls.filter(Boolean),
        sliceCount: sliceUrls.filter(Boolean).length,
        thumbnailUrl,
        volumeMetadata: {
          rows: firstRows,
          cols: firstCols,
          sliceCount: files.length,
          modality: studyMeta.modality || "CT",
          pixelSpacing: studyMeta.pixelSpacing,
          sliceThickness: studyMeta.sliceThickness,
          windowCenter: studyMeta.windowCenter,
          windowWidth: studyMeta.windowWidth,
          rescaleSlope: studyMeta.rescaleSlope,
          rescaleIntercept: studyMeta.rescaleIntercept,
        },
      });

      toast.success("Upload concluído com sucesso!");
      setLocation(`/viewer/${studyId}`);
    } catch (error: any) {
      toast.error(`Erro no upload: ${error.message}`);
    } finally {
      setUploading(false);
      setProgressLabel("");
    }
  };

  return (
    <AppLayout>
      <div className="container py-8 max-w-4xl mx-auto">
        <div className="mb-8">
          <h1 className="text-2xl font-bold tracking-tight">Upload DICOM</h1>
          <p className="text-muted-foreground text-sm mt-1">
            Faça upload de arquivos DICOM de tomografia computadorizada
            odontológica
          </p>
        </div>

        {/* Init Status */}
        {initStatus && (
          <div className="mb-4 flex items-center gap-2 text-sm text-primary">
            <Loader2 className="h-4 w-4 animate-spin" />
            {initStatus}
          </div>
        )}

        {/* Drop Zone */}
        <Card
          className={`p-12 border-2 border-dashed transition-all cursor-pointer ${
            files.length > 0
              ? "border-primary/30 bg-primary/5"
              : "border-border/50 bg-card/30 hover:border-primary/20 hover:bg-card/50"
          }`}
          onDrop={handleDrop}
          onDragOver={handleDragOver}
          onClick={() => fileInputRef.current?.click()}
        >
          <div className="text-center">
            <div className="w-16 h-16 rounded-2xl bg-primary/10 flex items-center justify-center mx-auto mb-4">
              <FileUp className="h-8 w-8 text-primary" />
            </div>
            <h3 className="text-lg font-semibold mb-2">
              {files.length > 0
                ? `${files.length} arquivos selecionados`
                : "Arraste arquivos DICOM aqui"}
            </h3>
            <p className="text-sm text-muted-foreground mb-4">
              ou clique para selecionar arquivos .dcm
            </p>
            <div className="flex items-center justify-center gap-3">
              <Button
                variant="outline"
                size="sm"
                className="gap-2"
                onClick={(e) => {
                  e.stopPropagation();
                  fileInputRef.current?.click();
                }}
              >
                <UploadIcon className="h-4 w-4" />
                Selecionar Arquivos
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="gap-2"
                onClick={(e) => {
                  e.stopPropagation();
                  folderInputRef.current?.click();
                }}
              >
                <FolderOpen className="h-4 w-4" />
                Selecionar Pasta
              </Button>
            </div>
          </div>
        </Card>

        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept=".dcm,.dicom,application/dicom"
          className="hidden"
          onChange={(e) => e.target.files && handleFiles(e.target.files)}
        />
        <input
          ref={folderInputRef}
          type="file"
          multiple
          // @ts-ignore
          webkitdirectory=""
          // @ts-ignore
          directory=""
          className="hidden"
          onChange={(e) => e.target.files && handleFiles(e.target.files)}
        />

        {/* Preview + Metadata */}
        {files.length > 0 && (
          <Card className="mt-6 p-6 bg-card/50 border-border/50">
            <div className="flex gap-6">
              {/* Preview Image */}
              {previewUrl && (
                <div className="shrink-0">
                  <div className="relative w-48 h-48 rounded-lg overflow-hidden bg-black border border-border/30">
                    <img
                      src={previewUrl}
                      alt="Preview DICOM"
                      className="w-full h-full object-contain"
                    />
                    <div className="absolute top-1 left-1 bg-black/70 text-xs text-primary px-1.5 py-0.5 rounded flex items-center gap-1">
                      <Eye className="h-3 w-3" />
                      Preview
                    </div>
                  </div>
                  <p className="text-xs text-muted-foreground mt-1 text-center">
                    Fatia {Math.floor(files.length / 2) + 1}/{files.length}
                  </p>
                </div>
              )}

              {/* Metadata */}
              <div className="flex-1">
                <h3 className="font-semibold text-sm mb-4 flex items-center gap-2">
                  <Info className="h-4 w-4 text-primary" />
                  Metadados DICOM Detectados
                </h3>
                <div className="grid grid-cols-2 md:grid-cols-3 gap-4 text-sm">
                  {[
                    { label: "Paciente", value: studyMeta.patientName },
                    { label: "ID", value: studyMeta.patientId },
                    { label: "Nascimento", value: studyMeta.patientBirthDate },
                    { label: "Sexo", value: studyMeta.patientSex },
                    { label: "Data do Exame", value: studyMeta.studyDate },
                    { label: "Modalidade", value: studyMeta.modality },
                    { label: "Descrição", value: studyMeta.studyDescription },
                    { label: "Instituição", value: studyMeta.institutionName },
                    {
                      label: "Dimensões",
                      value:
                        studyMeta.rows && studyMeta.columns
                          ? `${studyMeta.columns}x${studyMeta.rows}`
                          : undefined,
                    },
                    {
                      label: "Bits",
                      value: studyMeta.bitsAllocated
                        ? `${studyMeta.bitsAllocated}-bit ${studyMeta.pixelRepresentation === 1 ? "signed" : "unsigned"}`
                        : undefined,
                    },
                    {
                      label: "Transfer Syntax",
                      value: studyMeta.transferSyntax
                        ? getTransferSyntaxName(studyMeta.transferSyntax)
                        : undefined,
                    },
                    {
                      label: "Pixel Spacing",
                      value: studyMeta.pixelSpacing
                        ? `${studyMeta.pixelSpacing[0]?.toFixed(2)}x${studyMeta.pixelSpacing[1]?.toFixed(2)} mm`
                        : undefined,
                    },
                  ].map((field) => (
                    <div key={field.label}>
                      <p className="text-muted-foreground text-xs">
                        {field.label}
                      </p>
                      <p className="font-medium truncate">
                        {field.value || "N/I"}
                      </p>
                    </div>
                  ))}
                </div>

                <div className="mt-4 pt-4 border-t border-border/30 flex items-center justify-between">
                  <div className="text-sm text-muted-foreground">
                    {files.length} fatias •{" "}
                    {(
                      files.reduce((sum, f) => sum + f.size, 0) /
                      (1024 * 1024)
                    ).toFixed(1)}{" "}
                    MB
                  </div>
                  <div className="flex items-center gap-3">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setFiles([]);
                        setStudyMeta({});
                        setPreviewUrl(null);
                      }}
                      disabled={uploading}
                    >
                      <X className="h-4 w-4 mr-1" />
                      Limpar
                    </Button>
                    <Button
                      size="sm"
                      className="gap-2 shadow-lg shadow-primary/20"
                      onClick={startUpload}
                      disabled={uploading}
                    >
                      {uploading ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <UploadIcon className="h-4 w-4" />
                      )}
                      {uploading ? "Enviando..." : "Iniciar Upload"}
                    </Button>
                  </div>
                </div>

                {/* Progress */}
                {uploading && (
                  <div className="mt-4">
                    <div className="flex items-center justify-between text-xs text-muted-foreground mb-2">
                      <span>{progressLabel}</span>
                      <span>{progress}%</span>
                    </div>
                    <Progress value={progress} className="h-2" />
                  </div>
                )}
              </div>
            </div>
          </Card>
        )}

        {/* Info */}
        <Card className="mt-6 p-4 bg-primary/5 border-primary/20">
          <div className="flex items-start gap-3">
            <Info className="h-5 w-5 text-primary shrink-0 mt-0.5" />
            <div className="text-sm">
              <p className="font-medium text-primary mb-1">
                Formatos Suportados
              </p>
              <p className="text-muted-foreground">
                Arquivos DICOM (.dcm, .dicom) de tomografia computadorizada
                odontológica (CBCT/CT). Suporta <strong>todos os formatos de compressão</strong>: 
                JPEG Baseline, JPEG Lossless, JPEG 2000, JPEG-LS, RLE e dados não comprimidos.
                Decodificação via WebAssembly (Cornerstone.js). Você pode selecionar
                múltiplos arquivos ou uma pasta inteira contendo as fatias do exame.
              </p>
            </div>
          </div>
        </Card>
      </div>
    </AppLayout>
  );
}

/**
 * Get human-readable name for DICOM Transfer Syntax
 */
function getTransferSyntaxName(uid: string): string {
  const names: Record<string, string> = {
    "1.2.840.10008.1.2": "Implicit VR Little Endian",
    "1.2.840.10008.1.2.1": "Explicit VR Little Endian",
    "1.2.840.10008.1.2.2": "Explicit VR Big Endian",
    "1.2.840.10008.1.2.4.50": "JPEG Baseline",
    "1.2.840.10008.1.2.4.51": "JPEG Extended",
    "1.2.840.10008.1.2.4.57": "JPEG Lossless",
    "1.2.840.10008.1.2.4.70": "JPEG Lossless SV1",
    "1.2.840.10008.1.2.4.80": "JPEG-LS Lossless",
    "1.2.840.10008.1.2.4.81": "JPEG-LS Near-Lossless",
    "1.2.840.10008.1.2.4.90": "JPEG 2000 Lossless",
    "1.2.840.10008.1.2.4.91": "JPEG 2000",
    "1.2.840.10008.1.2.5": "RLE Lossless",
    "1.2.840.10008.1.2.1.99": "Deflated Explicit VR",
  };
  return names[uid] || uid;
}
