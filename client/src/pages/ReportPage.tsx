import AppLayout from "@/components/AppLayout";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { useParams } from "wouter";
import { useState, useEffect } from "react";
import { toast } from "sonner";
import { Link } from "wouter";
import { Streamdown } from "streamdown";
import {
  FileText,
  Download,
  Loader2,
  ArrowLeft,
  Brain,
  CheckCircle,
  Edit3,
  Save,
  FileDown,
  AlertTriangle,
  Printer,
  Eye,
  Clock,
} from "lucide-react";

export default function ReportPage() {
  const params = useParams<{ id: string }>();
  const studyId = parseInt(params.id || "0");

  const { data: study } = trpc.study.getById.useQuery(
    { id: studyId },
    { enabled: studyId > 0 }
  );
  const { data: report, refetch: refetchReport } = trpc.report.getByStudy.useQuery(
    { studyId },
    { enabled: studyId > 0 }
  );
  const { data: studyFindings } = trpc.finding.listByStudy.useQuery(
    { studyId },
    { enabled: studyId > 0 }
  );

  const generateReport = trpc.report.generate.useMutation();
  const updateReport = trpc.report.update.useMutation();
  const generatePdf = trpc.report.generatePdf.useMutation();
  const generateDocx = trpc.report.generateDocx.useMutation();

  const [editing, setEditing] = useState(false);
  const [editText, setEditText] = useState("");
  const [editConclusion, setEditConclusion] = useState("");
  const [generating, setGenerating] = useState(false);

  useEffect(() => {
    if (report) {
      setEditText(report.fullText || "");
      setEditConclusion(report.conclusion || "");
    }
  }, [report]);

  const handleGenerate = async () => {
    setGenerating(true);
    try {
      await generateReport.mutateAsync({ studyId });
      await refetchReport();
      toast.success("Laudo gerado com sucesso!");
    } catch (error: any) {
      toast.error(`Erro ao gerar laudo: ${error.message}`);
    } finally {
      setGenerating(false);
    }
  };

  const handleSave = async () => {
    if (!report) return;
    try {
      await updateReport.mutateAsync({
        id: report.id,
        fullText: editText,
        conclusion: editConclusion,
      });
      setEditing(false);
      await refetchReport();
      toast.success("Laudo salvo com sucesso!");
    } catch (error: any) {
      toast.error(`Erro ao salvar: ${error.message}`);
    }
  };

  const handleApprove = async () => {
    if (!report) return;
    try {
      await updateReport.mutateAsync({
        id: report.id,
        status: "approved",
      });
      await refetchReport();
      toast.success("Laudo aprovado!");
    } catch (error: any) {
      toast.error(`Erro: ${error.message}`);
    }
  };

  const handleDownloadPdf = async () => {
    if (!report) return;
    try {
      const { pdfUrl } = await generatePdf.mutateAsync({ reportId: report.id });
      window.open(pdfUrl, "_blank");
      toast.success("PDF gerado!");
    } catch (error: any) {
      toast.error(`Erro ao gerar PDF: ${error.message}`);
    }
  };

  const handleDownloadDocx = async () => {
    if (!report) return;
    try {
      const { docxUrl } = await generateDocx.mutateAsync({ reportId: report.id });
      window.open(docxUrl, "_blank");
      toast.success("DOCX gerado!");
    } catch (error: any) {
      toast.error(`Erro ao gerar DOCX: ${error.message}`);
    }
  };

  const reportContent = report?.content as any;

  const statusConfig: Record<string, { label: string; color: string; icon: any }> = {
    draft: { label: "Rascunho", color: "bg-yellow-500/15 text-yellow-400 border-yellow-500/30", icon: Edit3 },
    pending_review: { label: "Em Revisão", color: "bg-blue-500/15 text-blue-400 border-blue-500/30", icon: Eye },
    approved: { label: "Aprovado", color: "bg-green-500/15 text-green-400 border-green-500/30", icon: CheckCircle },
    rejected: { label: "Rejeitado", color: "bg-red-500/15 text-red-400 border-red-500/30", icon: AlertTriangle },
  };

  return (
    <AppLayout>
      <div className="container py-8 max-w-5xl mx-auto">
        {/* Header */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 mb-6">
          <div className="flex items-center gap-3">
            <Link href={`/viewer/${studyId}`}>
              <Button variant="ghost" size="sm" className="gap-1.5">
                <ArrowLeft className="h-4 w-4" />
                Visualizador
              </Button>
            </Link>
            <div className="h-6 w-px bg-border/50" />
            <div>
              <h1 className="text-xl font-bold tracking-tight">Laudo Radiológico</h1>
              <p className="text-xs text-muted-foreground">
                {study?.patientName || "Paciente"} • {study?.studyDate || ""}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {!report ? (
              <Button
                className="gap-2 shadow-lg shadow-primary/20"
                onClick={handleGenerate}
                disabled={generating}
              >
                {generating ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Brain className="h-4 w-4" />
                )}
                {generating ? "Gerando Laudo..." : "Gerar Laudo com IA"}
              </Button>
            ) : (
              <>
                {report.status !== "approved" && (
                  <>
                    {editing ? (
                      <Button size="sm" className="gap-1.5" onClick={handleSave}>
                        <Save className="h-4 w-4" />
                        Salvar
                      </Button>
                    ) : (
                      <Button variant="outline" size="sm" className="gap-1.5" onClick={() => setEditing(true)}>
                        <Edit3 className="h-4 w-4" />
                        Editar
                      </Button>
                    )}
                    <Button
                      variant="outline"
                      size="sm"
                      className="gap-1.5 border-green-500/30 text-green-400 hover:bg-green-500/10"
                      onClick={handleApprove}
                    >
                      <CheckCircle className="h-4 w-4" />
                      Aprovar
                    </Button>
                  </>
                )}
                <Button
                  variant="outline"
                  size="sm"
                  className="gap-1.5"
                  onClick={handleDownloadPdf}
                  disabled={generatePdf.isPending}
                >
                  {generatePdf.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileDown className="h-4 w-4" />}
                  PDF
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="gap-1.5"
                  onClick={handleDownloadDocx}
                  disabled={generateDocx.isPending}
                >
                  {generateDocx.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                  DOCX
                </Button>
              </>
            )}
          </div>
        </div>

        {/* Report Content */}
        {!report ? (
          <Card className="p-12 bg-card/30 border-border/30 text-center">
            <FileText className="h-16 w-16 text-muted-foreground/30 mx-auto mb-4" />
            <h3 className="text-lg font-semibold mb-2">Nenhum laudo gerado</h3>
            <p className="text-muted-foreground text-sm mb-2">
              {studyFindings && studyFindings.length > 0
                ? `${studyFindings.length} achados detectados pela IA. Gere o laudo para revisão.`
                : "Execute a análise por IA primeiro para detectar achados, depois gere o laudo."}
            </p>
            {(!studyFindings || studyFindings.length === 0) && (
              <Link href={`/viewer/${studyId}`}>
                <Button variant="outline" className="gap-2 mt-4">
                  <Eye className="h-4 w-4" />
                  Ir para o Visualizador
                </Button>
              </Link>
            )}
          </Card>
        ) : (
          <div className="space-y-6">
            {/* Status Bar */}
            <div className="flex items-center gap-3">
              {(() => {
                const status = statusConfig[report.status] || statusConfig.draft;
                const StatusIcon = status.icon;
                return (
                  <Badge variant="outline" className={`${status.color} gap-1`}>
                    <StatusIcon className="h-3 w-3" />
                    {status.label}
                  </Badge>
                );
              })()}
              <span className="text-xs text-muted-foreground flex items-center gap-1">
                <Clock className="h-3 w-3" />
                Gerado em {new Date(report.createdAt).toLocaleString("pt-BR")}
              </span>
            </div>

            {/* Report Document */}
            <Card className="bg-card/50 border-border/50 overflow-hidden">
              {/* Report Header */}
              <div className="p-6 border-b border-border/30 bg-primary/5">
                <div className="text-center">
                  <h2 className="text-xl font-bold tracking-tight">LAUDO RADIOLÓGICO</h2>
                  <p className="text-sm text-muted-foreground">Tomografia Computadorizada Odontológica</p>
                </div>
              </div>

              <div className="p-6 space-y-6">
                {/* Patient Data */}
                <div>
                  <h3 className="text-sm font-bold uppercase tracking-wider text-primary mb-3">Dados do Paciente</h3>
                  <div className="grid grid-cols-2 md:grid-cols-3 gap-3 text-sm">
                    {[
                      { label: "Paciente", value: reportContent?.header?.patientName || study?.patientName },
                      { label: "ID", value: reportContent?.header?.patientId || study?.patientId },
                      { label: "Data do Exame", value: reportContent?.header?.examDate || study?.studyDate },
                      { label: "Tipo de Exame", value: reportContent?.header?.examType || "TC Odontológica" },
                      { label: "Instituição", value: reportContent?.header?.institution || study?.institutionName },
                      { label: "Médico Solicitante", value: reportContent?.header?.requestingPhysician || study?.referringPhysician },
                    ].map((field) => (
                      <div key={field.label}>
                        <p className="text-[10px] text-muted-foreground uppercase tracking-wider">{field.label}</p>
                        <p className="font-medium">{field.value || "N/I"}</p>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="h-px bg-border/30" />

                {/* Technique */}
                {reportContent?.technique && (
                  <div>
                    <h3 className="text-sm font-bold uppercase tracking-wider text-primary mb-2">Técnica</h3>
                    <p className="text-sm text-foreground/90 leading-relaxed">{reportContent.technique}</p>
                  </div>
                )}

                {/* Findings by Region */}
                {reportContent?.findingsByRegion && reportContent.findingsByRegion.length > 0 && (
                  <div>
                    <h3 className="text-sm font-bold uppercase tracking-wider text-primary mb-3">Achados por Região</h3>
                    <div className="space-y-3">
                      {reportContent.findingsByRegion.map((region: any, i: number) => (
                        <div key={i} className="pl-4 border-l-2 border-primary/30">
                          <h4 className="text-sm font-semibold mb-1">{region.region}</h4>
                          <p className="text-sm text-foreground/80 leading-relaxed">{region.findings}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Measurements */}
                {reportContent?.measurements && (
                  <div>
                    <h3 className="text-sm font-bold uppercase tracking-wider text-primary mb-2">Medições</h3>
                    <p className="text-sm text-foreground/90 leading-relaxed">{reportContent.measurements}</p>
                  </div>
                )}

                {/* Diagnostic Impression */}
                {reportContent?.diagnosticImpression && (
                  <div>
                    <h3 className="text-sm font-bold uppercase tracking-wider text-primary mb-2">Impressão Diagnóstica</h3>
                    <p className="text-sm text-foreground/90 leading-relaxed">{reportContent.diagnosticImpression}</p>
                  </div>
                )}

                <div className="h-px bg-border/30" />

                {/* Conclusion */}
                <div>
                  <h3 className="text-sm font-bold uppercase tracking-wider text-primary mb-2">Conclusão</h3>
                  {editing ? (
                    <Textarea
                      value={editConclusion || reportContent?.conclusion || ""}
                      onChange={(e) => setEditConclusion(e.target.value)}
                      className="min-h-[100px] bg-background/50"
                      placeholder="Conclusão do laudo..."
                    />
                  ) : (
                    <p className="text-sm text-foreground/90 leading-relaxed font-medium">
                      {report.conclusion || reportContent?.conclusion || "Sem conclusão"}
                    </p>
                  )}
                </div>

                {/* Recommendations */}
                {reportContent?.recommendations && (
                  <div>
                    <h3 className="text-sm font-bold uppercase tracking-wider text-primary mb-2">Recomendações</h3>
                    <p className="text-sm text-foreground/90 leading-relaxed">{reportContent.recommendations}</p>
                  </div>
                )}

                {/* Full Text (editable) */}
                {editing && (
                  <div>
                    <h3 className="text-sm font-bold uppercase tracking-wider text-primary mb-2">Texto Completo do Laudo</h3>
                    <Textarea
                      value={editText}
                      onChange={(e) => setEditText(e.target.value)}
                      className="min-h-[300px] bg-background/50 font-mono text-xs"
                      placeholder="Texto completo do laudo..."
                    />
                  </div>
                )}

                <div className="h-px bg-border/30" />

                {/* Signature Area */}
                <div className="text-center pt-4">
                  <div className="inline-block border-t-2 border-foreground/20 pt-2 px-16">
                    <p className="text-sm font-medium">Radiologista</p>
                    <p className="text-xs text-muted-foreground">CRO: ________________</p>
                  </div>
                </div>

                {/* Disclaimer */}
                <div className="bg-primary/5 rounded-lg p-3 text-center">
                  <p className="text-[11px] text-muted-foreground italic">
                    Este laudo foi gerado com auxílio de inteligência artificial (MedGemma 1.5) e deve ser conferido e validado por um radiologista habilitado.
                  </p>
                </div>
              </div>
            </Card>
          </div>
        )}
      </div>
    </AppLayout>
  );
}
