import { useAuth } from "@/_core/hooks/useAuth";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import { useLocation, useParams } from "wouter";
import { getLoginUrl } from "@/const";
import { useState, useRef, useEffect } from "react";
import {
  ArrowLeft, Check, Loader2, Brain,
  FileText, Ruler, Download, Plus, LogIn,
  Sparkles, FileUp, Pencil, X,
  Mic, MicOff, Send, MessageSquare, Image as ImageIcon
} from "lucide-react";

export default function Results() {
  const { user, loading: authLoading, isAuthenticated } = useAuth();
  const [, navigate] = useLocation();
  const params = useParams<{ id: string }>();
  const studyId = params.id ? parseInt(params.id) : null;

  // Report state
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
  const [generatingTemplatePdf, setGeneratingTemplatePdf] = useState(false);
  // Inline PDF preview — stores generated URLs for <iframe> display
  const [previewTemplatePdfUrl, setPreviewTemplatePdfUrl] = useState<string | null>(null);
  const [previewReportPdfUrl, setPreviewReportPdfUrl] = useState<string | null>(null);

  // Queries
  const { data: study, isLoading: studyLoading } = trpc.study.getById.useQuery(
    { id: studyId! },
    { enabled: !!studyId && isAuthenticated }
  );
  const { data: report, isLoading: reportLoading, refetch: refetchReport } = trpc.report.getByStudy.useQuery(
    { studyId: studyId! },
    { enabled: !!studyId && isAuthenticated }
  );

  // Mutations
  const generatePdf = trpc.report.generatePdf.useMutation();
  const generateDocx = trpc.report.generateDocx.useMutation();
  const updateReport = trpc.report.update.useMutation();
  const correctReportMutation = trpc.report.correctReport.useMutation();
  const generateTemplatePdfMutation = trpc.report.generateTemplatePdf.useMutation();
  const uploadDocMutation = trpc.template.uploadDocument.useMutation();
  const regenerateWithStyle = trpc.report.regenerateWithStyle.useMutation();

  const reportData = report?.content as any;
  const reportId = report?.id;

  useEffect(() => {
    if (report?.fullText) {
      setEditedReportText(report.fullText);
    }
  }, [report?.fullText]);

  // ========== HANDLERS ==========
  const handleDownloadPdf = async () => {
    if (!reportId) return;
    try {
      const result = await generatePdf.mutateAsync({ reportId });
      setPreviewReportPdfUrl(result.pdfUrl);
      toast.success("PDF gerado! Visualizando abaixo.");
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

  const handleSaveReport = async () => {
    if (!reportId) return;
    try {
      await updateReport.mutateAsync({
        id: reportId,
        fullText: editedReportText,
        status: "pending_review",
      });
      setIsEditingReport(false);
      refetchReport();
      toast.success("Laudo atualizado!");
    } catch (err: any) {
      toast.error(`Erro ao salvar: ${err.message}`);
    }
  };

  const handleGenerateTemplatePdf = async () => {
    if (!studyId) return;
    setGeneratingTemplatePdf(true);
    try {
      const sliceUrls = (study as any)?.sliceUrls || [];
      const captures: any = {
        axialSlices: sliceUrls.slice(0, Math.min(30, sliceUrls.length)),
        hasCurve: false,
      };
      const result = await generateTemplatePdfMutation.mutateAsync({
        studyId,
        captures,
      });
      setPreviewTemplatePdfUrl(result.pdfUrl);
      toast.success("Template PDF gerado! Visualizando abaixo.");
    } catch (err: any) {
      toast.error(`Erro ao gerar template: ${err.message}`);
    } finally {
      setGeneratingTemplatePdf(false);
    }
  };

  // Bot correction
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
      refetchReport();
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
        toast.info("Gravação capturada. Digite a correção ou use o botão enviar.");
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
      toast.success(`Texto extraído: ${result.metadata.wordCount} palavras`);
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
      });
      setEditedReportText(result.report?.fullText || "");
      refetchReport();
      toast.success("Laudo regenerado no estilo do modelo!");

      // Automatically generate and download the PDF with the model style
      if (result.report?.id) {
        toast.info("Gerando PDF com estilo do modelo...");
        try {
          const pdfResult = await generatePdf.mutateAsync({ reportId: result.report.id });
          if (pdfResult.pdfUrl) {
            const a = document.createElement("a");
            a.href = pdfResult.pdfUrl;
            a.download = `laudo_${study?.patientName || "paciente"}_${new Date().toISOString().split("T")[0]}.pdf`;
            a.target = "_blank";
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            toast.success("PDF do laudo baixado com sucesso!");
          }
        } catch (pdfErr: any) {
          toast.error(`Laudo regenerado, mas erro ao gerar PDF: ${pdfErr.message}`);
        }
      }
    } catch (err: any) {
      toast.error(`Erro ao regenerar laudo: ${err.message}`);
    } finally {
      setIsRegenerating(false);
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
            <CardDescription>Faça login para ver os resultados</CardDescription>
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

  if (studyLoading || reportLoading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="text-center">
          <Loader2 className="w-8 h-8 animate-spin text-primary mx-auto mb-4" />
          <p className="text-muted-foreground">Carregando resultados...</p>
        </div>
      </div>
    );
  }

  if (!study) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <Card className="max-w-md w-full mx-4">
          <CardContent className="p-8 text-center">
            <p className="text-muted-foreground mb-4">Estudo não encontrado</p>
            <Button onClick={() => navigate("/dashboard")}>Voltar ao Dashboard</Button>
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
              <ArrowLeft className="w-4 h-4 mr-1" /> Dashboard
            </Button>
            <div className="h-6 w-px bg-border" />
            <h1 className="text-lg font-semibold">Resultados</h1>
          </div>
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Brain className="w-4 h-4 text-primary" />
            <span>{study.patientName || "Paciente"}</span>
          </div>
        </div>
      </header>

      <main className="container py-8 max-w-4xl mx-auto space-y-6">
        {/* Success header */}
        <div className="text-center mb-8">
          <div className="w-16 h-16 bg-green-500/20 rounded-full flex items-center justify-center mx-auto mb-4">
            <Check className="w-8 h-8 text-green-500" />
          </div>
          <h2 className="text-2xl font-bold mb-2">Análise Concluída</h2>
          <p className="text-muted-foreground">
            {study.patientName} | {study.studyDate || "Data não informada"} | {study.modality || "TC"}
          </p>
        </div>

        {/* Quick actions */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <Card className="cursor-pointer hover:border-cyan-500/50 transition-all border-cyan-500/20 bg-gradient-to-br from-cyan-500/10 to-cyan-600/5" onClick={handleGenerateTemplatePdf}>
            <CardContent className="p-5 text-center">
              {generatingTemplatePdf ? (
                <Loader2 className="w-8 h-8 text-cyan-400 mx-auto mb-2 animate-spin" />
              ) : (
                <ImageIcon className="w-8 h-8 text-cyan-400 mx-auto mb-2" />
              )}
              <h3 className="font-semibold text-sm">Gerar Template PDF</h3>
              <p className="text-xs text-muted-foreground">Cortes com medições</p>
            </CardContent>
          </Card>
          <Card className="cursor-pointer hover:border-red-500/50 transition-all border-red-500/20 bg-gradient-to-br from-red-500/10 to-red-600/5" onClick={handleDownloadPdf}>
            <CardContent className="p-5 text-center">
              <FileText className="w-8 h-8 text-red-400 mx-auto mb-2" />
              <h3 className="font-semibold text-sm">Gerar Laudo PDF</h3>
              <p className="text-xs text-muted-foreground">Com logo e cabeçalho</p>
            </CardContent>
          </Card>
          <Card className="cursor-pointer hover:border-blue-500/50 transition-all border-blue-500/20 bg-gradient-to-br from-blue-500/10 to-blue-600/5" onClick={handleDownloadDocx}>
            <CardContent className="p-5 text-center">
              <FileText className="w-8 h-8 text-blue-400 mx-auto mb-2" />
              <h3 className="font-semibold text-sm">Laudo Editável</h3>
              <p className="text-xs text-muted-foreground">DOCX para Word</p>
            </CardContent>
          </Card>
          <Card className="cursor-pointer hover:border-primary/50 transition-all" onClick={() => navigate(`/viewer/${studyId}`)}>
            <CardContent className="p-5 text-center">
              <Ruler className="w-8 h-8 text-primary mx-auto mb-2" />
              <h3 className="font-semibold text-sm">Visualizador</h3>
              <p className="text-xs text-muted-foreground">Cortes e medições</p>
            </CardContent>
          </Card>
        </div>

        {/* ===== Inline PDF previews ===== */}
        {(previewTemplatePdfUrl || previewReportPdfUrl) && (
          <div className="space-y-4">
            {previewTemplatePdfUrl && (
              <Card className="border-cyan-500/30">
                <CardHeader className="pb-2">
                  <div className="flex items-center justify-between">
                    <CardTitle className="text-sm flex items-center gap-2">
                      <ImageIcon className="w-4 h-4 text-cyan-400" />
                      Template PDF — Cortes e Medições
                    </CardTitle>
                    <div className="flex gap-2">
                      <Button size="sm" variant="outline"
                        onClick={() => window.open(previewTemplatePdfUrl, "_blank")}>
                        <Download className="w-3 h-3 mr-1" /> Baixar
                      </Button>
                      <Button size="sm" variant="ghost"
                        onClick={() => setPreviewTemplatePdfUrl(null)}>
                        <X className="w-3 h-3" />
                      </Button>
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="p-0 pb-4 px-6">
                  <iframe
                    src={`${previewTemplatePdfUrl}#toolbar=0&navpanes=0&scrollbar=0`}
                    className="w-full rounded-lg border border-border bg-black"
                    style={{ height: "72vh", minHeight: 520 }}
                    title="Preview Template PDF"
                  />
                </CardContent>
              </Card>
            )}

            {previewReportPdfUrl && (
              <Card className="border-red-500/30">
                <CardHeader className="pb-2">
                  <div className="flex items-center justify-between">
                    <CardTitle className="text-sm flex items-center gap-2">
                      <FileText className="w-4 h-4 text-red-400" />
                      Laudo Radiológico PDF
                    </CardTitle>
                    <div className="flex gap-2">
                      <Button size="sm" variant="outline"
                        onClick={() => window.open(previewReportPdfUrl, "_blank")}>
                        <Download className="w-3 h-3 mr-1" /> Baixar
                      </Button>
                      <Button size="sm" variant="ghost"
                        onClick={() => setPreviewReportPdfUrl(null)}>
                        <X className="w-3 h-3" />
                      </Button>
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="p-0 pb-4 px-6">
                  <iframe
                    src={`${previewReportPdfUrl}#toolbar=0&navpanes=0&scrollbar=0`}
                    className="w-full rounded-lg border border-border bg-black"
                    style={{ height: "72vh", minHeight: 520 }}
                    title="Preview Laudo PDF"
                  />
                </CardContent>
              </Card>
            )}
          </div>
        )}

        {/* Sample Report Upload */}
        <Card className="border-dashed border-2 border-primary/30">
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <FileUp className="w-4 h-4 text-primary" />
              Enviar Laudo Descritivo Modelo
            </CardTitle>
            <CardDescription>
              Envie um laudo de referência (PDF) para que a IA regenere o laudo copiando o estilo.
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
                      Clique para enviar laudo modelo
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
                      {sampleReportText ? `${sampleReportText.split(/\s+/).length} palavras` : "Processando..."}
                    </p>
                  </div>
                  <Button variant="ghost" size="sm" onClick={() => { setSampleReportFile(null); setSampleReportText(""); }}>
                    <X className="w-4 h-4" />
                  </Button>
                </div>
                {sampleReportText && (
                  <Button
                    onClick={handleRegenerateWithStyle}
                    disabled={isRegenerating}
                    className="w-full"
                    size="lg"
                  >
                    {isRegenerating ? (
                      <>
                        <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                        Regenerando...
                      </>
                    ) : (
                      <>
                        <Sparkles className="w-4 h-4 mr-2" />
                        Regenerar Laudo no Estilo do Modelo
                      </>
                    )}
                  </Button>
                )}
              </div>
            )}
          </CardContent>
        </Card>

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
                {isEditingReport ? "Cancelar" : <><Pencil className="w-3 h-3 mr-1" /> Editar Laudo</>}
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
                  <p className="text-muted-foreground whitespace-pre-wrap">{editedReportText || "Nenhum laudo disponível"}</p>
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
                  onClick={() => setBotMessage(suggestion)}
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
          <Button onClick={() => navigate("/new")} size="lg">
            <Plus className="w-4 h-4 mr-2" /> Nova Análise
          </Button>
        </div>
      </main>
    </div>
  );
}
