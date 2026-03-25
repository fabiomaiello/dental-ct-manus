import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { Button } from "@/components/ui/button";
import { Spline, ChevronLeft, ChevronRight } from "lucide-react";
import {
  type Point2D, type CurvePoint, type TransaxialCut,
  generateTransaxialImage, measureEdentulousBone, drawBoneMeasurements,
} from "@/lib/panoramicCurve";

interface ParassagitalViewProps {
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
  panoramicCanvasRef: React.RefObject<HTMLCanvasElement | null>;
  canvasStyle: React.CSSProperties;
  handleCanvasClick: (e: React.MouseEvent<HTMLCanvasElement>) => void;
  handleWheel: (e: React.WheelEvent<HTMLCanvasElement>, plane: "axial" | "coronal" | "sagittal") => void;
  handleMouseDown: (e: React.MouseEvent<HTMLCanvasElement>, panel: "axial" | "coronal" | "sagittal") => void;
  handleMouseMove: (e: React.MouseEvent<HTMLCanvasElement>) => void;
  handleMouseUp: () => void;
  preventContextMenu: (e: React.MouseEvent) => void;
  curveControlPoints: Point2D[];
  curvePoints: CurvePoint[];
  transaxialCuts: TransaxialCut[];
  numCuts: number;
  setNumCuts: (v: number) => void;
  cutHalfLength: number;
  setCutHalfLength: (v: number) => void;
  editingCurve: boolean;
  toggleCurveEditing: () => void;
  sliceUrls: string[];
  totalSlices: number;
  getImage: (url: string) => Promise<HTMLImageElement>;
  getWindowFilter: () => string;
  windowWidth: number;
  windowLevel: number;
}

export default function ParassagitalView({
  canvasRef, panoramicCanvasRef, canvasStyle,
  handleCanvasClick, handleWheel, handleMouseDown, handleMouseMove, handleMouseUp, preventContextMenu,
  curveControlPoints, curvePoints, transaxialCuts,
  numCuts, setNumCuts, cutHalfLength, setCutHalfLength,
  editingCurve, toggleCurveEditing,
  sliceUrls, totalSlices, getImage, getWindowFilter,
  windowWidth, windowLevel,
}: ParassagitalViewProps) {
  const [cutImages, setCutImages] = useState<Map<number, string>>(new Map());
  const [selectedCut, setSelectedCut] = useState(0);
  const [isGenerating, setIsGenerating] = useState(false);
  const selectedCutCanvasRef = useRef<HTMLCanvasElement>(null);
  const hasCurve = curveControlPoints.length >= 2;

  // Generate transaxial cut images when curve changes
  useEffect(() => {
    if (!hasCurve || transaxialCuts.length === 0 || sliceUrls.length === 0) {
      setCutImages(new Map());
      return;
    }

    let cancelled = false;
    setIsGenerating(true);

    const generateCuts = async () => {
      const cutSize = 128;
      const sliceStep = Math.max(1, Math.floor(totalSlices / 60));
      const loadedSlices: Map<number, ImageData> = new Map();
      const loadCanvas = document.createElement("canvas");
      const loadCtx = loadCanvas.getContext("2d")!;

      // Load sampled slices
      for (let s = 0; s < totalSlices; s += sliceStep) {
        if (cancelled) return;
        try {
          const img = await getImage(sliceUrls[s]);
          loadCanvas.width = img.width;
          loadCanvas.height = img.height;
          // Do NOT apply getWindowFilter() — source PNGs already have
          // windowing baked in via applyWindowLevel() in cornerstoneSetup.ts.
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

      const newImages = new Map<number, string>();
      const tempCanvas = document.createElement("canvas");
      const tempCtx = tempCanvas.getContext("2d")!;
      tempCanvas.width = cutSize;
      tempCanvas.height = cutSize;

      for (let i = 0; i < transaxialCuts.length; i++) {
        if (cancelled) return;
        const cut = transaxialCuts[i];
        try {
          const imgData = generateTransaxialImage(cut, getPixelAtSlice, totalSlices, cutSize, cutSize, cutHalfLength);
          tempCtx.putImageData(imgData, 0, 0);
          
          // Draw bone measurements
          const measurement = measureEdentulousBone(imgData, 0.3);
          if (measurement) {
            drawBoneMeasurements(tempCtx, measurement);
          }
          
          newImages.set(i, tempCanvas.toDataURL("image/png"));
        } catch { /* skip */ }
      }

      if (!cancelled) {
        setCutImages(newImages);
        setIsGenerating(false);
      }
    };

    generateCuts();
    return () => { cancelled = true; };
  }, [hasCurve, transaxialCuts, sliceUrls, totalSlices, getImage, getWindowFilter, cutHalfLength, windowWidth, windowLevel]);

  // Draw selected cut enlarged
  useEffect(() => {
    if (!selectedCutCanvasRef.current || !cutImages.has(selectedCut)) return;
    const canvas = selectedCutCanvasRef.current;
    const ctx = canvas.getContext("2d")!;
    const size = 256;
    canvas.width = size;
    canvas.height = size;
    ctx.fillStyle = "#0d1117";
    ctx.fillRect(0, 0, size, size);

    const imgSrc = cutImages.get(selectedCut);
    if (!imgSrc) return;

    const img = new Image();
    img.onload = () => {
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(img, 0, 0, size, size);
      
      // Label
      ctx.fillStyle = "rgba(0,0,0,0.6)";
      ctx.fillRect(0, 0, size, 20);
      ctx.fillStyle = "#4ade80";
      ctx.font = "bold 12px monospace";
      ctx.fillText(`Corte ${selectedCut + 1}`, 6, 14);
      
      // Orientation labels
      ctx.fillStyle = "rgba(74, 222, 128, 0.8)";
      ctx.font = "bold 11px monospace";
      ctx.textAlign = "center";
      ctx.fillText("V", size / 2, size - 4);
      ctx.fillText("D", size / 2, 36);
      ctx.textAlign = "left";
      ctx.fillText("B", 4, size / 2);
      ctx.textAlign = "right";
      ctx.fillText("L", size - 4, size / 2);
      ctx.textAlign = "start";
    };
    img.src = imgSrc;
  }, [selectedCut, cutImages]);

  const cutsPerRow = 6;
  const totalPages = Math.ceil(transaxialCuts.length / (cutsPerRow * 4));
  const [cutPage, setCutPage] = useState(0);
  const visibleCuts = useMemo(() => {
    const start = cutPage * cutsPerRow * 4;
    const end = Math.min(start + cutsPerRow * 4, transaxialCuts.length);
    return Array.from({ length: end - start }, (_, i) => start + i);
  }, [cutPage, transaxialCuts.length]);

  if (!hasCurve) {
    return (
      <div className="h-full flex flex-col gap-1">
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
          <div className="absolute inset-0 flex items-center justify-center bg-black/40 pointer-events-none">
            <div className="text-center">
              <Spline className="h-10 w-10 text-amber-500 mx-auto mb-3" />
              <p className="text-sm text-white font-medium mb-1">Desenhe a Curva Panorâmica</p>
              <p className="text-xs text-muted-foreground">
                Clique no botão "Curva" na toolbar e desenhe pontos no corte axial
              </p>
            </div>
          </div>
          {!editingCurve && (
            <div className="absolute bottom-3 left-1/2 -translate-x-1/2 pointer-events-auto">
              <Button size="sm" className="gap-1.5 bg-amber-600 hover:bg-amber-700 text-white" onClick={toggleCurveEditing}>
                <Spline className="h-3.5 w-3.5" /> Desenhar Curva
              </Button>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col gap-1">
      {/* Top row: Axial with curve + Selected cut enlarged */}
      <div className="h-[40%] flex gap-1">
        {/* Axial with curve */}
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
          <div className="absolute bottom-1 left-1 right-1 flex items-center gap-2 bg-black/70 backdrop-blur-sm rounded px-2 py-1">
            <span className="text-[8px] text-amber-400 font-medium whitespace-nowrap">Cortes:</span>
            <input type="range" min={5} max={60} value={numCuts} onChange={(e) => setNumCuts(parseInt(e.target.value))}
              className="flex-1 h-1 accent-amber-500" />
            <span className="text-[8px] text-white font-mono w-4 text-right">{numCuts}</span>
            <span className="text-[8px] text-green-400 font-medium whitespace-nowrap">Prof:</span>
            <input type="range" min={15} max={80} value={cutHalfLength} onChange={(e) => setCutHalfLength(parseInt(e.target.value))}
              className="flex-1 h-1 accent-green-500" />
            <span className="text-[8px] text-white font-mono w-4 text-right">{cutHalfLength}</span>
          </div>
        </div>

        {/* Selected cut enlarged */}
        <div className="w-[35%] relative bg-black rounded overflow-hidden border border-green-500/20">
          <canvas ref={selectedCutCanvasRef} className="w-full h-full object-contain" />
          <div className="absolute bottom-1 left-1 right-1 flex items-center justify-center gap-1 bg-black/70 backdrop-blur-sm rounded px-1 py-0.5">
            <Button variant="ghost" size="sm" className="h-5 w-5 p-0 text-white"
              onClick={() => setSelectedCut(Math.max(0, selectedCut - 1))} disabled={selectedCut <= 0}>
              <ChevronLeft className="h-3 w-3" />
            </Button>
            <span className="text-[9px] text-green-400 font-mono">{selectedCut + 1}/{transaxialCuts.length}</span>
            <Button variant="ghost" size="sm" className="h-5 w-5 p-0 text-white"
              onClick={() => setSelectedCut(Math.min(transaxialCuts.length - 1, selectedCut + 1))} disabled={selectedCut >= transaxialCuts.length - 1}>
              <ChevronRight className="h-3 w-3" />
            </Button>
          </div>
        </div>
      </div>

      {/* Middle: Panoramic reconstruction */}
      <div className="h-24 bg-black rounded overflow-hidden border border-amber-500/30">
        {curveControlPoints.length >= 2 ? (
          <canvas ref={panoramicCanvasRef} className="w-full h-full object-contain" />
        ) : (
          <div className="flex items-center justify-center h-full text-muted-foreground text-xs">
            <Spline className="h-4 w-4 mr-2 text-amber-500" />
            Desenhe a curva panorâmica no corte axial
          </div>
        )}
      </div>

      {/* Bottom: Grid of transaxial cuts */}
      <div className="flex-1 bg-black/50 rounded overflow-hidden border border-border/20">
        <div className="flex items-center justify-between px-2 py-1 bg-black/80 border-b border-border/30">
          <span className="text-[9px] text-green-400 font-medium">
            CORTES PARASSAGITAIS ({transaxialCuts.length} cortes)
          </span>
          <div className="flex items-center gap-1">
            <Button variant="ghost" size="sm" className="h-4 w-4 p-0 text-white"
              onClick={() => setCutPage(Math.max(0, cutPage - 1))} disabled={cutPage <= 0}>
              <ChevronLeft className="h-2.5 w-2.5" />
            </Button>
            <span className="text-[8px] text-muted-foreground">{cutPage + 1}/{Math.max(1, totalPages)}</span>
            <Button variant="ghost" size="sm" className="h-4 w-4 p-0 text-white"
              onClick={() => setCutPage(Math.min(totalPages - 1, cutPage + 1))} disabled={cutPage >= totalPages - 1}>
              <ChevronRight className="h-2.5 w-2.5" />
            </Button>
          </div>
        </div>
        <div className="grid grid-cols-6 gap-0.5 p-1 overflow-y-auto" style={{ maxHeight: "calc(100% - 24px)" }}>
          {isGenerating ? (
            <div className="col-span-6 flex items-center justify-center py-6 text-muted-foreground text-xs">
              <div className="animate-spin h-4 w-4 border-2 border-primary border-t-transparent rounded-full mr-2" />
              Gerando cortes transaxiais...
            </div>
          ) : (
            visibleCuts.map((cutIdx) => {
              const imgSrc = cutImages.get(cutIdx);
              return (
                <div
                  key={cutIdx}
                  className={`relative aspect-square bg-black rounded-sm overflow-hidden cursor-pointer border transition-colors ${
                    selectedCut === cutIdx ? "border-green-400" : "border-border/20 hover:border-green-400/50"
                  }`}
                  onClick={() => setSelectedCut(cutIdx)}
                >
                  {imgSrc ? (
                    <img src={imgSrc} alt={`Corte ${cutIdx + 1}`} className="w-full h-full object-contain" />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-muted-foreground/30 text-[8px]">
                      {cutIdx + 1}
                    </div>
                  )}
                  <span className="absolute top-0 left-0 bg-black/70 text-[7px] text-green-400 px-0.5 font-mono">
                    {cutIdx + 1}
                  </span>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
