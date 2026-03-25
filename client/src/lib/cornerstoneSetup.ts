/**
 * DICOM Image Decoder - Lightweight CBCT Dental Implementation
 * 
 * Supports:
 * - Files WITH preamble (DICM marker) - Explicit VR Little Endian
 * - Files WITHOUT preamble - Implicit VR Little Endian (J.Morita, etc.)
 * - Signed (Int16) and Unsigned (Uint16) pixel data
 * - JPEG 2000, JPEG Lossless, JPEG Baseline compressed data
 * - Uncompressed raw pixel data (most common in CBCT)
 * 
 * Tested with:
 * - J.Morita 3DX (Implicit VR, no preamble, signed 16-bit, 705x705)
 * - Dabi Atlante Eagle 3D (Explicit VR, with preamble, unsigned 16-bit, 450x450)
 */
import dicomParserModule from "dicom-parser";
// dicom-parser is CJS; Vite may expose it as default-only or with named re-exports.
// Normalise so `dp.parseDicom` always works regardless of bundler behaviour.
const dicomParser: typeof import("dicom-parser") =
  (dicomParserModule as any).default ?? dicomParserModule;

// Lazy-loaded decoders for compressed formats
let openjpegDecoder: ((buf: ArrayBuffer) => Promise<any>) | null = null;
let jpegLosslessDecoder: any = null;
let _initPromise: Promise<void> | null = null;

// ============================================================================
// Initialization
// ============================================================================

export async function initCornerstone(): Promise<void> {
  if (_initPromise) return _initPromise;
  _initPromise = _doInit();
  return _initPromise;
}

async function _doInit(): Promise<void> {
  try {
    const openjpegModule = await import("@abasb75/openjpeg");
    const decodeFn = openjpegModule.decode;
    if (decodeFn) {
      openjpegDecoder = decodeFn;
      console.log("[DICOM] JPEG 2000 decoder loaded");
    }
  } catch (e) {
    console.warn("[DICOM] JPEG 2000 decoder not available:", e);
  }

  try {
    // @ts-ignore
    const losslessModule = await import("jpeg-lossless-decoder-js");
    jpegLosslessDecoder = losslessModule.Decoder || losslessModule.default?.Decoder || losslessModule.default;
    if (jpegLosslessDecoder) {
      console.log("[DICOM] JPEG Lossless decoder loaded");
    }
  } catch (e) {
    console.warn("[DICOM] JPEG Lossless decoder not available:", e);
  }

  console.log("[DICOM] Init complete. J2K:", !!openjpegDecoder, "Lossless:", !!jpegLosslessDecoder);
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
  // Valid starting groups for DICOM without preamble
  return group === 0x0002 || group === 0x0008 || group === 0x0010;
}

/**
 * Parse a DICOM file, handling both standard and non-standard formats.
 * For files without preamble (Implicit VR), we need special handling.
 */
function parseDicomSafe(arrayBuffer: ArrayBuffer): { dataSet: any; isImplicitVR: boolean } {
  const byteArray = new Uint8Array(arrayBuffer);
  
  // Debug: verify dicom-parser is loaded correctly
  console.log("[DICOM] dicomParser type:", typeof dicomParser);
  console.log("[DICOM] parseDicom available:", typeof dicomParser?.parseDicom);
  console.log("[DICOM] byteArray length:", byteArray.length);
  console.log("[DICOM] first 4 bytes:", Array.from(byteArray.slice(0, 4)).map(b => b.toString(16).padStart(2, '0')).join(' '));
  if (byteArray.length >= 132) {
    console.log("[DICOM] bytes 128-131:", Array.from(byteArray.slice(128, 132)).map(b => String.fromCharCode(b)).join(''));
  }
  
  if (typeof dicomParser?.parseDicom !== 'function') {
    throw new Error(`dicomParser.parseDicom is not a function. Type: ${typeof dicomParser}, keys: ${Object.keys(dicomParser || {}).join(',')}`);
  }
  
  // Case 1: Standard DICOM with preamble
  if (hasDicmPreamble(byteArray)) {
    console.log("[DICOM] Standard file with DICM preamble");
    const dataSet = dicomParser.parseDicom(byteArray);
    const ts = dataSet.string("x00020010");
    const isImplicit = ts === "1.2.840.10008.1.2";
    return { dataSet, isImplicitVR: isImplicit };
  }
  
  // Case 2: No preamble - try parsing with untilTag option or directly
  if (startsWithDicomTag(byteArray)) {
    console.log("[DICOM] File WITHOUT preamble (CBCT dental format)");
    
    // Try to parse with Implicit VR Little Endian (most common for no-preamble files)
    try {
      const dataSet = dicomParser.parseDicom(byteArray, {
        TransferSyntaxUID: "1.2.840.10008.1.2", // Implicit VR Little Endian
      });
      console.log("[DICOM] Parsed as Implicit VR Little Endian (no preamble)");
      return { dataSet, isImplicitVR: true };
    } catch (e1: any) {
      console.warn("[DICOM] Implicit VR parse failed, trying Explicit VR:", e1?.message);
      
      // Try Explicit VR as fallback
      try {
        const dataSet = dicomParser.parseDicom(byteArray, {
          TransferSyntaxUID: "1.2.840.10008.1.2.1", // Explicit VR Little Endian
        });
        console.log("[DICOM] Parsed as Explicit VR Little Endian (no preamble)");
        return { dataSet, isImplicitVR: false };
      } catch (e2: any) {
        console.warn("[DICOM] Explicit VR parse also failed:", e2?.message);
      }
    }
  }
  
  // Case 3: Last resort - try standard parse and let dicom-parser figure it out
  console.log("[DICOM] Trying standard parse as last resort");
  const dataSet = dicomParser.parseDicom(byteArray);
  return { dataSet, isImplicitVR: false };
}

// ============================================================================
// Metadata Extraction
// ============================================================================

function extractMetadataFromDataSet(dataSet: any, isImplicitVR: boolean): DicomMetadata {
  /**
   * Read a DICOM string tag, handling character encoding.
   * Many Brazilian CBCT scanners (Dabi Atlante, etc.) store patient names in ISO-8859-1 (Latin-1)
   * but dicom-parser decodes as UTF-8, causing mojibake for accented characters.
   * We detect this and re-decode from raw bytes using the correct charset.
   */
  const getString = (tag: string): string | undefined => {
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
        // Use Latin-1 decoder for ISO_IR 100 or when high bytes (>127) suggest Latin-1
        const hasHighBytes = rawBytes.some((b: number) => b > 127);
        if (hasHighBytes || charset.includes("ISO_IR 100") || charset.includes("ISO 2022 IR 100")) {
          const decoded = new TextDecoder("iso-8859-1").decode(rawBytes);
          return decoded?.trim()?.replace(/\0/g, "");
        }
      }
      const val = dataSet.string(tag);
      return val?.trim()?.replace(/\0/g, "");
    } catch { return undefined; }
  };
  
  const getUint16 = (tag: string): number | undefined => {
    try {
      const v = dataSet.uint16(tag);
      return v !== undefined ? v : undefined;
    } catch {
      // For Implicit VR, uint16 might fail - try string
      try {
        const s = dataSet.string(tag);
        if (s) {
          const n = parseInt(s.trim(), 10);
          return isNaN(n) ? undefined : n;
        }
      } catch { /* ignore */ }
      return undefined;
    }
  };
  
  const getFloat = (tag: string): number | undefined => {
    try {
      const s = dataSet.string(tag);
      if (s) {
        const val = parseFloat(s.split("\\")[0].trim());
        return isNaN(val) ? undefined : val;
      }
    } catch { /* ignore */ }
    return undefined;
  };

  // For Implicit VR files, try reading numeric values as raw bytes if string fails
  const getUint16Raw = (tag: string): number | undefined => {
    const result = getUint16(tag);
    if (result !== undefined) return result;
    
    // Try reading raw bytes
    try {
      const element = dataSet.elements[tag];
      if (element && element.length === 2) {
        const offset = element.dataOffset;
        return dataSet.byteArray[offset] | (dataSet.byteArray[offset + 1] << 8);
      }
      // Some implicit VR files store numbers as strings
      if (element && element.length > 2) {
        const s = getString(tag);
        if (s) {
          const n = parseInt(s.trim(), 10);
          return isNaN(n) ? undefined : n;
        }
      }
    } catch { /* ignore */ }
    return undefined;
  };

  // Patient name may have special encoding in Japanese CBCT scanners
  let patientName = getString("x00100010");
  if (patientName) {
    // Clean up DICOM PN format: Last^First^^^=...=...
    patientName = patientName
      .split("=")[0] // Take first component group
      .replace(/\^/g, " ") // Replace ^ with space
      .replace(/\s+/g, " ") // Normalize whitespace
      .trim();
  }

  // Patient birth date: format YYYYMMDD -> readable
  const rawBirthDate = getString("x00100030");
  let patientBirthDate: string | undefined;
  if (rawBirthDate && rawBirthDate.length === 8) {
    patientBirthDate = `${rawBirthDate.substring(6, 8)}/${rawBirthDate.substring(4, 6)}/${rawBirthDate.substring(0, 4)}`;
  } else {
    patientBirthDate = rawBirthDate;
  }

  // Study date
  const rawStudyDate = getString("x00080020");
  let studyDate: string | undefined;
  if (rawStudyDate && rawStudyDate.length === 8) {
    studyDate = `${rawStudyDate.substring(6, 8)}/${rawStudyDate.substring(4, 6)}/${rawStudyDate.substring(0, 4)}`;
  } else {
    studyDate = rawStudyDate;
  }

  const rows = getUint16Raw("x00280010") || 0;
  const columns = getUint16Raw("x00280011") || 0;
  const bitsAllocated = getUint16Raw("x00280100") || 16;
  const bitsStored = getUint16Raw("x00280101") || bitsAllocated;
  const pixelRepresentation = getUint16Raw("x00280103") || 0;

  return {
    patientName,
    patientId: getString("x00100020"),
    patientBirthDate,
    patientSex: getString("x00100040"),
    patientAge: getString("x00101010"),
    studyDate,
    studyDescription: getString("x00081030"),
    seriesDescription: getString("x0008103e"),
    modality: getString("x00080060"),
    manufacturer: getString("x00080070"),
    manufacturerModelName: getString("x00081090"),
    institutionName: getString("x00080080"),
    rows,
    columns,
    bitsAllocated,
    bitsStored,
    pixelRepresentation,
    windowCenter: getFloat("x00281050"),
    windowWidth: getFloat("x00281051"),
    rescaleSlope: getFloat("x00281053") ?? 1,
    rescaleIntercept: getFloat("x00281052") ?? 0,
    sliceThickness: getFloat("x00180050"),
    sliceLocation: getFloat("x00201041"),
    instanceNumber: (() => {
      // Instance number can be stored as string with leading zeros (e.g., "00000161")
      const s = getString("x00200013");
      if (s) {
        const n = parseInt(s.trim(), 10);
        return isNaN(n) ? undefined : n;
      }
      return undefined;
    })(),
    imagePositionPatient: getString("x00200032"),
    transferSyntax: getString("x00020010"),
    photometricInterpretation: getString("x00280004"),
    samplesPerPixel: getUint16Raw("x00280002") || 1,
    pixelSpacing: getString("x00280030"),
    kvp: getFloat("x00180060"),
    softwareVersion: getString("x00181020"),
    bodyPartExamined: getString("x00180015"),
  };
}

// ============================================================================
// Pixel Data Decoding
// ============================================================================

const TRANSFER_SYNTAX = {
  IMPLICIT_VR_LE: "1.2.840.10008.1.2",
  EXPLICIT_VR_LE: "1.2.840.10008.1.2.1",
  EXPLICIT_VR_BE: "1.2.840.10008.1.2.2",
  DEFLATED_EXPLICIT_VR_LE: "1.2.840.10008.1.2.1.99",
  RLE_LOSSLESS: "1.2.840.10008.1.2.5",
  JPEG_BASELINE: "1.2.840.10008.1.2.4.50",
  JPEG_EXTENDED: "1.2.840.10008.1.2.4.51",
  JPEG_LOSSLESS_P14: "1.2.840.10008.1.2.4.57",
  JPEG_LOSSLESS_P14_SV1: "1.2.840.10008.1.2.4.70",
  JPEG_LS_LOSSLESS: "1.2.840.10008.1.2.4.80",
  JPEG_LS_NEAR_LOSSLESS: "1.2.840.10008.1.2.4.81",
  JPEG2000_LOSSLESS: "1.2.840.10008.1.2.4.90",
  JPEG2000: "1.2.840.10008.1.2.4.91",
} as const;

function isCompressed(ts: string | undefined): boolean {
  if (!ts) return false;
  return (
    ts !== TRANSFER_SYNTAX.IMPLICIT_VR_LE &&
    ts !== TRANSFER_SYNTAX.EXPLICIT_VR_LE &&
    ts !== TRANSFER_SYNTAX.EXPLICIT_VR_BE &&
    ts !== TRANSFER_SYNTAX.DEFLATED_EXPLICIT_VR_LE
  );
}

/**
 * Extract pixel data from a DICOM dataset.
 * Handles both compressed and uncompressed formats.
 */
async function decodePixelData(
  dataSet: any,
  buffer: ArrayBuffer,
  metadata: DicomMetadata,
  isImplicitVR: boolean
): Promise<{ pixels: Int16Array | Uint16Array | Uint8Array; method: string } | null> {
  const pixelDataElement = dataSet.elements.x7fe00010;
  if (!pixelDataElement) {
    console.warn("[DICOM] No pixel data element (7FE0,0010) found");
    // List available elements for debugging
    const elementKeys = Object.keys(dataSet.elements);
    console.log("[DICOM] Available elements:", elementKeys.length, "tags. Last 5:", elementKeys.slice(-5));
    return null;
  }

  const ts = metadata.transferSyntax;
  const rows = metadata.rows || 512;
  const cols = metadata.columns || 512;
  const bitsAllocated = metadata.bitsAllocated || 16;
  const pixelRepresentation = metadata.pixelRepresentation || 0;
  const expectedPixels = rows * cols;
  const expectedBytes = expectedPixels * (bitsAllocated / 8);

  console.log(`[DICOM] Decoding: TS=${ts || "Implicit VR (no meta)"}, ${rows}x${cols}, ${bitsAllocated}bit, signed=${pixelRepresentation === 1}, dataOffset=${pixelDataElement.dataOffset}, length=${pixelDataElement.length}`);

  // ===== UNCOMPRESSED DATA =====
  // For Implicit VR without transfer syntax, assume uncompressed
  if (!isCompressed(ts) || (!ts && isImplicitVR)) {
    try {
      const offset = pixelDataElement.dataOffset;
      let length = pixelDataElement.length;

      // Validate length
      if (length <= 0 || length === 0xFFFFFFFF) {
        // Try to calculate from remaining data
        length = buffer.byteLength - offset;
        console.log(`[DICOM] Pixel data length was ${pixelDataElement.length}, using remaining: ${length}`);
      }

      if (length < expectedBytes) {
        console.warn(`[DICOM] Pixel data shorter than expected: ${length} < ${expectedBytes}`);
        // Still try to use what we have
      }

      let pixels: Int16Array | Uint16Array | Uint8Array;
      
      if (bitsAllocated === 16) {
        // Always copy to aligned buffer for safety
        const pixelBytes = Math.min(length, expectedBytes);
        const alignedBuf = new ArrayBuffer(pixelBytes);
        new Uint8Array(alignedBuf).set(new Uint8Array(buffer, offset, pixelBytes));
        
        if (pixelRepresentation === 1) {
          pixels = new Int16Array(alignedBuf);
        } else {
          pixels = new Uint16Array(alignedBuf);
        }
      } else if (bitsAllocated === 8) {
        pixels = new Uint8Array(buffer, offset, Math.min(length, expectedPixels));
      } else {
        // 32-bit or other
        const pixelBytes = Math.min(length, expectedBytes);
        const alignedBuf = new ArrayBuffer(pixelBytes);
        new Uint8Array(alignedBuf).set(new Uint8Array(buffer, offset, pixelBytes));
        pixels = new Uint16Array(alignedBuf);
      }

      console.log(`[DICOM] Uncompressed: ${pixels.length} pixels (expected ${expectedPixels}), range: [${findMinMax(pixels)}]`);
      return { pixels, method: "uncompressed" };
    } catch (err: any) {
      console.error("[DICOM] Error extracting uncompressed pixels:", err?.message || err);
      return null;
    }
  }

  // ===== COMPRESSED DATA =====
  const frameData = getEncapsulatedFrame(dataSet, pixelDataElement);
  if (!frameData || frameData.length === 0) {
    console.warn("[DICOM] Could not extract encapsulated frame, trying raw fallback");
    // Try raw read as fallback
    try {
      const offset = pixelDataElement.dataOffset;
      const length = buffer.byteLength - offset;
      if (length >= expectedBytes) {
        const alignedBuf = new ArrayBuffer(expectedBytes);
        new Uint8Array(alignedBuf).set(new Uint8Array(buffer, offset, expectedBytes));
        const pixels = pixelRepresentation === 1
          ? new Int16Array(alignedBuf)
          : new Uint16Array(alignedBuf);
        return { pixels, method: "raw_fallback" };
      }
    } catch { /* continue */ }
    return null;
  }

  console.log(`[DICOM] Encapsulated frame: ${frameData.length} bytes`);

  // Try appropriate decoder based on transfer syntax
  const isJ2K = ts === TRANSFER_SYNTAX.JPEG2000_LOSSLESS || ts === TRANSFER_SYNTAX.JPEG2000;
  const isJLL = ts === TRANSFER_SYNTAX.JPEG_LOSSLESS_P14 || ts === TRANSFER_SYNTAX.JPEG_LOSSLESS_P14_SV1;
  const isJPEG = ts === TRANSFER_SYNTAX.JPEG_BASELINE || ts === TRANSFER_SYNTAX.JPEG_EXTENDED;

  if (isJ2K && openjpegDecoder) {
    try {
      const bufCopy = frameData.buffer.slice(frameData.byteOffset, frameData.byteOffset + frameData.byteLength) as ArrayBuffer;
      const result = await openjpegDecoder(bufCopy);
      if (result) {
        const decoded = result.decodedBuffer || result.data || result;
        const pixels = pixelRepresentation === 1
          ? new Int16Array(decoded instanceof ArrayBuffer ? decoded : decoded.buffer)
          : new Uint16Array(decoded instanceof ArrayBuffer ? decoded : decoded.buffer);
        return { pixels, method: "jpeg2000" };
      }
    } catch (err: any) {
      console.error("[DICOM] JPEG 2000 decode failed:", err?.message);
    }
  }

  if (isJLL && jpegLosslessDecoder) {
    try {
      const decoder = new jpegLosslessDecoder();
      const bufCopy = new ArrayBuffer(frameData.byteLength);
      new Uint8Array(bufCopy).set(frameData);
      const decoded = decoder.decode(bufCopy, 0, bufCopy.byteLength);
      if (decoded?.buffer) {
        const pixels = pixelRepresentation === 1
          ? new Int16Array(decoded.buffer)
          : new Uint16Array(decoded.buffer);
        return { pixels, method: "jpeg_lossless" };
      }
    } catch (err: any) {
      console.error("[DICOM] JPEG Lossless decode failed:", err?.message);
    }
  }

  if (isJPEG) {
    try {
      const pixels = await decodeJPEGBaseline(frameData, rows, cols);
      return { pixels, method: "jpeg_baseline" };
    } catch (err: any) {
      console.error("[DICOM] JPEG Baseline decode failed:", err?.message);
    }
  }

  // Generic fallback: try all decoders
  try {
    const pixels = await decodeJPEGBaseline(frameData, rows, cols);
    if (pixels.length > 0) return { pixels, method: "generic_jpeg" };
  } catch { /* continue */ }

  if (jpegLosslessDecoder) {
    try {
      const decoder = new jpegLosslessDecoder();
      const bufCopy = new ArrayBuffer(frameData.byteLength);
      new Uint8Array(bufCopy).set(frameData);
      const decoded = decoder.decode(bufCopy, 0, bufCopy.byteLength);
      if (decoded?.buffer) {
        const pixels = new Uint16Array(decoded.buffer);
        if (pixels.length > 0) return { pixels, method: "generic_lossless" };
      }
    } catch { /* continue */ }
  }

  console.error("[DICOM] All decoders failed for transfer syntax:", ts);
  return null;
}

function getEncapsulatedFrame(dataSet: any, pixelDataElement: any, frameIndex: number = 0): Uint8Array | null {
  try {
    if (!pixelDataElement.encapsulatedPixelData) return null;
    const frameData = dicomParser.readEncapsulatedPixelDataFromFragments(dataSet, pixelDataElement, frameIndex);
    if (frameData) return new Uint8Array(frameData.buffer, frameData.byteOffset, frameData.byteLength);
  } catch { /* continue */ }

  try {
    if (pixelDataElement.fragments?.length > 0) {
      const frag = pixelDataElement.fragments[frameIndex] || pixelDataElement.fragments[0];
      if (frag?.length > 0) {
        return new Uint8Array(dataSet.byteArray.buffer, dataSet.byteArray.byteOffset + frag.dataOffset, frag.length);
      }
    }
  } catch { /* continue */ }

  return null;
}

async function decodeJPEGBaseline(frameData: Uint8Array, rows: number, cols: number): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const blob = new Blob([new Uint8Array(frameData)], { type: "image/jpeg" });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    const timeout = setTimeout(() => { URL.revokeObjectURL(url); reject(new Error("Timeout")); }, 5000);
    img.onload = () => {
      clearTimeout(timeout);
      const canvas = document.createElement("canvas");
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext("2d")!;
      ctx.drawImage(img, 0, 0);
      const imageData = ctx.getImageData(0, 0, img.width, img.height);
      const pixels = new Uint8Array(img.width * img.height);
      for (let i = 0; i < pixels.length; i++) pixels[i] = imageData.data[i * 4];
      URL.revokeObjectURL(url);
      resolve(pixels);
    };
    img.onerror = () => { clearTimeout(timeout); URL.revokeObjectURL(url); reject(new Error("JPEG decode failed")); };
    img.src = url;
  });
}

function findMinMax(pixels: Int16Array | Uint16Array | Uint8Array): string {
  let min = Infinity, max = -Infinity;
  const step = Math.max(1, Math.floor(pixels.length / 5000));
  for (let i = 0; i < pixels.length; i += step) {
    if (pixels[i] < min) min = pixels[i];
    if (pixels[i] > max) max = pixels[i];
  }
  return `${min}..${max}`;
}

// ============================================================================
// Windowing
// ============================================================================

export const WINDOW_PRESETS = {
  dental_bone: { center: 500, width: 2500, label: "Osso Dental" },
  dental_soft: { center: 50, width: 400, label: "Tecido Mole" },
  dental_default: { center: 400, width: 1500, label: "Padrão Dental" },
  bone: { center: 300, width: 1500, label: "Osso" },
  soft_tissue: { center: 40, width: 400, label: "Tecido Mole" },
  full_range: { center: 0, width: 4096, label: "Range Completo" },
} as const;

function applyWindowLevel(
  pixelData: Int16Array | Uint16Array | Uint8Array | number[],
  width: number,
  height: number,
  windowCenter: number,
  windowWidth: number,
  slope: number,
  intercept: number
): ImageData {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d")!;
  const imageData = ctx.createImageData(width, height);
  const data = imageData.data;

  const lower = windowCenter - windowWidth / 2;
  const upper = windowCenter + windowWidth / 2;
  const range = upper - lower;
  const totalPixels = Math.min(pixelData.length, width * height);

  for (let i = 0; i < totalPixels; i++) {
    const huValue = pixelData[i] * slope + intercept;
    let displayValue: number;
    if (huValue <= lower) displayValue = 0;
    else if (huValue >= upper) displayValue = 255;
    else displayValue = ((huValue - lower) / range) * 255;

    const byte = Math.round(displayValue);
    const offset = i * 4;
    data[offset] = byte;
    data[offset + 1] = byte;
    data[offset + 2] = byte;
    data[offset + 3] = 255;
  }

  return imageData;
}

/**
 * Auto-calculate window center/width from pixel data statistics.
 * Uses percentile-based approach for better results with dental CBCT.
 */
function autoWindow(
  pixelData: Int16Array | Uint16Array | Uint8Array,
  slope: number,
  intercept: number
): { center: number; width: number } {
  // Sample pixels for performance
  const sampleSize = Math.min(pixelData.length, 50000);
  const step = Math.max(1, Math.floor(pixelData.length / sampleSize));
  const samples: number[] = [];
  
  for (let i = 0; i < pixelData.length; i += step) {
    const val = pixelData[i] * slope + intercept;
    samples.push(val);
  }
  
  samples.sort((a, b) => a - b);
  
  // Use 1st-99th percentile for windowing (excludes outliers)
  const p1 = samples[Math.floor(samples.length * 0.01)];
  const p99 = samples[Math.floor(samples.length * 0.99)];
  
  const center = (p1 + p99) / 2;
  const width = Math.max(p99 - p1, 1);
  
  // If the range suggests CT data with HU values, use dental-appropriate defaults
  if (width > 2000 && intercept < 0) {
    return { center: WINDOW_PRESETS.dental_default.center, width: WINDOW_PRESETS.dental_default.width };
  }
  
  return { center, width };
}

// ============================================================================
// Public API
// ============================================================================

/**
 * Convert a DICOM ArrayBuffer to a base64 PNG string.
 * ROBUST: Never throws - returns error image with diagnostic info on failure.
 */
export async function dicomToBase64(
  arrayBuffer: ArrayBuffer,
  customWC?: number,
  customWW?: number
): Promise<{ base64: string; metadata: DicomMetadata; error?: string }> {
  // Ensure decoders are initialized
  try { await initCornerstone(); } catch { /* non-fatal */ }

  let metadata: DicomMetadata;
  let dataSet: any;
  let isImplicitVR = false;

  // Step 1: Parse DICOM header
  try {
    const result = parseDicomSafe(arrayBuffer);
    dataSet = result.dataSet;
    isImplicitVR = result.isImplicitVR;
    metadata = extractMetadataFromDataSet(dataSet, isImplicitVR);
    
    console.log(`[DICOM] Parsed: ${metadata.patientName || "?"}, ${metadata.rows}x${metadata.columns}, ${metadata.bitsAllocated}bit, signed=${metadata.pixelRepresentation === 1}, manufacturer=${metadata.manufacturer || "?"}`);
  } catch (parseErr: any) {
    const errMsg = `Falha ao parsear DICOM: ${parseErr?.message || String(parseErr)}`;
    console.error("[DICOM]", errMsg);
    return {
      base64: createErrorImage(512, 512, errMsg),
      metadata: emptyMetadata(),
      error: errMsg,
    };
  }

  const rows = metadata.rows || 512;
  const cols = metadata.columns || 512;
  const slope = metadata.rescaleSlope;
  const intercept = metadata.rescaleIntercept;

  // Step 2: Decode pixel data
  let decoded: { pixels: Int16Array | Uint16Array | Uint8Array; method: string } | null = null;
  let decodeError: string | null = null;

  try {
    decoded = await decodePixelData(dataSet, arrayBuffer, metadata, isImplicitVR);
  } catch (decErr: any) {
    decodeError = `Erro na decodificação: ${decErr?.message || String(decErr)}`;
    console.error("[DICOM]", decodeError);
  }

  // Step 3: Render to canvas
  if (decoded && decoded.pixels && decoded.pixels.length >= rows * cols * 0.9) {
    // Determine window center/width
    let wc = customWC ?? metadata.windowCenter;
    let ww = customWW ?? metadata.windowWidth;

    if (wc === undefined || ww === undefined || isNaN(wc) || isNaN(ww)) {
      const auto = autoWindow(decoded.pixels, slope, intercept);
      wc = auto.center;
      ww = auto.width;
    }

    // For CBCT data with very high WC/WW values (J.Morita), auto-calculate instead
    if (ww && ww > 10000) {
      console.log(`[DICOM] WW=${ww} very high, auto-calculating window`);
      const auto = autoWindow(decoded.pixels, slope, intercept);
      wc = auto.center;
      ww = auto.width;
    }

    const canvas = document.createElement("canvas");
    canvas.width = cols;
    canvas.height = rows;
    const ctx = canvas.getContext("2d")!;
    const imageData = applyWindowLevel(decoded.pixels, cols, rows, wc!, ww!, slope, intercept);
    ctx.putImageData(imageData, 0, 0);

    const base64 = canvas.toDataURL("image/png");
    console.log(`[DICOM] Success: ${decoded.method}, WC=${wc}, WW=${ww}`);
    return { base64, metadata };
  } else if (decoded && decoded.pixels && decoded.pixels.length > 0) {
    // Partial data - try to render what we have
    const dim = Math.floor(Math.sqrt(decoded.pixels.length));
    if (dim > 0) {
      const canvas = document.createElement("canvas");
      canvas.width = dim;
      canvas.height = dim;
      const ctx = canvas.getContext("2d")!;
      const auto = autoWindow(decoded.pixels, slope, intercept);
      const imageData = applyWindowLevel(decoded.pixels, dim, dim, auto.center, auto.width, slope, intercept);
      ctx.putImageData(imageData, 0, 0);
      return { base64: canvas.toDataURL("image/png"), metadata };
    }
  }

  // No pixel data or decode failed
  const errorMsg = decodeError || `Sem dados de pixel decodificáveis. Rows=${rows}, Cols=${cols}`;
  console.warn(`[DICOM] ${errorMsg}`);
  return {
    base64: createErrorImage(cols, rows, errorMsg),
    metadata,
    error: errorMsg,
  };
}

function emptyMetadata(): DicomMetadata {
  return {
    rows: 0, columns: 0, bitsAllocated: 0, bitsStored: 0,
    pixelRepresentation: 0, rescaleSlope: 1, rescaleIntercept: 0, samplesPerPixel: 1,
  };
}

function createErrorImage(width: number, height: number, message: string): string {
  const w = Math.max(width, 256);
  const h = Math.max(height, 256);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;

  ctx.fillStyle = "#1a1a2e";
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = "#ff6b6b";
  ctx.font = "bold 14px sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("DICOM - Erro na Decodificação", w / 2, h / 2 - 20);
  ctx.fillStyle = "#aaa";
  ctx.font = "11px sans-serif";

  const words = message.split(" ");
  let line = "";
  let y = h / 2 + 5;
  for (const word of words) {
    const test = line + word + " ";
    if (ctx.measureText(test).width > w - 40) {
      ctx.fillText(line, w / 2, y);
      line = word + " ";
      y += 16;
    } else {
      line = test;
    }
  }
  ctx.fillText(line, w / 2, y);

  return canvas.toDataURL("image/png");
}

// ============================================================================
// Batch Loading
// ============================================================================

/**
 * Batch load multiple DICOM files and return sorted slices.
 * Extracts patient info from the first successfully parsed file.
 */
export async function loadDicomSeries(
  files: File[],
  onProgress?: (current: number, total: number) => void
): Promise<DicomSlice[]> {
  await initCornerstone();

  const slices: DicomSlice[] = [];

  for (let i = 0; i < files.length; i++) {
    try {
      const arrayBuffer = await files[i].arrayBuffer();
      const { base64, metadata, error } = await dicomToBase64(arrayBuffer);

      slices.push({
        index: i,
        base64,
        metadata,
        file: files[i],
        error,
      });
    } catch (err: any) {
      console.warn(`[DICOM] Failed to load file ${files[i].name}:`, err?.message || err);
    }

    onProgress?.(i + 1, files.length);
  }

  // Sort slices by instance number, then slice location, then filename
  slices.sort((a, b) => {
    if (a.metadata.instanceNumber !== undefined && b.metadata.instanceNumber !== undefined) {
      return a.metadata.instanceNumber - b.metadata.instanceNumber;
    }
    if (a.metadata.sliceLocation !== undefined && b.metadata.sliceLocation !== undefined) {
      return a.metadata.sliceLocation - b.metadata.sliceLocation;
    }
    // Sort by image position Z coordinate
    if (a.metadata.imagePositionPatient && b.metadata.imagePositionPatient) {
      const zA = parseFloat(a.metadata.imagePositionPatient.split("\\")[2] || "0");
      const zB = parseFloat(b.metadata.imagePositionPatient.split("\\")[2] || "0");
      if (!isNaN(zA) && !isNaN(zB)) return zA - zB;
    }
    return a.file.name.localeCompare(b.file.name, undefined, { numeric: true });
  });

  slices.forEach((s, idx) => (s.index = idx));
  return slices;
}

/**
 * Parse DICOM header only (no pixel data decoding).
 * Fast extraction of metadata for sorting and display.
 */
export function parseDicomHeader(arrayBuffer: ArrayBuffer): DicomMetadata {
  try {
    const { dataSet, isImplicitVR } = parseDicomSafe(arrayBuffer);
    return extractMetadataFromDataSet(dataSet, isImplicitVR);
  } catch (err: any) {
    console.warn("[DICOM] Header parse failed:", err?.message);
    return emptyMetadata();
  }
}

// ============================================================================
// Types
// ============================================================================

export interface DicomMetadata {
  patientName?: string;
  patientId?: string;
  patientBirthDate?: string;
  patientSex?: string;
  patientAge?: string;
  studyDate?: string;
  studyDescription?: string;
  seriesDescription?: string;
  modality?: string;
  manufacturer?: string;
  manufacturerModelName?: string;
  institutionName?: string;
  rows: number;
  columns: number;
  bitsAllocated: number;
  bitsStored: number;
  pixelRepresentation: number;
  windowCenter?: number;
  windowWidth?: number;
  rescaleSlope: number;
  rescaleIntercept: number;
  sliceThickness?: number;
  sliceLocation?: number;
  instanceNumber?: number;
  imagePositionPatient?: string;
  transferSyntax?: string;
  photometricInterpretation?: string;
  samplesPerPixel: number;
  pixelSpacing?: string;
  kvp?: number;
  softwareVersion?: string;
  bodyPartExamined?: string;
}

export interface DicomSlice {
  index: number;
  base64: string;
  metadata: DicomMetadata;
  file: File;
  error?: string;
}
