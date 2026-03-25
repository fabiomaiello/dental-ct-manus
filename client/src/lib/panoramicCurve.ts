/**
 * Panoramic Curve Utilities
 * 
 * Provides Catmull-Rom spline interpolation for panoramic curves,
 * perpendicular cut line computation, panoramic image reconstruction,
 * and automatic edentulous area bone measurements.
 */

export interface Point2D {
  x: number;
  y: number;
}

export interface CurvePoint extends Point2D {
  /** Parameter t along the spline (0..1) */
  t: number;
  /** Tangent direction at this point */
  tangent: Point2D;
  /** Normal (perpendicular) direction at this point */
  normal: Point2D;
}

export interface TransaxialCut {
  /** Index of this cut along the curve */
  index: number;
  /** Label number (e.g., "1.0", "2.0") */
  label: string;
  /** Center point on the curve */
  center: Point2D;
  /** Normal direction (perpendicular to curve) */
  normal: Point2D;
  /** Start point of the cut line */
  start: Point2D;
  /** End point of the cut line */
  end: Point2D;
}

export interface BoneMeasurement {
  /** Height of bone in mm */
  height: number;
  /** Width of bone in mm */
  width: number;
  /** Top point of height measurement */
  topPoint: Point2D;
  /** Bottom point of height measurement */
  bottomPoint: Point2D;
  /** Left point of width measurement */
  leftPoint: Point2D;
  /** Right point of width measurement */
  rightPoint: Point2D;
}

// ========== CATMULL-ROM SPLINE ==========

/**
 * Compute a point on a Catmull-Rom spline segment.
 * Uses centripetal parameterization (alpha=0.5) for smoother curves.
 */
function catmullRomPoint(
  p0: Point2D, p1: Point2D, p2: Point2D, p3: Point2D, t: number
): Point2D {
  const t2 = t * t;
  const t3 = t2 * t;

  const x = 0.5 * (
    (2 * p1.x) +
    (-p0.x + p2.x) * t +
    (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
    (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3
  );
  const y = 0.5 * (
    (2 * p1.y) +
    (-p0.y + p2.y) * t +
    (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 +
    (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3
  );

  return { x, y };
}

/**
 * Compute the tangent (derivative) at a point on a Catmull-Rom spline segment.
 */
function catmullRomTangent(
  p0: Point2D, p1: Point2D, p2: Point2D, p3: Point2D, t: number
): Point2D {
  const t2 = t * t;

  const x = 0.5 * (
    (-p0.x + p2.x) +
    (4 * p0.x - 10 * p1.x + 8 * p2.x - 2 * p3.x) * t +
    (-3 * p0.x + 9 * p1.x - 9 * p2.x + 3 * p3.x) * t2
  );
  const y = 0.5 * (
    (-p0.y + p2.y) +
    (4 * p0.y - 10 * p1.y + 8 * p2.y - 2 * p3.y) * t +
    (-3 * p0.y + 9 * p1.y - 9 * p2.y + 3 * p3.y) * t2
  );

  return { x, y };
}

/**
 * Normalize a 2D vector.
 */
function normalize(v: Point2D): Point2D {
  const len = Math.sqrt(v.x * v.x + v.y * v.y);
  if (len < 1e-10) return { x: 0, y: -1 };
  return { x: v.x / len, y: v.y / len };
}

/**
 * Interpolate a smooth Catmull-Rom spline through the given control points.
 * Returns an array of evenly-spaced points along the curve.
 */
export function interpolateSpline(
  controlPoints: Point2D[],
  numOutputPoints: number = 200
): CurvePoint[] {
  if (controlPoints.length < 2) return [];

  // Pad with phantom endpoints for the first and last segments
  const pts = [
    { x: 2 * controlPoints[0].x - controlPoints[1].x, y: 2 * controlPoints[0].y - controlPoints[1].y },
    ...controlPoints,
    {
      x: 2 * controlPoints[controlPoints.length - 1].x - controlPoints[controlPoints.length - 2].x,
      y: 2 * controlPoints[controlPoints.length - 1].y - controlPoints[controlPoints.length - 2].y,
    },
  ];

  const numSegments = pts.length - 3;
  const result: CurvePoint[] = [];

  for (let i = 0; i < numOutputPoints; i++) {
    const globalT = i / (numOutputPoints - 1);
    const segFloat = globalT * numSegments;
    const seg = Math.min(Math.floor(segFloat), numSegments - 1);
    const localT = segFloat - seg;

    const p0 = pts[seg];
    const p1 = pts[seg + 1];
    const p2 = pts[seg + 2];
    const p3 = pts[seg + 3];

    const point = catmullRomPoint(p0, p1, p2, p3, localT);
    const tangent = normalize(catmullRomTangent(p0, p1, p2, p3, localT));
    // Normal is perpendicular to tangent (rotated 90° clockwise)
    const normal = { x: tangent.y, y: -tangent.x };

    result.push({
      ...point,
      t: globalT,
      tangent,
      normal,
    });
  }

  return result;
}

/**
 * Compute the total arc length of a set of curve points.
 */
export function computeArcLength(points: CurvePoint[]): number {
  let length = 0;
  for (let i = 1; i < points.length; i++) {
    const dx = points[i].x - points[i - 1].x;
    const dy = points[i].y - points[i - 1].y;
    length += Math.sqrt(dx * dx + dy * dy);
  }
  return length;
}

// ========== TRANSAXIAL CUTS ==========

/**
 * Generate evenly-spaced transaxial cut lines perpendicular to the panoramic curve.
 * @param curvePoints - Interpolated curve points
 * @param numCuts - Number of cuts to generate
 * @param cutHalfLength - Half-length of each cut line (in pixels)
 * @param startLabel - Starting label number
 */
export function generateTransaxialCuts(
  curvePoints: CurvePoint[],
  numCuts: number = 30,
  cutHalfLength: number = 40,
  startLabel: number = 1
): TransaxialCut[] {
  if (curvePoints.length < 2 || numCuts < 1) return [];

  const cuts: TransaxialCut[] = [];

  for (let i = 0; i < numCuts; i++) {
    // Evenly space cuts along the curve parameter
    const t = (i + 0.5) / numCuts;
    const ptIdx = Math.min(Math.floor(t * (curvePoints.length - 1)), curvePoints.length - 1);
    const pt = curvePoints[ptIdx];

    const start: Point2D = {
      x: pt.x + pt.normal.x * cutHalfLength,
      y: pt.y + pt.normal.y * cutHalfLength,
    };
    const end: Point2D = {
      x: pt.x - pt.normal.x * cutHalfLength,
      y: pt.y - pt.normal.y * cutHalfLength,
    };

    cuts.push({
      index: i,
      label: `${(startLabel + i).toFixed(1)}`,
      center: { x: pt.x, y: pt.y },
      normal: pt.normal,
      start,
      end,
    });
  }

  return cuts;
}

// ========== PANORAMIC RECONSTRUCTION ==========

/**
 * Reconstruct a panoramic image by sampling pixels along the curve.
 * For each point on the curve, samples a column of pixels perpendicular to the curve.
 * 
 * @param curvePoints - Interpolated curve points
 * @param sourceCanvas - The axial slice canvas to sample from
 * @param outputWidth - Width of the output panoramic image
 * @param outputHeight - Height of the output panoramic image (perpendicular depth)
 * @param sampleDepth - How far to sample perpendicular to the curve (in pixels)
 */
export function reconstructPanoramic(
  curvePoints: CurvePoint[],
  sourceCanvas: HTMLCanvasElement,
  outputWidth: number = 600,
  outputHeight: number = 200,
  sampleDepth: number = 60
): ImageData {
  const srcCtx = sourceCanvas.getContext("2d")!;
  const srcW = sourceCanvas.width;
  const srcH = sourceCanvas.height;
  const srcData = srcCtx.getImageData(0, 0, srcW, srcH);

  const result = new ImageData(outputWidth, outputHeight);

  for (let col = 0; col < outputWidth; col++) {
    // Map column to curve parameter
    const t = col / (outputWidth - 1);
    const ptIdx = Math.min(Math.floor(t * (curvePoints.length - 1)), curvePoints.length - 1);
    const pt = curvePoints[ptIdx];

    for (let row = 0; row < outputHeight; row++) {
      // Map row to perpendicular offset
      const offset = (row / (outputHeight - 1) - 0.5) * 2 * sampleDepth;

      // Sample position in source image
      const sx = Math.round(pt.x + pt.normal.x * offset);
      const sy = Math.round(pt.y + pt.normal.y * offset);

      const dstIdx = (row * outputWidth + col) * 4;

      if (sx >= 0 && sx < srcW && sy >= 0 && sy < srcH) {
        const srcIdx = (sy * srcW + sx) * 4;
        result.data[dstIdx] = srcData.data[srcIdx];
        result.data[dstIdx + 1] = srcData.data[srcIdx + 1];
        result.data[dstIdx + 2] = srcData.data[srcIdx + 2];
        result.data[dstIdx + 3] = 255;
      } else {
        result.data[dstIdx + 3] = 255; // Black for out of bounds
      }
    }
  }

  return result;
}

/**
 * Generate a transaxial cut image by sampling pixels perpendicular to the curve
 * at a specific cut position, across multiple axial slices.
 * 
 * @param cut - The transaxial cut definition
 * @param sliceCanvases - Array of axial slice canvases (or image data)
 * @param outputSize - Size of the output square image
 * @param sampleDepth - How far to sample along the cut line
 */
export function generateTransaxialImage(
  cut: TransaxialCut,
  getPixelAtSlice: (sliceIdx: number, x: number, y: number) => [number, number, number],
  totalSlices: number,
  outputWidth: number = 128,
  outputHeight: number = 128,
  sampleDepth: number = 40
): ImageData {
  const result = new ImageData(outputWidth, outputHeight);

  for (let col = 0; col < outputWidth; col++) {
    // Map column to perpendicular offset along the cut line
    const offset = (col / (outputWidth - 1) - 0.5) * 2 * sampleDepth;
    const sx = Math.round(cut.center.x + cut.normal.x * offset);
    const sy = Math.round(cut.center.y + cut.normal.y * offset);

    for (let row = 0; row < outputHeight; row++) {
      // Map row to slice index (top = first slice, bottom = last slice)
      const sliceIdx = Math.round((row / (outputHeight - 1)) * (totalSlices - 1));
      const dstIdx = (row * outputWidth + col) * 4;

      try {
        const [r, g, b] = getPixelAtSlice(sliceIdx, sx, sy);
        result.data[dstIdx] = r;
        result.data[dstIdx + 1] = g;
        result.data[dstIdx + 2] = b;
        result.data[dstIdx + 3] = 255;
      } catch {
        result.data[dstIdx + 3] = 255; // Black
      }
    }
  }

  return result;
}

// ========== BONE MEASUREMENTS ==========

/**
 * Automatically detect and measure edentulous bone areas in a transaxial cut image.
 * Uses simple thresholding to detect bone boundaries.
 * 
 * @param imageData - The transaxial cut image data
 * @param pixelSpacing - Pixel spacing in mm (default 0.3mm for dental CBCT)
 * @returns Bone measurement or null if no bone detected
 */
export function measureEdentulousBone(
  imageData: ImageData,
  pixelSpacing: number = 0.3
): BoneMeasurement | null {
  const w = imageData.width;
  const h = imageData.height;
  const data = imageData.data;

  // Bone threshold (bright pixels in CT = bone)
  const boneThreshold = 120;

  // Find bone region by scanning columns
  let minBoneX = w;
  let maxBoneX = 0;
  let minBoneY = h;
  let maxBoneY = 0;
  let bonePixelCount = 0;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      const brightness = (data[idx] + data[idx + 1] + data[idx + 2]) / 3;

      if (brightness > boneThreshold) {
        bonePixelCount++;
        if (x < minBoneX) minBoneX = x;
        if (x > maxBoneX) maxBoneX = x;
        if (y < minBoneY) minBoneY = y;
        if (y > maxBoneY) maxBoneY = y;
      }
    }
  }

  // Need at least some bone pixels to measure
  if (bonePixelCount < 20) return null;

  // Find the center column of bone
  const centerX = Math.round((minBoneX + maxBoneX) / 2);

  // Scan the center column to find top and bottom of bone
  let topY = h;
  let bottomY = 0;
  for (let y = 0; y < h; y++) {
    const idx = (y * w + centerX) * 4;
    const brightness = (data[idx] + data[idx + 1] + data[idx + 2]) / 3;
    if (brightness > boneThreshold) {
      if (y < topY) topY = y;
      if (y > bottomY) bottomY = y;
    }
  }

  // Find the center row of bone for width measurement
  const centerY = Math.round((topY + bottomY) / 2);

  // Scan the center row to find left and right of bone
  let leftX = w;
  let rightX = 0;
  for (let x = 0; x < w; x++) {
    const idx = (centerY * w + x) * 4;
    const brightness = (data[idx] + data[idx + 1] + data[idx + 2]) / 3;
    if (brightness > boneThreshold) {
      if (x < leftX) leftX = x;
      if (x > rightX) rightX = x;
    }
  }

  const heightPx = bottomY - topY;
  const widthPx = rightX - leftX;

  if (heightPx < 5 || widthPx < 5) return null;

  return {
    height: parseFloat((heightPx * pixelSpacing).toFixed(1)),
    width: parseFloat((widthPx * pixelSpacing).toFixed(1)),
    topPoint: { x: centerX, y: topY },
    bottomPoint: { x: centerX, y: bottomY },
    leftPoint: { x: leftX, y: centerY },
    rightPoint: { x: rightX, y: centerY },
  };
}

// ========== DRAWING HELPERS ==========

/**
 * Draw the panoramic curve on a canvas context.
 */
export function drawCurveOnCanvas(
  ctx: CanvasRenderingContext2D,
  controlPoints: Point2D[],
  curvePoints: CurvePoint[],
  cuts: TransaxialCut[],
  options: {
    curveColor?: string;
    cutColor?: string;
    pointColor?: string;
    labelColor?: string;
    curveWidth?: number;
    cutWidth?: number;
    pointRadius?: number;
    showLabels?: boolean;
    highlightedCut?: number;
  } = {}
) {
  const {
    curveColor = "#fbbf24",
    cutColor = "rgba(74, 222, 128, 0.6)",
    pointColor = "#ef4444",
    labelColor = "#ffffff",
    curveWidth = 2,
    cutWidth = 1,
    pointRadius = 5,
    showLabels = true,
    highlightedCut = -1,
  } = options;

  // Draw the spline curve
  if (curvePoints.length > 1) {
    ctx.strokeStyle = curveColor;
    ctx.lineWidth = curveWidth;
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.moveTo(curvePoints[0].x, curvePoints[0].y);
    for (let i = 1; i < curvePoints.length; i++) {
      ctx.lineTo(curvePoints[i].x, curvePoints[i].y);
    }
    ctx.stroke();
  }

  // Draw transaxial cut lines
  for (const cut of cuts) {
    const isHighlighted = cut.index === highlightedCut;
    ctx.strokeStyle = isHighlighted ? "#fbbf24" : cutColor;
    ctx.lineWidth = isHighlighted ? 2 : cutWidth;
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.moveTo(cut.start.x, cut.start.y);
    ctx.lineTo(cut.end.x, cut.end.y);
    ctx.stroke();

    // Cut number label
    if (showLabels) {
      ctx.fillStyle = isHighlighted ? "#fbbf24" : labelColor;
      ctx.font = `bold ${isHighlighted ? 10 : 8}px monospace`;
      ctx.textAlign = "center";
      ctx.textBaseline = "bottom";
      ctx.fillText(
        `${cut.index + 1}`,
        cut.start.x,
        cut.start.y - 3
      );
    }
  }

  // Draw control points
  for (const pt of controlPoints) {
    ctx.fillStyle = pointColor;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, pointRadius, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  ctx.textAlign = "start";
  ctx.textBaseline = "alphabetic";
  ctx.setLineDash([]);
}

/**
 * Draw bone measurements on a canvas (for PDF generation).
 */
export function drawBoneMeasurements(
  ctx: CanvasRenderingContext2D,
  measurement: BoneMeasurement,
  offsetX: number = 0,
  offsetY: number = 0,
  scale: number = 1
) {
  const { topPoint, bottomPoint, leftPoint, rightPoint, height, width } = measurement;

  // Height measurement line (yellow)
  ctx.strokeStyle = "#fbbf24";
  ctx.lineWidth = 1.5;
  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.moveTo(offsetX + topPoint.x * scale, offsetY + topPoint.y * scale);
  ctx.lineTo(offsetX + bottomPoint.x * scale, offsetY + bottomPoint.y * scale);
  ctx.stroke();

  // Height arrows
  const arrowSize = 3;
  ctx.fillStyle = "#fbbf24";
  // Top arrow
  ctx.beginPath();
  ctx.moveTo(offsetX + topPoint.x * scale, offsetY + topPoint.y * scale);
  ctx.lineTo(offsetX + topPoint.x * scale - arrowSize, offsetY + topPoint.y * scale + arrowSize * 2);
  ctx.lineTo(offsetX + topPoint.x * scale + arrowSize, offsetY + topPoint.y * scale + arrowSize * 2);
  ctx.fill();
  // Bottom arrow
  ctx.beginPath();
  ctx.moveTo(offsetX + bottomPoint.x * scale, offsetY + bottomPoint.y * scale);
  ctx.lineTo(offsetX + bottomPoint.x * scale - arrowSize, offsetY + bottomPoint.y * scale - arrowSize * 2);
  ctx.lineTo(offsetX + bottomPoint.x * scale + arrowSize, offsetY + bottomPoint.y * scale - arrowSize * 2);
  ctx.fill();

  // Height label
  ctx.fillStyle = "#fbbf24";
  ctx.font = "bold 9px monospace";
  ctx.textAlign = "left";
  const midY = (topPoint.y + bottomPoint.y) / 2;
  ctx.fillText(`${height}`, offsetX + topPoint.x * scale + 4, offsetY + midY * scale);

  // Width measurement line (green)
  ctx.strokeStyle = "#4ade80";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(offsetX + leftPoint.x * scale, offsetY + leftPoint.y * scale);
  ctx.lineTo(offsetX + rightPoint.x * scale, offsetY + rightPoint.y * scale);
  ctx.stroke();

  // Width arrows
  ctx.fillStyle = "#4ade80";
  // Left arrow
  ctx.beginPath();
  ctx.moveTo(offsetX + leftPoint.x * scale, offsetY + leftPoint.y * scale);
  ctx.lineTo(offsetX + leftPoint.x * scale + arrowSize * 2, offsetY + leftPoint.y * scale - arrowSize);
  ctx.lineTo(offsetX + leftPoint.x * scale + arrowSize * 2, offsetY + leftPoint.y * scale + arrowSize);
  ctx.fill();
  // Right arrow
  ctx.beginPath();
  ctx.moveTo(offsetX + rightPoint.x * scale, offsetY + rightPoint.y * scale);
  ctx.lineTo(offsetX + rightPoint.x * scale - arrowSize * 2, offsetY + rightPoint.y * scale - arrowSize);
  ctx.lineTo(offsetX + rightPoint.x * scale - arrowSize * 2, offsetY + rightPoint.y * scale + arrowSize);
  ctx.fill();

  // Width label
  ctx.fillStyle = "#4ade80";
  ctx.font = "bold 9px monospace";
  ctx.textAlign = "center";
  const midX = (leftPoint.x + rightPoint.x) / 2;
  ctx.fillText(`${width}`, offsetX + midX * scale, offsetY + leftPoint.y * scale - 4);

  ctx.textAlign = "start";
  ctx.setLineDash([]);
}
