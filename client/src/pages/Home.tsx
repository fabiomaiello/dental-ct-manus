import { useAuth } from "@/_core/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useLocation } from "wouter";
import { getLoginUrl } from "@/const";
import {
  Brain, Upload, FileText, Shield, ArrowRight, Bone,
  Stethoscope, Search, Ruler, CheckCircle, Zap, LogIn,
  Scan, Activity
} from "lucide-react";
import { motion } from "framer-motion";

export default function Home() {
  const { user, isAuthenticated } = useAuth();
  const [, navigate] = useLocation();

  const handleStart = () => {
    if (isAuthenticated) {
      navigate("/new");
    } else {
      window.location.href = getLoginUrl();
    }
  };

  return (
    <div className="min-h-screen bg-background">
      {/* Navigation */}
      <header className="border-b border-border/50 bg-card/30 backdrop-blur-sm sticky top-0 z-50">
        <div className="container flex items-center justify-between h-16">
          <div className="flex items-center gap-2">
            <Brain className="w-7 h-7 text-primary" />
            <span className="text-lg font-bold tracking-tight">DentalCT<span className="text-primary"> AI</span></span>
          </div>
          <div className="flex items-center gap-3">
            {isAuthenticated ? (
              <>
                <Button variant="ghost" size="sm" onClick={() => navigate("/dashboard")}>Dashboard</Button>
                <Button variant="ghost" size="sm" onClick={() => navigate("/templates")}>Modelos</Button>
                <Button size="sm" onClick={() => navigate("/new")}>
                  <Zap className="w-4 h-4 mr-1" /> Nova Análise
                </Button>
              </>
            ) : (
              <Button size="sm" onClick={() => window.location.href = getLoginUrl()}>
                <LogIn className="w-4 h-4 mr-1" /> Entrar
              </Button>
            )}
          </div>
        </div>
      </header>

      {/* Hero */}
      <section className="relative overflow-hidden py-20 lg:py-28">
        <div className="absolute inset-0 bg-gradient-to-br from-primary/5 via-transparent to-primary/3" />
        <div className="absolute top-20 left-10 w-72 h-72 bg-primary/5 rounded-full blur-3xl" />
        <div className="absolute bottom-10 right-10 w-96 h-96 bg-primary/3 rounded-full blur-3xl" />

        <div className="container relative text-center max-w-3xl mx-auto">
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6 }}>
            <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-primary/10 border border-primary/20 text-primary text-sm mb-8">
              <Scan className="w-4 h-4" />
              Powered by MedGemma 1.5
            </div>
            <h1 className="text-4xl lg:text-5xl font-bold tracking-tight mb-6 leading-tight">
              Análise Inteligente de{" "}
              <span className="text-primary">Tomografias Odontológicas</span>
            </h1>
            <p className="text-lg text-muted-foreground mb-10 max-w-2xl mx-auto">
              Faça upload do DICOM, selecione a especialidade e receba um laudo completo
              com detecção de patologias, medições ósseas e recomendações em minutos.
            </p>
            <div className="flex flex-col sm:flex-row gap-4 justify-center">
              <Button size="lg" className="text-base px-8 h-12 font-semibold shadow-lg shadow-primary/20" onClick={handleStart}>
                Iniciar Análise <ArrowRight className="w-5 h-5 ml-2" />
              </Button>
              {isAuthenticated && (
                <Button size="lg" variant="outline" className="text-base px-8 h-12" onClick={() => navigate("/dashboard")}>
                  Meus Exames
                </Button>
              )}
            </div>
          </motion.div>
        </div>
      </section>

      {/* Process Steps */}
      <section className="py-16 bg-card/30 border-y border-border/50">
        <div className="container max-w-5xl mx-auto">
          <h2 className="text-2xl font-bold text-center mb-12">Como Funciona</h2>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-6">
            {[
              { step: 1, icon: <Stethoscope className="w-6 h-6" />, title: "Motivo", desc: "Selecione a especialidade" },
              { step: 2, icon: <FileText className="w-6 h-6" />, title: "Modelo", desc: "Escolha o template" },
              { step: 3, icon: <Upload className="w-6 h-6" />, title: "Upload", desc: "Envie o DICOM" },
              { step: 4, icon: <Brain className="w-6 h-6" />, title: "Análise IA", desc: "MedGemma processa" },
              { step: 5, icon: <CheckCircle className="w-6 h-6" />, title: "Resultado", desc: "Laudo pronto" },
            ].map((item, i) => (
              <motion.div
                key={item.step}
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.4, delay: i * 0.1 }}
                className="text-center"
              >
                <div className="w-14 h-14 rounded-full bg-primary/10 border border-primary/20 flex items-center justify-center mx-auto mb-3 text-primary">
                  {item.icon}
                </div>
                <div className="text-xs text-muted-foreground mb-1">Passo {item.step}</div>
                <h3 className="font-semibold text-sm">{item.title}</h3>
                <p className="text-xs text-muted-foreground mt-1">{item.desc}</p>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      {/* Features */}
      <section className="py-16">
        <div className="container max-w-5xl mx-auto">
          <h2 className="text-2xl font-bold text-center mb-12">Especialidades Suportadas</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {[
              { icon: <Bone className="w-6 h-6" />, title: "Implantodontia", desc: "Medições ósseas, planejamento de implantes, classificação Lekholm & Zarb" },
              { icon: <Search className="w-6 h-6" />, title: "Endodontia", desc: "Anatomia de canais, lesões periapicais, fraturas radiculares" },
              { icon: <Stethoscope className="w-6 h-6" />, title: "Periodontia", desc: "Perdas ósseas, defeitos infraósseos, lesões de furca" },
              { icon: <Ruler className="w-6 h-6" />, title: "Ortodontia", desc: "Dentes inclusos, supranumerários, vias de erupção" },
              { icon: <Shield className="w-6 h-6" />, title: "Terceiro Molar", desc: "Classificação Winter/Pell & Gregory, relação com canal mandibular" },
              { icon: <Brain className="w-6 h-6" />, title: "Patologia", desc: "Lesões, cistos, tumores, calcificações ectópicas" },
            ].map((feature, i) => (
              <motion.div
                key={i}
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.4, delay: i * 0.1 }}
              >
                <Card className="hover:border-primary/30 transition-all h-full">
                  <CardContent className="p-5">
                    <div className="text-primary mb-3">{feature.icon}</div>
                    <h3 className="font-semibold text-sm mb-1">{feature.title}</h3>
                    <p className="text-xs text-muted-foreground">{feature.desc}</p>
                  </CardContent>
                </Card>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="py-16 bg-gradient-to-b from-primary/5 to-background">
        <div className="container text-center max-w-2xl mx-auto">
          <h2 className="text-2xl font-bold mb-4">Pronto para começar?</h2>
          <p className="text-muted-foreground mb-8">
            Faça login e inicie sua primeira análise em menos de 5 minutos.
          </p>
          <Button size="lg" className="text-base px-8" onClick={handleStart}>
            {isAuthenticated ? "Nova Análise" : "Fazer Login"} <ArrowRight className="w-5 h-5 ml-2" />
          </Button>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-border/50 py-8">
        <div className="container flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <Activity className="h-4 w-4 text-primary" />
            <span className="text-sm font-medium">DentalCT AI</span>
          </div>
          <p className="text-xs text-muted-foreground">
            Plataforma de auxílio diagnóstico. Laudos devem ser validados por radiologista habilitado.
          </p>
        </div>
      </footer>
    </div>
  );
}
