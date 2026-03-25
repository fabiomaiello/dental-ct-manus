# Project TODO - DentalCT AI

- [x] Design system: tema escuro médico, tipografia, paleta de cores
- [x] Schema do banco de dados (estudos, séries, imagens, laudos, achados)
- [x] Backend: upload de arquivos DICOM com parsing de metadados
- [x] Backend: processamento de imagens DICOM (conversão para visualização web)
- [x] Backend: API de análise com IA (MedGemma/LLM) para detecção de patologias
- [x] Frontend: página de upload DICOM com drag-and-drop
- [x] Frontend: lista de estudos/pacientes
- [x] Frontend: visualizador DICOM com cortes axial, coronal e sagital
- [x] Frontend: visualização transaxial (panorâmica/cross-section)
- [x] Frontend: renderização 3D do volume
- [x] Frontend: ferramentas de medição óssea (distância, ângulo, área)
- [x] Frontend: anotações e marcações sobre as imagens
- [x] Frontend: painel de achados/patologias detectadas pela IA
- [x] Frontend: módulo de geração de laudo radiológico
- [x] Backend: geração de laudo em PDF
- [x] Backend: geração de laudo em DOCX editável
- [x] Frontend: editor de laudo com template pré-preenchido pela IA
- [x] Frontend: dashboard com estatísticas e estudos recentes
- [x] Testes unitários (vitest) - 17 testes passando
- [x] Configurar API do MedGemma 1.5 via Google Cloud Vertex AI
- [x] Criar módulo de integração com Vertex AI para chamadas ao MedGemma
- [x] Implementar sistema de upload de modelos/templates de exames
- [x] Criar interface de gestão de modelos de referência
- [x] Integrar modelos de referência na análise IA
- [x] Integrar modelos de referência na geração de laudos
- [x] Testes unitários para novas funcionalidades (20 testes passando)
- [x] Corrigir schema JSON para API Google AI (remover additionalProperties)
- [x] Configurar secrets do Google Cloud (GOOGLE_AI_API_KEY, VERTEX_AI_*)

## Reestruturação - Fluxo Guiado por Passos

- [x] Reestruturar App.tsx para fluxo wizard passo-a-passo
- [x] Passo 1: Login obrigatório antes de qualquer ação
- [x] Passo 2: Seleção do motivo do exame (Implante, Endo, Perio, Ortodontia, 3º Molar, Patologia)
- [x] Passo 2b: Opções adicionais (medições em áreas edêntulas, etc.)
- [x] Passo 3: Escolha do modelo de laudo
- [x] Passo 4: Upload dos arquivos DICOM
- [x] Passo 5: Análise IA automática com MedGemma
- [x] Passo 6: Resultado - templates 3D + laudo prontos para download ou correção
- [x] Backend: criar tabela de sessões de análise para rastrear o fluxo
- [x] Backend: atualizar rotas para suportar o novo fluxo guiado
- [x] Remover navegação antiga e substituir por stepper/wizard
- [x] Testes unitários para o novo fluxo (31 testes passando)

## Upload de Modelos de Laudo Existentes

- [x] Backend: rota para upload de documentos (PDF, DOCX, TXT) e extração de conteúdo
- [x] Frontend: componente drag-and-drop reutilizável para upload de documentos
- [x] Integrar upload na página de criação de Templates (Modelos)
- [x] Integrar upload no passo de seleção de Modelo de Laudo do wizard (NewAnalysis)
- [x] Extração automática de texto de PDF/DOCX/TXT para preencher campos do template
- [x] Testes unitários para a nova funcionalidade (35 testes passando)

## Correção de Renderização DICOM

- [x] Investigar e corrigir processamento de pixels DICOM 16-bit no frontend
- [x] Implementar windowing/leveling correto para CT odontológico (com presets)
- [x] Garantir suporte a dados signed/unsigned 16-bit
- [x] Usar dicom-parser (Cornerstone) em vez de parser customizado
- [x] Tratar Rescale Slope/Intercept para valores de Hounsfield
- [x] Auto-windowing quando WC/WW não especificados
- [x] Ordenação correta de fatias por Instance Number/Slice Location
- [x] Preview da fatia central durante upload
- [x] Corrigir renderização multiplanar (axial, coronal, sagital) - reconstrução real implementada
- [x] Melhorar renderização 3D - filtros MIP/MinIP/Average/Raio-X implementados

## Correção DICOM Comprimido + Novo Fluxo Template/Laudo
- [x] Implementar decodificação DICOM comprimido (JPEG2000 via @abasb75/openjpeg WASM + JPEG Lossless via jpeg-lossless-decoder-js) - substituiu Cornerstone3D pesado
- [ ] Corrigir visualizador para exibir imagens nítidas de CT odontológico
- [ ] Reestruturar conceito de Template: PDF visual com logo, cabeçalho e layout do modelo enviado
- [ ] Sistema de cadastro de templates visuais (upload PDF modelo → salvar com nome → lista para reutilizar)
- [ ] Gerar PDF com template visual preenchido com dados do DICOM (cabeçalho, cortes, medições)
- [ ] Separar Laudo descritivo: IA descreve achados do volume para radiologista conferir e assinar
- [ ] Novo fluxo: Modelo exame → Template PDF → Upload DICOM → PDF com cortes → Visualizador → Laudo descritivo

## Correção de Erros
- [x] Corrigir erro xmlbuilder2 ESM import (dependência do pacote docx) que impede carregamento da app

## Correções e Melhorias - Sessão Atual
- [x] Renomear "Modelo de Laudo" para "Template" no passo 2 do wizard (terminologia correta)
- [x] Corrigir upload de template PDF: permitir salvar e editar nome do template após upload
- [x] Investigar e corrigir upload DICOM: adicionado logs detalhados, validação de imagem vazia, tratamento de erros robusto
- [x] Corrigir análise MedGemma: converter S3 URLs para base64 data URIs (Google AI não acessa URLs privadas S3)
- [x] Adicionar no passo 5 (Resultados) opção de enviar laudo descritivo modelo para IA copiar estilo

## Sistema de Templates Visuais PDF
- [x] Backend: schema para templates visuais (logo, cabeçalho, layout do PDF modelo)
- [x] Backend: rota de upload de PDF modelo como template visual
- [x] Backend: geração de PDF final preenchido com dados do exame (cabeçalho, cortes, medições, laudo)
- [x] Frontend: página de gestão de templates visuais (upload, lista, preview, editar nome)
- [ ] Frontend: integrar seleção de template visual no wizard (passo 2) - já funciona via passo 2 existente
- [ ] Frontend: preview do PDF gerado no passo 5 - pendente

## Melhorias no Visualizador DICOM
- [x] Renderização multiplanar nítida (axial, coronal, sagital) com dados reais do volume
- [x] Controles de windowing/leveling interativos (sliders + presets CT odontológico + mouse drag)
- [x] Zoom (Ctrl+scroll), pan (arrastar), scroll entre fatias (roda do mouse)
- [x] Barra de ferramentas com presets de janela (Osso, Tecido Mole, Dental, Implante, Endodontia, Panorâmico)
- [x] Indicadores de orientação (L/R, A/P, S/I) nas imagens

## Correções Urgentes - Upload DICOM e Templates
- [x] Corrigir erro de upload DICOM: reescrito cornerstoneSetup.ts com tratamento de erros robusto e fallbacks
- [x] Adicionar botão de excluir template na lista do passo 2 do wizard
- [x] Adicionar botão de editar nome do template na lista do passo 2 do wizard

## Correção DICOM CBCT Odontológico
- [x] Pesquisar diferenças entre DICOM CBCT odontológico e DICOM médico convencional
- [x] Corrigir processamento DICOM para suportar CBCT (Transfer Syntax, pixel data, etc.)
- [x] Extrair dados do paciente do DICOM (nome, data de nascimento, ID)
- [ ] Corrigir geração de PDF para usar template visual com cabeçalho, logo e formato do modelo enviado
- [x] Bug: Função de excluir templates no passo 2 corrigida (getTemplatesByUser agora filtra isActive=true)
- [x] Bug: Substituir confirm() nativo por AlertDialog (shadcn/ui) - confirm() bloqueado em sandbox/preview

## Correções - Sessão 11/03/2026
- [x] Corrigir encoding de caracteres DICOM (ISO-8859-1/Latin-1) para nomes com acentos brasileiros
- [x] Validar upload DICOM no browser real (ambos formatos: J.Morita sem preamble e Dabi Atlante com preamble)
- [ ] Testar e validar análise MedGemma end-to-end
- [ ] Testar geração de PDF com template visual
- [x] Atualizar testes unitários (39 testes passando)

## Melhorias Visualizador DICOM e Template PDF - Sessão 11/03/2026 (parte 2)
- [x] Melhorar fluidez dos cortes multiplanares (axial, sagital, coronal) - scroll suave com RAF e preload
- [x] Adicionar filtros de reconstrução 3D na janela 3D (MIP, MinIP, Average, Raio-X, Volume)
- [x] Botão "Gerar Template" no visualizador para gerar PDF no estilo do modelo CORC
- [x] PDF Página 1: Reconstruções 3D (4 vistas: Frontal, Axial, Lateral D, Lateral E)
- [x] PDF Páginas 2+: Cortes parassagitais/transaxiais com cabeçalho, corte axial referência, panorâmico, grid 6x5
- [x] Medições automáticas de áreas edêntulas nos cortes transaxiais (altura + largura óssea)
- [x] Numeração de cortes, orientação V/D nos cortes do PDF
- [x] Reconstrução coronal e sagital real a partir de múltiplas fatias axiais
- [x] Preload de imagens adjacentes para navegação sem travamentos
- [x] Testes unitários para generateTemplatePdf (41 testes passando)
- [x] Corrigir erros TypeScript em cornerstoneSetup.ts (ArrayBuffer types)

## Curva Panorâmica e Medições Edêntulas - Sessão 11/03/2026 (parte 3)
- [x] Curva panorâmica interativa no corte axial (pontos de controle clicáveis)
- [x] Renderização da curva com spline Catmull-Rom suave sobre o corte axial
- [x] Linhas perpendiculares à curva para indicar posição dos cortes transaxiais
- [x] Numeração dos cortes transaxiais ao longo da curva
- [x] Geração de cortes transaxiais perpendiculares à curva panorâmica
- [x] Renderização da imagem panorâmica reconstruída ao longo da curva
- [x] Medições automáticas de áreas edêntulas nos cortes transaxiais (altura + largura óssea)
- [x] Marcação visual das medições em amarelo (altura) e verde (largura) no PDF
- [x] Integrar curva panorâmica na geração do template PDF
- [x] Testes unitários para novas funcionalidades (42 testes passando)
- [x] Módulo panoramicCurve.ts com Catmull-Rom spline, cortes transaxiais, medições ósseas
- [x] Modo "Panorâmico" no visualizador com axial + curva + panorâmico
- [x] Painel de controles da curva no sidebar (desenhar, editar, desfazer, limpar)
- [x] Controles de nº de cortes e profundidade (sliders)
- [x] Drag-and-drop de pontos de controle da curva
- [x] Botão curva panorâmica na toolbar

## Visualizador Estilo e-Vol DX - Sessão 11/03/2026 (parte 4)
- [x] Reescrever visualizador no estilo e-Vol DX (quad-view 2x2: 3D, Axial, Sagital, Coronal)
- [x] Crosshair sincronizado entre painéis (cyan vertical + laranja horizontal)
- [x] Crosshair rotável (arrastar para girar ângulo dos cortes oblíquos)
- [x] Mouse: botão esquerdo = mover/pan, botão direito = zoom, scroll = navegar fatias
- [x] Filtros 3D com galeria de thumbnails (tecido mole transparente, osso, realístico, etc.)
- [x] Barra de controles por painel (espessura, proporção, tipo RX/Normal)
- [x] Corrigir ferramenta de medição de distância
- [x] Corrigir ferramenta de medição de ângulo
- [x] Imagens mais nítidas nos cortes (interpolation smoothing)
- [x] Curva panorâmica com proporção de cortes
- [x] Dimensões de grid de cortes

## Passo 5 - Gerar Template e Laudo
- [x] Botão "Gerar Template" no passo 5 → gera PDF idêntico ao template selecionado/enviado no passo 2
- [x] Template com logo, cabeçalho, cortes e medições automáticas editáveis
- [x] Análise de achados tomográficos no template
- [x] Botão "Gerar Laudo PDF" no passo 5 → gera laudo idêntico ao selecionado/enviado no passo 5
- [x] Laudo com logo, cabeçalho e descrição dos achados tomográficos
- [x] Bot de correção de laudo (voz ou texto) abaixo do laudo gerado
- [x] Laudo editável (não apenas PDF)

## Bug Fix
- [x] Botão "Laudo" no dashboard do paciente navega para /results/:id (página de resultados dedicada)
- [x] Página Results.tsx criada com todos os botões de geração e bot de correção
- [x] Rota /results/:id adicionada ao App.tsx
- [x] Rota correctReport no backend (LLM corrige laudo conforme instrução do usuário)
- [x] Testes unitários para correctReport (44 testes passando)

## Bugs Críticos - Sessão 11/03/2026 (parte 5)
- [x] Bug: Cortes sagital/coronal/axial distorcidos - reconstrução corrigida com aspect ratio correto
- [x] Bug: Botão Visualizador presente no Passo 5 (confirmado)
- [x] Bug: PDF Template agora usa logo/cabeçalho do template e aceita sliceUrls do S3
- [x] Bug: Crosshair removido das capturas para PDF (renderização limpa)
- [x] Bug: Medições de áreas edêntulas com linhas amarelas/verdes no PDF
- [x] Bug: Laudo descritivo usa cabeçalho/logo do template selecionado no passo 2

## Bugs Críticos - Sessão 11/03/2026 (parte 6)
- [x] Bug: Reconstrução 3D no visualizador - filtros MIP/MinIP/Average/Raio-X/Volume implementados - CORRIGIDO
- [x] Bug: Criar aba Parassagital no visualizador com reconstrução panorâmica e cortes transaxiais - CORRIGIDO
- [x] Bug: IA não cita dentes ausentes no laudo - CORRIGIDO (adicionado missing_tooth ao schema e prompt)
- [x] Bug: Medições automáticas nos cortes transaxiais (altura/largura óssea) - CORRIGIDO
- [x] Bug: Ângulo crosshair roda 360° completo - CORRIGIDO
- [x] Bug: Botão Laudo no visualizador funciona (Link para /results/:id) - CORRIGIDO
- [x] Bug: Lista Dashboard permite excluir estudos com AlertDialog de confirmação - CORRIGIDO
- [x] Bug: Regenerar laudo no estilo do modelo baixa PDF automaticamente - CORRIGIDO
- [x] Bug: PDF Template sem logo da clínica (deveria copiar do template selecionado) - CORRIGIDO
- [x] Bug: PDF Template sem título "TOMOGRAFIA COMPUTADORIZADA DE FEIXE CONICO" - CORRIGIDO
- [x] Bug: PDF Template sem campo "Indicação" (médico solicitante) - CORRIGIDO
- [x] Bug: Idade mostra "NaNa NaNm" (bug no cálculo) - CORRIGIDO
- [x] Bug: Cortes parassagitais no PDF são fatias axiais (deveria ser transaxiais perpendiculares à curva) - CORRIGIDO
- [x] Bug: Laudo DOCX sem logo, sem título correto, sem seções do modelo (METODOLOGIA, ALTERAÇÕES, CONCLUSÃO) - CORRIGIDO
- [x] Bug: Laudo DOCX sem assinatura do radiologista - CORRIGIDO
- [x] Bug: Laudo DOCX mostra "InstitutionName" raw do DICOM - CORRIGIDO

## Bugs Críticos - Sessão 11/03/2026 (parte 8) - Voxels Não Isotrópicos
- [x] Bug: Cortes sagital e coronal deformados/esticados - corrigido com aspect ratio baseado em volumeGeometry (pixelSpacing + sliceSpacing)
- [x] Bug: Reconstrução 3D deformada - corrigido com depthRatio baseado em proporções físicas reais
- [x] Bug: NewAnalysis não salvava pixelSpacing/sliceThickness no volumeMetadata - CORRIGIDO

## Bugs Persistentes - Sessão 12/03/2026
- [x] Bug: Cortes sagital e coronal - removido duplo windowing (CSS filter sobre PNGs já windowed)
- [x] Bug: Reconstrução 3D - substituído por WebGL2 ray-casting (VolumeRenderer3D.tsx)
- [x] Investigar: volumeGeometry calculado corretamente, problema era duplo windowing

## Bugs Persistentes - Sessão 12/03/2026 (parte 2)
- [x] Bug CRÍTICO: Reconstrução 3D - implementado WebGL2 ray-casting com textura 3D real
- [x] Bug: Cortes sagital e coronal - removido duplo windowing, aspect ratio correto
- [x] Implementar: Volume rendering 3D real com WebGL ray-casting (VolumeRenderer3D.tsx)
- [x] Implementar: Transfer function dental (ar transparente, tecido mole rosa, osso dourado, implante branco)
