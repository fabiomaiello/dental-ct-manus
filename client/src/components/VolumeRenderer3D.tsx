/**
 * VolumeRenderer3D - WebGL2 Ray-Casting Volume Renderer for CBCT Dental Data
 * 
 * Uses a 3D texture + fragment shader ray marching to produce real volume rendering.
 * Supports: MIP, MinIP, Average (X-Ray), and Volume (emission-absorption) modes.
 * 
 * The volume data is loaded from the slice PNG images, converted to grayscale,
 * and uploaded as a 3D texture. The fragment shader then casts rays through
 * this texture to produce the final image.
 */
import { useRef, useEffect, useCallback, useState } from "react";

// ==================== SHADER SOURCE ====================

const VERTEX_SHADER = `#version 300 es
precision highp float;

// We render a fullscreen quad; the vertex shader just passes through
in vec2 aPosition;
out vec2 vUV;

void main() {
  vUV = aPosition * 0.5 + 0.5;
  gl_Position = vec4(aPosition, 0.0, 1.0);
}
`;

const FRAGMENT_SHADER = `#version 300 es
precision highp float;
precision highp sampler3D;

uniform sampler3D uVolume;
uniform vec3 uVolumeSize;  // normalized dimensions (e.g., 1.0, 1.0, 0.13 for thin volume)
uniform vec2 uResolution;
uniform mat4 uInvModelView;
uniform float uStepSize;
uniform int uRenderMode; // 0=MIP, 1=MinIP, 2=Average/XRay, 3=Volume
uniform float uWindowLevel;
uniform float uWindowWidth;
uniform float uOpacityScale;
uniform float uBrightness;

in vec2 vUV;
out vec4 fragColor;

// Ray-box intersection for axis-aligned box centered at origin with half-size = uVolumeSize/2
vec2 intersectBox(vec3 orig, vec3 dir, vec3 boxMin, vec3 boxMax) {
  vec3 invDir = 1.0 / dir;
  vec3 tMin = (boxMin - orig) * invDir;
  vec3 tMax = (boxMax - orig) * invDir;
  vec3 t1 = min(tMin, tMax);
  vec3 t2 = max(tMin, tMax);
  float tNear = max(max(t1.x, t1.y), t1.z);
  float tFar = min(min(t2.x, t2.y), t2.z);
  return vec2(tNear, tFar);
}

// Transfer function: maps normalized density [0,1] to color+opacity
vec4 transferFunction(float density) {
  // Apply windowing
  float lower = (uWindowLevel - uWindowWidth * 0.5) / 4096.0;
  float upper = (uWindowLevel + uWindowWidth * 0.5) / 4096.0;
  float val = clamp((density - lower) / (upper - lower), 0.0, 1.0);
  
  // Dental CBCT transfer function:
  // Air (val < 0.05): fully transparent
  // Soft tissue (0.05-0.3): slightly visible, pinkish
  // Bone (0.3-0.7): opaque, warm white/yellow
  // Dense bone/implant (>0.7): very opaque, bright white
  
  vec3 color;
  float alpha;
  
  if (val < 0.05) {
    color = vec3(0.0);
    alpha = 0.0;
  } else if (val < 0.2) {
    // Soft tissue - subtle pink
    float t = (val - 0.05) / 0.15;
    color = mix(vec3(0.1, 0.05, 0.05), vec3(0.6, 0.3, 0.3), t);
    alpha = t * 0.02;
  } else if (val < 0.4) {
    // Transition to bone
    float t = (val - 0.2) / 0.2;
    color = mix(vec3(0.6, 0.3, 0.3), vec3(0.9, 0.8, 0.6), t);
    alpha = mix(0.02, 0.15, t);
  } else if (val < 0.7) {
    // Bone - warm golden/white
    float t = (val - 0.4) / 0.3;
    color = mix(vec3(0.9, 0.8, 0.6), vec3(1.0, 0.95, 0.85), t);
    alpha = mix(0.15, 0.5, t);
  } else {
    // Dense bone / implant - bright white
    float t = (val - 0.7) / 0.3;
    color = mix(vec3(1.0, 0.95, 0.85), vec3(1.0, 1.0, 1.0), t);
    alpha = mix(0.5, 0.9, t);
  }
  
  alpha *= uOpacityScale;
  return vec4(color * uBrightness, alpha);
}

void main() {
  // Camera setup: orthographic-like with perspective
  vec3 boxMin = -uVolumeSize * 0.5;
  vec3 boxMax = uVolumeSize * 0.5;
  
  // Ray origin and direction from camera
  vec2 ndc = vUV * 2.0 - 1.0;
  ndc.x *= uResolution.x / uResolution.y; // aspect correction
  
  vec3 rayOrigin = (uInvModelView * vec4(ndc * 0.8, -2.0, 1.0)).xyz;
  vec3 rayTarget = (uInvModelView * vec4(ndc * 0.8, 2.0, 1.0)).xyz;
  vec3 rayDir = normalize(rayTarget - rayOrigin);
  
  // Intersect ray with volume bounding box
  vec2 tHit = intersectBox(rayOrigin, rayDir, boxMin, boxMax);
  
  if (tHit.x > tHit.y) {
    fragColor = vec4(0.039, 0.055, 0.09, 1.0); // background
    return;
  }
  
  tHit.x = max(tHit.x, 0.0);
  
  // Ray marching
  float dt = uStepSize;
  vec3 accColor = vec3(0.0);
  float accAlpha = 0.0;
  float maxVal = 0.0;
  float minVal = 1.0;
  float sumVal = 0.0;
  float sampleCount = 0.0;
  
  for (float t = tHit.x; t < tHit.y; t += dt) {
    vec3 pos = rayOrigin + rayDir * t;
    
    // Convert world position to texture coordinates [0,1]
    vec3 texCoord = (pos - boxMin) / (boxMax - boxMin);
    
    // Sample the 3D texture
    float density = texture(uVolume, texCoord).r;
    
    if (uRenderMode == 0) {
      // MIP: Maximum Intensity Projection
      maxVal = max(maxVal, density);
    } else if (uRenderMode == 1) {
      // MinIP: Minimum Intensity Projection
      minVal = min(minVal, density);
    } else if (uRenderMode == 2) {
      // Average / X-Ray
      sumVal += density;
      sampleCount += 1.0;
    } else {
      // Volume rendering (emission-absorption)
      vec4 sampleColor = transferFunction(density);
      
      // Front-to-back compositing
      accColor += (1.0 - accAlpha) * sampleColor.rgb * sampleColor.a;
      accAlpha += (1.0 - accAlpha) * sampleColor.a;
      
      // Early ray termination
      if (accAlpha > 0.95) break;
    }
  }
  
  vec3 finalColor;
  
  if (uRenderMode == 0) {
    // MIP
    float lower = (uWindowLevel - uWindowWidth * 0.5) / 4096.0;
    float upper = (uWindowLevel + uWindowWidth * 0.5) / 4096.0;
    float val = clamp((maxVal - lower) / (upper - lower), 0.0, 1.0);
    finalColor = vec3(val * uBrightness);
  } else if (uRenderMode == 1) {
    // MinIP
    float lower = (uWindowLevel - uWindowWidth * 0.5) / 4096.0;
    float upper = (uWindowLevel + uWindowWidth * 0.5) / 4096.0;
    float val = clamp((minVal - lower) / (upper - lower), 0.0, 1.0);
    finalColor = vec3(val * uBrightness);
  } else if (uRenderMode == 2) {
    // Average / X-Ray
    float avg = sampleCount > 0.0 ? sumVal / sampleCount : 0.0;
    float lower = (uWindowLevel - uWindowWidth * 0.5) / 4096.0;
    float upper = (uWindowLevel + uWindowWidth * 0.5) / 4096.0;
    float val = clamp((avg - lower) / (upper - lower), 0.0, 1.0);
    // X-ray inversion
    finalColor = vec3((1.0 - val * 0.7) * uBrightness);
  } else {
    // Volume rendering
    finalColor = accColor;
  }
  
  fragColor = vec4(finalColor, 1.0);
}
`;

// ==================== TYPES ====================

export type RenderMode = "mip" | "minip" | "xray" | "volume";

interface VolumeRenderer3DProps {
  sliceUrls: string[];
  width?: number;
  height?: number;
  renderMode: RenderMode;
  windowLevel: number;
  windowWidth: number;
  rotation: { x: number; y: number };
  onRotationChange?: (rot: { x: number; y: number }) => void;
  volumeGeometry: {
    pixelSpacingX: number;
    pixelSpacingY: number;
    sliceSpacing: number;
    imgRows: number;
    imgCols: number;
    numSlices: number;
  };
}

// ==================== COMPONENT ====================

export default function VolumeRenderer3D({
  sliceUrls,
  width = 512,
  height = 512,
  renderMode,
  windowLevel,
  windowWidth,
  rotation,
  onRotationChange,
  volumeGeometry,
}: VolumeRenderer3DProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const glRef = useRef<WebGL2RenderingContext | null>(null);
  const programRef = useRef<WebGLProgram | null>(null);
  const textureRef = useRef<WebGLTexture | null>(null);
  const volumeLoadedRef = useRef(false);
  const rafRef = useRef<number>(0);
  const [loading, setLoading] = useState(true);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);

  // Mouse drag state
  const isDragging = useRef(false);
  const lastMouse = useRef({ x: 0, y: 0 });

  // ==================== INIT WEBGL ====================

  const initWebGL = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return null;

    canvas.width = width;
    canvas.height = height;

    const gl = canvas.getContext("webgl2", {
      antialias: false,
      alpha: false,
      preserveDrawingBuffer: true,
    });

    if (!gl) {
      setError("WebGL2 não suportado neste navegador");
      return null;
    }

    // Compile shaders
    const vs = gl.createShader(gl.VERTEX_SHADER)!;
    gl.shaderSource(vs, VERTEX_SHADER);
    gl.compileShader(vs);
    if (!gl.getShaderParameter(vs, gl.COMPILE_STATUS)) {
      console.error("Vertex shader error:", gl.getShaderInfoLog(vs));
      setError("Erro ao compilar vertex shader");
      return null;
    }

    const fs = gl.createShader(gl.FRAGMENT_SHADER)!;
    gl.shaderSource(fs, FRAGMENT_SHADER);
    gl.compileShader(fs);
    if (!gl.getShaderParameter(fs, gl.COMPILE_STATUS)) {
      console.error("Fragment shader error:", gl.getShaderInfoLog(fs));
      setError("Erro ao compilar fragment shader");
      return null;
    }

    const program = gl.createProgram()!;
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      console.error("Program link error:", gl.getProgramInfoLog(program));
      setError("Erro ao linkar programa WebGL");
      return null;
    }

    // Create fullscreen quad
    const quadVerts = new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]);
    const vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, quadVerts, gl.STATIC_DRAW);

    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const posLoc = gl.getAttribLocation(program, "aPosition");
    gl.enableVertexAttribArray(posLoc);
    gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

    glRef.current = gl;
    programRef.current = program;

    return gl;
  }, [width, height]);

  // ==================== LOAD VOLUME DATA ====================

  const loadVolumeTexture = useCallback(async (gl: WebGL2RenderingContext) => {
    if (sliceUrls.length === 0) return;
    
    setLoading(true);
    setProgress(0);
    volumeLoadedRef.current = false;

    try {
      const numSlices = sliceUrls.length;
      
      // Determine the target texture size
      // For performance, we downsample large images to max 256x256 per slice
      const maxDim = 256;
      const srcW = volumeGeometry.imgCols || 512;
      const srcH = volumeGeometry.imgRows || 512;
      const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
      const texW = Math.round(srcW * scale);
      const texH = Math.round(srcH * scale);
      const texD = numSlices;

      console.log(`[VolumeRenderer3D] Loading ${numSlices} slices, texture size: ${texW}x${texH}x${texD}`);

      // Create a temporary canvas for reading pixel data
      const tempCanvas = document.createElement("canvas");
      tempCanvas.width = texW;
      tempCanvas.height = texH;
      const tempCtx = tempCanvas.getContext("2d", { willReadFrequently: true })!;

      // Allocate volume data buffer (single channel, 8-bit)
      const volumeData = new Uint8Array(texW * texH * texD);

      // Load each slice
      for (let i = 0; i < numSlices; i++) {
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
          const img = new Image();
          img.crossOrigin = "anonymous";
          img.onload = () => resolve(img);
          img.onerror = reject;
          img.src = sliceUrls[i];
        });

        // Draw to temp canvas (this resamples to target size)
        tempCtx.clearRect(0, 0, texW, texH);
        tempCtx.drawImage(img, 0, 0, texW, texH);
        const imageData = tempCtx.getImageData(0, 0, texW, texH);
        
        // Extract grayscale values (R channel since images are grayscale PNGs)
        const sliceOffset = i * texW * texH;
        for (let j = 0; j < texW * texH; j++) {
          volumeData[sliceOffset + j] = imageData.data[j * 4]; // R channel
        }

        setProgress(Math.round(((i + 1) / numSlices) * 100));
      }

      // Create 3D texture
      if (textureRef.current) {
        gl.deleteTexture(textureRef.current);
      }

      const texture = gl.createTexture()!;
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_3D, texture);
      
      // Set texture parameters
      gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE);

      // Upload 3D texture data
      gl.texImage3D(
        gl.TEXTURE_3D,
        0,
        gl.R8,
        texW,
        texH,
        texD,
        0,
        gl.RED,
        gl.UNSIGNED_BYTE,
        volumeData
      );

      textureRef.current = texture;
      volumeLoadedRef.current = true;

      console.log(`[VolumeRenderer3D] Volume texture uploaded: ${texW}x${texH}x${texD}`);
      setLoading(false);
    } catch (err: any) {
      console.error("[VolumeRenderer3D] Error loading volume:", err);
      setError(`Erro ao carregar volume: ${err.message}`);
      setLoading(false);
    }
  }, [sliceUrls, volumeGeometry]);

  // ==================== RENDER ====================

  const render = useCallback(() => {
    const gl = glRef.current;
    const program = programRef.current;
    if (!gl || !program || !volumeLoadedRef.current) return;

    gl.viewport(0, 0, width, height);
    gl.clearColor(0.039, 0.055, 0.09, 1.0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    gl.useProgram(program);

    // Calculate volume proportions (normalized so max dimension = 1.0)
    const { pixelSpacingX, pixelSpacingY, sliceSpacing, imgCols, imgRows, numSlices } = volumeGeometry;
    const physX = imgCols * pixelSpacingX;
    const physY = imgRows * pixelSpacingY;
    const physZ = numSlices * sliceSpacing;
    const maxPhys = Math.max(physX, physY, physZ);
    const volSizeX = physX / maxPhys;
    const volSizeY = physY / maxPhys;
    const volSizeZ = physZ / maxPhys;

    // Build inverse model-view matrix from rotation
    const rx = rotation.x * Math.PI / 180;
    const ry = rotation.y * Math.PI / 180;

    // Rotation matrix (Y then X)
    const cosX = Math.cos(rx), sinX = Math.sin(rx);
    const cosY = Math.cos(ry), sinY = Math.sin(ry);

    // Combined rotation: Rx * Ry
    const invModelView = new Float32Array([
      cosY, sinX * sinY, -cosX * sinY, 0,
      0, cosX, sinX, 0,
      sinY, -sinX * cosY, cosX * cosY, 0,
      0, 0, 0, 1,
    ]);

    // Set uniforms
    gl.uniform3f(gl.getUniformLocation(program, "uVolumeSize"), volSizeX, volSizeY, volSizeZ);
    gl.uniform2f(gl.getUniformLocation(program, "uResolution"), width, height);
    gl.uniformMatrix4fv(gl.getUniformLocation(program, "uInvModelView"), false, invModelView);
    
    // Step size: smaller = better quality, larger = faster
    const stepSize = 0.002;
    gl.uniform1f(gl.getUniformLocation(program, "uStepSize"), stepSize);

    // Render mode
    const modeMap: Record<RenderMode, number> = { mip: 0, minip: 1, xray: 2, volume: 3 };
    gl.uniform1i(gl.getUniformLocation(program, "uRenderMode"), modeMap[renderMode] ?? 3);

    // Window level/width (scaled for 8-bit data: 0-255 maps to 0-4096 HU range)
    gl.uniform1f(gl.getUniformLocation(program, "uWindowLevel"), windowLevel);
    gl.uniform1f(gl.getUniformLocation(program, "uWindowWidth"), windowWidth);
    gl.uniform1f(gl.getUniformLocation(program, "uOpacityScale"), 1.5);
    gl.uniform1f(gl.getUniformLocation(program, "uBrightness"), 1.2);

    // Bind volume texture
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_3D, textureRef.current);
    gl.uniform1i(gl.getUniformLocation(program, "uVolume"), 0);

    // Draw fullscreen quad
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }, [width, height, rotation, renderMode, windowLevel, windowWidth, volumeGeometry]);

  // ==================== EFFECTS ====================

  // Initialize WebGL on mount
  useEffect(() => {
    const gl = initWebGL();
    if (gl) {
      loadVolumeTexture(gl);
    }
    return () => {
      cancelAnimationFrame(rafRef.current);
      if (textureRef.current && glRef.current) {
        glRef.current.deleteTexture(textureRef.current);
        textureRef.current = null;
      }
    };
  }, [initWebGL, loadVolumeTexture]);

  // Re-render on parameter changes
  useEffect(() => {
    if (volumeLoadedRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = requestAnimationFrame(render);
    }
  }, [render]);

  // ==================== MOUSE INTERACTION ====================

  const handleMouseDown = useCallback((e: React.MouseEvent) => {
    isDragging.current = true;
    lastMouse.current = { x: e.clientX, y: e.clientY };
  }, []);

  const handleMouseMove = useCallback((e: React.MouseEvent) => {
    if (!isDragging.current || !onRotationChange) return;
    const dx = e.clientX - lastMouse.current.x;
    const dy = e.clientY - lastMouse.current.y;
    lastMouse.current = { x: e.clientX, y: e.clientY };

    onRotationChange({
      x: rotation.x + dy * 0.5,
      y: rotation.y + dx * 0.5,
    });
  }, [rotation, onRotationChange]);

  const handleMouseUp = useCallback(() => {
    isDragging.current = false;
  }, []);

  // ==================== RENDER ====================

  if (error) {
    return (
      <div className="flex items-center justify-center w-full h-full bg-[#0a0e17] text-red-400">
        <div className="text-center p-4">
          <p className="text-sm font-mono">{error}</p>
          <p className="text-xs text-gray-500 mt-2">WebGL2 é necessário para renderização 3D</p>
        </div>
      </div>
    );
  }

  return (
    <div className="relative w-full h-full">
      <canvas
        ref={canvasRef}
        className="w-full h-full cursor-grab active:cursor-grabbing"
        style={{ imageRendering: "auto" }}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
      />
      {loading && (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#0a0e17]/90">
          <div className="text-cyan-400 font-mono text-sm mb-2">
            Carregando Volume 3D...
          </div>
          <div className="w-48 h-2 bg-gray-800 rounded-full overflow-hidden">
            <div
              className="h-full bg-cyan-500 transition-all duration-200"
              style={{ width: `${progress}%` }}
            />
          </div>
          <div className="text-gray-500 text-xs mt-1">{progress}%</div>
        </div>
      )}
    </div>
  );
}
