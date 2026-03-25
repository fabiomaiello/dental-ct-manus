import { useAuth } from "@/_core/hooks/useAuth";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Separator } from "@/components/ui/separator";
import { toast } from "sonner";
import { useLocation } from "wouter";
import { getLoginUrl } from "@/const";
import { useState, useCallback, useRef, useEffect } from "react";
import {
  ArrowLeft, ArrowRight, Check, Upload, Loader2, Brain,
  Bone, Stethoscope, Smile, Scissors, AlertTriangle, Search,
  FileText, Ruler, ChevronRight, X, Plus, LogIn, Sparkles, FileUp, Pencil, Trash2,
  Mic, MicOff, Send, Download, MessageSquare, Image as ImageIcon
} from "lucide-react";
import DocumentUploadDropzone, { type ExtractedData } from "@/components/DocumentUploadDropzone";
import WizardDocumentImport from "@/components/WizardDocumentImport";
import {
  extractDicomMetadata,
  sortDicomFiles,
  type DicomMetadata as ProcessorDicomMetadata,
} from "@/lib/dicomProcessor";
import {
  initCornerstone,
  dicomToBase64,
} from "@/lib/cornerstoneSetup";

// ========== TYPES ==========
type ExamPurpose = "implant" | "endodontics" | "periodontics" | "orthodontics" | "third_molar" | "pathology" | "general";

interface ExamOptions {
  measureEdentulous: boolean;
  measureAll: boolean;
  customNotes: string;
}

interface DicomFile {
  file: File;
  name: string;
  size: number;
}

interface ParsedStudyInfo {
  patientName?: string;
  patientId?: string;
  patientBirthDate?: string;
  patientSex?: string;
  studyDate?: string;
  studyDescription?: string;
  institutionName?: string;
  referringPhysician?: string;
  studyInstanceUid?: string;
  modality?: string;
  manufacturer?: string;
  manufacturerModel?: string;
}

// ========== SPECIALTY CARDS CONFIG ==========
const SPECIALTIES: { id: ExamPurpose; label: string; description: string; icon: React.ReactNode; color: string }[] = [
  { id: "implant", label: "Implantodontia", description: "Planejamento de implantes, medições ósseas, avaliação de rebordo", icon: <Bone className="w-8 h-8" />, color: "from-cyan-500/20 to-cyan-600/10 border-cyan-500/30" },
  { id: "endodontics", label: "Endodontia", description: "Canais radiculares, lesões periapicais, fraturas radiculares", icon: <Search className="w-8 h-8" />, color: "from-amber-500/20 to-amber-600/10 border-amber-500/30" },
  { id: "periodontics", label: "Periodontia", description: "Perdas ósseas, defeitos infraósseos, lesões de furca", icon: <Stethoscope className="w-8 h-8" />, color: "from-green-500/20 to-green-600/10 border-green-500/30" },
  { id: "orthodontics", label: "Ortodontia", description: "Dentes inclusos, supranumerários, vias de erupção", icon: <Smile className="w-8 h-8" />, color: "from-purple-500/20 to-purple-600/10 border-purple-500/30" },
  { id: "third_molar", label: "Terceiro Molar", description: "Classificação de Winter/Pell & Gregory, relação com canal mandibular", icon: <Scissors className="w-8 h-8" />, color: "from-red-500/20 to-red-600/10 border-red-500/30" },
  { id: "pathology", label: "Patologia", description: "Lesões, cistos, tumores, calcificações ectópicas", icon: <AlertTriangle className="w-8 h-8" />, color: "from-orange-500/20 to-orange-600/10 border-orange-500/30" },
  { id: "general", label: "Avaliação Geral", description: "Análise completa de todas as estruturas", icon: <Brain className="w-8 h-8" />, color: "from-blue-500/20 to-blue-600/10 border-blue-500/30" },
];

const STEPS = [
  { id: 1, label: "Motivo do Exame", icon: <Stethoscope className="w-4 h-4" /> },
  { id: 2, label: "Template", icon: <FileText className="w-4 h-4" /> },
  { id: 3, label: "Upload DICOM", icon: <Upload className="w-4 h-4" /> },
  { id: 4, label: "Análise IA", icon: <Brain className="w-4 h-4" /> },
  { id: 5, label: "Resultados", icon: <Check className="w-4 h-4" /> },
];

export default function NewAnalysis() {
  const { user, loading: authLoading, isAuthenticated } = useAuth();
  const [, navigate] = useLocation();

  // Wizard state
  const [currentStep, setCurrentStep] = useState(1);
  const [sessionId, setSessionId] = useState<number | null>(null);

  // Step 1: Exam Purpose
  const [examPurpose, setExamPurpose] = useState<ExamPurpose | null>(null);
  const [examOptions, setExamOptions] = useState<ExamOptions>({
    measureEdentulous: false,
    measureAll: false,
    customNotes: "",
  });

  // Step 2: Template
  const [selectedTemplateId, setSelectedTemplateId] = useState<number | null>(null);
  const [showImportInWizard, setShowImportInWizard] = useState(false);
  const [wizardImportProcessing, setWizardImportProcessing] = useState(false);
  const [wizardImportProgress, setWizardImportProgress] = useState(0);
  const [wizardImportedData, setWizardImportedData] = useState<ExtractedData | null>(null);

  // Step 3: Upload
  const [dicomFiles, setDicomFiles] = useState<DicomFile[]>([]);
  const [parsedInfo, setParsedInfo] = useState<ParsedStudyInfo>({});
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [studyId, setStudyId] = useState<number | null>(null);
  const [sliceUrls, setSliceUrls] = useState<string[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Step 4: Analysis
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysisResult, setAnalysisResult] = useState<any>(null);
  const [analysisProgress, setAnalysisProgress] = useState(0);

  // Step 5: Report
  const [reportId, setReportId] = useState<number | null>(null);
  const [reportData, setReportData] = useState<any>(null);
  const [isGeneratingReport, setIsGeneratingReport] = useState(false);
  const [editedReportText, setEditedReportText] = useState("");
  const [isEditingReport, setIsEditingReport] = useState(false);
  const [sampleReportFile, setSampleReportFile] = useState<File | null>(null);
  const [sampleReportText, setSampleReportText] = useState<string>("");
  const [isRegenerating, setIsRegenerating] = useState(false);
  const sampleReportInputRef = useRef<HTMLInputElement>(null);

  // Bot correction state
  const [botMessage, setBotMessage] = useState("");
  const [botProcessing, setBotProcessing] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [chatHistory, setChatHistory] = useState<Array<{ role: "user" | "assistant"; text: string }>>([]);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const chatEndRef = useRef<HTMLDivElement>(null);

  // Template PDF generation in step 5
  const [generatingTemplatePdf, setGeneratingTemplatePdf] = useState(false);

  // tRPC mutations
  const createSession = trpc.session.create.useMutation();
  const updatePurpose = trpc.session.updatePurpose.useMutation();
  const selectTemplate = trpc.session.selectTemplate.useMutation();
  const linkStudy = trpc.session.linkStudy.useMutation();
  const completeSession = trpc.session.complete.useMutation();
  const createStudy = trpc.study.create.useMutation();
  const uploadSlice = trpc.study.uploadSlice.useMutation();
  const updateSlices = trpc.study.updateSlices.useMutation();
  const analyzeMutation = trpc.analysis.analyze.useMutation();
  const generateReport = trpc.report.generate.useMutation();
  const updateReport = trpc.report.update.useMutation();
  const generatePdf = trpc.report.generatePdf.useMutation();
  const generateDocx = trpc.report.generateDocx.useMutation();
  const importDocMutation = trpc.template.importFromDocument.useMutation();
  const createTemplateMutation = trpc.template.create.useMutation();
  const uploadDocMutation = trpc.template.uploadDocument.useMutation();
  const regenerateWithStyle = trpc.report.regenerateWithStyle.useMutation();
  const generateTemplatePdfMutation = trpc.report.generateTemplatePdf.useMutation();
  const correctReportMutation = trpc.report.correctReport.useMutation();
  const deleteTemplateMutation = trpc.template.delete.useMutation();
  const updateTemplateMutation = trpc.template.update.useMutation();
  const utils = trpc.useUtils();

  // Template editing state
  const [editingTemplateId, setEditingTemplateId] = useState<number | null>(null);
  const [editingTemplateName, setEditingTemplateName] = useState("");
  // Template delete confirmation state
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [templateToDelete, setTemplateToDelete] = useState<{ id: number; name: string } | null>(null);

  // Queries
  const { data: templates } = trpc.template.list.useQuery(undefined, { enabled: isAuthenticated });

  // Filter templates by specialty
  const filteredTemplates = templates?.filter((t: any) => {
    if (!examPurpose) return true;
    if (t.specialties && Array.isArray(t.specialties)) {
      return (t.specialties as string[]).includes(examPurpose);
    }
    return true;
  }) || [];

  // ========== STEP HANDLERS ==========

  const handleStartSession = async () => {
    try {
      const result = await createSession.mutateAsync();
      setSessionId(result.id);
    } catch (err) {
      toast.error("Erro ao iniciar sessão");
    }
  };

  useEffect(() => {
    if (isAuthenticated && !sessionId) {
      handleStartSession();
    }
  }, [isAuthenticated]);

  const handleSelectPurpose = async (purpose: ExamPurpose) => {
    setExamPurpose(purpose);
  };

  const handleStep1Next = async () => {
    if (!examPurpose || !sessionId) return;
    try {
      await updatePurpose.mutateAsync({
        sessionId,
        examPurpose,
        examOptions,
      });
      setCurrentStep(2);
    } catch (err) {
      toast.error("Erro ao salvar motivo do exame");
    }
  };

  const handleStep2Next = async () => {
    if (!sessionId) return;
    try {
      await selectTemplate.mutateAsync({
        sessionId,
        reportTemplateId: selectedTemplateId,
      });
      setCurrentStep(3);
    } catch (err) {
      toast.error("Erro ao selecionar modelo");
    }
  };

  // DICOM file handling
  const handleFileDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    const items = e.dataTransfer.items;
    const files: DicomFile[] = [];

    const processEntry = (entry: FileSystemEntry) => {
      if (entry.isFile) {
        (entry as FileSystemFileEntry).file((file) => {
          if (file.name.endsWith(".dcm") || file.name.endsWith(".DCM") || !file.name.includes(".")) {
            files.push({ file, name: file.name, size: file.size });
            setDicomFiles(prev => [...prev, { file, name: file.name, size: file.size }]);
          }
        });
      } else if (entry.isDirectory) {
        const reader = (entry as FileSystemDirectoryEntry).createReader();
        reader.readEntries((entries) => {
          entries.forEach(processEntry);
        });
      }
    };

    if (items) {
      for (let i = 0; i < items.length; i++) {
        const entry = items[i].webkitGetAsEntry();
        if (entry) processEntry(entry);
      }
    }
  }, []);

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList) return;
    const newFiles: DicomFile[] = [];
    for (let i = 0; i < fileList.length; i++) {
      const file = fileList[i];
      if (file.name.endsWith(".dcm") || file.name.endsWith(".DCM") || !file.name.includes(".")) {
        newFiles.push({ file, name: file.name, size: file.size });
      }
    }
    setDicomFiles(prev => [...prev, ...newFiles]);
  };

  const parseDicomHeader = async (file: File): Promise<ParsedStudyInfo> => {
    try {
      const arrayBuffer = await file.arrayBuffer();
      const meta = extractDicomMetadata(arrayBuffer);
      return {
        patientName: meta.patientName,
        patientId: meta.patientId,
        patientBirthDate: meta.patientBirthDate,
        patientSex: meta.patientSex,
        studyDate: meta.studyDate,
        studyDescription: meta.studyDescription,
        institutionName: meta.institutionName,
        referringPhysician: meta.referringPhysician,
        studyInstanceUid: meta.studyInstanceUid,
        modality: meta.modality,
        manufacturer: meta.manufacturer,
        manufacturerModel: meta.manufacturerModelName,
      };
    } catch {
      return {};
    }
  };

  const convertDicomToImage = async (file: File): Promise<{ imageBase64: string; error?: string; metadata?: any }> => {
    const arrayBuffer = await file.arrayBuffer();
    const { base64, metadata, error } = await dicomToBase64(arrayBuffer);
    // Strip data URL prefix for upload
    const stripped = base64.replace(/^data:image\/png;base64,/, "");
    return { imageBase64: stripped, error, metadata };
  };

  const handleUploadAndProcess = async () => {
    if (dicomFiles.length === 0 || !sessionId) return;
    setIsUploading(true);
    setUploadProgress(0);

    try {
      // Initialize WASM codecs for JPEG2000, JPEG Lossless, etc.
      console.log("[DICOM Upload] Initializing decoders...");
      await initCornerstone();
      console.log("[DICOM Upload] Decoders ready");

      // Parse first file for metadata
      console.log("[DICOM Upload] Parsing metadata from first file...");
      const info = await parseDicomHeader(dicomFiles[0].file);
      setParsedInfo(info);
      console.log("[DICOM Upload] Metadata:", JSON.stringify(info));

      // Create study
      const studyResult = await createStudy.mutateAsync({
        ...info,
        sessionId,
        templateId: selectedTemplateId || undefined,
      });
      const newStudyId = studyResult.id;
      setStudyId(newStudyId);
      console.log(`[DICOM Upload] Study created: ${newStudyId}`);

      // Link study to session
      await linkStudy.mutateAsync({ sessionId, studyId: newStudyId });

      // Process and upload slices
      const urls: string[] = [];
      const errors: string[] = [];
      const totalFiles = dicomFiles.length;
      console.log(`[DICOM Upload] Processing ${totalFiles} files...`);

      let firstSliceMetadata: any = null;
      for (let i = 0; i < totalFiles; i++) {
        try {
          console.log(`[DICOM Upload] Converting file ${i + 1}/${totalFiles}: ${dicomFiles[i].name} (${(dicomFiles[i].size / 1024).toFixed(0)} KB)`);
          const { imageBase64, error: decodeError, metadata: sliceMeta } = await convertDicomToImage(dicomFiles[i].file);
          if (i === 0 && sliceMeta) firstSliceMetadata = sliceMeta;
          
          if (decodeError) {
            console.warn(`[DICOM Upload] File ${i} decode warning: ${decodeError}`);
            // Still upload the error image so user can see diagnostic info
          }

          if (!imageBase64 || imageBase64.length < 50) {
            console.warn(`[DICOM Upload] File ${i} produced empty/tiny image (${imageBase64?.length || 0} chars), skipping`);
            errors.push(`${dicomFiles[i].name}: imagem vazia`);
            continue;
          }

          console.log(`[DICOM Upload] Uploading slice ${i} (${(imageBase64.length / 1024).toFixed(0)} KB base64)...`);
          const result = await uploadSlice.mutateAsync({
            studyId: newStudyId,
            sliceIndex: i,
            imageData: imageBase64,
          });
          urls.push(result.url);
          console.log(`[DICOM Upload] Slice ${i} uploaded: ${result.url.substring(0, 60)}...`);
        } catch (err: any) {
          console.error(`[DICOM Upload] Error processing file ${i} (${dicomFiles[i].name}):`, err);
          errors.push(`${dicomFiles[i].name}: ${err?.message || String(err) || 'erro desconhecido'}`);
        }
        setUploadProgress(Math.round(((i + 1) / totalFiles) * 100));
      }

      if (urls.length === 0) {
        throw new Error(`Nenhuma fatia DICOM p\u00f4de ser processada. ${errors.length} erros: ${errors.slice(0, 3).join("; ")}`);
      }

      setSliceUrls(urls);
      console.log(`[DICOM Upload] ${urls.length}/${totalFiles} slices uploaded successfully`);

      // Build volumeMetadata with spatial information for correct reconstruction
      const pixelSpacingStr = firstSliceMetadata?.pixelSpacing;
      let pixelSpacingArr: number[] | undefined;
      if (pixelSpacingStr) {
        // pixelSpacing can be a string like "0.3\\0.3" or already parsed
        if (typeof pixelSpacingStr === 'string') {
          pixelSpacingArr = pixelSpacingStr.split('\\').map(Number);
        } else if (Array.isArray(pixelSpacingStr)) {
          pixelSpacingArr = pixelSpacingStr;
        }
      }
      const sliceThickness = firstSliceMetadata?.sliceThickness;
      const imgRows = firstSliceMetadata?.rows || 512;
      const imgCols = firstSliceMetadata?.columns || 512;

      console.log(`[DICOM Upload] Volume metadata: rows=${imgRows}, cols=${imgCols}, slices=${urls.length}, pixelSpacing=${JSON.stringify(pixelSpacingArr)}, sliceThickness=${sliceThickness}`);

      // Update study with all slice URLs
      await updateSlices.mutateAsync({
        studyId: newStudyId,
        sliceUrls: urls,
        sliceCount: urls.length,
        thumbnailUrl: urls[0] || undefined,
        volumeMetadata: {
          rows: imgRows,
          cols: imgCols,
          depth: urls.length,
          pixelSpacing: pixelSpacingArr,
          sliceThickness: sliceThickness,
          windowCenter: firstSliceMetadata?.windowCenter,
          windowWidth: firstSliceMetadata?.windowWidth,
          rescaleSlope: firstSliceMetadata?.rescaleSlope,
          rescaleIntercept: firstSliceMetadata?.rescaleIntercept,
        },
      });

      if (errors.length > 0) {
        toast.warning(`${urls.length} fatias processadas, ${errors.length} com erro`);
      } else {
        toast.success(`${urls.length} fatias processadas com sucesso!`);
      }
      setCurrentStep(4);
    } catch (err: any) {
      console.error("[DICOM Upload] Fatal error:", err);
      toast.error(`Erro no upload: ${err.message}`);
    } finally {
      setIsUploading(false);
    }
  };

  // Step 4: Analysis
  const handleStartAnalysis = async () => {
    if (!studyId || sliceUrls.length === 0) return;
    setIsAnalyzing(true);
    setAnalysisProgress(0);

    // Simulate progress
    const progressInterval = setInterval(() => {
      setAnalysisProgress(prev => Math.min(prev + 2, 90));
    }, 500);

    try {
      const result = await analyzeMutation.mutateAsync({
        studyId,
        sliceUrls,
        patientInfo: parsedInfo.patientName || undefined,
        studyDescription: parsedInfo.studyDescription || undefined,
        templateId: selectedTemplateId || undefined,
        examPurpose: examPurpose || undefined,
        examOptions,
      });

      clearInterval(progressInterval);
      setAnalysisProgress(100);
      setAnalysisResult(result.analysis);
      toast.success(`Análise concluída! ${result.analysis?.findings?.length || 0} achados identificados.`);

      // Auto-generate report
      await handleGenerateReport();
    } catch (err: any) {
      clearInterval(progressInterval);
      toast.error(`Erro na análise: ${err.message}`);
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleGenerateReport = async () => {
    if (!studyId) return;
    setIsGeneratingReport(true);
    try {
      const result = await generateReport.mutateAsync({
        studyId,
        templateId: selectedTemplateId || undefined,
        examPurpose: examPurpose || undefined,
        sessionId: sessionId || undefined,
      });
      setReportId(result.id);
      setReportData(result.report);
      setEditedReportText(result.report?.fullText || "");

      // Complete session
      if (sessionId) {
        await completeSession.mutateAsync({ sessionId, reportId: result.id });
      }

      setCurrentStep(5);
      toast.success("Laudo gerado com sucesso!");
    } catch (err: any) {
      toast.error(`Erro ao gerar laudo: ${err.message}`);
    } finally {
      setIsGeneratingReport(false);
    }
  };

  const handleSaveReport = async () => {
    if (!reportId) return;
    try {
      await updateReport.mutateAsync({
        id: reportId,
        fullText: editedReportText,
        status: "pending_review",
      });
      setIsEditingReport(false);
      toast.success("Laudo atualizado!");
    } catch (err: any) {
      toast.error(`Erro ao salvar: ${err.message}`);
    }
  };

  // Handle sample report upload for style copying
  const handleSampleReportUpload = async (file: File) => {
    setSampleReportFile(file);
    toast.info("Extraindo texto do laudo modelo...");
    try {
      const arrayBuffer = await file.arrayBuffer();
      const base64 = btoa(
        new Uint8Array(arrayBuffer).reduce((data, byte) => data + String.fromCharCode(byte), "")
      );
      const result = await uploadDocMutation.mutateAsync({
        fileData: base64,
        filename: file.name,
        mimeType: file.type || "application/pdf",
      });
      setSampleReportText(result.text);
      toast.success(`Texto extra\u00eddo: ${result.metadata.wordCount} palavras`);
    } catch (err: any) {
      toast.error(`Erro ao extrair texto: ${err.message}`);
      setSampleReportFile(null);
    }
  };

  const handleRegenerateWithStyle = async () => {
    if (!studyId || !sampleReportText) return;
    setIsRegenerating(true);
    try {
      const result = await regenerateWithStyle.mutateAsync({
        studyId,
        sampleReportText,
        templateId: selectedTemplateId || undefined,
        examPurpose: examPurpose || undefined,
        sessionId: sessionId || undefined,
      });
      setReportId(result.id);
      setReportData(result.report);
      setEditedReportText(result.report?.fullText || "");
      toast.success("Laudo regenerado no estilo do modelo!");
    } catch (err: any) {
      toast.error(`Erro ao regenerar laudo: ${err.message}`);
    } finally {
      setIsRegenerating(false);
    }
  };

  const handleDownloadPdf = async () => {
    if (!reportId) return;
    try {
      const result = await generatePdf.mutateAsync({ reportId });
      window.open(result.pdfUrl, "_blank");
      toast.success("PDF gerado!");
    } catch (err: any) {
      toast.error(`Erro ao gerar PDF: ${err.message}`);
    }
  };

  const handleDownloadDocx = async () => {
    if (!reportId) return;
    try {
      const result = await generateDocx.mutateAsync({ reportId });
      window.open(result.docxUrl, "_blank");
      toast.success("DOCX gerado!");
    } catch (err: any) {
      toast.error(`Erro ao gerar DOCX: ${err.message}`);
    }
  };

  // ========== BOT CORRECTION HANDLERS ==========
  const handleBotSend = async () => {
    if (!botMessage.trim() || !reportId) return;
    const instruction = botMessage.trim();
    setBotMessage("");
    setChatHistory(prev => [...prev, { role: "user", text: instruction }]);
    setBotProcessing(true);
    try {
      const result = await correctReportMutation.mutateAsync({
        reportId,
        instruction,
        currentText: editedReportText,
      });
      setEditedReportText(result.correctedText);
      setChatHistory(prev => [...prev, { role: "assistant", text: "Laudo corrigido conforme solicitado." }]);
      toast.success("Laudo corrigido!");
    } catch (err: any) {
      setChatHistory(prev => [...prev, { role: "assistant", text: `Erro: ${err.message}` }]);
      toast.error(`Erro ao corrigir: ${err.message}`);
    } finally {
      setBotProcessing(false);
      setTimeout(() => chatEndRef.current?.scrollIntoView({ behavior: "smooth" }), 100);
    }
  };

  const handleStartRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mediaRecorder = new MediaRecorder(stream);
      mediaRecorderRef.current = mediaRecorder;
      audioChunksRef.current = [];
      mediaRecorder.ondataavailable = (e) => {
        if (e.data.size > 0) audioChunksRef.current.push(e.data);
      };
      mediaRecorder.onstop = async () => {
        stream.getTracks().forEach(t => t.stop());
        const audioBlob = new Blob(audioChunksRef.current, { type: "audio/webm" });
        // Convert to base64 and send to backend for transcription
        const reader = new FileReader();
        reader.onload = () => {
          const base64 = (reader.result as string).split(",")[1];
          if (base64) {
            setBotMessage(prev => prev + " [Transcrevendo áudio...]");
            // For now, show a message that voice was captured
            toast.info("Gravação capturada. Digite a correção ou use o botão enviar.");
          }
        };
        reader.readAsDataURL(audioBlob);
      };
      mediaRecorder.start();
      setIsRecording(true);
      toast.info("Gravando... Clique novamente para parar.");
    } catch (err) {
      toast.error("Erro ao acessar microfone. Verifique as permissões.");
    }
  };

  const handleStopRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
      mediaRecorderRef.current.stop();
    }
    setIsRecording(false);
  };

  // ========== TEMPLATE PDF GENERATION IN STEP 5 ==========
  const handleGenerateTemplatePdf = async () => {
    if (!studyId) return;
    setGeneratingTemplatePdf(true);
    try {
      // Capture basic views from the study slices for the template
      const captures: any = {
        axialSlices: sliceUrls.slice(0, Math.min(30, sliceUrls.length)),
        hasCurve: false,
      };
      const result = await generateTemplatePdfMutation.mutateAsync({
        studyId,
        captures,
      });
      window.open(result.pdfUrl, "_blank");
      toast.success("Template PDF gerado!");
    } catch (err: any) {
      toast.error(`Erro ao gerar template: ${err.message}`);
    } finally {
      setGeneratingTemplatePdf(false);
    }
  };

  // ========== AUTH CHECK ==========
  if (authLoading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <Card className="max-w-md w-full mx-4">
          <CardHeader className="text-center">
            <Brain className="w-12 h-12 text-primary mx-auto mb-4" />
            <CardTitle className="text-2xl">Acesso Necessário</CardTitle>
            <CardDescription>Faça login para iniciar uma nova análise</CardDescription>
          </CardHeader>
          <CardContent className="text-center">
            <Button onClick={() => window.location.href = getLoginUrl()} size="lg">
              <LogIn className="w-4 h-4 mr-2" /> Fazer Login
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  // ========== RENDER ==========
  return (
    <div className="min-h-screen bg-background">
      {/* Header */}
      <header className="border-b border-border bg-card/50 backdrop-blur-sm sticky top-0 z-50">
        <div className="container flex items-center justify-between h-16">
          <div className="flex items-center gap-3">
            <Button variant="ghost" size="sm" onClick={() => navigate("/dashboard")}>
              <ArrowLeft className="w-4 h-4 mr-1" /> Voltar
            </Button>
            <Separator orientation="vertical" className="h-6" />
            <h1 className="text-lg font-semibold">Nova Análise</h1>
          </div>
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Brain className="w-4 h-4 text-primary" />
            <span>MedGemma 1.5</span>
          </div>
        </div>
      </header>

      {/* Step Progress Bar */}
      <div className="border-b border-border bg-card/30">
        <div className="container py-4">
          <div className="flex items-center justify-between max-w-3xl mx-auto">
            {STEPS.map((step, index) => (
              <div key={step.id} className="flex items-center">
                <div className={`flex items-center gap-2 px-3 py-2 rounded-lg transition-all ${
                  currentStep === step.id
                    ? "bg-primary/20 text-primary font-medium"
                    : currentStep > step.id
                      ? "bg-green-500/20 text-green-400"
                      : "text-muted-foreground"
                }`}>
                  <div className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold ${
                    currentStep === step.id
                      ? "bg-primary text-primary-foreground"
                      : currentStep > step.id
                        ? "bg-green-500 text-white"
                        : "bg-muted text-muted-foreground"
                  }`}>
                    {currentStep > step.id ? <Check className="w-4 h-4" /> : step.id}
                  </div>
                  <span className="hidden sm:inline text-sm">{step.label}</span>
                </div>
                {index < STEPS.length - 1 && (
                  <ChevronRight className="w-4 h-4 text-muted-foreground mx-1" />
                )}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Step Content */}
      <main className="container py-8 max-w-4xl mx-auto">
        {/* ========== STEP 1: EXAM PURPOSE ========== */}
        {currentStep === 1 && (
          <div className="space-y-6">
            <div className="text-center mb-8">
              <h2 className="text-2xl font-bold mb-2">Qual o motivo do exame?</h2>
              <p className="text-muted-foreground">Selecione a especialidade para direcionar a análise da IA</p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {SPECIALTIES.map((spec) => (
                <Card
                  key={spec.id}
                  className={`cursor-pointer transition-all hover:scale-[1.02] ${
                    examPurpose === spec.id
                      ? `bg-gradient-to-br ${spec.color} border-2 ring-2 ring-primary/30`
                      : "hover:border-primary/50"
                  }`}
                  onClick={() => handleSelectPurpose(spec.id)}
                >
                  <CardContent className="p-5">
                    <div className="flex items-start gap-4">
                      <div className={`p-2 rounded-lg ${examPurpose === spec.id ? "text-primary" : "text-muted-foreground"}`}>
                        {spec.icon}
                      </div>
                      <div>
                        <h3 className="font-semibold text-sm">{spec.label}</h3>
                        <p className="text-xs text-muted-foreground mt-1">{spec.description}</p>
                      </div>
                    </div>
                    {examPurpose === spec.id && (
                      <div className="mt-3 flex justify-end">
                        <Check className="w-5 h-5 text-primary" />
                      </div>
                    )}
                  </CardContent>
                </Card>
              ))}
            </div>

            {/* Additional options */}
            {examPurpose && (
              <Card className="mt-6">
                <CardHeader>
                  <CardTitle className="text-base">Opções Adicionais</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  {(examPurpose === "implant" || examPurpose === "general") && (
                    <div className="flex items-center justify-between">
                      <div>
                        <Label className="text-sm font-medium">Medições em áreas edêntulas</Label>
                        <p className="text-xs text-muted-foreground">Medir altura e espessura óssea nas áreas sem dentes</p>
                      </div>
                      <Switch
                        checked={examOptions.measureEdentulous}
                        onCheckedChange={(v) => setExamOptions(prev => ({ ...prev, measureEdentulous: v }))}
                      />
                    </div>
                  )}
                  <div className="flex items-center justify-between">
                    <div>
                      <Label className="text-sm font-medium">Medições completas</Label>
                      <p className="text-xs text-muted-foreground">Incluir todas as medições ósseas possíveis</p>
                    </div>
                    <Switch
                      checked={examOptions.measureAll}
                      onCheckedChange={(v) => setExamOptions(prev => ({ ...prev, measureAll: v }))}
                    />
                  </div>
                  <div>
                    <Label className="text-sm font-medium">Observações adicionais</Label>
                    <Textarea
                      placeholder="Informações clínicas relevantes, queixa principal, histórico..."
                      value={examOptions.customNotes}
                      onChange={(e) => setExamOptions(prev => ({ ...prev, customNotes: e.target.value }))}
                      className="mt-2"
                      rows={3}
                    />
                  </div>
                </CardContent>
              </Card>
            )}

            <div className="flex justify-end pt-4">
              <Button onClick={handleStep1Next} disabled={!examPurpose} size="lg">
                Próximo <ArrowRight className="w-4 h-4 ml-2" />
              </Button>
            </div>
          </div>
        )}

        {/* ========== STEP 2: REPORT TEMPLATE ========== */}
        {currentStep === 2 && (
          <div className="space-y-6">
            <div className="text-center mb-8">
              <h2 className="text-2xl font-bold mb-2">Escolha o Template</h2>
              <p className="text-muted-foreground">Selecione um template de referência para o layout do exame ou prossiga sem template</p>
            </div>

            {/* No template option */}
            <Card
              className={`cursor-pointer transition-all hover:scale-[1.01] ${
                selectedTemplateId === null ? "border-2 border-primary ring-2 ring-primary/30" : "hover:border-primary/50"
              }`}
              onClick={() => setSelectedTemplateId(null)}
            >
              <CardContent className="p-5 flex items-center gap-4">
                <div className="p-3 rounded-lg bg-muted">
                  <FileText className="w-6 h-6 text-muted-foreground" />
                </div>
                <div className="flex-1">
                  <h3 className="font-semibold">Sem template específico</h3>
                  <p className="text-sm text-muted-foreground">A IA gerará o laudo com formato padrão</p>
                </div>
                {selectedTemplateId === null && <Check className="w-5 h-5 text-primary" />}
              </CardContent>
            </Card>

            {/* Template list */}
            {filteredTemplates.length > 0 && (
              <div className="space-y-3">
                <h3 className="text-sm font-medium text-muted-foreground uppercase tracking-wider">Templates Disponíveis</h3>
                {filteredTemplates.map((template: any) => (
                  <Card
                    key={template.id}
                    className={`cursor-pointer transition-all hover:scale-[1.01] ${
                      selectedTemplateId === template.id ? "border-2 border-primary ring-2 ring-primary/30" : "hover:border-primary/50"
                    }`}
                    onClick={() => {
                      if (editingTemplateId !== template.id) {
                        setSelectedTemplateId(template.id);
                      }
                    }}
                  >
                    <CardContent className="p-5 flex items-center gap-4">
                      <div className="p-3 rounded-lg bg-primary/10">
                        <FileText className="w-6 h-6 text-primary" />
                      </div>
                      <div className="flex-1">
                        {editingTemplateId === template.id ? (
                          <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                            <Input
                              value={editingTemplateName}
                              onChange={(e) => setEditingTemplateName(e.target.value)}
                              className="h-8 text-sm"
                              autoFocus
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  updateTemplateMutation.mutate(
                                    { id: template.id, name: editingTemplateName },
                                    {
                                      onSuccess: () => {
                                        utils.template.list.invalidate();
                                        setEditingTemplateId(null);
                                        toast.success("Nome atualizado!");
                                      },
                                      onError: (err) => toast.error(`Erro: ${err.message}`),
                                    }
                                  );
                                } else if (e.key === "Escape") {
                                  setEditingTemplateId(null);
                                }
                              }}
                            />
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-8 px-2"
                              onClick={(e) => {
                                e.stopPropagation();
                                updateTemplateMutation.mutate(
                                  { id: template.id, name: editingTemplateName },
                                  {
                                    onSuccess: () => {
                                      utils.template.list.invalidate();
                                      setEditingTemplateId(null);
                                      toast.success("Nome atualizado!");
                                    },
                                    onError: (err) => toast.error(`Erro: ${err.message}`),
                                  }
                                );
                              }}
                            >
                              <Check className="w-4 h-4 text-green-500" />
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-8 px-2"
                              onClick={(e) => {
                                e.stopPropagation();
                                setEditingTemplateId(null);
                              }}
                            >
                              <X className="w-4 h-4 text-muted-foreground" />
                            </Button>
                          </div>
                        ) : (
                          <>
                            <h3 className="font-semibold">{template.name}</h3>
                            <p className="text-sm text-muted-foreground">{template.description || template.examType}</p>
                            {template.specialties && Array.isArray(template.specialties) && (
                              <div className="flex gap-1 mt-2">
                                {(template.specialties as string[]).map((s: string) => (
                                  <Badge key={s} variant="secondary" className="text-xs">{s}</Badge>
                                ))}
                              </div>
                            )}
                          </>
                        )}
                      </div>
                      <div className="flex items-center gap-1">
                        {/* Edit name button */}
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-8 w-8 p-0 text-muted-foreground hover:text-primary"
                          onClick={(e) => {
                            e.stopPropagation();
                            setEditingTemplateId(template.id);
                            setEditingTemplateName(template.name);
                          }}
                          title="Editar nome"
                        >
                          <Pencil className="w-4 h-4" />
                        </Button>
                        {/* Delete button */}
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-8 w-8 p-0 text-muted-foreground hover:text-destructive"
                          onClick={(e) => {
                            e.stopPropagation();
                            setTemplateToDelete({ id: template.id, name: template.name });
                            setDeleteConfirmOpen(true);
                          }}
                          title="Excluir template"
                        >
                          <Trash2 className="w-4 h-4" />
                        </Button>
                        {/* Selection check */}
                        {selectedTemplateId === template.id && <Check className="w-5 h-5 text-primary ml-1" />}
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}

            {/* Import document or create new template */}
            {!showImportInWizard ? (
              <div className="grid grid-cols-2 gap-3">
                <Card
                  className="border-dashed cursor-pointer hover:border-primary/50 transition-all"
                  onClick={() => setShowImportInWizard(true)}
                >
                  <CardContent className="p-5 flex items-center gap-4 text-muted-foreground">
                    <FileUp className="w-6 h-6 text-primary" />
                    <div>
                      <span className="text-sm font-medium text-foreground">Importar template existente</span>
                      <p className="text-xs">Upload de PDF, DOCX ou TXT</p>
                    </div>
                  </CardContent>
                </Card>
                <Card
                  className="border-dashed cursor-pointer hover:border-primary/50 transition-all"
                  onClick={() => navigate("/templates")}
                >
                  <CardContent className="p-5 flex items-center gap-4 text-muted-foreground">
                    <Plus className="w-6 h-6" />
                    <div>
                      <span className="text-sm font-medium text-foreground">Criar template manualmente</span>
                      <p className="text-xs">Configurar do zero</p>
                    </div>
                  </CardContent>
                </Card>
              </div>
            ) : (
              <WizardDocumentImport
                onTemplateCreated={(templateId, templateName) => {
                  setSelectedTemplateId(templateId);
                }}
                onClose={() => {
                  setShowImportInWizard(false);
                  setWizardImportedData(null);
                }}
              />
            )}

            <div className="flex justify-between pt-4">
              <Button variant="outline" onClick={() => setCurrentStep(1)}>
                <ArrowLeft className="w-4 h-4 mr-2" /> Voltar
              </Button>
              <Button onClick={handleStep2Next} size="lg">
                Próximo <ArrowRight className="w-4 h-4 ml-2" />
              </Button>
            </div>
          </div>
        )}

        {/* Delete Template Confirmation Dialog */}
        <AlertDialog open={deleteConfirmOpen} onOpenChange={setDeleteConfirmOpen}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Excluir template</AlertDialogTitle>
              <AlertDialogDescription>
                Tem certeza que deseja excluir o template "{templateToDelete?.name}"? Esta ação não pode ser desfeita.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel onClick={() => setTemplateToDelete(null)}>Cancelar</AlertDialogCancel>
              <AlertDialogAction
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                onClick={() => {
                  if (templateToDelete) {
                    deleteTemplateMutation.mutate(
                      { id: templateToDelete.id },
                      {
                        onSuccess: () => {
                          utils.template.list.invalidate();
                          if (selectedTemplateId === templateToDelete.id) {
                            setSelectedTemplateId(null);
                          }
                          toast.success("Template excluído!");
                          setTemplateToDelete(null);
                          setDeleteConfirmOpen(false);
                        },
                        onError: (err) => {
                          toast.error(`Erro: ${err.message}`);
                          setDeleteConfirmOpen(false);
                        },
                      }
                    );
                  }
                }}
              >
                Excluir
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        {/* ========== STEP 3: UPLOAD DICOM ========== */}
        {currentStep === 3 && (
          <div className="space-y-6">
            <div className="text-center mb-8">
              <h2 className="text-2xl font-bold mb-2">Upload do DICOM</h2>
              <p className="text-muted-foreground">Arraste os arquivos DICOM da tomografia computadorizada</p>
            </div>

            {/* Drop zone */}
            <div
              className="border-2 border-dashed border-border rounded-xl p-12 text-center hover:border-primary/50 transition-all cursor-pointer"
              onDragOver={(e) => e.preventDefault()}
              onDrop={handleFileDrop}
              onClick={() => fileInputRef.current?.click()}
            >
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept=".dcm,.DCM"
                className="hidden"
                onChange={handleFileSelect}
              />
              <Upload className="w-12 h-12 text-muted-foreground mx-auto mb-4" />
              <h3 className="text-lg font-semibold mb-2">Arraste os arquivos DICOM aqui</h3>
              <p className="text-sm text-muted-foreground mb-4">ou clique para selecionar arquivos .dcm</p>
              <p className="text-xs text-muted-foreground">Suporta pastas completas de CT/CBCT</p>
            </div>

            {/* File list */}
            {dicomFiles.length > 0 && (
              <Card>
                <CardHeader>
                  <CardTitle className="text-base flex items-center justify-between">
                    <span>{dicomFiles.length} arquivo{dicomFiles.length > 1 ? "s" : ""} selecionado{dicomFiles.length > 1 ? "s" : ""}</span>
                    <Button variant="ghost" size="sm" onClick={() => setDicomFiles([])}>
                      <X className="w-4 h-4 mr-1" /> Limpar
                    </Button>
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="max-h-48 overflow-y-auto space-y-1">
                    {dicomFiles.slice(0, 20).map((f, i) => (
                      <div key={i} className="flex items-center justify-between text-sm py-1 px-2 rounded hover:bg-muted/50">
                        <span className="text-muted-foreground truncate">{f.name}</span>
                        <span className="text-xs text-muted-foreground">{(f.size / 1024).toFixed(0)} KB</span>
                      </div>
                    ))}
                    {dicomFiles.length > 20 && (
                      <p className="text-xs text-muted-foreground text-center py-2">
                        ... e mais {dicomFiles.length - 20} arquivos
                      </p>
                    )}
                  </div>
                </CardContent>
              </Card>
            )}

            {/* Upload progress */}
            {isUploading && (
              <Card>
                <CardContent className="p-6">
                  <div className="flex items-center gap-3 mb-3">
                    <Loader2 className="w-5 h-5 animate-spin text-primary" />
                    <span className="font-medium">Processando DICOM...</span>
                    <span className="text-sm text-muted-foreground ml-auto">{uploadProgress}%</span>
                  </div>
                  <Progress value={uploadProgress} className="h-2" />
                  <p className="text-xs text-muted-foreground mt-2">Convertendo fatias e enviando para o servidor...</p>
                </CardContent>
              </Card>
            )}

            {/* Parsed info preview */}
            {Object.keys(parsedInfo).length > 0 && (
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Informações do DICOM</CardTitle>
                </CardHeader>
                <CardContent className="grid grid-cols-2 gap-2 text-sm">
                  {parsedInfo.patientName && <div><span className="text-muted-foreground">Paciente:</span> {parsedInfo.patientName}</div>}
                  {parsedInfo.patientId && <div><span className="text-muted-foreground">ID:</span> {parsedInfo.patientId}</div>}
                  {parsedInfo.patientBirthDate && <div><span className="text-muted-foreground">Nascimento:</span> {parsedInfo.patientBirthDate}</div>}
                  {parsedInfo.patientSex && <div><span className="text-muted-foreground">Sexo:</span> {parsedInfo.patientSex === 'M' ? 'Masculino' : parsedInfo.patientSex === 'F' ? 'Feminino' : parsedInfo.patientSex}</div>}
                  {parsedInfo.studyDate && <div><span className="text-muted-foreground">Data Exame:</span> {parsedInfo.studyDate}</div>}
                  {parsedInfo.modality && <div><span className="text-muted-foreground">Modalidade:</span> {parsedInfo.modality}</div>}
                  {parsedInfo.institutionName && <div><span className="text-muted-foreground">Instituição:</span> {parsedInfo.institutionName}</div>}
                  {parsedInfo.manufacturer && <div><span className="text-muted-foreground">Equipamento:</span> {parsedInfo.manufacturer}{parsedInfo.manufacturerModel ? ` - ${parsedInfo.manufacturerModel}` : ''}</div>}
                  {parsedInfo.referringPhysician && <div><span className="text-muted-foreground">Médico:</span> {parsedInfo.referringPhysician}</div>}
                </CardContent>
              </Card>
            )}

            <div className="flex justify-between pt-4">
              <Button variant="outline" onClick={() => setCurrentStep(2)}>
                <ArrowLeft className="w-4 h-4 mr-2" /> Voltar
              </Button>
              <Button
                onClick={handleUploadAndProcess}
                disabled={dicomFiles.length === 0 || isUploading}
                size="lg"
              >
                {isUploading ? (
                  <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> Processando...</>
                ) : (
                  <>Processar e Analisar <ArrowRight className="w-4 h-4 ml-2" /></>
                )}
              </Button>
            </div>
          </div>
        )}

        {/* ========== STEP 4: AI ANALYSIS ========== */}
        {currentStep === 4 && (
          <div className="space-y-6">
            <div className="text-center mb-8">
              <h2 className="text-2xl font-bold mb-2">Análise com Inteligência Artificial</h2>
              <p className="text-muted-foreground">
                {isAnalyzing ? "A IA está analisando as imagens..." : "Pronto para iniciar a análise"}
              </p>
            </div>

            {/* Analysis summary card */}
            <Card className="bg-gradient-to-br from-primary/5 to-primary/10">
              <CardContent className="p-6">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-center">
                  <div>
                    <p className="text-2xl font-bold text-primary">{sliceUrls.length}</p>
                    <p className="text-xs text-muted-foreground">Fatias</p>
                  </div>
                  <div>
                    <p className="text-2xl font-bold text-primary">
                      {SPECIALTIES.find(s => s.id === examPurpose)?.label || "Geral"}
                    </p>
                    <p className="text-xs text-muted-foreground">Especialidade</p>
                  </div>
                  <div>
                    <p className="text-2xl font-bold text-primary">{selectedTemplateId ? "Sim" : "Padrão"}</p>
                    <p className="text-xs text-muted-foreground">Modelo</p>
                  </div>
                  <div>
                    <p className="text-2xl font-bold text-primary">
                      {examOptions.measureEdentulous ? "Sim" : "Não"}
                    </p>
                    <p className="text-xs text-muted-foreground">Med. Edêntulas</p>
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Analysis progress */}
            {(isAnalyzing || isGeneratingReport) && (
              <Card>
                <CardContent className="p-8 text-center">
                  <Brain className="w-16 h-16 text-primary mx-auto mb-4 animate-pulse" />
                  <h3 className="text-lg font-semibold mb-2">
                    {isGeneratingReport ? "Gerando Laudo..." : "Analisando Imagens..."}
                  </h3>
                  <Progress value={isGeneratingReport ? 95 : analysisProgress} className="h-2 max-w-md mx-auto mb-3" />
                  <p className="text-sm text-muted-foreground">
                    {isGeneratingReport
                      ? "Compilando achados e gerando laudo radiológico..."
                      : "Identificando patologias, lesões, fraturas e perdas ósseas..."
                    }
                  </p>
                </CardContent>
              </Card>
            )}

            {/* Analysis results preview */}
            {analysisResult && !isGeneratingReport && (
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Achados Identificados</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  {analysisResult.findings?.map((f: any, i: number) => (
                    <div key={i} className="flex items-start gap-3 p-3 rounded-lg bg-muted/50">
                      <Badge variant={
                        f.severity === "critical" ? "destructive" :
                        f.severity === "high" ? "destructive" :
                        "secondary"
                      } className="mt-0.5 text-xs">
                        {f.severity}
                      </Badge>
                      <div className="flex-1">
                        <p className="text-sm font-medium">{f.description}</p>
                        <p className="text-xs text-muted-foreground">{f.location} | {f.category} | Confiança: {Math.round((f.confidence || 0) * 100)}%</p>
                      </div>
                    </div>
                  ))}
                  {analysisResult.summary && (
                    <div className="mt-4 p-4 rounded-lg bg-primary/5 border border-primary/20">
                      <h4 className="text-sm font-semibold mb-1">Resumo</h4>
                      <p className="text-sm text-muted-foreground">{analysisResult.summary}</p>
                    </div>
                  )}
                </CardContent>
              </Card>
            )}

            {/* Start analysis button */}
            {!isAnalyzing && !isGeneratingReport && !analysisResult && (
              <div className="text-center pt-4">
                <Button onClick={handleStartAnalysis} size="lg" className="px-8">
                  <Brain className="w-5 h-5 mr-2" /> Iniciar Análise com MedGemma 1.5
                </Button>
              </div>
            )}

            <div className="flex justify-between pt-4">
              <Button variant="outline" onClick={() => setCurrentStep(3)} disabled={isAnalyzing || isGeneratingReport}>
                <ArrowLeft className="w-4 h-4 mr-2" /> Voltar
              </Button>
              {analysisResult && !isGeneratingReport && (
                <Button onClick={() => setCurrentStep(5)} size="lg">
                  Ver Resultados <ArrowRight className="w-4 h-4 ml-2" />
                </Button>
              )}
            </div>
          </div>
        )}

        {/* ========== STEP 5: RESULTS ========== */}
        {currentStep === 5 && (
          <div className="space-y-6">
            <div className="text-center mb-8">
              <div className="w-16 h-16 bg-green-500/20 rounded-full flex items-center justify-center mx-auto mb-4">
                <Check className="w-8 h-8 text-green-500" />
              </div>
              <h2 className="text-2xl font-bold mb-2">Análise Concluída</h2>
              <p className="text-muted-foreground">Revise o laudo e faça download nos formatos desejados</p>
            </div>

            {/* Quick actions - 2 rows */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {/* Row 1: Template & Laudo Generation */}
              <Card className="cursor-pointer hover:border-cyan-500/50 transition-all border-cyan-500/20 bg-gradient-to-br from-cyan-500/10 to-cyan-600/5" onClick={handleGenerateTemplatePdf}>
                <CardContent className="p-5 text-center">
                  {generatingTemplatePdf ? (
                    <Loader2 className="w-8 h-8 text-cyan-400 mx-auto mb-2 animate-spin" />
                  ) : (
                    <ImageIcon className="w-8 h-8 text-cyan-400 mx-auto mb-2" />
                  )}
                  <h3 className="font-semibold text-sm">Gerar Template PDF</h3>
                  <p className="text-xs text-muted-foreground">Cortes com medições (estilo CORC)</p>
                </CardContent>
              </Card>
              <Card className="cursor-pointer hover:border-red-500/50 transition-all border-red-500/20 bg-gradient-to-br from-red-500/10 to-red-600/5" onClick={handleDownloadPdf}>
                <CardContent className="p-5 text-center">
                  <FileText className="w-8 h-8 text-red-400 mx-auto mb-2" />
                  <h3 className="font-semibold text-sm">Gerar Laudo PDF</h3>
                  <p className="text-xs text-muted-foreground">Laudo com logo e cabeçalho</p>
                </CardContent>
              </Card>
              <Card className="cursor-pointer hover:border-blue-500/50 transition-all border-blue-500/20 bg-gradient-to-br from-blue-500/10 to-blue-600/5" onClick={handleDownloadDocx}>
                <CardContent className="p-5 text-center">
                  <FileText className="w-8 h-8 text-blue-400 mx-auto mb-2" />
                  <h3 className="font-semibold text-sm">Laudo Editável (DOCX)</h3>
                  <p className="text-xs text-muted-foreground">Laudo para edição no Word</p>
                </CardContent>
              </Card>
              <Card className="cursor-pointer hover:border-primary/50 transition-all" onClick={() => studyId && navigate(`/viewer/${studyId}`)}>
                <CardContent className="p-5 text-center">
                  <Ruler className="w-8 h-8 text-primary mx-auto mb-2" />
                  <h3 className="font-semibold text-sm">Visualizador DICOM</h3>
                  <p className="text-xs text-muted-foreground">Cortes, medições e curva panorâmica</p>
                </CardContent>
              </Card>
            </div>

            {/* Sample Report Upload - Copy Style */}
            <Card className="border-dashed border-2 border-primary/30">
              <CardHeader>
                <CardTitle className="text-base flex items-center gap-2">
                  <FileUp className="w-4 h-4 text-primary" />
                  Enviar Laudo Descritivo Modelo
                </CardTitle>
                <CardDescription>
                  Envie um laudo de refer\u00eancia (PDF) para que a IA regenere o laudo copiando o estilo, formato e terminologia do modelo.
                </CardDescription>
              </CardHeader>
              <CardContent>
                {!sampleReportFile ? (
                  <div className="space-y-3">
                    <input
                      ref={sampleReportInputRef}
                      type="file"
                      accept=".pdf,.docx,.doc,.txt"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) handleSampleReportUpload(file);
                      }}
                    />
                    <Button
                      variant="outline"
                      className="w-full h-20 border-dashed"
                      onClick={() => sampleReportInputRef.current?.click()}
                      disabled={uploadDocMutation.isPending}
                    >
                      {uploadDocMutation.isPending ? (
                        <>
                          <Loader2 className="w-5 h-5 mr-2 animate-spin" />
                          Extraindo texto...
                        </>
                      ) : (
                        <>
                          <FileUp className="w-5 h-5 mr-2" />
                          Clique para enviar laudo modelo (PDF, DOCX, TXT)
                        </>
                      )}
                    </Button>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="flex items-center gap-3 p-3 bg-muted/50 rounded-lg">
                      <FileText className="w-5 h-5 text-primary flex-shrink-0" />
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium truncate">{sampleReportFile.name}</p>
                        <p className="text-xs text-muted-foreground">
                          {sampleReportText ? `${sampleReportText.split(/\s+/).length} palavras extra\u00eddas` : "Processando..."}
                        </p>
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setSampleReportFile(null);
                          setSampleReportText("");
                        }}
                      >
                        <X className="w-4 h-4" />
                      </Button>
                    </div>
                    {sampleReportText && (
                      <div className="space-y-2">
                        <details className="text-sm">
                          <summary className="cursor-pointer text-muted-foreground hover:text-foreground">
                            Pr\u00e9-visualizar texto extra\u00eddo
                          </summary>
                          <div className="mt-2 p-3 bg-muted/30 rounded-lg max-h-40 overflow-y-auto text-xs text-muted-foreground whitespace-pre-wrap">
                            {sampleReportText.substring(0, 2000)}{sampleReportText.length > 2000 ? "..." : ""}
                          </div>
                        </details>
                        <Button
                          onClick={handleRegenerateWithStyle}
                          disabled={isRegenerating}
                          className="w-full"
                          size="lg"
                        >
                          {isRegenerating ? (
                            <>
                              <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                              Regenerando laudo no estilo do modelo...
                            </>
                          ) : (
                            <>
                              <Sparkles className="w-4 h-4 mr-2" />
                              Regenerar Laudo no Estilo do Modelo
                            </>
                          )}
                        </Button>
                      </div>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Findings summary */}
            {analysisResult?.findings && analysisResult.findings.length > 0 && (
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Achados ({analysisResult.findings.length})</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2">
                  {analysisResult.findings.map((f: any, i: number) => (
                    <div key={i} className="flex items-center gap-3 p-2 rounded-lg hover:bg-muted/50">
                      <Badge variant={f.severity === "critical" || f.severity === "high" ? "destructive" : "secondary"} className="text-xs w-16 justify-center">
                        {f.severity}
                      </Badge>
                      <span className="text-sm flex-1">{f.description}</span>
                      <span className="text-xs text-muted-foreground">{f.location}</span>
                    </div>
                  ))}
                </CardContent>
              </Card>
            )}

            {/* Bone measurements */}
            {analysisResult?.boneMeasurements && analysisResult.boneMeasurements.length > 0 && (
              <Card>
                <CardHeader>
                  <CardTitle className="text-base flex items-center gap-2">
                    <Ruler className="w-4 h-4" /> Medições Ósseas
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="space-y-2">
                    {analysisResult.boneMeasurements.map((m: any, i: number) => (
                      <div key={i} className="grid grid-cols-4 gap-2 p-2 rounded-lg hover:bg-muted/50 text-sm">
                        <span className="font-medium">{m.region}</span>
                        <span className="text-muted-foreground">{m.measurement}</span>
                        <span className="text-primary font-mono">{m.value}</span>
                        <span className="text-muted-foreground text-xs">{m.interpretation}</span>
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>
            )}

            {/* Report text - editable */}
            <Card>
              <CardHeader>
                <div className="flex items-center justify-between">
                  <CardTitle className="text-base">Laudo Radiológico</CardTitle>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setIsEditingReport(!isEditingReport)}
                  >
                    {isEditingReport ? "Cancelar" : "Editar Laudo"}
                  </Button>
                </div>
              </CardHeader>
              <CardContent>
                {isEditingReport ? (
                  <div className="space-y-3">
                    <Textarea
                      value={editedReportText}
                      onChange={(e) => setEditedReportText(e.target.value)}
                      rows={20}
                      className="font-mono text-sm"
                    />
                    <div className="flex justify-end gap-2">
                      <Button variant="outline" onClick={() => setIsEditingReport(false)}>Cancelar</Button>
                      <Button onClick={handleSaveReport}>Salvar Alterações</Button>
                    </div>
                  </div>
                ) : (
                  <div className="prose prose-sm prose-invert max-w-none">
                    {reportData ? (
                      <div className="space-y-4 text-sm">
                        {reportData.header && (
                          <div className="p-4 bg-muted/30 rounded-lg">
                            <h4 className="font-semibold mb-2">Dados do Paciente</h4>
                            <div className="grid grid-cols-2 gap-1">
                              <p>Paciente: {reportData.header.patientName}</p>
                              <p>ID: {reportData.header.patientId}</p>
                              <p>Data: {reportData.header.examDate}</p>
                              <p>Tipo: {reportData.header.examType}</p>
                              <p>Instituição: {reportData.header.institution}</p>
                              <p>Solicitante: {reportData.header.requestingPhysician}</p>
                            </div>
                          </div>
                        )}
                        {reportData.technique && (
                          <div>
                            <h4 className="font-semibold text-primary">Técnica</h4>
                            <p className="text-muted-foreground">{reportData.technique}</p>
                          </div>
                        )}
                        {reportData.findingsByRegion?.map((r: any, i: number) => (
                          <div key={i}>
                            <h4 className="font-semibold text-primary">{r.region}</h4>
                            <p className="text-muted-foreground">{r.findings}</p>
                          </div>
                        ))}
                        {reportData.measurements && (
                          <div>
                            <h4 className="font-semibold text-primary">Medições</h4>
                            <p className="text-muted-foreground">{reportData.measurements}</p>
                          </div>
                        )}
                        {reportData.diagnosticImpression && (
                          <div>
                            <h4 className="font-semibold text-primary">Impressão Diagnóstica</h4>
                            <p className="text-muted-foreground">{reportData.diagnosticImpression}</p>
                          </div>
                        )}
                        {reportData.conclusion && (
                          <div className="p-4 bg-primary/5 border border-primary/20 rounded-lg">
                            <h4 className="font-semibold text-primary">Conclusão</h4>
                            <p className="text-muted-foreground">{reportData.conclusion}</p>
                          </div>
                        )}
                        {reportData.recommendations && (
                          <div>
                            <h4 className="font-semibold text-primary">Recomendações</h4>
                            <p className="text-muted-foreground">{reportData.recommendations}</p>
                          </div>
                        )}
                      </div>
                    ) : (
                      <p className="text-muted-foreground whitespace-pre-wrap">{editedReportText}</p>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>

            {/* AI Bot Correction Section */}
            <Card className="border-primary/30">
              <CardHeader>
                <CardTitle className="text-base flex items-center gap-2">
                  <MessageSquare className="w-4 h-4 text-primary" />
                  Assistente de Correção do Laudo
                </CardTitle>
                <CardDescription>
                  Fale ou escreva correções para o laudo. A IA aplicará as alterações automaticamente.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {/* Chat history */}
                {chatHistory.length > 0 && (
                  <div className="max-h-60 overflow-y-auto space-y-2 p-3 bg-muted/30 rounded-lg">
                    {chatHistory.map((msg, i) => (
                      <div key={i} className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}>
                        <div className={`max-w-[80%] px-3 py-2 rounded-lg text-sm ${
                          msg.role === "user"
                            ? "bg-primary text-primary-foreground"
                            : "bg-muted text-muted-foreground"
                        }`}>
                          {msg.text}
                        </div>
                      </div>
                    ))}
                    <div ref={chatEndRef} />
                  </div>
                )}

                {/* Input area */}
                <div className="flex gap-2">
                  <Button
                    variant={isRecording ? "destructive" : "outline"}
                    size="icon"
                    onClick={isRecording ? handleStopRecording : handleStartRecording}
                    className="flex-shrink-0"
                    title={isRecording ? "Parar gravação" : "Gravar áudio"}
                  >
                    {isRecording ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                  </Button>
                  <Input
                    value={botMessage}
                    onChange={(e) => setBotMessage(e.target.value)}
                    placeholder="Ex: Adicione achado de lesão periapical no dente 36..."
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        handleBotSend();
                      }
                    }}
                    disabled={botProcessing}
                    className="flex-1"
                  />
                  <Button
                    onClick={handleBotSend}
                    disabled={!botMessage.trim() || botProcessing || !reportId}
                    size="icon"
                    className="flex-shrink-0"
                  >
                    {botProcessing ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Send className="w-4 h-4" />
                    )}
                  </Button>
                </div>

                {/* Quick correction suggestions */}
                <div className="flex flex-wrap gap-2">
                  {[
                    "Corrigir ortografia e gramática",
                    "Adicionar medições ósseas",
                    "Detalhar achados da ATM",
                    "Adicionar conclusão",
                    "Reformular em linguagem técnica",
                  ].map((suggestion) => (
                    <Button
                      key={suggestion}
                      variant="outline"
                      size="sm"
                      className="text-xs h-7"
                      onClick={() => {
                        setBotMessage(suggestion);
                      }}
                    >
                      {suggestion}
                    </Button>
                  ))}
                </div>
              </CardContent>
            </Card>

            {/* Footer disclaimer */}
            <div className="text-center text-xs text-muted-foreground p-4 bg-muted/30 rounded-lg">
              Este laudo foi gerado com auxílio de inteligência artificial (MedGemma 1.5) e deve ser conferido e validado por um radiologista habilitado.
            </div>

            <div className="flex justify-between pt-4">
              <Button variant="outline" onClick={() => navigate("/dashboard")}>
                <ArrowLeft className="w-4 h-4 mr-2" /> Dashboard
              </Button>
              <Button onClick={() => {
                setCurrentStep(1);
                setExamPurpose(null);
                setSelectedTemplateId(null);
                setDicomFiles([]);
                setParsedInfo({});
                setStudyId(null);
                setSliceUrls([]);
                setAnalysisResult(null);
                setReportId(null);
                setReportData(null);
                setSessionId(null);
                handleStartSession();
              }} size="lg">
                <Plus className="w-4 h-4 mr-2" /> Nova Análise
              </Button>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
