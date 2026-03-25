import AppLayout from "@/components/AppLayout";
import { useAuth } from "@/_core/hooks/useAuth";
import { getLoginUrl } from "@/const";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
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
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { toast } from "sonner";
import {
  Plus, FileText, Edit, Trash2, Upload, Eye, Copy,
  ClipboardList, CheckCircle2, BookOpen, Stethoscope,
  Brain, Image as ImageIcon, X, Loader2, FileUp,
  Sparkles, ArrowRight, AlertCircle, Building2, Phone, Mail, User,
} from "lucide-react";
import { useState, useRef, useCallback } from "react";
import DocumentUploadDropzone, { type ExtractedData } from "@/components/DocumentUploadDropzone";

const EXAM_TYPES = [
  { value: "panoramic", label: "Panorâmica" },
  { value: "periapical", label: "Periapical" },
  { value: "cbct_full", label: "CBCT Completa" },
  { value: "cbct_segmented", label: "CBCT Segmentada" },
  { value: "atm", label: "ATM" },
  { value: "sinus", label: "Seios da Face" },
  { value: "implant_planning", label: "Planejamento de Implante" },
  { value: "orthodontic", label: "Ortodôntico" },
  { value: "endodontic", label: "Endodôntico" },
  { value: "other", label: "Outro" },
];

const DEFAULT_CHECKLISTS: Record<string, string[]> = {
  cbct_full: [
    "Avaliar integridade das estruturas ósseas maxilares e mandibulares",
    "Verificar presença de lesões periapicais",
    "Avaliar canal mandibular e forames mentonianos",
    "Verificar seios maxilares",
    "Avaliar ATM bilateralmente",
    "Verificar presença de dentes inclusos/impactados",
    "Avaliar perdas ósseas periodontais",
    "Verificar fraturas ou trincas radiculares",
    "Avaliar reabsorções radiculares",
    "Verificar calcificações em tecidos moles",
  ],
  implant_planning: [
    "Medir altura óssea disponível na região",
    "Medir espessura óssea vestíbulo-lingual",
    "Avaliar qualidade óssea (cortical/medular)",
    "Identificar estruturas nobres (canal mandibular, seio maxilar)",
    "Verificar distância até dentes adjacentes",
    "Avaliar necessidade de enxerto ósseo",
    "Classificar rebordo alveolar (Lekholm & Zarb)",
    "Verificar presença de patologias na região",
  ],
  atm: [
    "Avaliar morfologia condilar bilateral",
    "Verificar espaço articular",
    "Avaliar fossa mandibular",
    "Verificar presença de osteófitos",
    "Avaliar erosões na superfície articular",
    "Verificar esclerose subcondral",
    "Avaliar aplainamento condilar",
    "Verificar assimetria condilar",
  ],
  endodontic: [
    "Avaliar número e morfologia dos canais radiculares",
    "Verificar presença de lesão periapical",
    "Medir comprimento radicular",
    "Avaliar curvatura dos canais",
    "Verificar presença de reabsorção",
    "Avaliar perfurações radiculares",
    "Verificar fraturas radiculares",
    "Avaliar qualidade de tratamentos endodônticos prévios",
  ],
};

interface TemplateFormData {
  name: string;
  description: string;
  examType: string;
  anatomicalRegion: string;
  aiInstructions: string;
  checklist: string[];
  sampleReport: string;
  terminology: Record<string, string>;
  isPublic: boolean;
  // Visual template fields
  clinicName: string;
  clinicAddress: string;
  clinicPhone: string;
  clinicEmail: string;
  radiologistName: string;
  radiologistCro: string;
  footerText: string;
}

const emptyForm: TemplateFormData = {
  name: "",
  description: "",
  examType: "cbct_full",
  anatomicalRegion: "",
  aiInstructions: "",
  checklist: [],
  sampleReport: "",
  terminology: {},
  isPublic: false,
  clinicName: "",
  clinicAddress: "",
  clinicPhone: "",
  clinicEmail: "",
  radiologistName: "",
  radiologistCro: "",
  footerText: "",
};

export default function Templates() {
  const { user, loading: authLoading } = useAuth();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState<TemplateFormData>({ ...emptyForm });
  const [newCheckItem, setNewCheckItem] = useState("");
  const [newTermKey, setNewTermKey] = useState("");
  const [newTermValue, setNewTermValue] = useState("");
  const [viewingTemplate, setViewingTemplate] = useState<any>(null);
  const [activeTab, setActiveTab] = useState("import");
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Import document state
  const [importProcessing, setImportProcessing] = useState(false);
  const [importProgress, setImportProgress] = useState(0);
  const [importedData, setImportedData] = useState<ExtractedData | null>(null);
  const [importMode, setImportMode] = useState<"smart" | "simple">("smart");
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [templateToDelete, setTemplateToDelete] = useState<{ id: number; name: string } | null>(null);

  const utils = trpc.useUtils();
  const { data: templates, isLoading } = trpc.template.list.useQuery(undefined, {
    enabled: !!user,
  });

  const createMutation = trpc.template.create.useMutation({
    onSuccess: () => {
      toast.success("Modelo criado com sucesso!");
      utils.template.list.invalidate();
      closeDialog();
    },
    onError: (err) => toast.error(`Erro ao criar modelo: ${err.message}`),
  });

  const updateMutation = trpc.template.update.useMutation({
    onSuccess: () => {
      toast.success("Modelo atualizado com sucesso!");
      utils.template.list.invalidate();
      closeDialog();
    },
    onError: (err) => toast.error(`Erro ao atualizar: ${err.message}`),
  });

  const deleteMutation = trpc.template.delete.useMutation({
    onSuccess: () => {
      toast.success("Modelo removido!");
      utils.template.list.invalidate();
    },
    onError: (err) => toast.error(`Erro ao remover: ${err.message}`),
  });

  const uploadRefImageMutation = trpc.template.uploadReferenceImage.useMutation({
    onSuccess: () => {
      toast.success("Imagem de referência adicionada!");
      utils.template.list.invalidate();
    },
    onError: (err) => toast.error(`Erro ao enviar imagem: ${err.message}`),
  });

  const uploadDocMutation = trpc.template.uploadDocument.useMutation();
  const importDocMutation = trpc.template.importFromDocument.useMutation();
  const uploadLogoMutation = trpc.template.uploadLogo.useMutation();
  const uploadTemplatePdfMutation = trpc.template.uploadTemplatePdf.useMutation();

  if (authLoading) {
    return (
      <AppLayout>
        <div className="flex items-center justify-center min-h-[60vh]">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
        </div>
      </AppLayout>
    );
  }

  if (!user) {
    return (
      <AppLayout>
        <div className="container py-20 text-center">
          <Brain className="h-16 w-16 mx-auto mb-6 text-primary/50" />
          <h2 className="text-2xl font-bold mb-4">Acesso Restrito</h2>
          <p className="text-muted-foreground mb-6">Faça login para gerenciar modelos de exames.</p>
          <Button onClick={() => { window.location.href = getLoginUrl(); }}>Entrar</Button>
        </div>
      </AppLayout>
    );
  }

  function closeDialog() {
    setDialogOpen(false);
    setEditingId(null);
    setForm({ ...emptyForm });
    setNewCheckItem("");
    setNewTermKey("");
    setNewTermValue("");
    setImportedData(null);
    setImportProcessing(false);
    setImportProgress(0);
    setActiveTab("import");
  }

  function openCreateDialog() {
    setEditingId(null);
    setForm({ ...emptyForm });
    setImportedData(null);
    setActiveTab("import");
    setDialogOpen(true);
  }

  function openEditDialog(template: any) {
    setEditingId(template.id);
    setForm({
      name: template.name || "",
      description: template.description || "",
      examType: template.examType || "cbct_full",
      anatomicalRegion: template.anatomicalRegion || "",
      aiInstructions: template.aiInstructions || "",
      checklist: (template.checklist as string[]) || [],
      sampleReport: template.sampleReport || "",
      terminology: (template.terminology as Record<string, string>) || {},
      isPublic: template.isPublic || false,
      clinicName: template.clinicName || "",
      clinicAddress: template.clinicAddress || "",
      clinicPhone: template.clinicPhone || "",
      clinicEmail: template.clinicEmail || "",
      radiologistName: template.radiologistName || "",
      radiologistCro: template.radiologistCro || "",
      footerText: template.footerText || "",
    });
    setImportedData(null);
    setActiveTab("basic");
    setDialogOpen(true);
  }

  function handleSave() {
    if (!form.name.trim()) {
      toast.error("Nome do modelo é obrigatório");
      return;
    }

    const data = {
      name: form.name,
      description: form.description || undefined,
      examType: form.examType as any,
      anatomicalRegion: form.anatomicalRegion || undefined,
      aiInstructions: form.aiInstructions || undefined,
      checklist: form.checklist.length > 0 ? form.checklist : undefined,
      sampleReport: form.sampleReport || undefined,
      terminology: Object.keys(form.terminology).length > 0 ? form.terminology : undefined,
      isPublic: form.isPublic,
      clinicName: form.clinicName || undefined,
      clinicAddress: form.clinicAddress || undefined,
      clinicPhone: form.clinicPhone || undefined,
      clinicEmail: form.clinicEmail || undefined,
      radiologistName: form.radiologistName || undefined,
      radiologistCro: form.radiologistCro || undefined,
      footerText: form.footerText || undefined,
    };

    if (editingId) {
      updateMutation.mutate({ id: editingId, ...data });
    } else {
      createMutation.mutate(data);
    }
  }

  function addChecklistItem() {
    if (newCheckItem.trim()) {
      setForm(prev => ({ ...prev, checklist: [...prev.checklist, newCheckItem.trim()] }));
      setNewCheckItem("");
    }
  }

  function removeChecklistItem(index: number) {
    setForm(prev => ({ ...prev, checklist: prev.checklist.filter((_, i) => i !== index) }));
  }

  function loadDefaultChecklist() {
    const defaults = DEFAULT_CHECKLISTS[form.examType];
    if (defaults) {
      setForm(prev => ({ ...prev, checklist: [...defaults] }));
      toast.success("Checklist padrão carregado!");
    } else {
      toast.info("Não há checklist padrão para este tipo de exame");
    }
  }

  function addTerminology() {
    if (newTermKey.trim() && newTermValue.trim()) {
      setForm(prev => ({
        ...prev,
        terminology: { ...prev.terminology, [newTermKey.trim()]: newTermValue.trim() },
      }));
      setNewTermKey("");
      setNewTermValue("");
    }
  }

  function removeTerminology(key: string) {
    setForm(prev => {
      const newTerms = { ...prev.terminology };
      delete newTerms[key];
      return { ...prev, terminology: newTerms };
    });
  }

  // Handle document file selection for import
  const handleDocumentFileSelected = useCallback(async (file: File) => {
    setImportProcessing(true);
    setImportProgress(10);

    try {
      // Read file as base64
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const result = reader.result as string;
          const base64Data = result.split(",")[1] || result;
          resolve(base64Data);
        };
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });

      setImportProgress(30);

      if (importMode === "smart") {
        // Smart import: extract + AI analysis
        setImportProgress(40);
        const result = await importDocMutation.mutateAsync({
          fileData: base64,
          filename: file.name,
          mimeType: file.type || undefined,
        });

        setImportProgress(90);

        const extractedData: ExtractedData = {
          fileUrl: result.fileUrl,
          text: result.extracted.text,
          sections: result.extracted.sections,
          metadata: result.extracted.metadata,
          suggestions: result.suggestions,
        };

        setImportedData(extractedData);

        // Auto-fill form with AI suggestions
        if (result.suggestions) {
          const s = result.suggestions;
          setForm(prev => ({
            ...prev,
            name: s.suggestedName || prev.name,
            description: s.suggestedDescription || prev.description,
            examType: mapExamType(s.suggestedExamType || "") || prev.examType,
            aiInstructions: s.suggestedAiInstructions || prev.aiInstructions,
            checklist: s.suggestedChecklist?.length ? s.suggestedChecklist : prev.checklist,
            sampleReport: s.sampleReport || result.extracted.text,
          }));
          toast.success("Documento importado e analisado pela IA! Campos preenchidos automaticamente.");
        }
      } else {
        // Simple import: extract text only
        setImportProgress(50);
        const result = await uploadDocMutation.mutateAsync({
          fileData: base64,
          filename: file.name,
          mimeType: file.type || undefined,
        });

        setImportProgress(90);

        const extractedData: ExtractedData = {
          fileUrl: result.fileUrl,
          text: result.text,
          sections: result.sections,
          metadata: result.metadata,
        };

        setImportedData(extractedData);

        // Fill sample report with extracted text
        setForm(prev => ({
          ...prev,
          sampleReport: result.text,
          name: prev.name || file.name.replace(/\.[^.]+$/, ""),
        }));

        toast.success("Texto extraído com sucesso! Preencha os campos manualmente.");
      }

      setImportProgress(100);
    } catch (err: any) {
      toast.error(`Erro ao processar documento: ${err.message}`);
    } finally {
      setImportProcessing(false);
    }
  }, [importMode, importDocMutation, uploadDocMutation]);

  // Apply AI suggestions to form
  function applySuggestions() {
    if (!importedData?.suggestions) return;
    const s = importedData.suggestions;
    setForm(prev => ({
      ...prev,
      name: s.suggestedName || prev.name,
      description: s.suggestedDescription || prev.description,
      examType: mapExamType(s.suggestedExamType || "") || prev.examType,
      aiInstructions: s.suggestedAiInstructions || prev.aiInstructions,
      checklist: s.suggestedChecklist?.length ? s.suggestedChecklist : prev.checklist,
      sampleReport: s.sampleReport || prev.sampleReport,
    }));
    toast.success("Sugestões da IA aplicadas!");
    setActiveTab("basic");
  }

  function mapExamType(suggested: string): string {
    const map: Record<string, string> = {
      "CBCT": "cbct_full",
      "cbct": "cbct_full",
      "panoramic": "panoramic",
      "periapical": "periapical",
      "cephalometric": "orthodontic",
      "other": "other",
    };
    return map[suggested] || suggested || "";
  }

  function handleReferenceImageUpload(templateId: number, e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const base64 = (ev.target?.result as string).split(",")[1];
      uploadRefImageMutation.mutate({
        templateId,
        imageData: base64,
        filename: file.name,
      });
    };
    reader.readAsDataURL(file);
  }

  const examTypeLabel = (val: string) => EXAM_TYPES.find(t => t.value === val)?.label || val;

  return (
    <AppLayout>
      <div className="container py-8">
        {/* Header */}
        <div className="flex items-center justify-between mb-8">
          <div>
            <h1 className="text-3xl font-bold tracking-tight flex items-center gap-3">
              <ClipboardList className="h-8 w-8 text-primary" />
              Modelos de Exames
            </h1>
            <p className="text-muted-foreground mt-1">
              Crie e gerencie modelos de referência para a IA gerar laudos baseados nos seus padrões.
            </p>
          </div>
          <div className="flex gap-2">
            <Button onClick={openCreateDialog} className="gap-2">
              <Plus className="h-4 w-4" />
              Novo Modelo
            </Button>
          </div>
        </div>

        {/* Templates Grid */}
        {isLoading ? (
          <div className="flex items-center justify-center py-20">
            <Loader2 className="h-8 w-8 animate-spin text-primary" />
          </div>
        ) : !templates || templates.length === 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <Card className="border-dashed">
              <CardContent className="flex flex-col items-center justify-center py-16">
                <BookOpen className="h-16 w-16 text-muted-foreground/30 mb-4" />
                <h3 className="text-lg font-semibold mb-2">Criar Modelo Manual</h3>
                <p className="text-muted-foreground text-center max-w-md mb-6">
                  Configure manualmente todos os campos do modelo de exame.
                </p>
                <Button onClick={() => { openCreateDialog(); setActiveTab("basic"); }} variant="outline" className="gap-2">
                  <Plus className="h-4 w-4" />
                  Criar do Zero
                </Button>
              </CardContent>
            </Card>

            <Card className="border-dashed border-primary/30 bg-primary/5">
              <CardContent className="flex flex-col items-center justify-center py-16">
                <FileUp className="h-16 w-16 text-primary/50 mb-4" />
                <h3 className="text-lg font-semibold mb-2">Importar Laudo Existente</h3>
                <p className="text-muted-foreground text-center max-w-md mb-6">
                  Faça upload de um PDF, DOCX ou TXT com um laudo existente e a IA criará o modelo automaticamente.
                </p>
                <Button onClick={() => { openCreateDialog(); setActiveTab("import"); }} className="gap-2">
                  <Upload className="h-4 w-4" />
                  Importar Documento
                </Button>
              </CardContent>
            </Card>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {templates.map((template) => (
              <Card key={template.id} className="group hover:border-primary/30 transition-colors">
                <CardHeader className="pb-3">
                  <div className="flex items-start justify-between">
                    <div className="flex-1 min-w-0">
                      <CardTitle className="text-base truncate">{template.name}</CardTitle>
                      <CardDescription className="mt-1 line-clamp-2">
                        {template.description || "Sem descrição"}
                      </CardDescription>
                    </div>
                    <Badge variant="outline" className="ml-2 shrink-0 text-xs">
                      {examTypeLabel(template.examType)}
                    </Badge>
                  </div>
                </CardHeader>
                <CardContent>
                  <div className="space-y-3">
                    <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
                      {template.checklist && Array.isArray(template.checklist) ? (
                        <span className="flex items-center gap-1">
                          <CheckCircle2 className="h-3 w-3" />
                          {String((template.checklist as string[]).length)} itens no checklist
                        </span>
                      ) : null}
                      {template.referenceImages && Array.isArray(template.referenceImages) ? (
                        <span className="flex items-center gap-1">
                          <ImageIcon className="h-3 w-3" />
                          {String((template.referenceImages as string[]).length)} imagens
                        </span>
                      ) : null}
                      {template.isPublic && (
                        <Badge variant="secondary" className="text-xs px-1.5 py-0">Público</Badge>
                      )}
                    </div>

                    {template.anatomicalRegion && (
                      <p className="text-xs text-muted-foreground">
                        <span className="font-medium">Região:</span> {template.anatomicalRegion}
                      </p>
                    )}

                    <div className="flex gap-2 pt-2">
                      <Button
                        size="sm"
                        variant="outline"
                        className="flex-1 gap-1.5"
                        onClick={() => setViewingTemplate(template)}
                      >
                        <Eye className="h-3.5 w-3.5" />
                        Ver
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="flex-1 gap-1.5"
                        onClick={() => openEditDialog(template)}
                      >
                        <Edit className="h-3.5 w-3.5" />
                        Editar
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="gap-1.5 text-destructive hover:text-destructive"
                        onClick={() => {
                          setTemplateToDelete({ id: template.id, name: template.name });
                          setDeleteConfirmOpen(true);
                        }}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}

        {/* View Template Dialog */}
        <Dialog open={!!viewingTemplate} onOpenChange={(open) => { if (!open) setViewingTemplate(null); }}>
          <DialogContent className="max-w-2xl max-h-[85vh]">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <FileText className="h-5 w-5 text-primary" />
                {viewingTemplate?.name}
              </DialogTitle>
              <DialogDescription>
                {examTypeLabel(viewingTemplate?.examType || "")} {viewingTemplate?.anatomicalRegion ? `- ${viewingTemplate.anatomicalRegion}` : ""}
              </DialogDescription>
            </DialogHeader>
            <ScrollArea className="max-h-[60vh] pr-4">
              <div className="space-y-4">
                {viewingTemplate?.description && (
                  <div>
                    <h4 className="text-sm font-semibold mb-1">Descrição</h4>
                    <p className="text-sm text-muted-foreground">{viewingTemplate.description}</p>
                  </div>
                )}
                {viewingTemplate?.aiInstructions && (
                  <div>
                    <h4 className="text-sm font-semibold mb-1">Instruções para a IA</h4>
                    <p className="text-sm text-muted-foreground whitespace-pre-wrap">{viewingTemplate.aiInstructions}</p>
                  </div>
                )}
                {viewingTemplate?.checklist && Array.isArray(viewingTemplate.checklist) && (viewingTemplate.checklist as string[]).length > 0 && (
                  <div>
                    <h4 className="text-sm font-semibold mb-2">Checklist</h4>
                    <ul className="space-y-1">
                      {(viewingTemplate.checklist as string[]).map((item: string, i: number) => (
                        <li key={i} className="flex items-start gap-2 text-sm text-muted-foreground">
                          <CheckCircle2 className="h-4 w-4 text-primary shrink-0 mt-0.5" />
                          {item}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {viewingTemplate?.terminology && typeof viewingTemplate.terminology === "object" && Object.keys(viewingTemplate.terminology).length > 0 && (
                  <div>
                    <h4 className="text-sm font-semibold mb-2">Terminologia</h4>
                    <div className="grid grid-cols-1 gap-1">
                      {Object.entries(viewingTemplate.terminology as Record<string, string>).map(([key, val]) => (
                        <div key={key} className="text-sm">
                          <span className="font-medium">{key}:</span>{" "}
                          <span className="text-muted-foreground">{val}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                {viewingTemplate?.sampleReport && (
                  <div>
                    <h4 className="text-sm font-semibold mb-1">Exemplo de Laudo</h4>
                    <div className="bg-muted/50 rounded-lg p-3 text-sm text-muted-foreground whitespace-pre-wrap max-h-60 overflow-auto">
                      {viewingTemplate.sampleReport}
                    </div>
                  </div>
                )}
                {viewingTemplate?.referenceImages && Array.isArray(viewingTemplate.referenceImages) && (viewingTemplate.referenceImages as string[]).length > 0 && (
                  <div>
                    <h4 className="text-sm font-semibold mb-2">Imagens de Referência</h4>
                    <div className="grid grid-cols-3 gap-2">
                      {(viewingTemplate.referenceImages as string[]).map((url: string, i: number) => (
                        <img key={i} src={url} alt={`Ref ${i + 1}`} className="rounded-lg border border-border object-cover aspect-square" />
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </ScrollArea>
            <DialogFooter>
              <Button variant="outline" onClick={() => setViewingTemplate(null)}>Fechar</Button>
              <Button onClick={() => { openEditDialog(viewingTemplate); setViewingTemplate(null); }}>
                <Edit className="h-4 w-4 mr-2" />
                Editar
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Create/Edit Template Dialog */}
        <Dialog open={dialogOpen} onOpenChange={(open) => { if (!open) closeDialog(); }}>
          <DialogContent className="max-w-3xl max-h-[90vh]">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                {editingId ? (
                  <>
                    <Edit className="h-5 w-5 text-primary" />
                    Editar Modelo de Exame
                  </>
                ) : (
                  <>
                    <Plus className="h-5 w-5 text-primary" />
                    Novo Modelo de Exame
                  </>
                )}
              </DialogTitle>
              <DialogDescription>
                {editingId
                  ? "Atualize as configurações do modelo de exame."
                  : "Importe um laudo existente ou crie um modelo do zero."}
              </DialogDescription>
            </DialogHeader>

            <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
              <TabsList className={`grid w-full ${editingId ? "grid-cols-5" : "grid-cols-6"}`}>
                {!editingId && (
                  <TabsTrigger value="import" className="gap-1.5">
                    <FileUp className="h-3.5 w-3.5" />
                    Importar
                  </TabsTrigger>
                )}
                <TabsTrigger value="basic">Básico</TabsTrigger>
                <TabsTrigger value="visual" className="gap-1.5">
                  <Building2 className="h-3.5 w-3.5" />
                  Visual
                </TabsTrigger>
                <TabsTrigger value="checklist">Checklist</TabsTrigger>
                <TabsTrigger value="instructions">Instruções IA</TabsTrigger>
                <TabsTrigger value="sample">Modelo Laudo</TabsTrigger>
              </TabsList>

              <ScrollArea className="max-h-[55vh] mt-4 pr-4">
                {/* Import Tab (only for new templates) */}
                {!editingId && (
                  <TabsContent value="import" className="space-y-4 mt-0">
                    <div className="space-y-4">
                      <div className="flex items-center justify-between">
                        <div>
                          <h3 className="text-base font-semibold">Importar Documento</h3>
                          <p className="text-sm text-muted-foreground mt-1">
                            Faça upload de um laudo existente para criar o modelo automaticamente.
                          </p>
                        </div>
                      </div>

                      {/* Import mode selector */}
                      <div className="grid grid-cols-2 gap-3">
                        <button
                          onClick={() => setImportMode("smart")}
                          className={`p-4 rounded-lg border-2 text-left transition-all ${
                            importMode === "smart"
                              ? "border-primary bg-primary/10"
                              : "border-border hover:border-primary/30"
                          }`}
                        >
                          <div className="flex items-center gap-2 mb-2">
                            <Sparkles className="h-5 w-5 text-primary" />
                            <span className="font-semibold text-sm">Importação Inteligente</span>
                          </div>
                          <p className="text-xs text-muted-foreground">
                            A IA analisa o documento e preenche todos os campos automaticamente (nome, checklist, instruções, etc.)
                          </p>
                        </button>

                        <button
                          onClick={() => setImportMode("simple")}
                          className={`p-4 rounded-lg border-2 text-left transition-all ${
                            importMode === "simple"
                              ? "border-primary bg-primary/10"
                              : "border-border hover:border-primary/30"
                          }`}
                        >
                          <div className="flex items-center gap-2 mb-2">
                            <FileText className="h-5 w-5 text-muted-foreground" />
                            <span className="font-semibold text-sm">Extração Simples</span>
                          </div>
                          <p className="text-xs text-muted-foreground">
                            Extrai apenas o texto do documento. Você preenche os campos manualmente.
                          </p>
                        </button>
                      </div>

                      {/* Upload dropzone */}
                      <DocumentUploadDropzone
                        onFileSelected={handleDocumentFileSelected}
                        isProcessing={importProcessing}
                        processingProgress={importProgress}
                        extractedData={importedData}
                        title="Arraste seu laudo aqui"
                        description="PDF, DOCX ou TXT com um laudo de referência"
                      />

                      {/* AI Suggestions Panel */}
                      {importedData?.suggestions && (
                        <Card className="border-primary/30 bg-primary/5">
                          <CardHeader className="pb-3">
                            <CardTitle className="text-base flex items-center gap-2">
                              <Sparkles className="h-5 w-5 text-primary" />
                              Sugestões da IA
                            </CardTitle>
                            <CardDescription>
                              A IA analisou seu documento e sugeriu os seguintes campos:
                            </CardDescription>
                          </CardHeader>
                          <CardContent className="space-y-3">
                            <div className="grid grid-cols-2 gap-4 text-sm">
                              <div>
                                <span className="text-muted-foreground text-xs">Nome:</span>
                                <p className="font-medium">{importedData.suggestions.suggestedName}</p>
                              </div>
                              <div>
                                <span className="text-muted-foreground text-xs">Tipo de Exame:</span>
                                <p className="font-medium">{importedData.suggestions.suggestedExamType}</p>
                              </div>
                            </div>

                            {importedData.suggestions.suggestedDescription && (
                              <div className="text-sm">
                                <span className="text-muted-foreground text-xs">Descrição:</span>
                                <p className="text-sm">{importedData.suggestions.suggestedDescription}</p>
                              </div>
                            )}

                            {importedData.suggestions.suggestedChecklist && importedData.suggestions.suggestedChecklist.length > 0 && (
                              <div>
                                <span className="text-muted-foreground text-xs">Checklist ({importedData.suggestions.suggestedChecklist.length} itens):</span>
                                <div className="flex flex-wrap gap-1 mt-1">
                                  {importedData.suggestions.suggestedChecklist.slice(0, 5).map((item, i) => (
                                    <Badge key={i} variant="secondary" className="text-xs">{item.substring(0, 40)}...</Badge>
                                  ))}
                                  {importedData.suggestions.suggestedChecklist.length > 5 && (
                                    <Badge variant="outline" className="text-xs">+{importedData.suggestions.suggestedChecklist.length - 5} mais</Badge>
                                  )}
                                </div>
                              </div>
                            )}

                            <div className="flex gap-2 pt-2">
                              <Button onClick={applySuggestions} className="gap-2 flex-1">
                                <CheckCircle2 className="h-4 w-4" />
                                Aplicar Sugestões e Editar
                              </Button>
                              <Button variant="outline" onClick={() => setActiveTab("basic")} className="gap-2">
                                <ArrowRight className="h-4 w-4" />
                                Pular e Editar Manual
                              </Button>
                            </div>
                          </CardContent>
                        </Card>
                      )}

                      {/* Simple extraction result */}
                      {importedData && !importedData.suggestions && (
                        <div className="space-y-3">
                          <div className="flex items-center gap-2 p-3 bg-green-500/10 border border-green-500/20 rounded-lg">
                            <CheckCircle2 className="h-5 w-5 text-green-500" />
                            <div>
                              <p className="text-sm font-medium">Texto extraído com sucesso!</p>
                              <p className="text-xs text-muted-foreground">
                                O conteúdo foi adicionado ao campo "Modelo de Laudo". Preencha os demais campos manualmente.
                              </p>
                            </div>
                          </div>
                          <Button onClick={() => setActiveTab("basic")} className="w-full gap-2">
                            <ArrowRight className="h-4 w-4" />
                            Continuar para Edição
                          </Button>
                        </div>
                      )}

                      {/* Skip import option */}
                      {!importedData && !importProcessing && (
                        <div className="text-center pt-2">
                          <Separator className="mb-4" />
                          <p className="text-sm text-muted-foreground mb-3">
                            Ou crie um modelo do zero sem importar documento
                          </p>
                          <Button variant="ghost" onClick={() => setActiveTab("basic")} className="gap-2">
                            <ArrowRight className="h-4 w-4" />
                            Criar Manualmente
                          </Button>
                        </div>
                      )}
                    </div>
                  </TabsContent>
                )}

                {/* Basic Tab */}
                <TabsContent value="basic" className="space-y-4 mt-0">
                  {importedData && (
                    <div className="flex items-center gap-2 p-3 bg-primary/10 border border-primary/20 rounded-lg mb-4">
                      <Sparkles className="h-4 w-4 text-primary shrink-0" />
                      <p className="text-sm text-muted-foreground">
                        Campos preenchidos a partir do documento importado. Revise e ajuste conforme necessário.
                      </p>
                    </div>
                  )}

                  <div className="space-y-2">
                    <Label htmlFor="name">Nome do Modelo *</Label>
                    <Input
                      id="name"
                      placeholder="Ex: CBCT Completa - Padrão Clínica"
                      value={form.name}
                      onChange={(e) => setForm(prev => ({ ...prev, name: e.target.value }))}
                    />
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="description">Descrição</Label>
                    <Textarea
                      id="description"
                      placeholder="Descreva o propósito deste modelo..."
                      value={form.description}
                      onChange={(e) => setForm(prev => ({ ...prev, description: e.target.value }))}
                      rows={3}
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label>Tipo de Exame</Label>
                      <Select
                        value={form.examType}
                        onValueChange={(val) => setForm(prev => ({ ...prev, examType: val }))}
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {EXAM_TYPES.map(t => (
                            <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="region">Região Anatômica</Label>
                      <Input
                        id="region"
                        placeholder="Ex: Maxila e Mandíbula"
                        value={form.anatomicalRegion}
                        onChange={(e) => setForm(prev => ({ ...prev, anatomicalRegion: e.target.value }))}
                      />
                    </div>
                  </div>

                  <div className="flex items-center gap-3 pt-2">
                    <Switch
                      checked={form.isPublic}
                      onCheckedChange={(checked) => setForm(prev => ({ ...prev, isPublic: checked }))}
                    />
                    <Label>Modelo público (disponível para todos os usuários)</Label>
                  </div>

                  <Separator />
                  <div className="space-y-3">
                    <Label className="text-base font-semibold">Terminologia Específica</Label>
                    <p className="text-xs text-muted-foreground">
                      Defina termos que a IA deve usar no laudo.
                    </p>
                    <div className="flex gap-2">
                      <Input
                        placeholder="Termo"
                        value={newTermKey}
                        onChange={(e) => setNewTermKey(e.target.value)}
                        className="flex-1"
                      />
                      <Input
                        placeholder="Definição/Uso"
                        value={newTermValue}
                        onChange={(e) => setNewTermValue(e.target.value)}
                        className="flex-1"
                      />
                      <Button size="sm" onClick={addTerminology} variant="outline">
                        <Plus className="h-4 w-4" />
                      </Button>
                    </div>
                    {Object.entries(form.terminology).length > 0 && (
                      <div className="space-y-1">
                        {Object.entries(form.terminology).map(([key, val]) => (
                          <div key={key} className="flex items-center gap-2 text-sm bg-muted/50 rounded px-3 py-1.5">
                            <span className="font-medium">{key}:</span>
                            <span className="text-muted-foreground flex-1">{val}</span>
                            <button onClick={() => removeTerminology(key)} className="text-destructive hover:text-destructive/80">
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </TabsContent>

                {/* Visual Tab - Clinic/Radiologist info for PDF */}
                <TabsContent value="visual" className="space-y-4 mt-0">
                  <div className="flex items-center gap-2 p-3 bg-blue-500/10 border border-blue-500/20 rounded-lg">
                    <Building2 className="h-5 w-5 text-blue-500 shrink-0" />
                    <p className="text-sm text-muted-foreground">
                      Configure os dados da clínica e do radiologista que aparecerão no cabeçalho e rodapé do PDF gerado.
                    </p>
                  </div>

                  <Separator />
                  <Label className="text-base font-semibold flex items-center gap-2">
                    <Building2 className="h-4 w-4" />
                    Dados da Clínica
                  </Label>

                  <div className="space-y-2">
                    <Label htmlFor="clinicName">Nome da Clínica / Laboratório</Label>
                    <Input
                      id="clinicName"
                      placeholder="Ex: Clínica Radiodonto"
                      value={form.clinicName}
                      onChange={(e) => setForm(prev => ({ ...prev, clinicName: e.target.value }))}
                    />
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="clinicAddress">Endereço</Label>
                    <Input
                      id="clinicAddress"
                      placeholder="Ex: Rua das Flores, 123 - Centro - São Paulo/SP"
                      value={form.clinicAddress}
                      onChange={(e) => setForm(prev => ({ ...prev, clinicAddress: e.target.value }))}
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label htmlFor="clinicPhone" className="flex items-center gap-1.5">
                        <Phone className="h-3.5 w-3.5" />
                        Telefone
                      </Label>
                      <Input
                        id="clinicPhone"
                        placeholder="(11) 99999-9999"
                        value={form.clinicPhone}
                        onChange={(e) => setForm(prev => ({ ...prev, clinicPhone: e.target.value }))}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="clinicEmail" className="flex items-center gap-1.5">
                        <Mail className="h-3.5 w-3.5" />
                        E-mail
                      </Label>
                      <Input
                        id="clinicEmail"
                        placeholder="contato@clinica.com.br"
                        value={form.clinicEmail}
                        onChange={(e) => setForm(prev => ({ ...prev, clinicEmail: e.target.value }))}
                      />
                    </div>
                  </div>

                  {/* Logo upload */}
                  <div className="space-y-2">
                    <Label>Logo da Clínica</Label>
                    <div className="flex items-center gap-4">
                      {editingId && (
                        <Button
                          variant="outline"
                          size="sm"
                          className="gap-2"
                          onClick={() => {
                            const input = document.createElement("input");
                            input.type = "file";
                            input.accept = "image/*";
                            input.onchange = async (e) => {
                              const file = (e.target as HTMLInputElement).files?.[0];
                              if (!file || !editingId) return;
                              const reader = new FileReader();
                              reader.onload = async (ev) => {
                                const base64 = (ev.target?.result as string).split(",")[1];
                                try {
                                  await uploadLogoMutation.mutateAsync({
                                    templateId: editingId,
                                    imageData: base64,
                                    filename: file.name,
                                  });
                                  toast.success("Logo enviado com sucesso!");
                                  utils.template.list.invalidate();
                                } catch (err: any) {
                                  toast.error(`Erro ao enviar logo: ${err.message}`);
                                }
                              };
                              reader.readAsDataURL(file);
                            };
                            input.click();
                          }}
                        >
                          <Upload className="h-4 w-4" />
                          Enviar Logo
                        </Button>
                      )}
                      {!editingId && (
                        <p className="text-xs text-muted-foreground">
                          Salve o modelo primeiro para poder enviar o logo.
                        </p>
                      )}
                    </div>
                  </div>

                  <Separator />
                  <Label className="text-base font-semibold flex items-center gap-2">
                    <User className="h-4 w-4" />
                    Dados do Radiologista
                  </Label>

                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label htmlFor="radiologistName">Nome do Radiologista</Label>
                      <Input
                        id="radiologistName"
                        placeholder="Dr. João Silva"
                        value={form.radiologistName}
                        onChange={(e) => setForm(prev => ({ ...prev, radiologistName: e.target.value }))}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="radiologistCro">CRO</Label>
                      <Input
                        id="radiologistCro"
                        placeholder="CRO-SP 12345"
                        value={form.radiologistCro}
                        onChange={(e) => setForm(prev => ({ ...prev, radiologistCro: e.target.value }))}
                      />
                    </div>
                  </div>

                  <Separator />
                  <div className="space-y-2">
                    <Label htmlFor="footerText">Texto do Rodapé (opcional)</Label>
                    <Textarea
                      id="footerText"
                      placeholder="Ex: Este laudo é confidencial e destinado exclusivamente ao paciente e ao médico solicitante."
                      value={form.footerText}
                      onChange={(e) => setForm(prev => ({ ...prev, footerText: e.target.value }))}
                      rows={3}
                    />
                  </div>

                  {/* PDF Template upload */}
                  {editingId && (
                    <div className="space-y-2">
                      <Separator />
                      <Label className="text-base font-semibold">PDF Modelo Visual (opcional)</Label>
                      <p className="text-xs text-muted-foreground">
                        Envie um PDF com o layout visual desejado. Ele será usado como referência para o formato do laudo.
                      </p>
                      <Button
                        variant="outline"
                        size="sm"
                        className="gap-2"
                        onClick={() => {
                          const input = document.createElement("input");
                          input.type = "file";
                          input.accept = ".pdf";
                          input.onchange = async (e) => {
                            const file = (e.target as HTMLInputElement).files?.[0];
                            if (!file || !editingId) return;
                            const reader = new FileReader();
                            reader.onload = async (ev) => {
                              const base64 = (ev.target?.result as string).split(",")[1];
                              try {
                                await uploadTemplatePdfMutation.mutateAsync({
                                  templateId: editingId,
                                  fileData: base64,
                                  filename: file.name,
                                });
                                toast.success("PDF modelo enviado com sucesso!");
                                utils.template.list.invalidate();
                              } catch (err: any) {
                                toast.error(`Erro ao enviar PDF: ${err.message}`);
                              }
                            };
                            reader.readAsDataURL(file);
                          };
                          input.click();
                        }}
                      >
                        <Upload className="h-4 w-4" />
                        Enviar PDF Modelo
                      </Button>
                    </div>
                  )}
                </TabsContent>

                {/* Checklist Tab */}
                <TabsContent value="checklist" className="space-y-4 mt-0">
                  <div className="flex items-center justify-between">
                    <div>
                      <Label className="text-base font-semibold">Checklist de Verificação</Label>
                      <p className="text-xs text-muted-foreground mt-1">
                        Itens que a IA deve obrigatoriamente verificar durante a análise.
                      </p>
                    </div>
                    <Button size="sm" variant="outline" onClick={loadDefaultChecklist} className="gap-1.5">
                      <Copy className="h-3.5 w-3.5" />
                      Carregar Padrão
                    </Button>
                  </div>

                  <div className="flex gap-2">
                    <Input
                      placeholder="Adicionar item ao checklist..."
                      value={newCheckItem}
                      onChange={(e) => setNewCheckItem(e.target.value)}
                      onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addChecklistItem(); } }}
                      className="flex-1"
                    />
                    <Button size="sm" onClick={addChecklistItem} variant="outline">
                      <Plus className="h-4 w-4" />
                    </Button>
                  </div>

                  {form.checklist.length > 0 ? (
                    <div className="space-y-1.5">
                      {form.checklist.map((item, i) => (
                        <div key={i} className="flex items-center gap-2 bg-muted/50 rounded-lg px-3 py-2 group">
                          <CheckCircle2 className="h-4 w-4 text-primary shrink-0" />
                          <span className="text-sm flex-1">{item}</span>
                          <button
                            onClick={() => removeChecklistItem(i)}
                            className="opacity-0 group-hover:opacity-100 text-destructive hover:text-destructive/80 transition-opacity"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="text-center py-8 text-muted-foreground text-sm">
                      Nenhum item no checklist. Adicione itens ou carregue o checklist padrão.
                    </div>
                  )}
                </TabsContent>

                {/* AI Instructions Tab */}
                <TabsContent value="instructions" className="space-y-4 mt-0">
                  <div>
                    <Label className="text-base font-semibold">Instruções para a IA</Label>
                    <p className="text-xs text-muted-foreground mt-1">
                      Instruções detalhadas de como a IA deve analisar este tipo de exame.
                    </p>
                  </div>
                  <Textarea
                    placeholder={`Exemplo:\n\nAo analisar este tipo de exame, priorize:\n1. Avaliação da qualidade óssea na região de implante\n2. Medição precisa da altura e espessura óssea\n3. Identificação de estruturas nobres próximas\n4. Classificação do tipo ósseo segundo Lekholm & Zarb\n\nUse terminologia padronizada e inclua medições em milímetros.`}
                    value={form.aiInstructions}
                    onChange={(e) => setForm(prev => ({ ...prev, aiInstructions: e.target.value }))}
                    rows={15}
                    className="font-mono text-sm"
                  />
                </TabsContent>

                {/* Sample Report Tab */}
                <TabsContent value="sample" className="space-y-4 mt-0">
                  <div className="flex items-center justify-between">
                    <div>
                      <Label className="text-base font-semibold">Modelo de Laudo de Referência</Label>
                      <p className="text-xs text-muted-foreground mt-1">
                        Cole ou importe um laudo de exemplo para a IA usar como referência de formato e estilo.
                      </p>
                    </div>
                  </div>

                  {/* Inline upload dropzone for sample report */}
                  <DocumentUploadDropzone
                    onFileSelected={async (file) => {
                      try {
                        const base64 = await new Promise<string>((resolve, reject) => {
                          const reader = new FileReader();
                          reader.onload = () => {
                            const result = reader.result as string;
                            resolve(result.split(",")[1] || result);
                          };
                          reader.onerror = reject;
                          reader.readAsDataURL(file);
                        });

                        const result = await uploadDocMutation.mutateAsync({
                          fileData: base64,
                          filename: file.name,
                          mimeType: file.type || undefined,
                        });

                        setForm(prev => ({ ...prev, sampleReport: result.text }));
                        toast.success("Texto do laudo extraído e adicionado!");
                      } catch (err: any) {
                        toast.error(`Erro: ${err.message}`);
                      }
                    }}
                    isProcessing={uploadDocMutation.isPending}
                    processingProgress={uploadDocMutation.isPending ? 50 : 0}
                    compact
                    title="Importar laudo de referência"
                    description="Arraste um PDF, DOCX ou TXT"
                  />

                  <Separator />

                  <Textarea
                    placeholder={`Cole aqui um exemplo de laudo completo...\n\nLAUDO RADIOLÓGICO\n\nPaciente: [Nome]\nData: [Data]\n\nTÉCNICA:\nTomografia computadorizada de feixe cônico (CBCT)...\n\nACHADOS:\n...\n\nCONCLUSÃO:\n...`}
                    value={form.sampleReport}
                    onChange={(e) => setForm(prev => ({ ...prev, sampleReport: e.target.value }))}
                    rows={18}
                    className="font-mono text-sm"
                  />
                </TabsContent>
              </ScrollArea>
            </Tabs>

            <DialogFooter className="mt-4">
              <Button variant="outline" onClick={closeDialog}>Cancelar</Button>
              <Button
                onClick={handleSave}
                disabled={createMutation.isPending || updateMutation.isPending}
                className="gap-2"
              >
                {(createMutation.isPending || updateMutation.isPending) && (
                  <Loader2 className="h-4 w-4 animate-spin" />
                )}
                {editingId ? "Salvar Alterações" : "Criar Modelo"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Hidden file input for reference images */}
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            if (editingId) handleReferenceImageUpload(editingId, e);
          }}
        />
      </div>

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
                  deleteMutation.mutate({ id: templateToDelete.id });
                  setTemplateToDelete(null);
                  setDeleteConfirmOpen(false);
                }
              }}
            >
              Excluir
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AppLayout>
  );
}
