import AppLayout from "@/components/AppLayout";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Slider } from "@/components/ui/slider";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useParams } from "wouter";
import { useState, useRef, useEffect, useCallback, useMemo } from "react";
import { toast } from "sonner";
import { Link } from "wouter";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Brain, Ruler, RotateCcw, ZoomIn, ZoomOut, Maximize2, Loader2,
  ArrowLeft, FileText, AlertTriangle, CheckCircle, ChevronLeft, ChevronRight,
  Crosshair, Contrast, Grid3X3, Box, ClipboardList, Sun, Download,
  Layers, Eye, Activity, Spline, Trash2, RotateCw, Move, MousePointer,
} from "lucide-react";
import {
  type Point2D, type CurvePoint, type TransaxialCut,
  interpolateSpline, generateTransaxialCuts, reconstructPanoramic,
  drawCurveOnCanvas, measureEdentulousBone, drawBoneMeasurements,
} from "@/lib/panoramicCurve";
import ParassagitalView from "@/components/ParassagitalView";
import VolumeRenderer3D, { type RenderMode } from "@/components/VolumeRenderer3D";

// ==================== CONSTANTS ====================

const WINDOW_PRESETS = [
  { name: "Osso", ww: 2500, wl: 500, icon: "🦴" },
  { name: "Tecido Mole", ww: 400, wl: 40, icon: "🫁" },
  { name: "Dental", ww: 3000, wl: 700, icon: "🦷" },
  { name: "Implante", ww: 4000, wl: 1000, icon: "🔩" },
  { name: "Endodontia", ww: 2000, wl: 400, icon: "🔬" },
  { name: "Panorâmico", ww: 3500, wl: 600, icon: "📐" },
] as const;

const RENDER_3D_FILTERS = [
  { name: "Volume", value: "volume", desc: "Empilhamento volumétrico" },
  { name: "MIP", value: "mip", desc: "Maximum Intensity Projection" },
  { name: "MinIP", value: "minip", desc: "Minimum Intensity Projection" },
  { name: "Average", value: "average", desc: "Average Intensity Projection" },
  { name: "Raio-X", value: "xray", desc: "Simulação de raio-X" },
] as const;

// Crosshair colors (e-Vol DX style)
const CROSSHAIR_CYAN = "rgba(0, 220, 255, 0.7)";
const CROSSHAIR_ORANGE = "rgba(255, 140, 0, 0.7)";
const CROSSHAIR_GREEN = "rgba(0, 220, 100, 0.7)";

type MeasurementTool = "none" | "distance" | "angle";
type ViewMode = "single" | "quad" | "3d" | "pano" | "parasag";
type InteractionMode = "scroll" | "pan" | "window" | "curve";
type Render3DFilter = typeof RENDER_3D_FILTERS[number]["value"];
type MouseButton = "left" | "right" | "middle";

export default function Viewer() {
  const params = useParams<{ id: string }>();
  const studyId = parseInt(params.id || "0");

  // ==================== DATA QUERIES ====================
  const { data: study, isLoading } = trpc.study.getById.useQuery(
    { id: studyId },
    { enabled: studyId > 0 }
  );
  const { data: studyFindings } = trpc.finding.listByStudy.useQuery(
    { studyId },
    { enabled: studyId > 0 }
  );
  const { data: studyMeasurements } = trpc.measurement.listByStudy.useQuery(
    { studyId },
    { enabled: studyId > 0 }
  );
  const { data: templates } = trpc.template.list.useQuery(undefined, { enabled: studyId > 0 });
  const analyzeMutation = trpc.analysis.analyze.useMutation();
  const createMeasurement = trpc.measurement.create.useMutation();
  const confirmFinding = trpc.finding.confirm.useMutation();
  const generateTemplatePdfMutation = trpc.report.generateTemplatePdf.useMutation();

  // ==================== STATE ====================

  // Slice navigation (absolute pixel positions for crosshair sync)
  const [axialSlice, setAxialSlice] = useState(0);
  const [coronalPos, setCoronalPos] = useState(50); // 0-100 percentage
  const [sagittalPos, setSagittalPos] = useState(50); // 0-100 percentage

  // Crosshair rotation angle (degrees, 0 = standard orientation)
  const [crosshairAngle, setCrosshairAngle] = useState(0);
  const [rotatingCrosshair, setRotatingCrosshair] = useState(false);

  // Window/Level
  const [windowWidth, setWindowWidth] = useState(2500);
  const [windowLevel, setWindowLevel] = useState(500);

  // Interaction
  const [zoom, setZoom] = useState(1);
  const [panOffset, setPanOffset] = useState({ x: 0, y: 0 });
  const [viewMode, setViewMode] = useState<ViewMode>("quad");
  const [measureTool, setMeasureTool] = useState<MeasurementTool>("none");
  const [analyzing, setAnalyzing] = useState(false);
  const [measurePoints, setMeasurePoints] = useState<{ x: number; y: number }[]>([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState<number | null>(null);
  const [rotation3d, setRotation3d] = useState({ x: -25, y: 35 });
  const [activePreset, setActivePreset] = useState("Dental");
  const [render3dFilter, setRender3dFilter] = useState<Render3DFilter>("volume");
  const [generatingPdf, setGeneratingPdf] = useState(false);

  // Panoramic curve state
  const [curveControlPoints, setCurveControlPoints] = useState<Point2D[]>([]);
  const [curvePoints, setCurvePoints] = useState<CurvePoint[]>([]);
  const [transaxialCuts, setTransaxialCuts] = useState<TransaxialCut[]>([]);
  const [numCuts, setNumCuts] = useState(30);
  const [cutHalfLength, setCutHalfLength] = useState(40);
  const [editingCurve, setEditingCurve] = useState(false);
  const [draggingPointIdx, setDraggingPointIdx] = useState<number>(-1);
  const [showPanoramic, setShowPanoramic] = useState(false);
  const panoramicCanvasRef = useRef<HTMLCanvasElement>(null);

  // Parassagital view state
  const [selectedCutIndex, setSelectedCutIndex] = useState(0);
  const transaxialCanvasRefs = useRef<Map<number, HTMLCanvasElement>>(new Map());
  const parasagRafRef = useRef<number>(0);

  // Per-panel thickness
  const [axialThickness, setAxialThickness] = useState(1);
  const [coronalThickness, setCoronalThickness] = useState(1);
  const [sagittalThickness, setSagittalThickness] = useState(1);

  // Drag state - track which mouse button is pressed
  const isDraggingRef = useRef(false);
  const activeButtonRef = useRef<MouseButton>("left");
  const dragStartRef = useRef({ x: 0, y: 0 });
  const dragStartValuesRef = useRef({ ww: 2500, wl: 500, px: 0, py: 0, rx: 0, ry: 0, zoom: 1 });
  const dragPanelRef = useRef<"axial" | "coronal" | "sagittal" | "3d">("axial");

  // Image cache
  const imageCache = useRef<Map<string, HTMLImageElement>>(new Map());
  const preloadQueue = useRef<Set<string>>(new Set());

  // Animation frame refs
  const axialRafRef = useRef<number>(0);
  const coronalRafRef = useRef<number>(0);
  const sagittalRafRef = useRef<number>(0);
  const threeDRafRef = useRef<number>(0);

  // Canvas refs
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const coronalCanvasRef = useRef<HTMLCanvasElement>(null);
  const sagittalCanvasRef = useRef<HTMLCanvasElement>(null);
  const canvas3dRef = useRef<HTMLCanvasElement>(null);

  const sliceUrls = useMemo(() => {
    if (!study?.sliceUrls) return [];
    return study.sliceUrls as string[];
  }, [study?.sliceUrls]);

  const totalSlices = sliceUrls.length;

  // ==================== VOLUME GEOMETRY (anisotropic voxel support) ====================
  // Extract spatial metadata to compute correct aspect ratios for coronal/sagittal/3D
  const volumeGeometry = useMemo(() => {
    const meta = study?.volumeMetadata as any;
    const numSlices = sliceUrls.length;
    if (!meta || numSlices === 0) {
      return { pixelSpacingX: 1, pixelSpacingY: 1, sliceSpacing: 1, imgRows: 512, imgCols: 512, numSlices };
    }

    // Pixel spacing (in-plane): [row_spacing, col_spacing] in mm
    let psX = 1, psY = 1;
    if (meta.pixelSpacing) {
      if (Array.isArray(meta.pixelSpacing) && meta.pixelSpacing.length >= 2) {
        psY = meta.pixelSpacing[0] || 1; // row spacing
        psX = meta.pixelSpacing[1] || 1; // col spacing
      }
    }

    // Slice spacing (between slices) in mm
    // Use sliceThickness if available, otherwise estimate from pixelSpacing (assume isotropic)
    let ss = meta.sliceThickness || psX;

    const imgRows = meta.rows || 512;
    const imgCols = meta.cols || meta.columns || 512;

    console.log(`[Viewer] Volume geometry: ${imgCols}x${imgRows}x${numSlices}, pixelSpacing=[${psX},${psY}], sliceSpacing=${ss}`);

    return { pixelSpacingX: psX, pixelSpacingY: psY, sliceSpacing: ss, imgRows, imgCols, numSlices };
  }, [study?.volumeMetadata, sliceUrls.length]);

  // ==================== IMAGE LOADING ====================

  const getImage = useCallback((url: string): Promise<HTMLImageElement> => {
    const cached = imageCache.current.get(url);
    if (cached && cached.complete) return Promise.resolve(cached);
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => { imageCache.current.set(url, img); preloadQueue.current.delete(url); resolve(img); };
      img.onerror = reject;
      img.src = url;
    });
  }, []);

  const preloadAdjacentSlices = useCallback((currentIdx: number, range: number = 8) => {
    if (sliceUrls.length === 0) return;
    for (let offset = -range; offset <= range; offset++) {
      const idx = currentIdx + offset;
      if (idx >= 0 && idx < sliceUrls.length) {
        const url = sliceUrls[idx];
        if (!imageCache.current.has(url) && !preloadQueue.current.has(url)) {
          preloadQueue.current.add(url);
          const img = new Image();
          img.crossOrigin = "anonymous";
          img.onload = () => { imageCache.current.set(url, img); preloadQueue.current.delete(url); };
          img.onerror = () => preloadQueue.current.delete(url);
          img.src = url;
        }
      }
    }
  }, [sliceUrls]);

  useEffect(() => { preloadAdjacentSlices(axialSlice, 10); }, [axialSlice, preloadAdjacentSlices]);

  // ==================== PANORAMIC CURVE ====================

  useEffect(() => {
    if (curveControlPoints.length >= 2) {
      const spline = interpolateSpline(curveControlPoints, 300);
      setCurvePoints(spline);
      const cuts = generateTransaxialCuts(spline, numCuts, cutHalfLength);
      setTransaxialCuts(cuts);
    } else {
      setCurvePoints([]);
      setTransaxialCuts([]);
    }
  }, [curveControlPoints, numCuts, cutHalfLength]);

  useEffect(() => {
    if (!showPanoramic || !panoramicCanvasRef.current || !canvasRef.current || curvePoints.length < 2) return;
    const panoCanvas = panoramicCanvasRef.current;
    const panoCtx = panoCanvas.getContext("2d")!;
    const panoW = 600, panoH = 150;
    panoCanvas.width = panoW;
    panoCanvas.height = panoH;
    try {
      const panoData = reconstructPanoramic(curvePoints, canvasRef.current, panoW, panoH, cutHalfLength);
      panoCtx.putImageData(panoData, 0, 0);
      if (transaxialCuts.length > 0) {
        const cutSpacing = panoW / transaxialCuts.length;
        panoCtx.strokeStyle = "rgba(74, 222, 128, 0.4)";
        panoCtx.lineWidth = 0.5;
        for (let i = 0; i < transaxialCuts.length; i++) {
          const x = (i + 0.5) * cutSpacing;
          panoCtx.beginPath(); panoCtx.moveTo(x, 0); panoCtx.lineTo(x, panoH); panoCtx.stroke();
          if (i % 5 === 0) {
            panoCtx.fillStyle = "#ffffff"; panoCtx.font = "bold 8px monospace";
            panoCtx.textAlign = "center"; panoCtx.fillText(`${i + 1}`, x, 10);
          }
        }
      }
    } catch { /* panoramic reconstruction failed */ }
  }, [showPanoramic, curvePoints, transaxialCuts, cutHalfLength, axialSlice, windowWidth, windowLevel]);

  // ==================== WINDOWING ====================

  const getWindowFilter = useCallback(() => {
    const brightness = 1.0 - (windowLevel / 2000);
    const contrast = 3000 / Math.max(windowWidth, 100);
    return `brightness(${Math.max(0.1, Math.min(3, brightness))}) contrast(${Math.max(0.2, Math.min(5, contrast))})`;
  }, [windowWidth, windowLevel]);

  // ==================== DRAWING HELPERS ====================

  const drawCrosshair = useCallback((
    ctx: CanvasRenderingContext2D, w: number, h: number,
    hPos: number, vPos: number, // 0-1 normalized positions
    plane: "axial" | "coronal" | "sagittal",
    angle: number = 0
  ) => {
    const cx = w * hPos;
    const cy = h * vPos;
    const rad = (angle * Math.PI) / 180;
    const len = Math.max(w, h);

    ctx.save();
    ctx.lineWidth = 1.2;

    // Vertical line (cyan in axial/coronal, orange in sagittal)
    const vColor = plane === "sagittal" ? CROSSHAIR_ORANGE : CROSSHAIR_CYAN;
    ctx.strokeStyle = vColor;
    ctx.beginPath();
    const vdx = Math.sin(rad) * len;
    const vdy = -Math.cos(rad) * len;
    ctx.moveTo(cx - vdx, cy - vdy);
    ctx.lineTo(cx + vdx, cy + vdy);
    ctx.stroke();

    // Horizontal line (orange in axial, green in coronal/sagittal)
    const hColor = plane === "axial" ? CROSSHAIR_ORANGE : CROSSHAIR_GREEN;
    ctx.strokeStyle = hColor;
    ctx.beginPath();
    const hdx = Math.cos(rad) * len;
    const hdy = Math.sin(rad) * len;
    ctx.moveTo(cx - hdx, cy - hdy);
    ctx.lineTo(cx + hdx, cy + hdy);
    ctx.stroke();

    // Center circle (rotation handle)
    ctx.strokeStyle = "rgba(255, 255, 255, 0.6)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(cx, cy, 8, 0, Math.PI * 2);
    ctx.stroke();

    // Small rotation indicator
    ctx.fillStyle = "rgba(255, 255, 255, 0.4)";
    ctx.beginPath();
    ctx.arc(cx + Math.cos(rad) * 12, cy + Math.sin(rad) * 12, 3, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }, []);

  const drawOrientationLabels = useCallback((ctx: CanvasRenderingContext2D, w: number, h: number, plane: "axial" | "coronal" | "sagittal") => {
    ctx.fillStyle = "rgba(74, 222, 128, 0.85)";
    ctx.font = "bold 13px monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    if (plane === "axial") {
      ctx.fillText("A", w / 2, 14); ctx.fillText("P", w / 2, h - 10);
      ctx.fillText("R", 12, h / 2); ctx.fillText("L", w - 12, h / 2);
    } else if (plane === "coronal") {
      ctx.fillText("S", w / 2, 14); ctx.fillText("I", w / 2, h - 10);
      ctx.fillText("R", 12, h / 2); ctx.fillText("L", w - 12, h / 2);
    } else {
      ctx.fillText("S", w / 2, 14); ctx.fillText("I", w / 2, h - 10);
      ctx.fillText("A", 12, h / 2); ctx.fillText("P", w - 12, h / 2);
    }
    ctx.textAlign = "start"; ctx.textBaseline = "alphabetic";
  }, []);

  const drawSliceInfo = useCallback((ctx: CanvasRenderingContext2D, label: string, sliceNum: string, w: number) => {
    // Top-left info
    ctx.fillStyle = "rgba(74, 158, 255, 0.9)";
    ctx.font = "bold 12px monospace";
    ctx.fillText(label, 8, 16);
    ctx.fillStyle = "rgba(74, 158, 255, 0.7)";
    ctx.font = "11px monospace";
    ctx.fillText(sliceNum, 8, 30);
    ctx.fillText(`W:${windowWidth} L:${windowLevel}`, 8, 44);
  }, [windowWidth, windowLevel]);

  const drawPanelControls = useCallback((ctx: CanvasRenderingContext2D, w: number, plane: string, thickness: number) => {
    // Top-right mini controls (like e-Vol DX)
    ctx.fillStyle = "rgba(0, 0, 0, 0.5)";
    ctx.fillRect(w - 140, 2, 138, 18);
    ctx.fillStyle = "rgba(200, 200, 200, 0.8)";
    ctx.font = "10px monospace";
    ctx.textAlign = "right";
    ctx.fillText(`Esp: ${thickness.toFixed(2)}mm | Normal`, w - 6, 14);
    ctx.textAlign = "start";
  }, []);

  // ==================== DRAW AXIAL ====================

  useEffect(() => {
    if (!canvasRef.current || sliceUrls.length === 0) return;
    cancelAnimationFrame(axialRafRef.current);
    axialRafRef.current = requestAnimationFrame(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext("2d")!;
      const idx = Math.min(axialSlice, sliceUrls.length - 1);

      getImage(sliceUrls[idx]).then(img => {
        canvas.width = img.width;
        canvas.height = img.height;
        const w = img.width, h = img.height;

        // Do NOT apply getWindowFilter() — source PNGs already have
        // windowing baked in via applyWindowLevel() in cornerstoneSetup.ts.
        // Applying CSS brightness/contrast again causes double windowing.
        ctx.drawImage(img, 0, 0);

        // Crosshair (synchronized)
        drawCrosshair(ctx, w, h, sagittalPos / 100, coronalPos / 100, "axial", crosshairAngle);

        // Measurement points
        if (measurePoints.length > 0) {
          ctx.fillStyle = "#ef4444";
          ctx.strokeStyle = "#ef4444";
          ctx.lineWidth = 2;
          for (const pt of measurePoints) {
            ctx.beginPath(); ctx.arc(pt.x, pt.y, 5, 0, Math.PI * 2); ctx.fill();
            ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 1; ctx.stroke();
            ctx.strokeStyle = "#ef4444"; ctx.lineWidth = 2;
          }
          if (measurePoints.length >= 2) {
            ctx.setLineDash([4, 3]);
            ctx.beginPath(); ctx.moveTo(measurePoints[0].x, measurePoints[0].y);
            for (let i = 1; i < measurePoints.length; i++) ctx.lineTo(measurePoints[i].x, measurePoints[i].y);
            ctx.stroke(); ctx.setLineDash([]);
            if (measureTool === "distance" && measurePoints.length === 2) {
              const dx = measurePoints[1].x - measurePoints[0].x;
              const dy = measurePoints[1].y - measurePoints[0].y;
              const dist = Math.sqrt(dx * dx + dy * dy) * 0.3;
              const midX = (measurePoints[0].x + measurePoints[1].x) / 2;
              const midY = (measurePoints[0].y + measurePoints[1].y) / 2;
              ctx.fillStyle = "rgba(0,0,0,0.75)";
              ctx.fillRect(midX - 35, midY - 20, 70, 22);
              ctx.fillStyle = "#fbbf24"; ctx.font = "bold 13px monospace";
              ctx.textAlign = "center"; ctx.fillText(`${dist.toFixed(2)}mm`, midX, midY - 5);
              ctx.textAlign = "start";
            }
            if (measureTool === "angle" && measurePoints.length === 3) {
              const v1 = { x: measurePoints[0].x - measurePoints[1].x, y: measurePoints[0].y - measurePoints[1].y };
              const v2 = { x: measurePoints[2].x - measurePoints[1].x, y: measurePoints[2].y - measurePoints[1].y };
              const dot = v1.x * v2.x + v1.y * v2.y;
              const mag1 = Math.sqrt(v1.x * v1.x + v1.y * v1.y);
              const mag2 = Math.sqrt(v2.x * v2.x + v2.y * v2.y);
              const angle = Math.acos(Math.max(-1, Math.min(1, dot / (mag1 * mag2)))) * (180 / Math.PI);
              ctx.fillStyle = "rgba(0,0,0,0.75)";
              ctx.fillRect(measurePoints[1].x - 30, measurePoints[1].y - 25, 60, 22);
              ctx.fillStyle = "#fbbf24"; ctx.font = "bold 13px monospace";
              ctx.textAlign = "center"; ctx.fillText(`${angle.toFixed(1)}°`, measurePoints[1].x, measurePoints[1].y - 10);
              ctx.textAlign = "start";
            }
          }
        }

        // Panoramic curve overlay
        if (curvePoints.length > 1) {
          drawCurveOnCanvas(ctx, curveControlPoints, curvePoints, transaxialCuts, {
            curveColor: "#fbbf24", cutColor: "rgba(74, 222, 128, 0.5)",
            pointColor: editingCurve ? "#ef4444" : "#fbbf24",
            curveWidth: 2, cutWidth: 1, pointRadius: editingCurve ? 6 : 4, showLabels: true,
          });
        }

        drawOrientationLabels(ctx, w, h, "axial");
        drawSliceInfo(ctx, "AXIAL", `${idx + 1}/${totalSlices}`, w);
        drawPanelControls(ctx, w, "axial", axialThickness);

        if (editingCurve) {
          ctx.fillStyle = "rgba(251, 191, 36, 0.9)"; ctx.font = "bold 11px monospace";
          ctx.textAlign = "right";
          ctx.fillText(`CURVA: ${curveControlPoints.length} pts`, w - 8, 60);
          ctx.fillText(`Cortes: ${numCuts}`, w - 8, 74);
          ctx.textAlign = "start";
        }
      }).catch(() => {});
    });
    return () => cancelAnimationFrame(axialRafRef.current);
  }, [axialSlice, sliceUrls, windowLevel, windowWidth, sagittalPos, coronalPos, measurePoints,
    totalSlices, getImage, getWindowFilter, drawOrientationLabels, drawSliceInfo, drawCrosshair,
    drawPanelControls, measureTool, curvePoints, curveControlPoints, transaxialCuts, editingCurve,
    numCuts, crosshairAngle, axialThickness]);

  // ==================== DRAW CORONAL ====================

  useEffect(() => {
    if (!coronalCanvasRef.current || sliceUrls.length === 0) return;
    cancelAnimationFrame(coronalRafRef.current);
    coronalRafRef.current = requestAnimationFrame(() => {
      const canvas = coronalCanvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext("2d")!;
      const size = 512;
      canvas.width = size; canvas.height = size;
      ctx.fillStyle = "#0d1117"; ctx.fillRect(0, 0, size, size);

      // Coronal reconstruction: extract a horizontal row from each axial slice
      const loadPromises: Promise<{ img: HTMLImageElement; sliceIdx: number }>[] = [];
      for (let i = 0; i < totalSlices; i++) {
        loadPromises.push(getImage(sliceUrls[i]).then(img => ({ img, sliceIdx: i })));
      }

      Promise.all(loadPromises).then(loaded => {
        loaded.sort((a, b) => a.sliceIdx - b.sliceIdx);
        const firstImg = loaded[0]?.img;
        if (!firstImg) return;
        const imgW = firstImg.width;
        
        // Build offscreen at native resolution: width = image width, height = number of slices
        const offscreen = document.createElement("canvas");
        offscreen.width = imgW;
        offscreen.height = loaded.length;
        const offCtx = offscreen.getContext("2d")!;
        
        loaded.forEach(({ img }, idx) => {
          const srcY = Math.floor((coronalPos / 100) * img.height);
          offCtx.drawImage(img, 0, srcY, img.width, 1, 0, idx, imgW, 1);
        });
        
        // Calculate physical dimensions for correct aspect ratio
        // Coronal view: X axis = image width (cols * pixelSpacingX), Y axis = depth (numSlices * sliceSpacing)
        const { pixelSpacingX, sliceSpacing } = volumeGeometry;
        const physicalW = imgW * pixelSpacingX;  // mm
        const physicalH = loaded.length * sliceSpacing;  // mm
        const aspectRatio = physicalW / physicalH;
        
        // Fit into display canvas while preserving aspect ratio
        let drawW: number, drawH: number, drawX: number, drawY: number;
        if (aspectRatio > 1) {
          // Wider than tall
          drawW = size;
          drawH = size / aspectRatio;
          drawX = 0;
          drawY = (size - drawH) / 2;
        } else {
          // Taller than wide
          drawH = size;
          drawW = size * aspectRatio;
          drawX = (size - drawW) / 2;
          drawY = 0;
        }
        
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";
        // NOTE: Do NOT apply getWindowFilter() here - the source PNG images
        // already have window/level baked in from dicomToBase64. Applying CSS
        // brightness/contrast again would cause double windowing.
        ctx.drawImage(offscreen, 0, 0, imgW, loaded.length, drawX, drawY, drawW, drawH);

        // Crosshair positions mapped to the drawn area
        const chX = drawX + (sagittalPos / 100) * drawW;
        const chY = drawY + (axialSlice / Math.max(totalSlices - 1, 1)) * drawH;
        drawCrosshair(ctx, size, size, chX / size, chY / size, "coronal", crosshairAngle);
        drawOrientationLabels(ctx, size, size, "coronal");
        drawSliceInfo(ctx, "CORONAL", `${Math.round(coronalPos)}%`, size);
        drawPanelControls(ctx, size, "coronal", coronalThickness);
      }).catch(() => {});
    });
    return () => cancelAnimationFrame(coronalRafRef.current);
  // getWindowFilter removed from deps — coronal draw never applies it (source PNGs already windowed)
  }, [axialSlice, coronalPos, sagittalPos, sliceUrls, windowLevel, windowWidth, totalSlices,
    crosshairAngle, getImage, drawOrientationLabels, drawSliceInfo, drawCrosshair, drawPanelControls, coronalThickness, volumeGeometry]);

  // ==================== DRAW SAGITTAL ====================

  useEffect(() => {
    if (!sagittalCanvasRef.current || sliceUrls.length === 0) return;
    cancelAnimationFrame(sagittalRafRef.current);
    sagittalRafRef.current = requestAnimationFrame(() => {
      const canvas = sagittalCanvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext("2d")!;
      const size = 512;
      canvas.width = size; canvas.height = size;
      ctx.fillStyle = "#0d1117"; ctx.fillRect(0, 0, size, size);

      // Sagittal reconstruction: extract a vertical column from each axial slice
      const loadPromises: Promise<{ img: HTMLImageElement; sliceIdx: number }>[] = [];
      for (let i = 0; i < totalSlices; i++) {
        loadPromises.push(getImage(sliceUrls[i]).then(img => ({ img, sliceIdx: i })));
      }

      Promise.all(loadPromises).then(loaded => {
        loaded.sort((a, b) => a.sliceIdx - b.sliceIdx);
        const firstImg = loaded[0]?.img;
        if (!firstImg) return;
        const imgH = firstImg.height;
        
        // Build offscreen at native resolution: width = number of slices, height = image height
        const offscreen = document.createElement("canvas");
        offscreen.width = loaded.length;
        offscreen.height = imgH;
        const offCtx = offscreen.getContext("2d")!;
        
        loaded.forEach(({ img }, idx) => {
          const srcX = Math.floor((sagittalPos / 100) * img.width);
          offCtx.drawImage(img, srcX, 0, 1, img.height, idx, 0, 1, imgH);
        });
        
        // Calculate physical dimensions for correct aspect ratio
        // Sagittal view: X axis = depth (numSlices * sliceSpacing), Y axis = image height (rows * pixelSpacingY)
        const { pixelSpacingY, sliceSpacing } = volumeGeometry;
        const physicalW = loaded.length * sliceSpacing;  // mm (anterior-posterior)
        const physicalH = imgH * pixelSpacingY;  // mm (superior-inferior)
        const aspectRatio = physicalW / physicalH;
        
        // Fit into display canvas while preserving aspect ratio
        let drawW: number, drawH: number, drawX: number, drawY: number;
        if (aspectRatio > 1) {
          drawW = size;
          drawH = size / aspectRatio;
          drawX = 0;
          drawY = (size - drawH) / 2;
        } else {
          drawH = size;
          drawW = size * aspectRatio;
          drawX = (size - drawW) / 2;
          drawY = 0;
        }
        
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";
        // NOTE: Do NOT apply getWindowFilter() here - source PNGs already have
        // window/level baked in from dicomToBase64.
        ctx.drawImage(offscreen, 0, 0, loaded.length, imgH, drawX, drawY, drawW, drawH);

        // Crosshair positions mapped to the drawn area
        const chX = drawX + (coronalPos / 100) * drawW;
        const chY = drawY + (axialSlice / Math.max(totalSlices - 1, 1)) * drawH;
        drawCrosshair(ctx, size, size, chX / size, chY / size, "sagittal", crosshairAngle);
        drawOrientationLabels(ctx, size, size, "sagittal");
        drawSliceInfo(ctx, "SAGITAL", `${Math.round(sagittalPos)}%`, size);
        drawPanelControls(ctx, size, "sagittal", sagittalThickness);
      }).catch(() => {});
    });
    return () => cancelAnimationFrame(sagittalRafRef.current);
  // getWindowFilter removed from deps — sagittal draw never applies it (source PNGs already windowed)
  }, [axialSlice, coronalPos, sagittalPos, sliceUrls, windowLevel, windowWidth, totalSlices,
    crosshairAngle, getImage, drawOrientationLabels, drawSliceInfo, drawCrosshair, drawPanelControls, sagittalThickness, volumeGeometry]);

  // ==================== DRAW 3D ====================

  useEffect(() => {
    if (!canvas3dRef.current || sliceUrls.length === 0) return;
    cancelAnimationFrame(threeDRafRef.current);
    threeDRafRef.current = requestAnimationFrame(() => {
      const canvas = canvas3dRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext("2d")!;
      const size = 512;
      canvas.width = size; canvas.height = size;
      ctx.fillStyle = "#0a0e17"; ctx.fillRect(0, 0, size, size);

      // Use more slices for better 3D quality
      const numSlicesToShow = Math.min(40, totalSlices);
      const step = Math.max(1, Math.floor(totalSlices / numSlicesToShow));
      const loadPromises: Promise<{ img: HTMLImageElement; index: number }>[] = [];
      for (let i = 0; i < numSlicesToShow; i++) {
        const sliceIdx = Math.min(i * step, totalSlices - 1);
        loadPromises.push(getImage(sliceUrls[sliceIdx]).then(img => ({ img, index: i })));
      }

      Promise.all(loadPromises).then(loadedImages => {
        loadedImages.sort((a, b) => a.index - b.index);
        ctx.fillStyle = "#0a0e17"; ctx.fillRect(0, 0, size, size);

        if (render3dFilter === "mip" || render3dFilter === "minip" || render3dFilter === "average" || render3dFilter === "xray") {
          renderProjection(ctx, loadedImages, size, render3dFilter);
        } else {
          renderVolumeStack(ctx, loadedImages, size);
        }

        ctx.fillStyle = "rgba(74, 158, 255, 0.8)"; ctx.font = "bold 12px monospace";
        const filterLabel = RENDER_3D_FILTERS.find(f => f.value === render3dFilter)?.name || "Volume";
        ctx.fillText(`3D ${filterLabel}  ${totalSlices} fatias`, 8, 16);
        ctx.font = "11px monospace";
        if (render3dFilter === "volume") {
          ctx.fillText(`Rot: ${Math.round(rotation3d.x)}° / ${Math.round(rotation3d.y)}°`, 8, 30);
        }
      }).catch(() => {});
    });
    return () => cancelAnimationFrame(threeDRafRef.current);
  }, [sliceUrls, rotation3d, windowLevel, windowWidth, totalSlices, getImage, getWindowFilter, render3dFilter, volumeGeometry]);

  // ==================== 3D RENDERING ====================

  const renderProjection = useCallback((
    ctx: CanvasRenderingContext2D, images: { img: HTMLImageElement; index: number }[],
    size: number, filter: Render3DFilter
  ) => {
    if (images.length === 0) return;
    const tempCanvas = document.createElement("canvas");
    tempCanvas.width = size; tempCanvas.height = size;
    const tempCtx = tempCanvas.getContext("2d")!;
    const resultData = ctx.createImageData(size, size);
    const result = resultData.data;
    const pixelCount = size * size;
    const accumR = new Float32Array(pixelCount);
    const accumG = new Float32Array(pixelCount);
    const accumB = new Float32Array(pixelCount);
    if (filter === "minip") { accumR.fill(255); accumG.fill(255); accumB.fill(255); }
    let sliceCount = 0;
    for (const { img } of images) {
      // Do NOT apply getWindowFilter() — source PNGs already windowed
      tempCtx.drawImage(img, 0, 0, size, size);
      const imgData = tempCtx.getImageData(0, 0, size, size);
      const pixels = imgData.data;
      for (let i = 0; i < pixelCount; i++) {
        const offset = i * 4;
        const r = pixels[offset], g = pixels[offset + 1], b = pixels[offset + 2];
        switch (filter) {
          case "mip": accumR[i] = Math.max(accumR[i], r); accumG[i] = Math.max(accumG[i], g); accumB[i] = Math.max(accumB[i], b); break;
          case "minip": accumR[i] = Math.min(accumR[i], r); accumG[i] = Math.min(accumG[i], g); accumB[i] = Math.min(accumB[i], b); break;
          case "average": case "xray": accumR[i] += r; accumG[i] += g; accumB[i] += b; break;
        }
      }
      sliceCount++;
    }
    for (let i = 0; i < pixelCount; i++) {
      const offset = i * 4;
      if (filter === "average") {
        result[offset] = Math.round(accumR[i] / sliceCount);
        result[offset + 1] = Math.round(accumG[i] / sliceCount);
        result[offset + 2] = Math.round(accumB[i] / sliceCount);
      } else if (filter === "xray") {
        result[offset] = Math.round(255 - (accumR[i] / sliceCount) * 0.7);
        result[offset + 1] = Math.round(255 - (accumG[i] / sliceCount) * 0.7);
        result[offset + 2] = Math.round(255 - (accumB[i] / sliceCount) * 0.7);
      } else {
        result[offset] = Math.round(accumR[i]);
        result[offset + 1] = Math.round(accumG[i]);
        result[offset + 2] = Math.round(accumB[i]);
      }
      result[offset + 3] = 255;
    }
    ctx.putImageData(resultData, 0, 0);
  }, [getWindowFilter]);

  const renderVolumeStack = useCallback((
    ctx: CanvasRenderingContext2D, images: { img: HTMLImageElement; index: number }[], size: number
  ) => {
    const cx = size / 2, cy = size / 2;
    const numSlices = images.length;
    
    // Calculate depth spread based on actual volume proportions
    const { pixelSpacingX, sliceSpacing, imgCols, numSlices: totalN } = volumeGeometry;
    const physicalXY = imgCols * pixelSpacingX;
    const physicalZ = totalN * sliceSpacing;
    // depthRatio: how deep the volume is relative to its width (capped for visual sanity)
    const depthRatio = Math.min(1.5, Math.max(0.2, physicalZ / physicalXY));
    const depthSpread = 200 * depthRatio;
    
    for (const { img: sliceImg, index } of images) {
      const t = index / numSlices;
      const offsetX = Math.sin(rotation3d.y * Math.PI / 180) * (t - 0.5) * depthSpread;
      const offsetY = Math.cos(rotation3d.x * Math.PI / 180) * (t - 0.5) * depthSpread;
      const scale = 0.4 + t * 0.15;
      const alpha = 0.15 + t * 0.3;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(cx + offsetX, cy + offsetY);
      ctx.scale(scale, scale);
      ctx.transform(1, Math.sin(rotation3d.y * Math.PI / 180) * 0.15, 0, 1, 0, 0);
      // Do NOT apply getWindowFilter() — source PNGs already windowed
      ctx.drawImage(sliceImg, -256, -256, 512, 512);
      ctx.strokeStyle = `rgba(74, 158, 255, ${0.1 + t * 0.2})`;
      ctx.lineWidth = 1; ctx.strokeRect(-256, -256, 512, 512);
      ctx.restore();
    }
  }, [rotation3d, getWindowFilter, volumeGeometry]);

  // ==================== MOUSE HANDLERS (e-Vol DX style) ====================

  // Scroll = navigate slices
  const handleWheel = useCallback((e: React.WheelEvent<HTMLCanvasElement>, plane: "axial" | "coronal" | "sagittal" = "axial") => {
    e.preventDefault();
    const delta = e.deltaY > 0 ? 1 : -1;
    if (plane === "axial") {
      setAxialSlice(prev => Math.max(0, Math.min(totalSlices - 1, prev + delta)));
    } else if (plane === "coronal") {
      setCoronalPos(prev => Math.max(0, Math.min(100, prev + delta)));
    } else {
      setSagittalPos(prev => Math.max(0, Math.min(100, prev + delta)));
    }
  }, [totalSlices]);

  // Check if clicking near crosshair center for rotation
  const isNearCrosshairCenter = useCallback((mx: number, my: number, canvas: HTMLCanvasElement, plane: "axial" | "coronal" | "sagittal"): boolean => {
    let cx: number, cy: number;
    if (plane === "axial") {
      cx = canvas.width * (sagittalPos / 100);
      cy = canvas.height * (coronalPos / 100);
    } else if (plane === "coronal") {
      cx = canvas.width * (sagittalPos / 100);
      cy = canvas.height * (axialSlice / Math.max(totalSlices - 1, 1));
    } else {
      cx = canvas.width * (coronalPos / 100);
      cy = canvas.height * (axialSlice / Math.max(totalSlices - 1, 1));
    }
    const dist = Math.sqrt((mx - cx) ** 2 + (my - cy) ** 2);
    return dist < 15;
  }, [sagittalPos, coronalPos, axialSlice, totalSlices]);

  const handleMouseDown = useCallback((e: React.MouseEvent<HTMLCanvasElement>, panel: "axial" | "coronal" | "sagittal") => {
    e.preventDefault();
    const canvas = e.currentTarget;
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    const mx = (e.clientX - rect.left) * scaleX;
    const my = (e.clientY - rect.top) * scaleY;

    const button: MouseButton = e.button === 2 ? "right" : e.button === 1 ? "middle" : "left";
    activeButtonRef.current = button;
    dragPanelRef.current = panel;

    // Check curve point dragging first
    if (editingCurve && panel === "axial" && button === "left" && curveControlPoints.length > 0) {
      for (let i = 0; i < curveControlPoints.length; i++) {
        const dx = curveControlPoints[i].x - mx;
        const dy = curveControlPoints[i].y - my;
        if (Math.sqrt(dx * dx + dy * dy) < 12) {
          setDraggingPointIdx(i);
          isDraggingRef.current = true;
          return;
        }
      }
    }

    // Check crosshair rotation
    if (button === "left" && panel === "axial" && isNearCrosshairCenter(mx, my, canvas, panel)) {
      setRotatingCrosshair(true);
      isDraggingRef.current = true;
      dragStartRef.current = { x: e.clientX, y: e.clientY };
      dragStartValuesRef.current = { ...dragStartValuesRef.current };
      return;
    }

    isDraggingRef.current = true;
    dragStartRef.current = { x: e.clientX, y: e.clientY };
    dragStartValuesRef.current = {
      ww: windowWidth, wl: windowLevel,
      px: panOffset.x, py: panOffset.y,
      rx: rotation3d.x, ry: rotation3d.y,
      zoom,
    };
  }, [editingCurve, curveControlPoints, windowWidth, windowLevel, panOffset, rotation3d, zoom, isNearCrosshairCenter]);

  const handleMouseMove = useCallback((e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!isDraggingRef.current) return;
    const canvas = e.currentTarget;
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    const mx = (e.clientX - rect.left) * scaleX;
    const my = (e.clientY - rect.top) * scaleY;

    // Curve point dragging
    if (draggingPointIdx >= 0 && editingCurve) {
      setCurveControlPoints(prev => {
        const updated = [...prev];
        updated[draggingPointIdx] = { x: mx, y: my };
        return updated;
      });
      return;
    }

    // Crosshair rotation
    if (rotatingCrosshair) {
      const dx = e.clientX - dragStartRef.current.x;
      setCrosshairAngle(prev => ((prev + dx * 0.5) % 360 + 360) % 360);
      dragStartRef.current = { x: e.clientX, y: e.clientY };
      return;
    }

    const dx = e.clientX - dragStartRef.current.x;
    const dy = e.clientY - dragStartRef.current.y;
    const button = activeButtonRef.current;
    const panel = dragPanelRef.current;

    if (button === "left") {
      // LEFT BUTTON: Move crosshair position (scroll through cuts)
      if (panel === "axial") {
        const newSag = Math.max(0, Math.min(100, sagittalPos + dx * 0.2));
        const newCor = Math.max(0, Math.min(100, coronalPos + dy * 0.2));
        setSagittalPos(newSag);
        setCoronalPos(newCor);
      } else if (panel === "coronal") {
        const newSag = Math.max(0, Math.min(100, sagittalPos + dx * 0.2));
        const newAxial = Math.max(0, Math.min(totalSlices - 1, axialSlice + Math.round(dy * 0.3)));
        setSagittalPos(newSag);
        setAxialSlice(newAxial);
      } else if (panel === "sagittal") {
        const newCor = Math.max(0, Math.min(100, coronalPos + dx * 0.2));
        const newAxial = Math.max(0, Math.min(totalSlices - 1, axialSlice + Math.round(dy * 0.3)));
        setCoronalPos(newCor);
        setAxialSlice(newAxial);
      }
      dragStartRef.current = { x: e.clientX, y: e.clientY };
    } else if (button === "right") {
      // RIGHT BUTTON: Zoom
      const zoomDelta = -dy * 0.005;
      setZoom(prev => Math.max(0.3, Math.min(5, dragStartValuesRef.current.zoom + zoomDelta)));
    } else if (button === "middle") {
      // MIDDLE BUTTON: Window/Level
      const newWW = Math.max(1, Math.min(8000, dragStartValuesRef.current.ww + dx * 10));
      const newWL = Math.max(-1000, Math.min(4000, dragStartValuesRef.current.wl - dy * 5));
      setWindowWidth(Math.round(newWW));
      setWindowLevel(Math.round(newWL));
      setActivePreset("");
    }
  }, [draggingPointIdx, editingCurve, rotatingCrosshair, sagittalPos, coronalPos, axialSlice, totalSlices]);

  const handleMouseUp = useCallback(() => {
    isDraggingRef.current = false;
    setRotatingCrosshair(false);
    if (draggingPointIdx >= 0) setDraggingPointIdx(-1);
  }, [draggingPointIdx]);

  const handleCanvasClick = useCallback((e: React.MouseEvent<HTMLCanvasElement>) => {
    if (isDraggingRef.current) return;
    const canvas = e.currentTarget;
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    const x = (e.clientX - rect.left) * scaleX;
    const y = (e.clientY - rect.top) * scaleY;

    // Curve point placement
    if (editingCurve) {
      if (draggingPointIdx >= 0) return;
      for (const pt of curveControlPoints) {
        if (Math.sqrt((pt.x - x) ** 2 + (pt.y - y) ** 2) < 12) return;
      }
      setCurveControlPoints(prev => [...prev, { x, y }]);
      return;
    }

    if (measureTool === "none") return;
    const newPoints = [...measurePoints, { x, y }];
    setMeasurePoints(newPoints);

    if (measureTool === "distance" && newPoints.length >= 2) {
      const dx = newPoints[1].x - newPoints[0].x;
      const dy = newPoints[1].y - newPoints[0].y;
      const dist = Math.sqrt(dx * dx + dy * dy) * 0.3;
      createMeasurement.mutate({
        studyId, type: "distance",
        label: `Distância ${(studyMeasurements?.length ?? 0) + 1}`,
        value: parseFloat(dist.toFixed(2)), unit: "mm",
        points: newPoints, sliceIndex: axialSlice, plane: "axial",
      });
      toast.success(`Medição: ${dist.toFixed(2)} mm`);
      setMeasurePoints([]); setMeasureTool("none");
    } else if (measureTool === "angle" && newPoints.length >= 3) {
      const v1 = { x: newPoints[0].x - newPoints[1].x, y: newPoints[0].y - newPoints[1].y };
      const v2 = { x: newPoints[2].x - newPoints[1].x, y: newPoints[2].y - newPoints[1].y };
      const dot = v1.x * v2.x + v1.y * v2.y;
      const mag1 = Math.sqrt(v1.x * v1.x + v1.y * v1.y);
      const mag2 = Math.sqrt(v2.x * v2.x + v2.y * v2.y);
      const angle = Math.acos(Math.max(-1, Math.min(1, dot / (mag1 * mag2)))) * (180 / Math.PI);
      createMeasurement.mutate({
        studyId, type: "angle",
        label: `Ângulo ${(studyMeasurements?.length ?? 0) + 1}`,
        value: parseFloat(angle.toFixed(1)), unit: "°",
        points: newPoints, sliceIndex: axialSlice, plane: "axial",
      });
      toast.success(`Ângulo: ${angle.toFixed(1)}°`);
      setMeasurePoints([]); setMeasureTool("none");
    }
  }, [measureTool, measurePoints, studyId, axialSlice, createMeasurement, studyMeasurements, editingCurve, draggingPointIdx, curveControlPoints]);

  // 3D rotation handlers
  const handle3dMouseDown = useCallback((e: React.MouseEvent) => {
    isDraggingRef.current = true;
    dragStartRef.current = { x: e.clientX, y: e.clientY };
    dragStartValuesRef.current = { ...dragStartValuesRef.current, rx: rotation3d.x, ry: rotation3d.y };
  }, [rotation3d]);

  const handle3dMouseMove = useCallback((e: React.MouseEvent) => {
    if (!isDraggingRef.current) return;
    const dx = e.clientX - dragStartRef.current.x;
    const dy = e.clientY - dragStartRef.current.y;
    setRotation3d({ x: dragStartValuesRef.current.rx + dy * 0.5, y: dragStartValuesRef.current.ry + dx * 0.5 });
  }, []);

  const handle3dMouseUp = useCallback(() => { isDraggingRef.current = false; }, []);

  // Prevent context menu on right-click (used for zoom)
  const preventContextMenu = useCallback((e: React.MouseEvent) => { e.preventDefault(); }, []);

  // ==================== ACTIONS ====================

  const applyPreset = useCallback((preset: typeof WINDOW_PRESETS[number]) => {
    setWindowWidth(preset.ww); setWindowLevel(preset.wl); setActivePreset(preset.name);
  }, []);

  const resetView = useCallback(() => {
    setZoom(1); setPanOffset({ x: 0, y: 0 });
    setWindowWidth(2500); setWindowLevel(500);
    setActivePreset("Osso"); setRotation3d({ x: -25, y: 35 });
    setCrosshairAngle(0);
  }, []);

  const toggleCurveEditing = useCallback(() => {
    setEditingCurve(prev => {
      if (!prev) { setMeasureTool("none"); setMeasurePoints([]); }
      return !prev;
    });
  }, []);

  const clearCurve = useCallback(() => {
    setCurveControlPoints([]); setCurvePoints([]); setTransaxialCuts([]); setShowPanoramic(false);
  }, []);

  const undoLastPoint = useCallback(() => { setCurveControlPoints(prev => prev.slice(0, -1)); }, []);

  const togglePanoramic = useCallback(() => {
    if (curveControlPoints.length < 2) { toast.error("Desenhe a curva panorâmica primeiro (mínimo 2 pontos)"); return; }
    setShowPanoramic(prev => !prev);
  }, [curveControlPoints]);

  const runAnalysis = async () => {
    if (sliceUrls.length === 0) return;
    setAnalyzing(true);
    try {
      const result = await analyzeMutation.mutateAsync({
        studyId, sliceUrls,
        patientInfo: study?.patientName ? `Nome: ${study.patientName}, Sexo: ${study.patientSex || "N/I"}` : undefined,
        studyDescription: study?.studyDescription || undefined,
        templateId: selectedTemplateId || undefined,
      });
      toast.success(`Análise concluída! ${result.analysis?.findings?.length || 0} achados identificados. (Provider: ${result.provider})`);
    } catch (error: any) {
      toast.error(`Erro na análise: ${error.message}`);
    } finally { setAnalyzing(false); }
  };

  // ==================== GENERATE TEMPLATE PDF ====================

  const generateTemplatePdf = async () => {
    if (sliceUrls.length === 0) return;
    setGeneratingPdf(true);
    toast.info("Gerando template PDF com cortes...");
    try {
      const captures: {
        axial: string; coronal: string; sagittal: string; threeD: string;
        sliceImages: string[]; panoramic: string;
        boneMeasurements: Array<{ sliceIndex: number; height: number; width: number }>;
        hasCurve: boolean;
      } = {
        axial: "", coronal: "", sagittal: "", threeD: "",
        sliceImages: [], panoramic: "",
        boneMeasurements: [], hasCurve: curveControlPoints.length >= 2,
      };

      // Capture clean images WITHOUT crosshair/overlays for the PDF
      const captureCleanAxial = async (): Promise<string> => {
        const idx = Math.min(axialSlice, sliceUrls.length - 1);
        try {
          const img = await getImage(sliceUrls[idx]);
          const tmpCanvas = document.createElement("canvas");
          tmpCanvas.width = img.width; tmpCanvas.height = img.height;
          const tmpCtx = tmpCanvas.getContext("2d")!;
          // Do NOT apply getWindowFilter() — source PNGs already windowed
          tmpCtx.drawImage(img, 0, 0);
          return tmpCanvas.toDataURL("image/png");
        } catch { return ""; }
      };
      
      captures.axial = await captureCleanAxial();
      if (coronalCanvasRef.current) {
        // Re-render coronal without crosshair
        const tmpCanvas = document.createElement("canvas");
        const tmpSize = 512;
        tmpCanvas.width = tmpSize; tmpCanvas.height = tmpSize;
        const tmpCtx = tmpCanvas.getContext("2d")!;
        tmpCtx.fillStyle = "#0d1117"; tmpCtx.fillRect(0, 0, tmpSize, tmpSize);
        const numSamples = Math.min(totalSlices, tmpSize);
        const sampleStep = Math.max(1, totalSlices / numSamples);
        const coronalImgs: HTMLImageElement[] = [];
        for (let i = 0; i < numSamples; i++) {
          const sIdx = Math.min(Math.floor(i * sampleStep), totalSlices - 1);
          try { coronalImgs.push(await getImage(sliceUrls[sIdx])); } catch { /* skip */ }
        }
        if (coronalImgs.length > 0) {
          const off = document.createElement("canvas");
          off.width = coronalImgs[0].width; off.height = coronalImgs.length;
          const offCtx = off.getContext("2d")!;
          coronalImgs.forEach((img, idx) => {
            const srcY = Math.floor((coronalPos / 100) * img.height);
            offCtx.drawImage(img, 0, srcY, img.width, 1, 0, idx, img.width, 1);
          });
          // Do NOT apply getWindowFilter() — source PNGs already windowed
          tmpCtx.drawImage(off, 0, 0, off.width, off.height, 0, 0, tmpSize, tmpSize);
        }
        captures.coronal = tmpCanvas.toDataURL("image/png");
      }
      if (sagittalCanvasRef.current) {
        // Re-render sagittal without crosshair
        const tmpCanvas = document.createElement("canvas");
        const tmpSize = 512;
        tmpCanvas.width = tmpSize; tmpCanvas.height = tmpSize;
        const tmpCtx = tmpCanvas.getContext("2d")!;
        tmpCtx.fillStyle = "#0d1117"; tmpCtx.fillRect(0, 0, tmpSize, tmpSize);
        const numSamples = Math.min(totalSlices, tmpSize);
        const sampleStep = Math.max(1, totalSlices / numSamples);
        const sagImgs: HTMLImageElement[] = [];
        for (let i = 0; i < numSamples; i++) {
          const sIdx = Math.min(Math.floor(i * sampleStep), totalSlices - 1);
          try { sagImgs.push(await getImage(sliceUrls[sIdx])); } catch { /* skip */ }
        }
        if (sagImgs.length > 0) {
          const off = document.createElement("canvas");
          off.width = sagImgs.length; off.height = sagImgs[0].height;
          const offCtx = off.getContext("2d")!;
          sagImgs.forEach((img, idx) => {
            const srcX = Math.floor((sagittalPos / 100) * img.width);
            offCtx.drawImage(img, srcX, 0, 1, img.height, idx, 0, 1, img.height);
          });
          // Do NOT apply getWindowFilter() — source PNGs already windowed
          tmpCtx.drawImage(off, 0, 0, off.width, off.height, 0, 0, tmpSize, tmpSize);
        }
        captures.sagittal = tmpCanvas.toDataURL("image/png");
      }
      // Try to capture from the WebGL canvas (VolumeRenderer3D has preserveDrawingBuffer: true)
      const webglCanvas = document.querySelector('.cursor-grab canvas, [class*="cursor-grab"] canvas') as HTMLCanvasElement;
      if (webglCanvas) {
        try { captures.threeD = webglCanvas.toDataURL("image/png"); } catch { /* WebGL capture failed */ }
      }
      if (canvas3dRef.current && !captures.threeD) captures.threeD = canvas3dRef.current.toDataURL("image/png");
      if (panoramicCanvasRef.current && showPanoramic) captures.panoramic = panoramicCanvasRef.current.toDataURL("image/png");

      if (curveControlPoints.length >= 2 && transaxialCuts.length > 0) {
        toast.info(`Gerando ${transaxialCuts.length} cortes transaxiais ao longo da curva...`);
        const tempCanvas = document.createElement("canvas");
        const tempCtx = tempCanvas.getContext("2d")!;
        const cutSize = 128;
        tempCanvas.width = cutSize; tempCanvas.height = cutSize;

        const sliceStep = Math.max(1, Math.floor(totalSlices / 60));
        const loadedSlices: Map<number, ImageData> = new Map();
        const loadCanvas = document.createElement("canvas");
        const loadCtx = loadCanvas.getContext("2d")!;

        for (let s = 0; s < totalSlices; s += sliceStep) {
          try {
            const img = await getImage(sliceUrls[s]);
            loadCanvas.width = img.width; loadCanvas.height = img.height;
            // Do NOT apply getWindowFilter() — source PNGs already windowed
            loadCtx.drawImage(img, 0, 0);
            loadedSlices.set(s, loadCtx.getImageData(0, 0, img.width, img.height));
          } catch { /* skip */ }
        }

        const getPixelAtSlice = (sliceIdx: number, x: number, y: number): [number, number, number] => {
          const nearestSlice = Math.round(sliceIdx / sliceStep) * sliceStep;
          const data = loadedSlices.get(nearestSlice);
          if (!data || x < 0 || y < 0 || x >= data.width || y >= data.height) return [0, 0, 0];
          const idx = (Math.round(y) * data.width + Math.round(x)) * 4;
          return [data.data[idx], data.data[idx + 1], data.data[idx + 2]];
        };

        for (let i = 0; i < transaxialCuts.length; i++) {
          const cut = transaxialCuts[i];
          try {
            const { generateTransaxialImage } = await import("@/lib/panoramicCurve");
            const imgData = generateTransaxialImage(cut, getPixelAtSlice, totalSlices, cutSize, cutSize, cutHalfLength);
            tempCtx.putImageData(imgData, 0, 0);
            const measurement = measureEdentulousBone(imgData, 0.3);
            if (measurement) {
              drawBoneMeasurements(tempCtx, measurement);
              captures.boneMeasurements.push({ sliceIndex: i, height: measurement.height, width: measurement.width });
            }
            captures.sliceImages.push(tempCanvas.toDataURL("image/jpeg", 0.85));
          } catch { /* skip */ }
        }
      } else {
        const maxSlicesForPdf = Math.min(totalSlices, 120);
        const sliceStep = Math.max(1, Math.floor(totalSlices / maxSlicesForPdf));
        const tempCanvas = document.createElement("canvas");
        const tempCtx = tempCanvas.getContext("2d")!;
        for (let i = 0; i < totalSlices; i += sliceStep) {
          try {
            const img = await getImage(sliceUrls[Math.min(i, totalSlices - 1)]);
            tempCanvas.width = img.width; tempCanvas.height = img.height;
            // Do NOT apply getWindowFilter() — source PNGs already windowed
            tempCtx.drawImage(img, 0, 0);
            captures.sliceImages.push(tempCanvas.toDataURL("image/jpeg", 0.85));
          } catch { /* skip */ }
        }
      }

      const result = await generateTemplatePdfMutation.mutateAsync({
        studyId, templateId: selectedTemplateId || undefined,
        captures: {
          axial: captures.axial, coronal: captures.coronal, sagittal: captures.sagittal,
          threeD: captures.threeD, sliceImages: captures.sliceImages,
          panoramic: captures.panoramic, boneMeasurements: captures.boneMeasurements,
          hasCurve: captures.hasCurve, windowWidth, windowLevel, totalSlices,
        },
      });

      if (result.pdfUrl) {
        const a = document.createElement("a");
        a.href = result.pdfUrl;
        a.download = `template_${study?.patientName || "paciente"}_${new Date().toISOString().split("T")[0]}.pdf`;
        a.target = "_blank"; document.body.appendChild(a); a.click(); document.body.removeChild(a);
        toast.success("Template PDF gerado com sucesso!");
      }
    } catch (error: any) {
      toast.error(`Erro ao gerar PDF: ${error.message}`);
    } finally { setGeneratingPdf(false); }
  };

  const handleTemplateChange = (value: string) => {
    setSelectedTemplateId(value === "none" ? null : parseInt(value));
  };

  // Canvas style
  // imageRendering: "auto" lets the browser use bilinear interpolation when the CSS
  // transform scales the canvas element, matching the ctx.imageSmoothingEnabled="high"
  // set inside the coronal/sagital draw functions. "pixelated" was disabling smoothing
  // at the CSS level, overriding the canvas setting and causing jagged reconstructions.
  const canvasStyle = useMemo(() => ({
    transform: `scale(${zoom}) translate(${panOffset.x / zoom}px, ${panOffset.y / zoom}px)`,
    cursor: editingCurve ? "crosshair" : measureTool !== "none" ? "crosshair" : "default",
    imageRendering: "auto" as const,
  }), [zoom, panOffset, measureTool, editingCurve]);

  // ==================== LOADING / ERROR STATES ====================

  if (isLoading) {
    return (
      <AppLayout>
        <div className="flex items-center justify-center min-h-[60vh]">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
        </div>
      </AppLayout>
    );
  }

  if (!study) {
    return (
      <AppLayout>
        <div className="flex items-center justify-center min-h-[60vh]">
          <div className="text-center">
            <AlertTriangle className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
            <h2 className="text-xl font-semibold mb-2">Estudo não encontrado</h2>
            <Link href="/dashboard">
              <Button variant="outline" className="gap-2 mt-4">
                <ArrowLeft className="h-4 w-4" /> Voltar ao Dashboard
              </Button>
            </Link>
          </div>
        </div>
      </AppLayout>
    );
  }

  // ==================== RENDER ====================

  return (
    <AppLayout>
      <div className="h-[calc(100vh-4rem)] flex flex-col">
        {/* ===== TOOLBAR ===== */}
        <div className="border-b border-border/50 bg-card/30 px-3 py-1.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <Link href="/dashboard">
                <Button variant="ghost" size="sm" className="gap-1.5 h-7">
                  <ArrowLeft className="h-3.5 w-3.5" /> Voltar
                </Button>
              </Link>
              <div className="h-5 w-px bg-border/50" />
              <div>
                <h2 className="text-xs font-semibold leading-tight">{study.patientName || "Paciente"}</h2>
                <p className="text-[10px] text-muted-foreground">
                  {study.modality || "CT"} &bull; {totalSlices} fatias &bull; {study.studyDate || ""}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 flex-wrap">
              {/* View modes */}
              <div className="flex items-center bg-accent/50 rounded-md p-0.5">
                <Button variant={viewMode === "quad" ? "default" : "ghost"} size="sm" className="h-6 px-1.5 text-[10px]"
                  onClick={() => setViewMode("quad")} title="Quadrantes (4 vistas)">
                  <Grid3X3 className="h-3 w-3" />
                </Button>
                <Button variant={viewMode === "single" ? "default" : "ghost"} size="sm" className="h-6 px-1.5 text-[10px]"
                  onClick={() => setViewMode("single")} title="Axial (tela cheia)">
                  <Maximize2 className="h-3 w-3" />
                </Button>
                <Button variant={viewMode === "pano" ? "default" : "ghost"} size="sm" className="h-6 px-1.5 text-[10px]"
                  onClick={() => { setViewMode("pano"); setShowPanoramic(true); }} title="Panorâmico">
                  <Spline className="h-3 w-3" />
                </Button>
                <Button variant={viewMode === "parasag" ? "default" : "ghost"} size="sm" className="h-6 px-1.5 text-[10px]"
                  onClick={() => { setViewMode("parasag"); setShowPanoramic(true); }} title="Parassagital">
                  <Layers className="h-3 w-3" />
                </Button>
                <Button variant={viewMode === "3d" ? "default" : "ghost"} size="sm" className="h-6 px-1.5 text-[10px]"
                  onClick={() => setViewMode("3d")} title="3D">
                  <Box className="h-3 w-3" />
                </Button>
              </div>

              <div className="h-5 w-px bg-border/50" />

              {/* Measurement tools */}
              <Button variant={measureTool === "distance" ? "default" : "outline"} size="sm"
                className="h-6 gap-1 text-[10px] px-2"
                onClick={() => { setMeasureTool(measureTool === "distance" ? "none" : "distance"); setMeasurePoints([]); setEditingCurve(false); }}>
                <Ruler className="h-3 w-3" /> Medir
              </Button>
              <Button variant={measureTool === "angle" ? "default" : "outline"} size="sm"
                className="h-6 gap-1 text-[10px] px-2"
                onClick={() => { setMeasureTool(measureTool === "angle" ? "none" : "angle"); setMeasurePoints([]); setEditingCurve(false); }}>
                <Crosshair className="h-3 w-3" /> Ângulo
              </Button>

              <div className="h-5 w-px bg-border/50" />

              {/* Panoramic Curve */}
              <Button
                variant={editingCurve ? "default" : "outline"} size="sm"
                className={`h-6 gap-1 text-[10px] px-2 ${editingCurve ? "bg-amber-600 hover:bg-amber-700" : "border-amber-500/50 text-amber-400 hover:bg-amber-500/10"}`}
                onClick={toggleCurveEditing}>
                <Spline className="h-3 w-3" /> {editingCurve ? "Finalizar" : "Curva"}
              </Button>
              {curveControlPoints.length > 0 && (
                <>
                  <Button variant="ghost" size="sm" className="h-6 w-6 p-0" onClick={undoLastPoint} title="Desfazer">
                    <RotateCw className="h-3 w-3" />
                  </Button>
                  <Button variant="ghost" size="sm" className="h-6 w-6 p-0 text-red-400" onClick={clearCurve} title="Limpar">
                    <Trash2 className="h-3 w-3" />
                  </Button>
                </>
              )}

              <Button variant="ghost" size="sm" className="h-6 w-6 p-0" onClick={resetView} title="Resetar">
                <RotateCcw className="h-3 w-3" />
              </Button>

              <div className="h-5 w-px bg-border/50" />

              {/* Generate Template PDF */}
              <Button size="sm" variant="outline"
                className="h-6 gap-1 text-[10px] px-2 border-amber-500/50 text-amber-400 hover:bg-amber-500/10"
                onClick={generateTemplatePdf} disabled={generatingPdf || sliceUrls.length === 0}>
                {generatingPdf ? <Loader2 className="h-3 w-3 animate-spin" /> : <Download className="h-3 w-3" />}
                {generatingPdf ? "Gerando..." : "Template PDF"}
              </Button>

              {/* Template selector */}
              <Select value={selectedTemplateId ? String(selectedTemplateId) : "none"} onValueChange={handleTemplateChange}>
                <SelectTrigger className="h-6 w-32 text-[10px]">
                  <ClipboardList className="h-3 w-3 mr-1" />
                  <SelectValue placeholder="Modelo" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Sem modelo</SelectItem>
                  {templates?.map((t) => (
                    <SelectItem key={t.id} value={String(t.id)}>{t.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>

              {/* AI Analysis */}
              <Button size="sm" className="h-6 gap-1 text-[10px] px-2 shadow-lg shadow-primary/20"
                onClick={runAnalysis} disabled={analyzing || study.status === "analyzing"}>
                {analyzing ? <Loader2 className="h-3 w-3 animate-spin" /> : <Brain className="h-3 w-3" />}
                {analyzing ? "Analisando..." : "IA"}
              </Button>

              <Link href={`/results/${studyId}`}>
                <Button variant="outline" size="sm" className="h-6 gap-1 text-[10px] px-2">
                  <FileText className="h-3 w-3" /> Laudo
                </Button>
              </Link>
            </div>
          </div>

          {/* Mouse control hint bar */}
          <div className="flex items-center gap-4 mt-1 text-[9px] text-muted-foreground/60">
            <span><Move className="h-2.5 w-2.5 inline mr-0.5" /> Esq: Mover cortes</span>
            <span><ZoomIn className="h-2.5 w-2.5 inline mr-0.5" /> Dir: Zoom</span>
            <span><MousePointer className="h-2.5 w-2.5 inline mr-0.5" /> Meio: W/L</span>
            <span>Scroll: Navegar fatias</span>
            <span>Centro crosshair: Rotacionar</span>
          </div>
        </div>

        {/* ===== MAIN VIEWER AREA ===== */}
        <div className="flex-1 flex overflow-hidden">
          <div className="flex-1 p-1.5">
            {viewMode === "quad" ? (
              <div className="grid grid-cols-2 grid-rows-2 gap-1 h-full">
                {/* 3D (top-left like e-Vol DX) */}
                <div className="relative bg-black rounded overflow-hidden border border-border/20">
                  <VolumeRenderer3D
                    sliceUrls={sliceUrls}
                    renderMode={(render3dFilter === "average" ? "xray" : render3dFilter === "volume" || render3dFilter === "mip" || render3dFilter === "minip" || render3dFilter === "xray" ? render3dFilter : "volume") as RenderMode}
                    windowLevel={windowLevel}
                    windowWidth={windowWidth}
                    rotation={rotation3d}
                    onRotationChange={setRotation3d}
                    volumeGeometry={volumeGeometry}
                  />
                  <div className="absolute top-1.5 right-1.5 flex gap-0.5 z-10">
                    {RENDER_3D_FILTERS.map(f => (
                      <button key={f.value}
                        className={`px-1 py-0.5 text-[8px] rounded font-medium transition-colors ${
                          render3dFilter === f.value ? "bg-primary text-primary-foreground" : "bg-black/60 text-muted-foreground hover:text-white hover:bg-black/80"
                        }`}
                        onClick={(e) => { e.stopPropagation(); setRender3dFilter(f.value); }} title={f.desc}>
                        {f.name}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Axial (top-right) */}
                <div className="relative bg-black rounded overflow-hidden border border-cyan-500/20">
                  <canvas ref={canvasRef} className="w-full h-full object-contain" style={canvasStyle}
                    onClick={handleCanvasClick}
                    onWheel={(e) => handleWheel(e, "axial")}
                    onMouseDown={(e) => handleMouseDown(e, "axial")}
                    onMouseMove={handleMouseMove}
                    onMouseUp={handleMouseUp}
                    onMouseLeave={handleMouseUp}
                    onContextMenu={preventContextMenu}
                  />
                </div>

                {/* Sagittal (bottom-left) */}
                <div className="relative bg-black rounded overflow-hidden border border-green-500/20">
                  <canvas ref={sagittalCanvasRef} className="w-full h-full object-contain" style={canvasStyle}
                    onWheel={(e) => handleWheel(e, "sagittal")}
                    onMouseDown={(e) => handleMouseDown(e, "sagittal")}
                    onMouseMove={handleMouseMove}
                    onMouseUp={handleMouseUp}
                    onMouseLeave={handleMouseUp}
                    onContextMenu={preventContextMenu}
                  />
                </div>

                {/* Coronal (bottom-right) */}
                <div className="relative bg-black rounded overflow-hidden border border-orange-500/20">
                  <canvas ref={coronalCanvasRef} className="w-full h-full object-contain" style={canvasStyle}
                    onWheel={(e) => handleWheel(e, "coronal")}
                    onMouseDown={(e) => handleMouseDown(e, "coronal")}
                    onMouseMove={handleMouseMove}
                    onMouseUp={handleMouseUp}
                    onMouseLeave={handleMouseUp}
                    onContextMenu={preventContextMenu}
                  />
                </div>
              </div>
            ) : viewMode === "single" ? (
              <div className="h-full bg-black rounded overflow-hidden border border-cyan-500/20">
                <canvas ref={canvasRef} className="w-full h-full object-contain" style={canvasStyle}
                  onClick={handleCanvasClick}
                  onWheel={(e) => handleWheel(e, "axial")}
                  onMouseDown={(e) => handleMouseDown(e, "axial")}
                  onMouseMove={handleMouseMove}
                  onMouseUp={handleMouseUp}
                  onMouseLeave={handleMouseUp}
                  onContextMenu={preventContextMenu}
                />
              </div>
            ) : viewMode === "pano" ? (
              <div className="h-full flex flex-col gap-1">
                <div className="flex-1 flex gap-1">
                  <div className="flex-1 relative bg-black rounded overflow-hidden border border-cyan-500/20">
                    <canvas ref={canvasRef} className="w-full h-full object-contain" style={canvasStyle}
                      onClick={handleCanvasClick}
                      onWheel={(e) => handleWheel(e, "axial")}
                      onMouseDown={(e) => handleMouseDown(e, "axial")}
                      onMouseMove={handleMouseMove}
                      onMouseUp={handleMouseUp}
                      onMouseLeave={handleMouseUp}
                      onContextMenu={preventContextMenu}
                    />
                    <div className="absolute bottom-1.5 left-1.5 right-1.5 flex items-center gap-2 bg-black/70 backdrop-blur-sm rounded px-2 py-1.5">
                      <span className="text-[9px] text-amber-400 font-medium whitespace-nowrap">Cortes:</span>
                      <input type="range" min={5} max={60} value={numCuts} onChange={(e) => setNumCuts(parseInt(e.target.value))}
                        className="flex-1 h-1 accent-amber-500" />
                      <span className="text-[9px] text-white font-mono w-5 text-right">{numCuts}</span>
                      <div className="w-px h-3 bg-border/50" />
                      <span className="text-[9px] text-green-400 font-medium whitespace-nowrap">Prof:</span>
                      <input type="range" min={15} max={80} value={cutHalfLength} onChange={(e) => setCutHalfLength(parseInt(e.target.value))}
                        className="flex-1 h-1 accent-green-500" />
                      <span className="text-[9px] text-white font-mono w-5 text-right">{cutHalfLength}</span>
                    </div>
                  </div>
                </div>
                <div className="h-36 bg-black rounded overflow-hidden border border-amber-500/30">
                  {curveControlPoints.length >= 2 ? (
                    <canvas ref={panoramicCanvasRef} className="w-full h-full object-contain" />
                  ) : (
                    <div className="flex items-center justify-center h-full text-muted-foreground text-xs">
                      <Spline className="h-4 w-4 mr-2 text-amber-500" />
                      Clique no corte axial para desenhar a curva panorâmica
                    </div>
                  )}
                </div>
              </div>
            ) : viewMode === "parasag" ? (
              <ParassagitalView
                canvasRef={canvasRef}
                panoramicCanvasRef={panoramicCanvasRef}
                canvasStyle={canvasStyle}
                handleCanvasClick={handleCanvasClick}
                handleWheel={handleWheel}
                handleMouseDown={handleMouseDown}
                handleMouseMove={handleMouseMove}
                handleMouseUp={handleMouseUp}
                preventContextMenu={preventContextMenu}
                curveControlPoints={curveControlPoints}
                curvePoints={curvePoints}
                transaxialCuts={transaxialCuts}
                numCuts={numCuts}
                setNumCuts={setNumCuts}
                cutHalfLength={cutHalfLength}
                setCutHalfLength={setCutHalfLength}
                editingCurve={editingCurve}
                toggleCurveEditing={toggleCurveEditing}
                sliceUrls={sliceUrls}
                totalSlices={totalSlices}
                getImage={getImage}
                getWindowFilter={getWindowFilter}
                windowWidth={windowWidth}
                windowLevel={windowLevel}
              />
            ) : (
              <div className="h-full bg-black rounded overflow-hidden border border-border/20 relative">
                <VolumeRenderer3D
                  sliceUrls={sliceUrls}
                  renderMode={(render3dFilter === "average" ? "xray" : render3dFilter === "volume" || render3dFilter === "mip" || render3dFilter === "minip" || render3dFilter === "xray" ? render3dFilter : "volume") as RenderMode}
                  windowLevel={windowLevel}
                  windowWidth={windowWidth}
                  rotation={rotation3d}
                  onRotationChange={setRotation3d}
                  volumeGeometry={volumeGeometry}
                />
                <div className="absolute top-3 right-3 flex gap-1.5 z-10">
                  {RENDER_3D_FILTERS.map(f => (
                    <button key={f.value}
                      className={`px-2 py-1 text-xs rounded-md font-medium transition-colors ${
                        render3dFilter === f.value ? "bg-primary text-primary-foreground shadow-lg" : "bg-black/60 text-muted-foreground hover:text-white hover:bg-black/80 backdrop-blur"
                      }`}
                      onClick={(e) => { e.stopPropagation(); setRender3dFilter(f.value); }} title={f.desc}>
                      {f.name}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* ===== RIGHT PANEL ===== */}
          <div className="w-72 border-l border-border/50 bg-card/20 overflow-y-auto">
            <Tabs defaultValue="controls" className="h-full">
              <TabsList className="w-full rounded-none border-b border-border/50 bg-transparent h-9">
                <TabsTrigger value="controls" className="text-[10px]">Controles</TabsTrigger>
                <TabsTrigger value="findings" className="text-[10px]">
                  Achados {studyFindings && studyFindings.length > 0 && (
                    <Badge variant="secondary" className="ml-1 h-3.5 px-1 text-[9px]">{studyFindings.length}</Badge>
                  )}
                </TabsTrigger>
                <TabsTrigger value="measures" className="text-[10px]">Medições</TabsTrigger>
              </TabsList>

              <TabsContent value="controls" className="p-3 space-y-4 mt-0">
                {/* Window Presets */}
                <div>
                  <label className="text-[10px] font-medium text-muted-foreground mb-1.5 flex items-center gap-1">
                    <Contrast className="h-3 w-3" /> Presets de Janela
                  </label>
                  <div className="grid grid-cols-3 gap-1">
                    {WINDOW_PRESETS.map((preset) => (
                      <Button key={preset.name} variant={activePreset === preset.name ? "default" : "outline"}
                        size="sm" className="h-7 text-[9px] gap-0.5 px-1" onClick={() => applyPreset(preset)}>
                        <span className="text-[10px]">{preset.icon}</span> {preset.name}
                      </Button>
                    ))}
                  </div>
                </div>

                {/* Slice Navigation */}
                <div>
                  <label className="text-[10px] font-medium text-muted-foreground mb-1 block">
                    Axial ({axialSlice + 1}/{totalSlices || 1})
                  </label>
                  <div className="flex items-center gap-1.5">
                    <Button variant="ghost" size="sm" className="h-6 w-6 p-0"
                      onClick={() => setAxialSlice(Math.max(0, axialSlice - 1))}>
                      <ChevronLeft className="h-3.5 w-3.5" />
                    </Button>
                    <Slider value={[axialSlice]} onValueChange={([v]) => setAxialSlice(v)}
                      max={Math.max(0, totalSlices - 1)} step={1} className="flex-1" />
                    <Button variant="ghost" size="sm" className="h-6 w-6 p-0"
                      onClick={() => setAxialSlice(Math.min(totalSlices - 1, axialSlice + 1))}>
                      <ChevronRight className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[10px] font-medium text-muted-foreground mb-1 block">
                      Coronal ({Math.round(coronalPos)}%)
                    </label>
                    <Slider value={[coronalPos]} onValueChange={([v]) => setCoronalPos(v)} max={100} step={1} />
                  </div>
                  <div>
                    <label className="text-[10px] font-medium text-muted-foreground mb-1 block">
                      Sagital ({Math.round(sagittalPos)}%)
                    </label>
                    <Slider value={[sagittalPos]} onValueChange={([v]) => setSagittalPos(v)} max={100} step={1} />
                  </div>
                </div>

                <div className="h-px bg-border/30" />

                {/* Crosshair Angle */}
                <div>
                  <label className="text-[10px] font-medium text-muted-foreground mb-1 flex items-center gap-1">
                    <Crosshair className="h-3 w-3" /> Ângulo Crosshair: {Math.round(crosshairAngle)}°
                  </label>
                  <Slider value={[crosshairAngle]} onValueChange={([v]) => setCrosshairAngle(v)} min={0} max={360} step={1} />
                  <p className="text-[9px] text-muted-foreground mt-0.5">Arraste o centro do crosshair para rotacionar</p>
                </div>

                <div className="h-px bg-border/30" />

                {/* 3D Filters */}
                <div>
                  <label className="text-[10px] font-medium text-muted-foreground mb-1.5 flex items-center gap-1">
                    <Layers className="h-3 w-3" /> Filtro 3D
                  </label>
                  <div className="grid grid-cols-2 gap-1">
                    {RENDER_3D_FILTERS.map(f => (
                      <Button key={f.value} variant={render3dFilter === f.value ? "default" : "outline"}
                        size="sm" className="h-7 text-[9px] gap-0.5 px-1"
                        onClick={() => setRender3dFilter(f.value)}>
                        {f.value === "mip" && <Activity className="h-3 w-3" />}
                        {f.value === "volume" && <Box className="h-3 w-3" />}
                        {f.value === "minip" && <Eye className="h-3 w-3" />}
                        {f.value === "average" && <Layers className="h-3 w-3" />}
                        {f.value === "xray" && <Activity className="h-3 w-3" />}
                        {f.name}
                      </Button>
                    ))}
                  </div>
                  <p className="text-[9px] text-muted-foreground mt-1">
                    {RENDER_3D_FILTERS.find(f => f.value === render3dFilter)?.desc}
                  </p>
                </div>

                <div className="h-px bg-border/30" />

                {/* Panoramic Curve Controls */}
                <div>
                  <label className="text-[10px] font-medium text-muted-foreground mb-1.5 flex items-center gap-1">
                    <Spline className="h-3 w-3" /> Curva Panorâmica
                  </label>
                  <div className="space-y-1.5">
                    <Button variant={editingCurve ? "default" : "outline"} size="sm"
                      className={`w-full h-7 text-[10px] ${editingCurve ? "bg-amber-600 hover:bg-amber-700" : ""}`}
                      onClick={toggleCurveEditing}>
                      <Spline className="h-3 w-3 mr-1" />
                      {editingCurve ? "Finalizar" : curveControlPoints.length > 0 ? `Editar (${curveControlPoints.length} pts)` : "Desenhar"}
                    </Button>
                    {curveControlPoints.length > 0 && (
                      <div className="flex gap-1">
                        <Button variant="outline" size="sm" className="flex-1 h-6 text-[9px]" onClick={undoLastPoint}>
                          <RotateCw className="h-2.5 w-2.5 mr-0.5" /> Desfazer
                        </Button>
                        <Button variant="outline" size="sm" className="flex-1 h-6 text-[9px] text-red-400" onClick={clearCurve}>
                          <Trash2 className="h-2.5 w-2.5 mr-0.5" /> Limpar
                        </Button>
                      </div>
                    )}
                    {curveControlPoints.length >= 2 && (
                      <>
                        <div>
                          <label className="text-[9px] text-muted-foreground">Nº Cortes: {numCuts}</label>
                          <Slider value={[numCuts]} onValueChange={([v]) => setNumCuts(v)} min={5} max={60} step={1} />
                        </div>
                        <div>
                          <label className="text-[9px] text-muted-foreground">Profundidade: {cutHalfLength}px</label>
                          <Slider value={[cutHalfLength]} onValueChange={([v]) => setCutHalfLength(v)} min={15} max={80} step={1} />
                        </div>
                        <Button variant="outline" size="sm" className="w-full h-6 text-[9px] border-amber-500/50 text-amber-400"
                          onClick={togglePanoramic}>
                          {showPanoramic ? "Ocultar Panorâmico" : "Mostrar Panorâmico"}
                        </Button>
                      </>
                    )}
                  </div>
                </div>

                <div className="h-px bg-border/30" />

                {/* Window/Level Manual */}
                <div>
                  <label className="text-[10px] font-medium text-muted-foreground mb-1.5 flex items-center gap-1">
                    <Contrast className="h-3 w-3" /> Janela / Nível (HU)
                  </label>
                  <div className="space-y-2">
                    <div>
                      <div className="flex justify-between">
                        <span className="text-[9px] text-muted-foreground">Nível (WL)</span>
                        <span className="text-[9px] font-mono text-primary">{windowLevel}</span>
                      </div>
                      <Slider value={[windowLevel]} onValueChange={([v]) => { setWindowLevel(v); setActivePreset(""); }}
                        min={-1000} max={4000} step={10} />
                    </div>
                    <div>
                      <div className="flex justify-between">
                        <span className="text-[9px] text-muted-foreground">Largura (WW)</span>
                        <span className="text-[9px] font-mono text-primary">{windowWidth}</span>
                      </div>
                      <Slider value={[windowWidth]} onValueChange={([v]) => { setWindowWidth(v); setActivePreset(""); }}
                        min={1} max={8000} step={10} />
                    </div>
                  </div>
                </div>

                <div className="h-px bg-border/30" />

                {/* Zoom */}
                <div>
                  <label className="text-[10px] font-medium text-muted-foreground mb-1 flex items-center gap-1">
                    <ZoomIn className="h-3 w-3" /> Zoom ({Math.round(zoom * 100)}%)
                  </label>
                  <div className="flex items-center gap-1.5">
                    <Button variant="ghost" size="sm" className="h-6 w-6 p-0" onClick={() => setZoom(Math.max(0.3, zoom - 0.1))}>
                      <ZoomOut className="h-3 w-3" />
                    </Button>
                    <Slider value={[zoom * 100]} onValueChange={([v]) => setZoom(v / 100)}
                      min={30} max={500} step={10} className="flex-1" />
                    <Button variant="ghost" size="sm" className="h-6 w-6 p-0" onClick={() => setZoom(Math.min(5, zoom + 0.1))}>
                      <ZoomIn className="h-3 w-3" />
                    </Button>
                  </div>
                </div>

                {/* Patient Info */}
                <div className="h-px bg-border/30" />
                <div>
                  <h4 className="text-[10px] font-medium text-muted-foreground mb-1.5">Paciente</h4>
                  <div className="space-y-0.5 text-[10px]">
                    <div className="flex justify-between"><span className="text-muted-foreground">Nome:</span><span className="font-medium truncate ml-2">{study.patientName || "N/I"}</span></div>
                    <div className="flex justify-between"><span className="text-muted-foreground">ID:</span><span className="font-medium">{study.patientId || "N/I"}</span></div>
                    <div className="flex justify-between"><span className="text-muted-foreground">Data:</span><span className="font-medium">{study.studyDate || "N/I"}</span></div>
                    <div className="flex justify-between"><span className="text-muted-foreground">Nasc:</span><span className="font-medium">{study.patientBirthDate || "N/I"}</span></div>
                  </div>
                </div>

                {/* Bottom action button */}
                <div className="h-px bg-border/30" />
                <Button className="w-full gap-2 h-8 text-xs" variant="outline"
                  onClick={generateTemplatePdf} disabled={generatingPdf || sliceUrls.length === 0}>
                  {generatingPdf ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                  {generatingPdf ? "Gerando PDF..." : "Gerar Template PDF"}
                </Button>
              </TabsContent>

              <TabsContent value="findings" className="p-3 mt-0">
                {!studyFindings || studyFindings.length === 0 ? (
                  <div className="text-center py-6">
                    <Brain className="h-8 w-8 text-muted-foreground/30 mx-auto mb-2" />
                    <p className="text-xs text-muted-foreground">Nenhum achado.</p>
                    <p className="text-[10px] text-muted-foreground mt-0.5">Execute a análise por IA.</p>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {studyFindings.map((finding) => (
                      <Card key={finding.id} className="p-2.5 bg-card/50 border-border/30">
                        <div className="flex items-start justify-between mb-0.5">
                          <Badge variant="outline" className={`text-[9px] ${
                            finding.severity === "critical" ? "border-red-500/50 text-red-400" :
                            finding.severity === "high" ? "border-orange-500/50 text-orange-400" :
                            finding.severity === "medium" ? "border-yellow-500/50 text-yellow-400" :
                            "border-green-500/50 text-green-400"
                          }`}>{finding.severity}</Badge>
                          <Button variant="ghost" size="sm" className="h-5 w-5 p-0"
                            onClick={() => confirmFinding.mutate({ id: finding.id, confirmed: !finding.confirmed })}>
                            <CheckCircle className={`h-3 w-3 ${finding.confirmed ? "text-green-400" : "text-muted-foreground/30"}`} />
                          </Button>
                        </div>
                        <p className="text-[10px] font-medium capitalize mb-0.5">
                          {finding.category === "missing_tooth" ? "🦷 Dente Ausente" : finding.category?.replace("_", " ")}
                        </p>
                        <p className="text-[10px] text-muted-foreground leading-tight">{finding.description}</p>
                        {finding.location && <p className="text-[9px] text-primary/70 mt-0.5">📍 {finding.location}</p>}
                        {finding.confidence != null && (
                          <div className="mt-1 flex items-center gap-1">
                            <div className="flex-1 h-0.5 bg-accent rounded-full overflow-hidden">
                              <div className="h-full bg-primary rounded-full" style={{ width: `${(finding.confidence ?? 0) * 100}%` }} />
                            </div>
                            <span className="text-[9px] text-muted-foreground">{Math.round((finding.confidence ?? 0) * 100)}%</span>
                          </div>
                        )}
                      </Card>
                    ))}
                  </div>
                )}
              </TabsContent>

              <TabsContent value="measures" className="p-3 mt-0">
                {!studyMeasurements || studyMeasurements.length === 0 ? (
                  <div className="text-center py-6">
                    <Ruler className="h-8 w-8 text-muted-foreground/30 mx-auto mb-2" />
                    <p className="text-xs text-muted-foreground">Nenhuma medição.</p>
                    <p className="text-[10px] text-muted-foreground mt-0.5">Use as ferramentas de medição.</p>
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {studyMeasurements.map((m) => (
                      <Card key={m.id} className="p-2.5 bg-card/50 border-border/30">
                        <div className="flex items-center justify-between">
                          <div>
                            <p className="text-[10px] font-medium">{m.label || m.type}</p>
                            <p className="text-base font-bold text-primary">
                              {m.value} <span className="text-[10px] font-normal text-muted-foreground">{m.unit}</span>
                            </p>
                          </div>
                          <Badge variant="outline" className="text-[9px]">{m.plane || "axial"}</Badge>
                        </div>
                      </Card>
                    ))}
                  </div>
                )}
              </TabsContent>
            </Tabs>
          </div>
        </div>
      </div>
    </AppLayout>
  );
}
