import { useAuth } from "@/_core/hooks/useAuth";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { getLoginUrl } from "@/const";
import { useLocation } from "wouter";
import {
  Upload, Eye, FileText, Clock, User, Activity,
  AlertTriangle, CheckCircle, Loader2, Brain, Scan,
  Plus, ArrowLeft, Zap, LogIn, Trash2
} from "lucide-react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useState } from "react";
import { toast } from "sonner";

const statusConfig: Record<string, { label: string; color: string; icon: any }> = {
  uploading: { label: "Enviando", color: "bg-yellow-500/15 text-yellow-400 border-yellow-500/30", icon: Upload },
  processing: { label: "Processando", color: "bg-blue-500/15 text-blue-400 border-blue-500/30", icon: Loader2 },
  ready: { label: "Pronto", color: "bg-green-500/15 text-green-400 border-green-500/30", icon: CheckCircle },
  analyzing: { label: "Analisando", color: "bg-purple-500/15 text-purple-400 border-purple-500/30", icon: Brain },
  analyzed: { label: "Analisado", color: "bg-primary/15 text-primary border-primary/30", icon: Activity },
  error: { label: "Erro", color: "bg-destructive/15 text-destructive border-destructive/30", icon: AlertTriangle },
};

export default function Dashboard() {
  const { user, loading: authLoading, isAuthenticated } = useAuth();
  const [, navigate] = useLocation();
  const [deleteStudyId, setDeleteStudyId] = useState<number | null>(null);
  const utils = trpc.useUtils();
  const { data: studies, isLoading } = trpc.study.list.useQuery(undefined, {
    enabled: !!user,
  });
  const deleteStudy = trpc.study.delete.useMutation({
    onSuccess: () => {
      toast.success("Estudo excluído com sucesso");
      utils.study.list.invalidate();
      setDeleteStudyId(null);
    },
    onError: (err) => {
      toast.error(`Erro ao excluir: ${err.message}`);
      setDeleteStudyId(null);
    },
  });

  if (authLoading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="text-center">
          <Scan className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
          <h2 className="text-xl font-semibold mb-2">Acesso Restrito</h2>
          <p className="text-muted-foreground mb-6">Faça login para acessar o dashboard.</p>
          <Button onClick={() => { window.location.href = getLoginUrl(); }}>
            <LogIn className="w-4 h-4 mr-2" /> Entrar
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      {/* Header */}
      <header className="border-b border-border bg-card/50 backdrop-blur-sm sticky top-0 z-50">
        <div className="container flex items-center justify-between h-16">
          <div className="flex items-center gap-3">
            <Button variant="ghost" size="sm" onClick={() => navigate("/")}>
              <ArrowLeft className="w-4 h-4 mr-1" /> Início
            </Button>
            <Separator orientation="vertical" className="h-6" />
            <div className="flex items-center gap-2">
              <Brain className="w-5 h-5 text-primary" />
              <h1 className="text-lg font-semibold">Dashboard</h1>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" onClick={() => navigate("/templates")}>Modelos</Button>
            <Button size="sm" onClick={() => navigate("/new")} className="gap-1.5 shadow-lg shadow-primary/20">
              <Zap className="h-4 w-4" /> Nova Análise
            </Button>
          </div>
        </div>
      </header>

      <div className="container py-8">
        {/* Stats */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
          {[
            { label: "Total de Estudos", value: studies?.length ?? 0, icon: Scan },
            { label: "Analisados", value: studies?.filter((s: any) => s.status === "analyzed").length ?? 0, icon: Brain },
            { label: "Prontos", value: studies?.filter((s: any) => s.status === "ready").length ?? 0, icon: CheckCircle },
            { label: "Em Processamento", value: studies?.filter((s: any) => ["uploading", "processing", "analyzing"].includes(s.status)).length ?? 0, icon: Loader2 },
          ].map((stat) => (
            <Card key={stat.label} className="p-4 bg-card/50 border-border/50">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-lg bg-primary/10 flex items-center justify-center">
                  <stat.icon className="h-4 w-4 text-primary" />
                </div>
                <div>
                  <p className="text-2xl font-bold">{stat.value}</p>
                  <p className="text-xs text-muted-foreground">{stat.label}</p>
                </div>
              </div>
            </Card>
          ))}
        </div>

        {/* Studies List */}
        {isLoading ? (
          <div className="flex items-center justify-center py-20">
            <Loader2 className="h-8 w-8 animate-spin text-primary" />
          </div>
        ) : !studies || studies.length === 0 ? (
          <Card className="p-12 bg-card/30 border-border/30 text-center">
            <Scan className="h-16 w-16 text-muted-foreground/30 mx-auto mb-4" />
            <h3 className="text-lg font-semibold mb-2">Nenhum estudo encontrado</h3>
            <p className="text-muted-foreground text-sm mb-6">
              Inicie uma nova análise para começar.
            </p>
            <Button className="gap-2" onClick={() => navigate("/new")}>
              <Plus className="h-4 w-4" />
              Nova Análise
            </Button>
          </Card>
        ) : (
          <div className="space-y-3">
            {studies.map((study: any) => {
              const status = statusConfig[study.status] || statusConfig.error;
              const StatusIcon = status.icon;
              return (
                <Card
                  key={study.id}
                  className="p-4 bg-card/50 border-border/50 hover:border-primary/30 transition-all group"
                >
                  <div className="flex items-center gap-4">
                    {/* Thumbnail */}
                    <div className="w-16 h-16 rounded-lg bg-accent/50 border border-border/30 flex items-center justify-center shrink-0 overflow-hidden">
                      {study.thumbnailUrl ? (
                        <img src={study.thumbnailUrl} alt="" className="w-full h-full object-cover" />
                      ) : (
                        <Scan className="h-6 w-6 text-muted-foreground/50" />
                      )}
                    </div>

                    {/* Info */}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-1">
                        <h3 className="font-semibold text-sm truncate">
                          {study.patientName || "Paciente Não Identificado"}
                        </h3>
                        <Badge variant="outline" className={`text-[10px] px-1.5 py-0 ${status.color}`}>
                          <StatusIcon className="h-3 w-3 mr-1" />
                          {status.label}
                        </Badge>
                      </div>
                      <div className="flex items-center gap-4 text-xs text-muted-foreground">
                        {study.patientId && (
                          <span className="flex items-center gap-1">
                            <User className="h-3 w-3" />
                            {study.patientId}
                          </span>
                        )}
                        {study.studyDate && (
                          <span className="flex items-center gap-1">
                            <Clock className="h-3 w-3" />
                            {study.studyDate}
                          </span>
                        )}
                        {study.sliceCount && study.sliceCount > 0 && (
                          <span>{study.sliceCount} fatias</span>
                        )}
                        {study.modality && (
                          <span className="font-mono">{study.modality}</span>
                        )}
                      </div>
                    </div>

                    {/* Actions */}
                    <div className="flex items-center gap-2 shrink-0">
                      {(study.status === "ready" || study.status === "analyzed") && (
                        <Button variant="outline" size="sm" className="gap-1.5 bg-background/50" onClick={() => navigate(`/viewer/${study.id}`)}>
                          <Eye className="h-3.5 w-3.5" />
                          Visualizar
                        </Button>
                      )}
                      {study.status === "analyzed" && (
                        <Button variant="outline" size="sm" className="gap-1.5 bg-background/50" onClick={() => navigate(`/results/${study.id}`)}>
                          <FileText className="h-3.5 w-3.5" />
                          Laudo
                        </Button>
                      )}
                      <Button variant="ghost" size="sm" className="h-8 w-8 p-0 text-muted-foreground hover:text-destructive"
                        onClick={(e) => { e.stopPropagation(); setDeleteStudyId(study.id); }}>
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </div>
      {/* Delete Confirmation Dialog */}
      <AlertDialog open={deleteStudyId !== null} onOpenChange={(open) => { if (!open) setDeleteStudyId(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir Estudo</AlertDialogTitle>
            <AlertDialogDescription>
              Tem certeza que deseja excluir este estudo? Esta ação não pode ser desfeita.
              Todos os dados, laudos e achados associados serão removidos permanentemente.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => { if (deleteStudyId) deleteStudy.mutate({ id: deleteStudyId }); }}>
              {deleteStudy.isPending ? <Loader2 className="h-4 w-4 animate-spin mr-1" /> : <Trash2 className="h-4 w-4 mr-1" />}
              Excluir
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
