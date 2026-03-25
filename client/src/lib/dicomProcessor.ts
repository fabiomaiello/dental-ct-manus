/**
 * DICOM Processing Module
 * Uses dicom-parser library for robust DICOM file parsing.
 * 
 * Supports:
 * - Standard DICOM with preamble (DICM marker) - Explicit VR
 * - CBCT dental DICOM WITHOUT preamble - Implicit VR Little Endian (J.Morita, Planmeca, etc.)
 * - Signed (Int16) and Unsigned (Uint16) pixel data
 * - 8-bit and 16-bit pixel data
 * - Rescale Slope/Intercept (Hounsfield units)
 * - Window Center/Width with auto-windowing
 * 
 * Tested with:
 * - J.Morita 3DX (Implicit VR, no preamble, signed 16-bit, 705x705)
 * - Dabi Atlante Eagle 3D (Explicit VR, with preamble, unsigned 16-bit, 450x450)
 */
import dicomParserModule from "dicom-parser";
const dicomParser: any = (dicomParserModule as any).default ?? dicomParserModule;

export interface DicomMetadata {
  patientName?: string;
  patientId?: string;
  patientBirthDate?: string;
  patientSex?: string;
  patientAge?: string;
  studyDate?: string;
  studyDescription?: string;
  institutionName?: string;
  referringPhysician?: string;
  studyInstanceUid?: string;
  seriesInstanceUid?: string;
  sopInstanceUid?: string;
  modality?: string;
  manufacturer?: string;
  manufacturerModelName?: string;
  rows?: number;
  columns?: number;
  bitsAllocated?: number;
  bitsStored?: number;
  highBit?: number;
  pixelRepresentation?: number; // 0 = unsigned, 1 = signed
  samplesPerPixel?: number;
  photometricInterpretation?: string;
  windowCenter?: number;
  windowWidth?: number;
  rescaleSlope?: number;
  rescaleIntercept?: number;
  sliceThickness?: number;
  sliceLocation?: number;
  imagePositionPatient?: number[];
  imageOrientationPatient?: number[];
  pixelSpacing?: number[];
  instanceNumber?: number;
  transferSyntax?: string;
  bodyPartExamined?: string;
  kvp?: number;
  softwareVersion?: string;
}

// ============================================================================
// DICOM Parsing - handles both with and without preamble
// ============================================================================

/**
 * Check if a DICOM file has the standard 128-byte preamble + "DICM" marker.
 * Many CBCT dental scanners (J.Morita, Planmeca) omit the preamble.
 */
function hasDicmPreamble(data: Uint8Array): boolean {
  if (data.length < 132) return false;
  return (
    data[128] === 0x44 && // D
    data[129] === 0x49 && // I
    data[130] === 0x43 && // C
    data[131] === 0x4d    // M
  );
}

/**
 * Check if data starts with a valid DICOM group tag (0002, 0008, 0010, etc.)
 */
function startsWithDicomTag(data: Uint8Array): boolean {
  if (data.length < 4) return false;
  const group = data[0] | (data[1] << 8);
  return group === 0x0002 || group === 0x0008 || group === 0x0010;
}

/**
 * Parse a DICOM file safely, handling both standard and non-standard formats.
 */
function parseDicomSafe(byteArray: Uint8Array): { dataSet: any; isImplicitVR: boolean } {
  // Case 1: Standard DICOM with preamble
  if (hasDicmPreamble(byteArray)) {
    const dataSet = dicomParser.parseDicom(byteArray);
    const ts = dataSet.string("x00020010");
    const isImplicit = ts === "1.2.840.10008.1.2";
    return { dataSet, isImplicitVR: isImplicit };
  }
  
  // Case 2: No preamble - try Implicit VR first (most common for dental CBCT)
  if (startsWithDicomTag(byteArray)) {
    try {
      const dataSet = dicomParser.parseDicom(byteArray, {
        TransferSyntaxUID: "1.2.840.10008.1.2", // Implicit VR Little Endian
      });
      return { dataSet, isImplicitVR: true };
    } catch {
      // Try Explicit VR as fallback
      try {
        const dataSet = dicomParser.parseDicom(byteArray, {
          TransferSyntaxUID: "1.2.840.10008.1.2.1", // Explicit VR Little Endian
        });
        return { dataSet, isImplicitVR: false };
      } catch { /* continue to standard parse */ }
    }
  }
  
  // Case 3: Last resort - standard parse
  const dataSet = dicomParser.parseDicom(byteArray);
  return { dataSet, isImplicitVR: false };
}

// ============================================================================
// Safe value extraction helpers for Implicit VR
// ============================================================================

/**
 * Read a DICOM string tag, handling character encoding.
 * Brazilian CBCT scanners often use ISO-8859-1 (Latin-1) encoding.
 */
function safeString(dataSet: any, tag: string): string | undefined {
  try {
    const element = dataSet.elements[tag];
    if (element && element.length > 0) {
      const rawBytes = new Uint8Array(
        dataSet.byteArray.buffer,
        dataSet.byteArray.byteOffset + element.dataOffset,
        element.length
      );
      // Check Specific Character Set (0008,0005)
      const charsetEl = dataSet.elements["x00080005"];
      let charset = "";
      if (charsetEl && charsetEl.length > 0) {
        const charsetBytes = new Uint8Array(
            dataSet.byteArray.buffer,
            dataSet.byteArray.byteOffset + charsetEl.dataOffset,
            charsetEl.length
          );
        charset = String.fromCharCode(...Array.from(charsetBytes)).trim();
      }
      const hasHighBytes = rawBytes.some((b: number) => b > 127);
      if (hasHighBytes || charset.includes("ISO_IR 100") || charset.includes("ISO 2022 IR 100")) {
        const decoded = new TextDecoder("iso-8859-1").decode(rawBytes);
        return decoded?.trim()?.replace(/\0/g, "");
      }
    }
    const val = dataSet.string(tag);
    return val?.trim()?.replace(/\0/g, "");
  } catch { return undefined; }
}

function safeUint16(dataSet: any, tag: string, byteArray: Uint8Array): number | undefined {
  // Try standard uint16 first
  try {
    const v = dataSet.uint16(tag);
    if (v !== undefined) return v;
  } catch { /* continue */ }
  
  // For Implicit VR, try reading raw bytes
  try {
    const element = dataSet.elements[tag];
    if (element && element.length === 2) {
      const offset = element.dataOffset;
      return byteArray[offset] | (byteArray[offset + 1] << 8);
    }
    // Some files store numbers as strings
    if (element && element.length > 2) {
      const s = safeString(dataSet, tag);
      if (s) {
        const n = parseInt(s.trim(), 10);
        return isNaN(n) ? undefined : n;
      }
    }
  } catch { /* ignore */ }
  
  return undefined;
}

function safeFloat(dataSet: any, tag: string): number | undefined {
  try {
    const s = dataSet.string(tag);
    if (s) {
      const val = parseFloat(s.split("\\")[0].trim());
      return isNaN(val) ? undefined : val;
    }
  } catch { /* ignore */ }
  return undefined;
}

// ============================================================================
// Metadata Extraction
// ============================================================================

/**
 * Extract metadata from a DICOM file buffer using dicom-parser.
 * Handles both standard DICOM and CBCT dental files without preamble.
 */
export function extractDicomMetadata(buffer: ArrayBuffer): DicomMetadata {
  const metadata: DicomMetadata = {};

  try {
    const byteArray = new Uint8Array(buffer);
    const { dataSet, isImplicitVR } = parseDicomSafe(byteArray);

    // Patient info - clean up DICOM PN format
    let rawName = safeString(dataSet, "x00100010");
    if (rawName) {
      rawName = rawName
        .split("=")[0] // Take first component group (for Japanese/Korean encodings)
        .replace(/\^/g, " ")
        .replace(/\s+/g, " ")
        .trim();
    }
    metadata.patientName = rawName;
    metadata.patientId = safeString(dataSet, "x00100020");
    
    // Birth date: YYYYMMDD -> DD/MM/YYYY
    const rawBirth = safeString(dataSet, "x00100030");
    if (rawBirth && rawBirth.length === 8) {
      metadata.patientBirthDate = `${rawBirth.substring(6, 8)}/${rawBirth.substring(4, 6)}/${rawBirth.substring(0, 4)}`;
    } else {
      metadata.patientBirthDate = rawBirth;
    }
    
    metadata.patientSex = safeString(dataSet, "x00100040");
    metadata.patientAge = safeString(dataSet, "x00101010");

    // Study info
    const rawStudyDate = safeString(dataSet, "x00080020");
    if (rawStudyDate && rawStudyDate.length === 8) {
      metadata.studyDate = `${rawStudyDate.substring(6, 8)}/${rawStudyDate.substring(4, 6)}/${rawStudyDate.substring(0, 4)}`;
    } else {
      metadata.studyDate = rawStudyDate;
    }
    
    metadata.studyDescription = safeString(dataSet, "x00081030");
    metadata.institutionName = safeString(dataSet, "x00080080");
    metadata.referringPhysician = safeString(dataSet, "x00080090");
    metadata.studyInstanceUid = safeString(dataSet, "x0020000d");
    metadata.seriesInstanceUid = safeString(dataSet, "x0020000e");
    metadata.sopInstanceUid = safeString(dataSet, "x00080018");
    metadata.modality = safeString(dataSet, "x00080060");
    metadata.manufacturer = safeString(dataSet, "x00080070");
    metadata.manufacturerModelName = safeString(dataSet, "x00081090");
    metadata.bodyPartExamined = safeString(dataSet, "x00180015");
    metadata.softwareVersion = safeString(dataSet, "x00181020");

    // Image dimensions - use safe extraction for Implicit VR
    metadata.rows = safeUint16(dataSet, "x00280010", byteArray);
    metadata.columns = safeUint16(dataSet, "x00280011", byteArray);
    metadata.bitsAllocated = safeUint16(dataSet, "x00280100", byteArray);
    metadata.bitsStored = safeUint16(dataSet, "x00280101", byteArray);
    metadata.highBit = safeUint16(dataSet, "x00280102", byteArray);
    metadata.pixelRepresentation = safeUint16(dataSet, "x00280103", byteArray);
    metadata.samplesPerPixel = safeUint16(dataSet, "x00280002", byteArray);
    metadata.photometricInterpretation = safeString(dataSet, "x00280004");

    // Windowing
    metadata.windowCenter = safeFloat(dataSet, "x00281050");
    metadata.windowWidth = safeFloat(dataSet, "x00281051");

    // Rescale
    metadata.rescaleSlope = safeFloat(dataSet, "x00281053") ?? 1;
    metadata.rescaleIntercept = safeFloat(dataSet, "x00281052") ?? 0;

    // Spatial info
    metadata.sliceThickness = safeFloat(dataSet, "x00180050");
    metadata.sliceLocation = safeFloat(dataSet, "x00201041");
    metadata.kvp = safeFloat(dataSet, "x00180060");

    // Instance number for ordering
    const inStr = safeString(dataSet, "x00200013");
    if (inStr) {
      const n = parseInt(inStr.trim(), 10);
      metadata.instanceNumber = isNaN(n) ? undefined : n;
    }

    // Image Position Patient
    const ippStr = safeString(dataSet, "x00200032");
    if (ippStr) {
      metadata.imagePositionPatient = ippStr.split("\\").map(Number);
    }

    // Image Orientation Patient
    const iopStr = safeString(dataSet, "x00200037");
    if (iopStr) {
      metadata.imageOrientationPatient = iopStr.split("\\").map(Number);
    }

    // Pixel Spacing
    const psStr = safeString(dataSet, "x00280030");
    if (psStr) {
      metadata.pixelSpacing = psStr.split("\\").map(Number);
    }

    // Transfer Syntax
    metadata.transferSyntax = safeString(dataSet, "x00020010");
    
    // If no transfer syntax (no preamble files), mark as implicit VR
    if (!metadata.transferSyntax && isImplicitVR) {
      metadata.transferSyntax = "1.2.840.10008.1.2"; // Implicit VR LE
    }

    console.log(`[DICOM Processor] Parsed: ${metadata.patientName || "?"}, ${metadata.rows}x${metadata.columns}, ${metadata.bitsAllocated}bit, signed=${metadata.pixelRepresentation === 1}, manufacturer=${metadata.manufacturer || "?"}, model=${metadata.manufacturerModelName || "?"}`);
  } catch (e) {
    console.warn("[DICOM Processor] Metadata extraction error:", e);
  }

  return metadata;
}

/**
 * Extract raw pixel data from a DICOM file as a typed array.
 * Handles both standard and no-preamble DICOM files.
 */
export function extractPixelData(
  buffer: ArrayBuffer,
  metadata: DicomMetadata
): Int16Array | Uint16Array | Uint8Array | null {
  try {
    const byteArray = new Uint8Array(buffer);
    const { dataSet } = parseDicomSafe(byteArray);

    const pixelDataElement = dataSet.elements.x7fe00010;
    if (!pixelDataElement) {
      console.warn("[DICOM Processor] No pixel data element found");
      // List available elements for debugging
      const keys = Object.keys(dataSet.elements);
      console.log("[DICOM Processor] Available elements:", keys.length, "tags");
      return null;
    }

    const bitsAllocated = metadata.bitsAllocated || 16;
    const pixelRepresentation = metadata.pixelRepresentation ?? 0;
    const rows = metadata.rows || 512;
    const cols = metadata.columns || 512;
    const expectedPixels = rows * cols;
    const expectedBytes = expectedPixels * (bitsAllocated / 8);

    console.log(`[DICOM Processor] Pixel data: offset=${pixelDataElement.dataOffset}, length=${pixelDataElement.length}, expected=${expectedBytes}`);

    if (pixelDataElement.encapsulatedPixelData) {
      // Handle compressed pixel data
      console.warn("[DICOM Processor] Compressed transfer syntax detected");
      try {
        const frames = dicomParser.readEncapsulatedPixelDataFromFragments(
          dataSet, pixelDataElement, 0
        );
        if (frames) {
          return new Uint8Array(frames.buffer, frames.byteOffset, frames.byteLength);
        }
      } catch (e) {
        console.warn("[DICOM Processor] Encapsulated read failed:", e);
      }
      return null;
    }

    // Uncompressed pixel data
    const offset = pixelDataElement.dataOffset;
    let length = pixelDataElement.length;

    // Handle undefined length (0xFFFFFFFF) - use remaining data
    if (length <= 0 || length === 0xFFFFFFFF) {
      length = buffer.byteLength - offset;
      console.log(`[DICOM Processor] Pixel data length was undefined, using remaining: ${length}`);
    }

    if (bitsAllocated === 16) {
      // Always copy to aligned buffer for safety (avoids alignment issues)
      const pixelBytes = Math.min(length, expectedBytes);
      const alignedBuf = new ArrayBuffer(pixelBytes);
      new Uint8Array(alignedBuf).set(new Uint8Array(buffer, offset, pixelBytes));
      
      if (pixelRepresentation === 1) {
        return new Int16Array(alignedBuf);
      } else {
        return new Uint16Array(alignedBuf);
      }
    } else if (bitsAllocated === 8) {
      return new Uint8Array(buffer, offset, Math.min(length, expectedPixels));
    }

    // Fallback for other bit depths
    const pixelBytes = Math.min(length, expectedBytes);
    const alignedBuf = new ArrayBuffer(pixelBytes);
    new Uint8Array(alignedBuf).set(new Uint8Array(buffer, offset, pixelBytes));
    return new Uint16Array(alignedBuf);
  } catch (e) {
    console.warn("[DICOM Processor] Error extracting pixel data:", e);
    return null;
  }
}

/**
 * Default window presets for dental CT
 */
export const WINDOW_PRESETS = {
  dental_bone: { center: 500, width: 2500, label: "Osso Dental" },
  dental_soft: { center: 50, width: 400, label: "Tecido Mole" },
  dental_default: { center: 400, width: 1500, label: "Padrão Dental" },
  bone: { center: 300, width: 1500, label: "Osso" },
  soft_tissue: { center: 40, width: 400, label: "Tecido Mole" },
  lung: { center: -600, width: 1500, label: "Pulmão" },
  brain: { center: 40, width: 80, label: "Cérebro" },
  full_range: { center: 0, width: 4096, label: "Range Completo" },
} as const;

/**
 * Apply windowing (Window Center/Width) to a pixel value.
 */
function applyWindowing(
  pixelValue: number,
  windowCenter: number,
  windowWidth: number
): number {
  const minVal = windowCenter - windowWidth / 2;
  const maxVal = windowCenter + windowWidth / 2;

  if (pixelValue <= minVal) return 0;
  if (pixelValue >= maxVal) return 255;

  return Math.round(((pixelValue - minVal) / (maxVal - minVal)) * 255);
}

/**
 * Convert DICOM pixel data to a canvas-renderable ImageData.
 */
export function dicomPixelsToImageData(
  pixelData: Int16Array | Uint16Array | Uint8Array,
  rows: number,
  cols: number,
  metadata: DicomMetadata,
  customWindowCenter?: number,
  customWindowWidth?: number
): ImageData {
  const imageData = new ImageData(cols, rows);
  const rescaleSlope = metadata.rescaleSlope ?? 1;
  const rescaleIntercept = metadata.rescaleIntercept ?? 0;

  let wc = customWindowCenter ?? metadata.windowCenter;
  let ww = customWindowWidth ?? metadata.windowWidth;

  // If no windowing info, auto-calculate from pixel data using percentiles
  if (wc === undefined || ww === undefined || isNaN(wc) || isNaN(ww)) {
    const sampleSize = Math.min(pixelData.length, 50000);
    const step = Math.max(1, Math.floor(pixelData.length / sampleSize));
    const samples: number[] = [];
    
    for (let i = 0; i < pixelData.length; i += step) {
      samples.push(pixelData[i] * rescaleSlope + rescaleIntercept);
    }
    samples.sort((a, b) => a - b);
    
    const p1 = samples[Math.floor(samples.length * 0.01)];
    const p99 = samples[Math.floor(samples.length * 0.99)];
    
    wc = (p1 + p99) / 2;
    ww = Math.max(p99 - p1, 1);
    
    // For CT data with HU values, use dental-appropriate defaults
    if (ww > 2000 && rescaleIntercept < 0) {
      wc = WINDOW_PRESETS.dental_default.center;
      ww = WINDOW_PRESETS.dental_default.width;
    }
  }

  // For CBCT data with very high WC/WW values (J.Morita), auto-calculate
  if (ww! > 10000) {
    const sampleSize = Math.min(pixelData.length, 50000);
    const step = Math.max(1, Math.floor(pixelData.length / sampleSize));
    const samples: number[] = [];
    for (let i = 0; i < pixelData.length; i += step) {
      samples.push(pixelData[i] * rescaleSlope + rescaleIntercept);
    }
    samples.sort((a, b) => a - b);
    const p1 = samples[Math.floor(samples.length * 0.01)];
    const p99 = samples[Math.floor(samples.length * 0.99)];
    wc = (p1 + p99) / 2;
    ww = Math.max(p99 - p1, 1);
  }

  const totalPixels = Math.min(pixelData.length, rows * cols);

  for (let i = 0; i < totalPixels; i++) {
    const huValue = pixelData[i] * rescaleSlope + rescaleIntercept;
    const displayValue = applyWindowing(huValue, wc!, ww!);

    imageData.data[i * 4] = displayValue;
    imageData.data[i * 4 + 1] = displayValue;
    imageData.data[i * 4 + 2] = displayValue;
    imageData.data[i * 4 + 3] = 255;
  }

  return imageData;
}

/**
 * Convert a DICOM file buffer to a PNG base64 string.
 * This is the main function used during upload to create viewable images.
 */
export async function dicomToImageBase64(
  buffer: ArrayBuffer,
  customWC?: number,
  customWW?: number
): Promise<{ base64: string; metadata: DicomMetadata }> {
  const metadata = extractDicomMetadata(buffer);
  const rows = metadata.rows || 512;
  const cols = metadata.columns || 512;

  const canvas = document.createElement("canvas");
  canvas.width = cols;
  canvas.height = rows;
  const ctx = canvas.getContext("2d")!;

  const pixelData = extractPixelData(buffer, metadata);

  if (pixelData && pixelData.length >= rows * cols * 0.9) {
    const imageData = dicomPixelsToImageData(pixelData, rows, cols, metadata, customWC, customWW);
    ctx.putImageData(imageData, 0, 0);
  } else if (pixelData && pixelData.length > 0) {
    // Partial data - try to render what we have
    const actualPixels = pixelData.length;
    const guessedDim = Math.floor(Math.sqrt(actualPixels));
    if (guessedDim > 0) {
      canvas.width = guessedDim;
      canvas.height = guessedDim;
      const imageData = dicomPixelsToImageData(pixelData, guessedDim, guessedDim, metadata, customWC, customWW);
      ctx.putImageData(imageData, 0, 0);
    }
  } else {
    // No pixel data found
    ctx.fillStyle = "#1a1a2e";
    ctx.fillRect(0, 0, cols, rows);
    ctx.fillStyle = "#ff4444";
    ctx.font = "16px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("Dados de pixel não encontrados", cols / 2, rows / 2 - 10);
    ctx.fillStyle = "#888";
    ctx.font = "12px sans-serif";
    ctx.fillText(`TS: ${metadata.transferSyntax || "desconhecido"}`, cols / 2, rows / 2 + 15);
  }

  const base64 = canvas.toDataURL("image/png").split(",")[1];
  return { base64, metadata };
}

/**
 * Sort DICOM files by instance number or slice location for correct ordering
 */
export function sortDicomFiles(
  files: { file: File; metadata: DicomMetadata }[]
): { file: File; metadata: DicomMetadata }[] {
  return files.sort((a, b) => {
    if (a.metadata.instanceNumber !== undefined && b.metadata.instanceNumber !== undefined) {
      return a.metadata.instanceNumber - b.metadata.instanceNumber;
    }
    if (a.metadata.sliceLocation !== undefined && b.metadata.sliceLocation !== undefined) {
      return a.metadata.sliceLocation - b.metadata.sliceLocation;
    }
    if (a.metadata.imagePositionPatient && b.metadata.imagePositionPatient) {
      return (a.metadata.imagePositionPatient[2] || 0) - (b.metadata.imagePositionPatient[2] || 0);
    }
    return a.file.name.localeCompare(b.file.name, undefined, { numeric: true });
  });
}
