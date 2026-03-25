import { useState, useCallback } from "react";
import { trpc } from "@/lib/trpc";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { Sparkles, X, Check, FileUp, Pencil, Loader2 } from "lucide-react";
import DocumentUploadDropzone, { type ExtractedData } from "./DocumentUploadDropzone";

interface WizardDocumentImportProps {
  onTemplateCreated: (templateId: number, templateName: string) => void;
  onClose: () => void;
}

export default function WizardDocumentImport({ onTemplateCreated, onClose }: WizardDocumentImportProps) {
  const [isProcessing, setIsProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [importedData, setImportedData] = useState<ExtractedData | null>(null);

  // After AI analysis, show editable name before saving
  const [pendingSuggestions, setPendingSuggestions] = useState<any>(null);
  const [pendingExtractedText, setPendingExtractedText] = useState<string>("");
  const [editableName, setEditableName] = useState("");
  const [isEditingName, setIsEditingName] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [createdTemplateName, setCreatedTemplateName] = useState<string | null>(null);

  const importDocMutation = trpc.template.importFromDocument.useMutation();
  const createTemplateMutation = trpc.template.create.useMutation();
  const utils = trpc.useUtils();

  const handleFileSelected = useCallback(async (file: File) => {
    setIsProcessing(true);
    setProgress(10);
    setPendingSuggestions(null);
    setCreatedTemplateName(null);

    try {
      // Read file as base64
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const result = reader.result as string;
          resolve(result.split(",")[1] || result);
        };
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });

      setProgress(30);

      // Smart import: extract + AI analysis
      const result = await importDocMutation.mutateAsync({
        fileData: base64,
        filename: file.name,
        mimeType: file.type || undefined,
      });

      setProgress(70);

      const extractedData: ExtractedData = {
        fileUrl: result.fileUrl,
        text: result.extracted.text,
        sections: result.extracted.sections,
        metadata: result.extracted.metadata,
      };

      setImportedData(extractedData);

      // Instead of auto-creating, show the suggested name for editing
      if (result.suggestions) {
        const suggestedName = result.suggestions.suggestedName || file.name.replace(/\.[^.]+$/, "");
        setPendingSuggestions(result.suggestions);
        setPendingExtractedText(result.extracted.text);
        setEditableName(suggestedName);
        setIsEditingName(true);
        setProgress(100);
        toast.success("Documento analisado! Edite o nome do template e confirme.");
      } else {
        // No suggestions, still show editable name
        const templateName = file.name.replace(/\.[^.]+$/, "");
        setPendingSuggestions(null);
        setPendingExtractedText(result.extracted.text);
        setEditableName(templateName);
        setIsEditingName(true);
        setProgress(100);
        toast.success("Texto extraído! Edite o nome do template e confirme.");
      }
    } catch (err: any) {
      toast.error(`Erro ao importar: ${err.message}`);
    } finally {
      setIsProcessing(false);
    }
  }, [importDocMutation]);

  const handleSaveTemplate = async () => {
    if (!editableName.trim()) {
      toast.error("O nome do template não pode estar vazio.");
      return;
    }

    setIsSaving(true);
    try {
      let newTemplate;

      if (pendingSuggestions) {
        const s = pendingSuggestions;
        newTemplate = await createTemplateMutation.mutateAsync({
          name: editableName.trim(),
          description: s.suggestedDescription || undefined,
          examType: "cbct_full",
          aiInstructions: s.suggestedAiInstructions || undefined,
          checklist: s.suggestedChecklist || undefined,
          sampleReport: s.sampleReport || pendingExtractedText,
        });
      } else {
        newTemplate = await createTemplateMutation.mutateAsync({
          name: editableName.trim(),
          examType: "cbct_full",
          sampleReport: pendingExtractedText,
        });
      }

      setCreatedTemplateName(editableName.trim());
      setIsEditingName(false);

      // Refresh templates list
      utils.template.list.invalidate();

      toast.success("Template criado com sucesso!");
      onTemplateCreated(newTemplate.id, editableName.trim());
    } catch (err: any) {
      toast.error(`Erro ao criar template: ${err.message}`);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Card className="border-primary/30">
      <CardContent className="p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-primary" />
            <h3 className="font-semibold">Importar Template Existente</h3>
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={onClose}
          >
            <X className="w-4 h-4" />
          </Button>
        </div>
        <p className="text-sm text-muted-foreground">
          Faça upload de um template de referência (PDF, DOCX ou TXT). A IA analisará o documento e criará um template automaticamente.
        </p>

        {!isEditingName && !createdTemplateName && (
          <DocumentUploadDropzone
            onFileSelected={handleFileSelected}
            isProcessing={isProcessing}
            processingProgress={progress}
            extractedData={importedData}
            title="Arraste seu template aqui"
            description="PDF, DOCX ou TXT com um template de referência"
          />
        )}

        {/* Editable name field after AI analysis */}
        {isEditingName && !createdTemplateName && (
          <div className="space-y-3 p-4 bg-muted/30 rounded-lg border border-border">
            <div className="flex items-center gap-2 mb-2">
              <Pencil className="w-4 h-4 text-primary" />
              <Label className="text-sm font-semibold">Nome do Template</Label>
            </div>
            <Input
              value={editableName}
              onChange={(e) => setEditableName(e.target.value)}
              placeholder="Digite o nome do template..."
              className="text-base"
              autoFocus
            />
            {pendingSuggestions?.suggestedDescription && (
              <p className="text-xs text-muted-foreground">
                Descrição sugerida: {pendingSuggestions.suggestedDescription}
              </p>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setIsEditingName(false);
                  setPendingSuggestions(null);
                  setImportedData(null);
                }}
              >
                Cancelar
              </Button>
              <Button
                size="sm"
                onClick={handleSaveTemplate}
                disabled={isSaving || !editableName.trim()}
              >
                {isSaving ? (
                  <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> Salvando...</>
                ) : (
                  <><Check className="w-4 h-4 mr-2" /> Salvar Template</>
                )}
              </Button>
            </div>
          </div>
        )}

        {createdTemplateName && (
          <div className="flex items-center gap-2 p-3 bg-green-500/10 border border-green-500/20 rounded-lg">
            <Check className="w-5 h-5 text-green-500" />
            <div>
              <p className="text-sm font-medium">Template criado: {createdTemplateName}</p>
              <p className="text-xs text-muted-foreground">Selecionado automaticamente. Clique em Próximo para continuar.</p>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
